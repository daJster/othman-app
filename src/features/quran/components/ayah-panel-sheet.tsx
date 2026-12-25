import { ThemedBottomSheet } from '@/ui/themed-bottom-sheet';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import type { NoteAyah } from '@/core/domain/notes/notes';
import { useDirection } from '@/i18n';
import { NativeSheetContent } from '@/ui/native-sheet-content';
import { SheetHeader } from '@/ui/sheet-header';
import { Text } from '@/ui/text';
import { formatReaderNumber } from '../format';
import { TafsirPanel } from './tafsir-panel';

/**
 * Tafsir panel.
 *
 * The selected ayah's actions live in `AyahActionsBubble`; notes are a pushed
 * page of their own, while tafsir stays a sheet because the reader reads it
 * beside the page. Each panel needs the same three ingredients, which this
 * sheet provides: a selected canonical identity, an honest loading/error/ready
 * boundary, and a dismissal that cannot contradict the page underneath.
 *
 * `ayahKey` is an ayah-in-surah string. The canonical identity (surah + ayah)
 * is assembled from the selected row, so a page that crosses a surah boundary
 * cannot label one surah's ayah 1 as another's.
 */
export type ReaderPanel = 'tafsir';

const PANEL_COPY = {
  tafsir: {
    titleKey: 'reader.panelTafsirTitle',
  },
} as const;

export type AyahPanelSheetProps = {
  panel: ReaderPanel | null;
  /** Surah of the selected ayah, or `null` when nothing is selected. */
  surah: number | null;
  surahName: string | null;
  /** Ayah-in-surah key of the selected ayah, or `null`. */
  ayahKey: string | null;
  /** Canonical selected ayah for content sources (P6.3). */
  ayah?: NoteAyah | null;
  onDismiss: () => void;
};

export function AyahPanelSheet({
  panel,
  surah,
  surahName,
  ayahKey,
  ayah = null,
  onDismiss,
}: AyahPanelSheetProps) {
  const { t } = useTranslation();
  const { language } = useDirection();
  const copy = panel ? PANEL_COPY[panel] : null;
  const selected = panel !== null && ayahKey !== null && surah !== null;

  return (
    <ThemedBottomSheet
      isPresented={panel !== null}
      onDismiss={onDismiss}
      testID="ayah-panel-sheet"
    >
      {copy ? (
        <NativeSheetContent>
          <View className="gap-3">
            <SheetHeader
              title={t(copy.titleKey)}
              onClose={onDismiss}
              closeTestID="ayah-panel-close"
            />

            {selected ? (
              <>
                <Text
                  variant="caption"
                  tone="muted"
                  testID="ayah-panel-identity"
                >
                  {t('reader.selectedAyah', {
                    ayah: formatReaderNumber(Number(ayahKey), language),
                    surah: surahName ?? formatReaderNumber(surah, language),
                  })}
                </Text>

                <TafsirPanel ayah={ayah} />
              </>
            ) : (
              <Text variant="body" tone="muted" testID="ayah-panel-empty">
                {t('reader.panelNeedsSelection')}
              </Text>
            )}
          </View>
        </NativeSheetContent>
      ) : null}
    </ThemedBottomSheet>
  );
}
