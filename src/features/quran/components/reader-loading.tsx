import { useEffect, useState } from 'react';
import { useColorScheme, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { READER_LOGO } from '@/features/brand/assets';
import { useOptionalThemeMode } from '@/providers/theme-provider';
import { Image } from '@/ui/image';
import { Text } from '@/ui/text';

/**
 * The reader's loading state — used for every boot frame (store restore,
 * catalog, bbox tables).
 *
 * The boot surface is a promise the screen makes for one second: the emblem, a
 * brass fill that travels from 0 to 100, and the number beside it. The bar is
 * driven by elapsed time against the same hold the boot gate uses, not by the
 * fetches — a warm start would otherwise flash a full bar for one paint, and
 * the screen's own contract is "about a second of preparation".
 *
 * The percentage is the *screen's* clock, not a download's: there is no
 * byte-level progress across a restore, a catalog fetch and a multi-megabyte
 * bbox table. It stops at 100 and stays there if the network is slower than the
 * hold, which is honest enough for a surface that is already covering the
 * reader.
 *
 * `indeterminate` is for the body: a bbox retry after the boot gate has closed
 * can take any amount of time, and a bar that claims to be finished while work
 * continues is worse than a bar that does not claim a number.
 */
export type ReaderLoadingProps = {
  /** Overridable so a screen-wide boot overlay and a body loader can coexist. */
  testID?: string;
  /** A loop instead of a 0–100 fill, for work with no bounded wait. */
  indeterminate?: boolean;
};

/** The boot fill's duration — the same second the boot gate holds. */
export const SIMULATED_BOOT_MS = 1000;
/** The segment's travel and loop, in the indeterminate mode. */
const TRAVEL = 224;
const PASS_MS = 1300;

export function ReaderLoading({
  testID = 'reader-loading',
  indeterminate = false,
}: ReaderLoadingProps) {
  const { t } = useTranslation();
  const isDark = useReaderIsDark();

  return (
    <View
      className="flex-1 items-center justify-center gap-5 p-6"
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityLabel={t('action.loading')}
    >
      <Image
        source={READER_LOGO[isDark ? 'onDark' : 'onLight']}
        className="h-24 w-24"
        contentFit="contain"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />

      {indeterminate ? (
        <IndeterminateBar />
      ) : (
        <SimulatedProgress label={t('action.loading')} />
      )}
    </View>
  );
}

/**
 * 0 → 100 over one second, then hold.
 *
 * The number and the fill share one clock, so they cannot disagree. A 50 ms
 * tick is enough for a 20 px/second fill and cheap enough to run while the bbox
 * table is saturating the JS thread.
 */
function SimulatedProgress({ label }: { label: string }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      const next = Math.min(1, (Date.now() - started) / SIMULATED_BOOT_MS);

      setProgress(next);

      if (next >= 1) clearInterval(timer);
    }, 50);

    return () => clearInterval(timer);
  }, []);

  const percent = Math.round(progress * 100);

  return (
    <>
      <View className="h-1 w-40 overflow-hidden rounded-full bg-border">
        <View
          className="h-1 rounded-full bg-brass"
          style={{ width: `${percent}%` }}
        />
      </View>

      <View className="flex-row items-center gap-2">
        <Text variant="caption" tone="muted">
          {label}
        </Text>
        <Text
          variant="caption"
          tone="muted"
          className="tabular-nums"
          testID="reader-loading-percent"
        >
          {`${percent}%`}
        </Text>
      </View>
    </>
  );
}

/** The old travelling segment, kept for waits with no honest number. */
function IndeterminateBar() {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = 0;
    progress.value = withRepeat(
      withTiming(1, {
        duration: PASS_MS,
        easing: Easing.inOut(Easing.quad),
      }),
      -1,
      // A restart, not a bounce: the segment leaves and re-enters from the
      // same side, the way a humbler indeterminate bar does.
      false,
    );

    return () => cancelAnimation(progress);
  }, [progress]);

  const barStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -64 + progress.value * TRAVEL }],
  }));

  return (
    <View className="h-0.5 w-40 overflow-hidden rounded-full bg-border">
      <Animated.View style={barStyle}>
        <View className="h-0.5 w-16 rounded-full bg-brass" />
      </Animated.View>
    </View>
  );
}

/** Light/dark from the theme provider when there is one, else the OS. */
function useReaderIsDark(): boolean {
  const theme = useOptionalThemeMode();
  const scheme = useColorScheme();

  return theme?.isDark ?? scheme === 'dark';
}
