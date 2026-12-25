/* eslint-disable react-hooks/refs, react-hooks/immutability --
 * The pan callbacks are gesture worklets: they run on the UI thread after a
 * touch, never during render. React's render-oriented rules cannot see that
 * boundary, and the component-level "use no memo" does not cover these two
 * rules. */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { cn } from '@/ui/cn';
import { useReducedMotion } from '@/ui/motion';

/**
 * A finger-following pager for one list of pages.
 *
 * ## The model: one scroll position, never a re-centre
 *
 * The strip has a single number, `position` (points), that names where the
 * reader is between pages. It is the only value the transform reads, so the
 * animation and the content can never disagree:
 *
 *   screenX(lane) = slot(lane) * width - position
 *
 * `slot` only converts an item index to a physical column (it is inverted when
 * `reverse` puts the next item on the left). Every lane is absolutely placed at
 * its own slot and translated by the shared `position`. **Nothing about the
 * transform depends on `index`** — the React prop that changes on commit.
 *
 * That is the whole difference from the previous implementation, and it is the
 * fix for the double-render flash. That one kept a three-lane window centred on
 * `index` and, on commit, moved every lane one slot while a UI-thread reaction
 * reset the offset to zero. Two independent systems (the React tree and a
 * shared value) had to land that swap on the same frame; when they did not, the
 * new page appeared for a frame at the old offset, then jumped. Its render also
 * handed the arriving page new props (a preview becomes active), and the scan
 * re-decoded. On a commit now:
 *
 * - `position` is already at the new page, because the settle animated it
 *   there; the commit does not touch it,
 * - every mounted lane keeps its `slot`, so no lane moves, re-orders or
 *   re-renders its image,
 * - only the edge outside the window mounts/unmounts, and it is off-screen.
 *
 * A commit is therefore a bookkeeping change, not a visual one. There is no
 * window to swap, no offset to reset, and no frame in which two representations
 * can disagree.
 *
 * ## Release
 *
 *  1. **Decide.** Which neighbour the finger revealed comes from `position`
 *     relative to the current slot, projected ahead by the release velocity so
 *     a flick that barely moved still names a lane.
 *  2. **Settle.** `position` is animated to the neighbour's slot over a fixed
 *     `SETTLE_MS`, or back over `REJECT_MS`. Named durations, not physics: a
 *     page turn should land at the same rhythm every time.
 *  3. **Commit at rest.** The page is reported once `position` arrives, which
 *     is also exactly when the page is visually centred. The report cannot
 *     move anything: it only updates `active` and the caller's state.
 *
 * A grab during a settle continues from the strip's current position, and a
 * queued commit is dropped if the caller changed the page underneath it.
 *
 * Direct manipulation is not motion: with reduce-motion on, the strip still
 * follows the finger, but the settle and the programmatic turn are instant.
 */

export type SwipePagerRenderInfo = {
  /** The middle slot: the page the reader is actually on. */
  active: boolean;
};

export type SwipePagerProps = {
  /** Active item, 0-based. */
  index: number;
  count: number;
  /** Width of one page in points. The caller owns the surface's measure. */
  width: number;
  onIndexChange: (next: number) => void;
  renderItem: (index: number, info: SwipePagerRenderInfo) => ReactNode;
  /** Put `index + 1` on the left instead of the right. */
  reverse?: boolean;
  enabled?: boolean;
  /** Fraction of the width a slow drag must cross to commit. */
  threshold?: number;
  /** Points per second that commit regardless of distance. */
  velocity?: number;
  /** Fill a flex parent (a full-screen reader) instead of sizing to `height`. */
  fill?: boolean;
  /**
   * Height of one page, in points. Required unless `fill` is set: every lane is
   * absolutely placed, so the surface cannot take its height from content.
   * This is what lets a neighbour be positioned without affecting layout.
   */
  height?: number;
  /**
   * Pages mounted on each side of the active one.
   *
   * One is the minimum a finger-following pager can work with: the lane it
   * reveals must already be there. Two covers a reader who turns twice in a
   * second — the second turn's page is mounted and decoded before the first
   * commit. Each extra lane is another full-screen page, so this stays small.
   */
  windowRadius?: number;
  testID?: string;
  className?: string;
};

/** Fraction of the width that commits a slow drag. */
const DEFAULT_THRESHOLD = 0.2;
/** A flick this fast commits even after a short drag. */
const DEFAULT_VELOCITY = 420;
/** Edges resist instead of dragging into empty space. */
const EDGE_RESISTANCE = 0.32;
/** Seconds of release velocity projected ahead when picking a lane. */
const PROJECTION = 0.15;
/** Grace after the settle's nominal end before the page is reported. */
const COMMIT_MARGIN = 50;
/** Programmatic changes (arrows, deep links) slide over this long. */
const ENTRANCE_MS = 160;

/*
 * The animation is *time-defined*, and every phase has one named duration. A
 * page turn happens many times a day, so its rhythm is a promise: the strip
 * never takes longer than SETTLE_MS to land, whatever the finger was doing, and
 * a rejected drag is always back in REJECT_MS.
 */
const SETTLE_MS = 200;
const REJECT_MS = 170;

export function SwipePager({
  index,
  count,
  width,
  onIndexChange,
  renderItem,
  reverse = false,
  enabled = true,
  threshold = DEFAULT_THRESHOLD,
  velocity = DEFAULT_VELOCITY,
  fill = false,
  height,
  windowRadius = 1,
  testID,
  className,
}: SwipePagerProps) {
  /*
   * The gesture is imperative: its worklets write shared values and schedule
   * the commit from the UI thread. React Compiler's memoization cannot model
   * that boundary, so this component opts out of it.
   */
  'use no memo';

  const reducedMotion = useReducedMotion();
  const radius = Math.max(1, Math.round(windowRadius));

  /** Index → physical column. The only place `reverse` changes anything. */
  const slotOf = useCallback(
    (lane: number) => (reverse ? count - 1 - lane : lane),
    [count, reverse],
  );

  const countSafe = Math.max(1, count);
  const currentSlot = slotOf(Math.min(Math.max(index, 0), countSafe - 1));
  const maxSlot = countSafe - 1;

  /** The strip's scroll offset in points. 0 is the first slot's left edge. */
  const position = useSharedValue(currentSlot * width);
  /**
   * Where the gesture started. Written on every begin before it is read; a
   * shared value must not be read during render, so it starts at 0.
   */
  const start = useSharedValue(0);
  /**
   * The settle's landing point in points, and the page it represents. They are
   * kept apart on purpose: one is geometry, the other a page number, and a
   * single value holding both units is how the report turned `-633357` points
   * into a page index.
   */
  const pendingTarget = useSharedValue(-1);
  const pendingNext = useSharedValue(-1);

  const previousIndex = useRef(index);
  const reported = useRef<number | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastWidth = useRef(width);

  const clearTimer = useCallback(() => {
    if (settleTimer.current === null) return;

    clearTimeout(settleTimer.current);
    settleTimer.current = null;
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  /*
   * Report a settled page once.
   *
   * `indexRef` is the page the caller currently believes it is on. A settle that
   * arrives asking for that same page is stale (an interrupted turn, a deep
   * link that landed first) and must not be reported again.
   */
  const indexRef = useRef(index);
  indexRef.current = index;

  const commit = useCallback(
    (next: number) => {
      if (next === indexRef.current) return;
      if (reported.current === next) return;

      reported.current = next;
      onIndexChange(next);
    },
    [onIndexChange],
  );

  /*
   * The timer is the fallback for a renderer whose animated reactions never
   * run (Jest). On device the reaction below reports a frame or two earlier.
   * Either way the report is guarded against a page that changed underneath it.
   */
  const scheduleCommit = useCallback(
    (next: number, delay: number, from: number) => {
      clearTimer();
      settleTimer.current = setTimeout(() => {
        settleTimer.current = null;

        if (previousIndex.current !== from) return;

        commit(next);
      }, delay);
    },
    [clearTimer, commit],
  );

  /*
   * Report when the strip has actually arrived, not when a timer guesses it
   * has. The pending pair is cleared first, so the report is delivered at most
   * once and a grab cannot land between the reads.
   */
  useAnimatedReaction(
    () => position.value,
    (value) => {
      if (pendingNext.value < 0) return;
      if (Math.abs(value - pendingTarget.value) > 0.5) return;

      const next = pendingNext.value;

      pendingNext.value = -1;
      pendingTarget.value = -1;
      runOnJS(commit)(next);
    },
  );

  /*
   * Reconcile with the caller's index.
   *
   * After a committed swipe this is a no-op: the settle already left the strip
   * exactly on the new slot, so the distance is zero. A programmatic change —
   * an arrow, a deep link, an edition switch, a rotation — is the only case
   * that moves the strip here, and it moves it *towards* the caller's page over
   * a short entrance. The transform does not read `index`, so this writes the
   * shared value without ever re-centring the content around it.
   */
  useLayoutEffect(() => {
    const previous = previousIndex.current;
    const resized = lastWidth.current !== width;

    previousIndex.current = index;
    lastWidth.current = width;
    reported.current = null;
    clearTimer();
    pendingNext.value = -1;
    pendingTarget.value = -1;

    const target = slotOf(index) * width;
    const distance = Math.abs(position.value - target);

    if (distance <= 0.5) return;

    cancelAnimation(position);

    if (previous === index && !resized) return;

    if (reducedMotion || resized || distance > width * 1.5) {
      position.value = target;

      return;
    }

    position.value = withTiming(target, {
      duration: ENTRANCE_MS,
      easing: Easing.out(Easing.cubic),
      // The OS "remove animations" switch must not turn a pager into a jump:
      // this component handles reduced motion itself.
      reduceMotion: ReduceMotion.Never,
    });
  }, [
    clearTimer,
    index,
    pendingNext,
    pendingTarget,
    position,
    reducedMotion,
    slotOf,
    width,
  ]);

  /*
   * Memoised on purpose: every render during a drag (an image decode, a
   * container measuring itself) would otherwise cost a gesture-handler config
   * update on the UI thread for a handler that has not changed. The
   * dependencies are exactly the values the worklets capture.
   */
  const pan = useMemo(() => {
    const gesture = Gesture.Pan()
      .enabled(enabled && countSafe > 1 && width > 0)
      .activeOffsetX([-8, 8])
      .failOffsetY([-18, 18]);

    if (testID) {
      gesture.withTestId(testID);
    }

    return gesture
      .onBegin(() => {
        'worklet';

        runOnJS(clearTimer)();
        pendingNext.value = -1;
        pendingTarget.value = -1;
        cancelAnimation(position);
        // A grab on a strip that is still settling continues from where it is.
        start.value = position.value;
      })
      .onUpdate((event) => {
        'worklet';

        const current = currentSlot * width;
        const low = Math.max(0, current - width);
        const high = Math.min(maxSlot * width, current + width);
        // The content follows the finger: a leftward drag (negative
        // translation) moves the strip towards a higher slot.
        const raw = start.value - event.translationX;

        if (raw < low) {
          position.value = low + (raw - low) * EDGE_RESISTANCE;
        } else if (raw > high) {
          position.value = high + (raw - high) * EDGE_RESISTANCE;
        } else {
          position.value = raw;
        }
      })
      .onEnd((event) => {
        'worklet';

        if (width <= 0) return;

        const current = currentSlot * width;
        // Positive means the drag revealed a higher slot.
        const travelled = position.value - current;
        // A flick that barely moved still names a lane: project the release
        // velocity ahead. `position` moves opposite to `translationX`.
        const projected = travelled - event.velocityX * PROJECTION;
        const anchor =
          Math.abs(travelled) >= width * threshold ? travelled : projected;
        const step = anchor > 0 ? 1 : anchor < 0 ? -1 : 0;
        const nextIndex = reverse ? index - step : index + step;
        const flick = Math.abs(event.velocityX) >= velocity;
        const far = Math.abs(travelled) >= width * threshold;
        const allowed = step !== 0 && nextIndex >= 0 && nextIndex < countSafe;

        if ((!flick && !far) || !allowed) {
          // Rejection is a timing too: the same curve in reverse, and the same
          // duration every time.
          position.value = withTiming(current, {
            duration: REJECT_MS,
            easing: Easing.out(Easing.cubic),
            reduceMotion: ReduceMotion.Never,
          });

          return;
        }

        const target = current + step * width;

        if (reducedMotion) {
          position.value = target;
          runOnJS(commit)(nextIndex);

          return;
        }

        // The strip is now travelling to a committed lane: the watcher above
        // reports the page the moment it arrives, and the timer is only the
        // fallback for a renderer where reactions never run.
        pendingTarget.value = target;
        pendingNext.value = nextIndex;
        position.value = withTiming(target, {
          duration: SETTLE_MS,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.Never,
        });
        runOnJS(scheduleCommit)(nextIndex, SETTLE_MS + COMMIT_MARGIN, index);
      });
  }, [
    clearTimer,
    commit,
    countSafe,
    currentSlot,
    enabled,
    index,
    maxSlot,
    pendingNext,
    pendingTarget,
    position,
    reducedMotion,
    reverse,
    scheduleCommit,
    start,
    testID,
    threshold,
    velocity,
    width,
  ]);

  /*
   * Physical lane order: the window extends `radius` lanes each way. Order in
   * the tree is irrelevant to the layout (each lane is placed by its slot), so
   * a commit that shifts the window only mounts/unmounts the edge off-screen.
   */
  const lanes: number[] = [];
  for (let distance = radius; distance >= -radius; distance -= 1) {
    const lane = index + distance;

    if (lane >= 0 && lane < countSafe) lanes.push(lane);
  }

  const surfaceHeight = fill ? '100%' : height;

  return (
    <GestureDetector gesture={pan}>
      <View
        className={cn('overflow-hidden', fill && 'flex-1', className)}
        style={
          fill ? { width, flex: 1 } : { width, height: surfaceHeight ?? 0 }
        }
        testID={testID ? `${testID}-pager` : undefined}
      >
        {lanes.map((lane) => (
          <PagerLane
            key={`pager-${lane}`}
            x={slotOf(lane) * width}
            width={width}
            position={position}
          >
            {renderItem(lane, { active: lane === index })}
          </PagerLane>
        ))}
      </View>
    </GestureDetector>
  );
}

/**
 * One lane, placed by its own slot and moved only by the shared scroll value.
 *
 * The lane's layout is a constant (`left: 0`); the transform carries the whole
 * position. A lane therefore never re-lays out, never changes its props when a
 * commit happens elsewhere, and keeps its image instance for as long as it is
 * mounted — which is exactly the guarantee the commit relies on.
 */
const PagerLane = ({
  x,
  width,
  position,
  children,
}: {
  x: number;
  width: number;
  position: SharedValue<number>;
  children: ReactNode;
}) => {
  'use no memo';

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x - position.value }],
  }));

  return (
    <Animated.View
      style={[
        { position: 'absolute', left: 0, top: 0, width, height: '100%' },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
};
