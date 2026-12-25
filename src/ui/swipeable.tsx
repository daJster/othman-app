/* eslint-disable react-hooks/refs, react-hooks/immutability --
 * The pan callbacks are gesture worklets: they run on the UI thread after a
 * touch, never during render. React's render-oriented rules cannot see that
 * boundary, and the component-level "use no memo" does not cover these two
 * rules. */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { cn } from '@/ui/cn';
import { useReducedMotion } from '@/ui/motion';

/**
 * A directional swipe wrapper for any component.
 *
 * `SwipePager` is for lists: the neighbours are the animation. This is for one
 * component that should react to a gesture — a row, a card, a panel. It is
 * deliberately limited to **one axis**: a gesture cannot mean left and up at
 * the same time, and mixing a three-gesture surface is how a swipe becomes a
 * guess. Horizontal gives you `onLeft`/`onRight`; vertical gives
 * `onTop`/`onBottom`. The other pair does not type-check.
 *
 * Each side declares its own state — how far the content travels, how much it
 * fades, scales or rotates — so the motion belongs to the component, not to
 * this file:
 *
 *     <Swipeable
 *       axis="horizontal"
 *       onLeft={() => archive(row)}
 *       right={{ travel: 96, opacity: 0.4 }}
 *     >
 *       <NotificationRow />
 *     </Swipeable>
 *
 * The content follows the finger 1:1, resists at a side with no callback, and
 * springs back when released under the threshold. A committed side runs its
 * callback and (by default) springs home; pass `resetAfterAction={false}` when
 * the callback is going to unmount the row.
 */

export type SwipeSide = 'left' | 'right' | 'top' | 'bottom';

export type SwipeableSideState = {
  /** Distance the content may travel toward this side, in points. */
  travel?: number;
  /** Opacity at full travel (1 keeps the content solid). */
  opacity?: number;
  /** Scale at full travel (1 keeps the content at rest size). */
  scale?: number;
  /** Degrees of rotation at full travel; negative mirrors the direction. */
  rotate?: number;
  /** How much of the finger a side without a callback follows (0–1). */
  resistance?: number;
};

export type SwipeableCommonProps = {
  children: ReactNode;
  /** Fraction of the travel that commits a slow gesture. */
  threshold?: number;
  /** Points per second that commit regardless of distance. */
  velocity?: number;
  enabled?: boolean;
  /** Spring home after the side callback. False when it unmounts the row. */
  resetAfterAction?: boolean;
  /** The finger crossed into a side, or back to the middle. */
  onSwipeStart?: (side: SwipeSide | null) => void;
  /** The gesture ended: the side under the finger and whether it committed. */
  onSwipeEnd?: (side: SwipeSide | null, committed: boolean) => void;
  testID?: string;
  className?: string;
  style?: StyleProp<ViewStyle>;
};

export type SwipeableHorizontalProps = SwipeableCommonProps & {
  axis: 'horizontal';
  onLeft?: () => void;
  onRight?: () => void;
  left?: SwipeableSideState;
  right?: SwipeableSideState;
  onTop?: never;
  onBottom?: never;
  top?: never;
  bottom?: never;
};

export type SwipeableVerticalProps = SwipeableCommonProps & {
  axis: 'vertical';
  onTop?: () => void;
  onBottom?: () => void;
  top?: SwipeableSideState;
  bottom?: SwipeableSideState;
  onLeft?: never;
  onRight?: never;
  left?: never;
  right?: never;
};

export type SwipeableProps = SwipeableHorizontalProps | SwipeableVerticalProps;

const DEFAULT_THRESHOLD = 0.32;
const DEFAULT_VELOCITY = 520;
const DEFAULT_RESISTANCE = 0.35;

/** The settle used by both a commit and a rejection. */
const SPRING = {
  damping: 34,
  stiffness: 320,
  mass: 0.8,
  overshootClamping: true,
} as const;

/** How long the committed state is shown before the content springs home. */
const RESET_MS = 220;

type SideConfig = SwipeableSideState | undefined;

function sideState(
  config: SideConfig,
  fallbackTravel: number,
): Required<SwipeableSideState> {
  return {
    travel: config?.travel ?? fallbackTravel,
    opacity: config?.opacity ?? 1,
    scale: config?.scale ?? 1,
    rotate: config?.rotate ?? 0,
    resistance: config?.resistance ?? DEFAULT_RESISTANCE,
  };
}

export function Swipeable(props: SwipeableProps) {
  /*
   * Same boundary as `SwipePager`: worklet callbacks write shared values and
   * report through `runOnJS`. React Compiler's memoization would have to treat
   * those writes as render-time mutations, so this surface opts out.
   */
  'use no memo';

  const {
    children,
    enabled = true,
    threshold = DEFAULT_THRESHOLD,
    velocity = DEFAULT_VELOCITY,
    resetAfterAction = true,
    onSwipeStart,
    onSwipeEnd,
    testID,
    className,
    style,
  } = props;

  const reducedMotion = useReducedMotion();
  const window = useWindowDimensions();
  const [size, setSize] = useState({
    width: window.width,
    height: window.height,
  });

  /*
   * The union keeps the forbidden pair out of the type, so at runtime only two
   * of these exist. Flattening them once also keeps the worklets free of the
   * React element graph in `props`.
   */
  const actions =
    props.axis === 'horizontal'
      ? {
          left: props.onLeft,
          right: props.onRight,
          top: undefined,
          bottom: undefined,
        }
      : {
          left: undefined,
          right: undefined,
          top: props.onTop,
          bottom: props.onBottom,
        };

  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);
  const lastSide = useRef<SwipeSide | null>(null);
  const activeSide = useRef<SwipeSide | null>(null);

  const horizontal = props.axis === 'horizontal';
  // A full-width slot is the natural travel; a side may override it.
  const fallbackTravel = horizontal ? size.width : size.height;
  const positive = sideState(
    horizontal ? props.right : props.bottom,
    fallbackTravel,
  );
  const negative = sideState(
    horizontal ? props.left : props.top,
    fallbackTravel,
  );

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;

    setSize((current) =>
      current.width === width && current.height === height
        ? current
        : { width, height },
    );
  }, []);

  const notifyStart = useCallback(
    (side: SwipeSide | null) => {
      if (lastSide.current === side) return;

      lastSide.current = side;
      onSwipeStart?.(side);
    },
    [onSwipeStart],
  );

  const finish = useCallback(
    (side: SwipeSide | null, committed: boolean) => {
      onSwipeEnd?.(side, committed);
    },
    [onSwipeEnd],
  );

  const runSide = (side: SwipeSide) => {
    actions[side]?.();
  };

  const has = {
    left: actions.left !== undefined,
    right: actions.right !== undefined,
    top: actions.top !== undefined,
    bottom: actions.bottom !== undefined,
  };

  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearReset = useCallback(() => {
    if (resetTimer.current === null) return;

    clearTimeout(resetTimer.current);
    resetTimer.current = null;
  }, []);

  const scheduleReset = useCallback(() => {
    clearReset();
    resetTimer.current = setTimeout(() => {
      resetTimer.current = null;
      offsetX.value = withSpring(0, SPRING);
      offsetY.value = withSpring(0, SPRING);
    }, RESET_MS);
  }, [clearReset, offsetX, offsetY]);

  useEffect(() => clearReset, [clearReset]);

  const pan = Gesture.Pan().enabled(enabled);

  if (horizontal) {
    pan.activeOffsetX([-8, 8]).failOffsetY([-18, 18]);
  } else {
    pan.activeOffsetY([-8, 8]).failOffsetX([-18, 18]);
  }

  if (testID) pan.withTestId(testID);

  const sideFor = (dx: number): SwipeSide | null => {
    'worklet';

    if (dx === 0) return null;

    return horizontal ? (dx > 0 ? 'right' : 'left') : dx > 0 ? 'bottom' : 'top';
  };

  pan
    .onBegin(() => {
      'worklet';

      runOnJS(clearReset)();
      cancelAnimation(offsetX);
      cancelAnimation(offsetY);
    })
    .onUpdate((event) => {
      'worklet';

      const raw = horizontal ? event.translationX : event.translationY;
      const side = sideFor(raw);
      const config = raw > 0 ? positive : negative;
      const limit = config.travel;
      const resisted = !has[side ?? 'left'];
      const travel = Math.max(-limit, Math.min(limit, raw));
      const value = resisted ? travel * config.resistance : travel;

      if (horizontal) {
        offsetX.value = value;
        offsetY.value = 0;
      } else {
        offsetY.value = value;
        offsetX.value = 0;
      }

      if (side !== activeSide.current) {
        activeSide.current = side;
        runOnJS(notifyStart)(side);
      }
    })
    .onEnd((event) => {
      'worklet';

      const translation = horizontal ? event.translationX : event.translationY;
      const side = sideFor(translation);
      const config = translation > 0 ? positive : negative;
      const resisted = !has[side ?? 'left'];
      const limited = Math.max(
        -config.travel,
        Math.min(config.travel, translation),
      );
      const raw = resisted ? limited * config.resistance : limited;
      const commit =
        side !== null &&
        has[side] &&
        (Math.abs(raw) >= config.travel * threshold ||
          Math.abs(horizontal ? event.velocityX : event.velocityY) >= velocity);

      if (!commit || side === null) {
        const vx = horizontal ? event.velocityX : 0;
        const vy = horizontal ? 0 : event.velocityY;

        offsetX.value = withSpring(0, { ...SPRING, velocity: vx });
        offsetY.value = withSpring(0, { ...SPRING, velocity: vy });
        activeSide.current = null;
        runOnJS(notifyStart)(null);
        runOnJS(finish)(side, false);

        return;
      }

      const target = raw > 0 ? config.travel : -config.travel;

      activeSide.current = null;
      runOnJS(notifyStart)(null);
      // The action is the commit: it runs the moment the gesture decides, not
      // when a decorative settle happens to finish.
      runOnJS(runSide)(side);
      runOnJS(finish)(side, true);

      if (reducedMotion) {
        offsetX.value = 0;
        offsetY.value = 0;

        return;
      }

      const settle = {
        ...SPRING,
        velocity: horizontal ? event.velocityX : event.velocityY,
      };

      if (horizontal) {
        offsetX.value = withSpring(target, settle);
      } else {
        offsetY.value = withSpring(target, settle);
      }

      if (resetAfterAction) {
        runOnJS(scheduleReset)();
      }
    });

  const animatedStyle = useAnimatedStyle(() => {
    const raw = horizontal ? offsetX.value : offsetY.value;
    const config = raw > 0 ? positive : negative;
    const progress =
      config.travel > 0 ? Math.min(1, Math.abs(raw) / config.travel) : 0;
    const scale = 1 + (config.scale - 1) * progress;
    const rotate = config.rotate * (raw > 0 ? progress : -progress);
    const opacity = 1 + (config.opacity - 1) * progress;

    return {
      opacity,
      transform: [
        { translateX: offsetX.value },
        { translateY: offsetY.value },
        { scale },
        { rotate: `${rotate}deg` },
      ],
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <View
        onLayout={handleLayout}
        className={cn('overflow-hidden', className)}
        style={style}
        testID={testID ? `${testID}-swipeable` : undefined}
      >
        <Animated.View style={animatedStyle}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
}
