import { ThemedBottomSheet } from '@/ui/themed-bottom-sheet';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useCSSVariable } from 'uniwind';
import type { QuranEdition } from '@/core/types';
import { quranPageImageUrl } from '@/core/domain/quran/page';
import { useDirection } from '@/i18n';
import { Icon } from '@/ui/icon';
import { Image } from '@/ui/image';
import { useReducedMotion } from '@/ui/motion';
import { NativeSheetContent } from '@/ui/native-sheet-content';
import { Pressable } from '@/ui/pressable';
import { SheetHeader } from '@/ui/sheet-header';
import { Text } from '@/ui/text';
import { formatReaderNumber } from '../format';

/**
 * Mushaf picker and summary.
 *
 * The product calls these "mushafs" (Tajweed, Warsh, MedinaOld are different
 * prints to read from); the data layer keeps the CDN's own word, `edition`,
 * because that is what `editions.json` keys and what every repository parses.
 *
 * Each row leads with the print itself: the opening page of that edition as a
 * background scan, cropped to its top edge, so "Tajweed" and "MedinaOld" are
 * recognisable before the reader reads the label. The name sits **top-left on a
 * compact canopy plate** — the page head is bright cream, so white text needs
 * its own ground there — while the card's own shadow stays weighted to the
 * bottom, where the next sheet tucks underneath.
 *
 * The rows stack like a drawer of loose sheets: the bottom corners are square
 * and each card slides a little behind the next, so the stack reads as one
 * accordion rather than three separate tiles. The soft shadow of the card
 * above falls on the exposed page edge underneath, which is what gives the
 * stack its depth.
 *
 * The count is the total (`604 pages`), not the range: every print is complete,
 * and "pages 1–604" spends the line on the one number the reader already
 * assumes. The range still matters as a clamp rule, but that is the reader's
 * business, not the picker's.
 *
 * Choosing a row only *requests* the edition. The reader fetches that edition's
 * geometry first and attaches it atomically; rendering the new name here before
 * its boxes exist would label the old scan with the new edition.
 *
 * The selected row is marked by an animated golden shadow rather than a brass
 * border. The glow sits behind the clipped card so it can spill outside the
 * card's rounded corners; its opacity breathes on the UI thread while the
 * shadow geometry stays fixed. Reduced motion holds a steady golden glow.
 */
export type EditionPickerSheetProps = {
  isPresented: boolean;
  editions: Readonly<Record<string, QuranEdition>>;
  currentKey: string | null;
  onDismiss: () => void;
  onSelect: (editionKey: string) => void;
};

/** How far each sheet slides behind the one below it.
 * Larger than the top radius, so a previous card's border cannot show through
 * the next card's rounded corner notches. */
const OVERLAP = 20;

/** Soft, wide shadow under the card (DESIGN.md: elevation is a soft wash). */
const CARD_SHADOW = {
  shadowColor: '#000000',
  shadowOpacity: 0.42,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 8 },
  elevation: 10,
  ...Platform.select({
    web: { boxShadow: '0 8px 12px rgba(0,0,0,0.42)' },
  }),
} as const;

const GLOW_MIN_OPACITY = 0.45;
const GLOW_MAX_OPACITY = 1;
const GLOW_STATIC_OPACITY = 0.78;
const GLOW_DURATION = 1800;
const GLOW_TRAVEL = 6;
/** Fallback when CSS variables are not mounted yet (e.g. tests). */
const GLOW_FALLBACK_COLOR = '#c9a45c';

export function EditionPickerSheet({
  isPresented,
  editions,
  currentKey,
  onDismiss,
  onSelect,
}: EditionPickerSheetProps) {
  const { t } = useTranslation();

  const rows = useMemo(
    () => Object.values(editions).sort((a, b) => a.key.localeCompare(b.key)),
    [editions],
  );

  return (
    <ThemedBottomSheet
      isPresented={isPresented}
      onDismiss={onDismiss}
      /*
       * Keep the sheet's side gutter inside the RN surface instead of in the
       * native sheet column. The selected row's glow needs that 16px on both
       * sides to spill out without being clipped at the RN host edge; the
       * content below restores the same visible gutter with `px-4`.
       */
      contentPadding={{
        top: Platform.OS === 'ios' || Platform.OS === 'web' ? 16 : 0,
        bottom: Platform.OS === 'web' ? 16 : 0,
        left: 0,
        right: 0,
      }}
      testID="edition-picker-sheet"
    >
      <NativeSheetContent>
        <View className="gap-3 px-4">
          <SheetHeader
            title={t('reader.mushafPickerTitle')}
            onClose={onDismiss}
            closeTestID="edition-picker-close"
          />

          <View>
            {rows.map((edition, index) => (
              <MushafRow
                key={edition.key}
                edition={edition}
                index={index}
                last={index === rows.length - 1}
                selected={edition.key === currentKey}
                onSelect={onSelect}
              />
            ))}
          </View>
        </View>
      </NativeSheetContent>
    </ThemedBottomSheet>
  );
}

type MushafRowProps = {
  edition: QuranEdition;
  index: number;
  last: boolean;
  selected: boolean;
  onSelect: (editionKey: string) => void;
};

function MushafRow({
  edition,
  index,
  last,
  selected,
  onSelect,
}: MushafRowProps) {
  const { t } = useTranslation();
  const { language } = useDirection();
  const [failed, setFailed] = useState(false);

  const pages = t('reader.mushafPages', {
    count: formatReaderNumber(edition.lastPage, language),
  });

  return (
    <View
      style={[
        // Later sheets sit above the earlier ones, so each card's bottom tucks
        // behind the next and the stack reads as one accordion.
        { zIndex: index + 1 },
        index > 0 ? { marginTop: -OVERLAP } : null,
      ]}
    >
      {selected ? <MushafGlow editionKey={edition.key} last={last} /> : null}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${edition.name} — ${edition.riwaya}, ${pages}`}
        onPress={() => onSelect(edition.key)}
        testID={`edition-row:${edition.key}`}
        className="relative h-32 overflow-hidden rounded-t-panel"
        style={CARD_SHADOW}
      >
        {failed ? (
          <View className="absolute inset-0 bg-canopy" />
        ) : (
          <Image
            testID={`edition-preview:${edition.key}`}
            source={{ uri: quranPageImageUrl(edition, edition.firstPage) }}
            contentFit="cover"
            // The opening edge is the one part of a page that names the print:
            // the illuminated head, not a strip of mid-page text.
            contentPosition="top"
            cachePolicy="memory-disk"
            transition={140}
            accessible={false}
            onError={() => setFailed(true)}
            style={StyleSheet.absoluteFill}
          />
        )}

        {/*
         * The scrim is deliberately heavy and starts high: the name sits around
         * the middle of the card, and a light paper scan behind white text is
         * unreadable there at a gentle fade. It is a canopy wash, not a gradient
         * decoration — the scan stays visible above it.
         */}
        {/*
         * Bottom-weighted, as before: the darkness belongs to the edge that
         * slides under the next sheet, which is what makes the stack read as
         * depth. The last stop lands early and nearly opaque, so the tucked
         * border disappears into it instead of reading as a line. The top-left
         * label gets its own canopy plate instead.
         */}
        <LinearGradient
          colors={[
            'rgba(3,10,7,0.12)',
            'rgba(3,10,7,0.55)',
            'rgba(3,10,7,0.98)',
          ]}
          locations={[0, 0.42, 0.78]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {selected ? (
          <View className="absolute top-3 right-3 rounded-full bg-parchment p-1">
            <Icon name="check" size={12} tone="primary" />
          </View>
        ) : null}

        <View className="absolute top-3 left-3 gap-0.5 rounded-chip bg-canopy/80 px-3 py-2">
          <Text variant="label" numberOfLines={1} className="text-parchment">
            {edition.name}
          </Text>
          <Text variant="caption" numberOfLines={1} className="text-parchment">
            {edition.riwaya} · {pages}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}

/**
 * The selected card's golden shadow.
 *
 * The glow layer sits behind the clipped Pressable, so the card covers its
 * body and only the halo spills out. The top shadow reaches higher than the
 * side shadows, and the whole layer drifts up and down slightly while it
 * breathes; only opacity and transform animate, keeping the motion on the UI
 * thread and identical on native and web. The next row's higher zIndex hides
 * the glow at the tuck line, while the last row keeps its full bottom edge.
 */
function MushafGlow({
  editionKey,
  last,
}: {
  editionKey: string;
  last: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const brass = useCSSVariable('--color-brass');
  const color = typeof brass === 'string' ? brass : GLOW_FALLBACK_COLOR;
  const progress = useSharedValue(reducedMotion ? 0.5 : 0);

  useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(progress);
      progress.value = 0.5;
      return;
    }

    progress.value = 0;
    progress.value = withRepeat(
      withTiming(1, {
        duration: GLOW_DURATION,
        easing: Easing.inOut(Easing.ease),
      }),
      -1,
      true,
    );

    return () => cancelAnimation(progress);
  }, [progress, reducedMotion]);

  const pulse = useAnimatedStyle(() => {
    if (reducedMotion) {
      return {
        opacity: GLOW_STATIC_OPACITY,
        transform: [{ translateY: 0 }],
      };
    }

    return {
      opacity:
        GLOW_MIN_OPACITY +
        progress.value * (GLOW_MAX_OPACITY - GLOW_MIN_OPACITY),
      transform: [{ translateY: 1 - progress.value * GLOW_TRAVEL }],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`edition-glow:${editionKey}`}
      className="absolute top-0 right-0 left-0 rounded-t-panel"
      style={[
        {
          bottom: last ? 0 : OVERLAP,
          backgroundColor: 'transparent',
          // The first shadow is the shorter side glow; the second is offset
          // upward so the top halo is clearly taller than the sides.
          boxShadow: `0 0 14px 2px ${color}, 0 -20px 18px 2px ${color}`,
        },
        pulse,
      ]}
    />
  );
}
