/* eslint-disable react-hooks/refs, react-hooks/immutability --
 * The pan callbacks are gesture worklets: they run on the UI thread after a
 * touch, never during render. Reanimated shared values and the dragging ref are
 * the gesture's own mutable state, which React's render-oriented rules cannot
 * model. */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useDirection } from '@/i18n';
import { useThemeMode } from '@/providers/theme-provider';
import { cn } from '@/ui/cn';
import { Text } from '@/ui/text';
import { formatClockTime } from './calendar-format';

/**
 * One time of day, on a rail you slide.
 *
 * Every quarter hour is a tick, and the finger moves the day beneath a fixed
 * centre marker. The rail is a pan gesture rather than a scroller, for two
 * reasons learned from the previous versions:
 *
 * - **It follows the finger 1:1.** A native horizontal scroll view nested in
 *   the dialog's vertical scroll competed with its parent for the gesture; the
 *   second rail could lose that contest and sit still under a horizontal drag.
 *   A pan claims only horizontal movement (`activeOffsetX`, `failOffsetY`) and
 *   leaves vertical scrolling alone.
 * - **The strip is the animation.** Only the strip's translation changes on the
 *   UI thread. The readout is updated when the nearest slot changes, so the
 *   dialog is not re-rendered on every frame.
 *
 * The parent may move the rail — the end follows a new start when the length is
 * kept — and that arrives as a spring to the new slot. While a finger is down,
 * the finger owns the position.
 */
const STEP_MINUTES = 15;
const SLOT_COUNT = (24 * 60) / STEP_MINUTES; // 96
const SLOT_WIDTH = 22;
const RAIL_HEIGHT = 64;
const MAX_OFFSET = (SLOT_COUNT - 1) * SLOT_WIDTH;
const SPRING = { damping: 20, stiffness: 220, mass: 0.8 } as const;

export type TimeRailProps = {
  label: string;
  /** A 24-hour `HH:mm`, rounded to the nearest quarter hour. */
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  testID?: string;
};

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function clampSlot(slot: number): number {
  'worklet';

  return Math.min(SLOT_COUNT - 1, Math.max(0, slot));
}

function parseSlot(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  const total =
    (Number.isFinite(hours) ? hours : 0) * 60 +
    (Number.isFinite(minutes) ? minutes : 0);

  return clampSlot(Math.round(total / STEP_MINUTES));
}

function slotToTime(slot: number): string {
  const total = clampSlot(slot) * STEP_MINUTES;

  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

function tick(): void {
  if (Platform.OS !== 'web') {
    void Haptics.selectionAsync();
  }
}

/**
 * The scale never changes. Keeping it out of the gesture path means a slide
 * re-renders one number, not ninety-six ticks.
 */
const Ticks = memo(function Ticks() {
  return (
    <>
      {Array.from({ length: SLOT_COUNT }, (_, slot) => {
        const minute = (slot % 4) * STEP_MINUTES;
        const isHour = minute === 0;
        const isHalf = minute === 30;

        return (
          <View
            key={slot}
            style={{ width: SLOT_WIDTH, height: RAIL_HEIGHT }}
            className="items-center justify-center"
          >
            <View
              className={cn(
                'w-px rounded-full',
                isHour
                  ? 'h-7 bg-foreground/65'
                  : isHalf
                    ? 'h-4 bg-muted-foreground/45'
                    : 'h-2 bg-muted-foreground/25',
              )}
            />
          </View>
        );
      })}
    </>
  );
});

export function TimeRail({
  label,
  value,
  onChange,
  disabled = false,
  testID,
}: TimeRailProps) {
  const { language } = useDirection();
  const { isDark } = useThemeMode();
  const [width, setWidth] = useState(0);
  const [preview, setPreview] = useState(() => parseSlot(value));
  const previewRef = useRef(preview);
  const selected = parseSlot(value);

  /*
   * `reported` is where the rail last settled and the value the parent echoes
   * back. It is separate from `selected` so an external move is recognised as
   * a move, while our own commit is not mistaken for one.
   */
  const reported = useRef(selected);
  const dragging = useRef(false);
  const offset = useSharedValue(selected * SLOT_WIDTH);
  const startOffset = useSharedValue(selected * SLOT_WIDTH);
  const startX = useSharedValue(0);
  const ended = useSharedValue(false);

  const setDragging = useCallback((next: boolean) => {
    dragging.current = next;
  }, []);

  const show = useCallback((slot: number) => {
    if (previewRef.current === slot) return;

    previewRef.current = slot;
    setPreview(slot);
  }, []);

  const commit = useCallback(
    (slot: number) => {
      const next = clampSlot(slot);

      if (next === reported.current) return;

      reported.current = next;
      show(next);
      tick();
      onChange(slotToTime(next));
    },
    [onChange, show],
  );

  /* A parent-driven change is a spring to its slot. */
  useEffect(() => {
    if (selected === reported.current) return;

    reported.current = selected;
    show(selected);

    if (dragging.current) return;

    offset.value = withSpring(selected * SLOT_WIDTH, SPRING);
  }, [offset, selected, show]);

  /*
   * The readout follows the nearest slot, not the pixel offset. `runOnJS` only
   * crosses the bridge when that slot actually changes, which is a handful of
   * times per flick rather than once per frame.
   */
  useAnimatedReaction(
    () => clampSlot(Math.round(offset.value / SLOT_WIDTH)),
    (slot, previous) => {
      if (slot !== previous) runOnJS(show)(slot);
    },
    [show],
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!disabled)
        .activeOffsetX([-8, 8])
        .failOffsetY([-12, 12])
        .onStart((event) => {
          'worklet';

          ended.value = false;
          startOffset.value = offset.value;
          startX.value = event.x;
          runOnJS(setDragging)(true);
        })
        .onUpdate((event) => {
          'worklet';

          const next = startOffset.value - (event.x - startX.value);
          offset.value = Math.min(MAX_OFFSET, Math.max(0, next));
        })
        .onEnd((event) => {
          'worklet';

          ended.value = true;
          const projected = offset.value - event.velocityX * 0.1;
          const slot = clampSlot(Math.round(projected / SLOT_WIDTH));

          offset.value = withSpring(slot * SLOT_WIDTH, SPRING);
          runOnJS(commit)(slot);
        })
        .onFinalize(() => {
          'worklet';

          if (!ended.value) {
            const slot = clampSlot(Math.round(offset.value / SLOT_WIDTH));

            offset.value = withSpring(slot * SLOT_WIDTH, SPRING);
            runOnJS(commit)(slot);
          }

          runOnJS(setDragging)(false);
        }),
    [commit, disabled, ended, offset, setDragging, startOffset, startX],
  );

  const strip = useAnimatedStyle(() => ({
    transform: [{ translateX: width / 2 - SLOT_WIDTH / 2 - offset.value }],
  }));

  const step = useCallback(
    (direction: -1 | 1) => {
      if (disabled) return;

      const next = clampSlot(reported.current + direction);

      if (next === reported.current) return;

      reported.current = next;
      show(next);
      tick();
      onChange(slotToTime(next));
      offset.value = withSpring(next * SLOT_WIDTH, SPRING);
    },
    [disabled, offset, onChange, show],
  );

  const readout = useMemo(
    () => formatClockTime(slotToTime(preview), language),
    [language, preview],
  );
  const markerLeft = Math.max(0, width / 2);

  return (
    <View className="gap-2" testID={testID}>
      <View className="flex-row items-baseline justify-between gap-3">
        <Text variant="label" tone="muted">
          {label}
        </Text>
        <Text variant="title" className="tabular-nums">
          {readout}
        </Text>
      </View>

      <GestureDetector gesture={pan}>
        <View
          className={cn(
            'relative overflow-hidden rounded-xl border border-glass-edge',
            disabled && 'opacity-60',
          )}
          style={{ height: RAIL_HEIGHT }}
          onLayout={(event) =>
            setWidth(Math.round(event.nativeEvent.layout.width))
          }
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityState={{ disabled }}
          accessibilityValue={{ text: readout }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(event) => {
            const action = event.nativeEvent.actionName;

            if (action === 'increment') step(1);
            else if (action === 'decrement') step(-1);
          }}
        >
          {/* Night → dawn → afternoon → dusk → night, low contrast so it
              reads as the day behind the scale rather than as a control. */}
          <LinearGradient
            pointerEvents="none"
            colors={
              isDark
                ? ['#0b1018', '#18251f', '#2a2718', '#2a1b15', '#0b1018']
                : ['#f4efe5', '#f8f2e2', '#f5e8d3', '#f1e2d2', '#f4efe5']
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />

          <Animated.View pointerEvents="none" style={[styles.strip, strip]}>
            <Ticks />
          </Animated.View>

          {/* Over the scale rather than in it: the marker is the fixed point,
              while every tick moves. */}
          <View
            pointerEvents="none"
            className="absolute top-2 bottom-2 w-0.5 rounded-full bg-brass"
            style={{ left: markerLeft - 1 }}
          />
          <View
            pointerEvents="none"
            className="absolute h-1.5 w-1.5 rounded-full bg-brass"
            style={{ left: markerLeft - 3, top: 5 }}
          />
          <View
            pointerEvents="none"
            className="absolute h-1.5 w-1.5 rounded-full bg-brass"
            style={{ left: markerLeft - 3, bottom: 5 }}
          />
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    position: 'absolute',
    top: 0,
    left: 0,
    height: RAIL_HEIGHT,
    flexDirection: 'row',
  },
});
