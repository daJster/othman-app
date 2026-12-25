import { ThemedBottomSheet } from '@/ui/themed-bottom-sheet';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import type { SurahMetadata } from '@/core/types';
import { useDirection } from '@/i18n';
import { Input } from '@/ui/input';
import { KeyboardAwareScrollView } from '@/ui/keyboard';
import { NativeSheetContent } from '@/ui/native-sheet-content';
import { Pressable } from '@/ui/pressable';
import { SheetHeader } from '@/ui/sheet-header';
import { Text } from '@/ui/text';
import { formatReaderNumber } from '../format';
import { filterSurahs, sortSurahs } from '../surah-search';
import { RevelationMark } from './revelation-mark';

/**
 * Searchable surah picker.
 *
 * Not `@expo/ui` `List`: the native grouped list is a settings surface with its
 * own row chrome, and this needs one searchable, selectable column.
 *
 * The rows are rendered eagerly inside one `KeyboardAwareScrollView` rather
 * than by a `FlatList`. The sheet has to be a single bounded scroll view for the
 * keyboard (see the note at the scroll view), and a virtualized list nested in a
 * scroll view renders only its first window — the rest of the list would simply
 * not exist on screen. 114 lightweight rows are cheap enough to mount at once,
 * and the search narrows them as the reader types.
 *
 * The sheet stays mounted and is opened by `isPresented` so the platform can
 * animate it; the query is cleared on dismiss so a reopened picker starts from
 * the full list instead of a stale filter.
 */
export type SurahPickerSheetProps = {
  isPresented: boolean;
  surahs: Readonly<Record<string, SurahMetadata>>;
  currentSurah: number;
  onDismiss: () => void;
  onSelect: (surah: number) => void;
};

export function SurahPickerSheet({
  isPresented,
  surahs,
  currentSurah,
  onDismiss,
  onSelect,
}: SurahPickerSheetProps) {
  const { t } = useTranslation();
  const { language } = useDirection();
  const [query, setQuery] = useState('');

  // Clearing through the actions (rather than an effect on `isPresented`)
  // keeps this a reset on the way out: a closed sheet is unmounted by the
  // platform, so there is no frame where a stale filter could flash.
  const dismiss = useCallback(() => {
    setQuery('');
    onDismiss();
  }, [onDismiss]);

  const select = useCallback(
    (surah: number) => {
      setQuery('');
      onSelect(surah);
    },
    [onSelect],
  );

  const all = useMemo(() => sortSurahs(surahs), [surahs]);
  const rows = useMemo(() => filterSurahs(all, query), [all, query]);

  return (
    <ThemedBottomSheet
      isPresented={isPresented}
      onDismiss={dismiss}
      /*
       * Full height on purpose. Left unsnapped, the Material sheet opens at its
       * partial (half-screen) state, which put the search field exactly where the
       * keyboard opens. Full height puts the field at the top of the screen, and
       * makes the list the thing the keyboard covers — not the field.
       */
      snapPoints={['full']}
      testID="surah-picker-sheet"
    >
      <NativeSheetContent>
        <KeyboardAwareScrollView
          className="flex-1"
          contentContainerClassName="gap-3 pb-6"
          keyboardShouldPersistTaps="handled"
          bottomOffset={16}
        >
          <SheetHeader
            title={t('reader.surahPickerTitle')}
            onClose={dismiss}
            closeTestID="surah-picker-close"
          />

          <Input
            value={query}
            onChangeText={setQuery}
            placeholder={t('reader.searchSurahs')}
            accessibilityLabel={t('reader.searchSurahs')}
            autoCorrect={false}
            returnKeyType="search"
            testID="surah-search"
          />

          {rows.length === 0 ? (
            <Text variant="caption" tone="muted" testID="surah-empty">
              {t('reader.noSurahsFound')}
            </Text>
          ) : (
            rows.map((item) => {
              const selected = item.number === currentSurah;

              return (
                <Pressable
                  key={item.number}
                  className={
                    selected
                      ? 'flex-row items-center gap-3 rounded-chip bg-accent px-3 py-2'
                      : 'flex-row items-center gap-3 rounded-chip px-3 py-2'
                  }
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${formatReaderNumber(
                    item.number,
                    language,
                  )} ${language === 'ar' ? item.name : item.nameEnglish}`}
                  onPress={() => select(item.number)}
                  testID={`surah-row:${item.number}`}
                >
                  <Text
                    variant="caption"
                    tone="muted"
                    className="w-8 tabular-nums"
                    align="end"
                  >
                    {formatReaderNumber(item.number, language)}
                  </Text>
                  <View className="min-w-0 flex-1">
                    <Text variant="label" family="arabic" numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {item.nameEnglish}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-2">
                    <RevelationMark location={item.location} />
                    <Text variant="caption" tone="muted">
                      {t('reader.ayahCount', {
                        count: formatReaderNumber(item.ayahCount, language),
                      })}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </KeyboardAwareScrollView>
      </NativeSheetContent>
    </ThemedBottomSheet>
  );
}
