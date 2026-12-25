import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { IconName } from '@/core/config';
import { cn } from '@/ui/cn';
import { GlassPanel } from '@/ui/glass';
import { Icon } from '@/ui/icon';
import { useReducedMotion } from '@/ui/motion';
import { Pressable } from '@/ui/pressable';
import { Text } from '@/ui/text';

/**
 * The actions that belong to one selected ayah, as a floating glass bubble.
 *
 * The reader used to bury these in the bottom drawer, where choosing a notice
 * meant opening a sheet over the page and finding the same three rows among
 * every other destination. An ayah is a transient selection, so its actions
 * are transient too: a small surface anchored under the top bar, appearing
 * only while the selection exists. The drawer keeps the destinations that are
 * about the reader as a whole.
 *
 * The bubble stays mounted while an ayah is selected and only hides while a
 * sheet or panel owns the flow, so closing that overlay returns the same
 * surface without losing its state. Every selection entry is a short, clearly
 * visible settle: opacity 0 to 1, a 12 px downward travel, and scale 0.92 to 1
 * over 240 ms with an ease-out. Reduced motion snaps to the resting state.
 * `activeAction` marks the action whose overlay is open while the bubble is
 * hidden, so assistive state stays truthful when it comes back.
 */
export type AyahAction = 'listen' | 'tafsir' | 'notes';

const ACTIONS: readonly {
  id: AyahAction;
  labelKey: 'reader.ayahListen' | 'reader.menuTafsir' | 'reader.menuNotes';
  icon: IconName;
}[] = [
  { id: 'listen', labelKey: 'reader.ayahListen', icon: 'headphones' },
  { id: 'tafsir', labelKey: 'reader.menuTafsir', icon: 'book-open-text' },
  { id: 'notes', labelKey: 'reader.menuNotes', icon: 'notebook-pen' },
];

const ENTER_MS = 240;
const EXIT_MS = 140;
const SETTLE_TRAVEL_PX = 12;
const HIDDEN_SCALE = 0.92;

export type AyahActionsBubbleProps = {
  onSelect: (action: AyahAction) => void;
  /** Keep the bubble mounted but hidden while its overlay is open. */
  visible?: boolean;
  /** The action whose sheet or panel currently owns the flow, if any. */
  activeAction?: AyahAction | null;
};

export function AyahActionsBubble({
  onSelect,
  visible = true,
  activeAction = null,
}: AyahActionsBubbleProps) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(visible && reducedMotion ? 1 : 0);

  useEffect(() => {
    if (!visible) {
      progress.value = reducedMotion
        ? 0
        : withTiming(0, {
            duration: EXIT_MS,
            easing: Easing.out(Easing.cubic),
            reduceMotion: ReduceMotion.System,
          });

      return;
    }

    if (reducedMotion) {
      progress.value = 1;

      return;
    }

    progress.value = withTiming(1, {
      duration: ENTER_MS,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    });
  }, [progress, reducedMotion, visible]);

  const motionStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateY: -(1 - progress.value) * SETTLE_TRAVEL_PX },
      { scale: HIDDEN_SCALE + (1 - HIDDEN_SCALE) * progress.value },
    ],
  }));

  return (
    <Animated.View
      style={motionStyle}
      className="absolute inset-x-0 top-2 z-10 items-center px-4"
      pointerEvents={visible ? 'box-none' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      testID="ayah-actions-bubble"
    >
      <View className="max-w-full">
        <GlassPanel
          weight="overlay"
          radius="card"
          className="max-w-full flex-row flex-wrap items-center justify-center gap-1 rounded-full px-1.5 py-1"
        >
          {ACTIONS.map((action) => {
            const active = action.id === activeAction;

            return (
              <Pressable
                key={action.id}
                className={cn(
                  'min-h-11 flex-row items-center gap-1.5 rounded-full px-3 transition-colors duration-100 hover:bg-foreground/5 active:bg-foreground/10',
                  active && 'bg-foreground/10',
                )}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={t(action.labelKey)}
                onPress={() => onSelect(action.id)}
                testID={`ayah-action-${action.id}`}
              >
                <Icon name={action.icon} size={17} tone="muted" />
                <Text variant="label" className="text-xs">
                  {t(action.labelKey)}
                </Text>
              </Pressable>
            );
          })}
        </GlassPanel>
      </View>
    </Animated.View>
  );
}
