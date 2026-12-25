import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { absoluteAyahNumber } from '@/core/domain/quran/audio';
import { notesNamespace, type NoteAyah } from '@/core/domain/notes/notes';
import { useDirection } from '@/i18n';
import { useOptionalAuth } from '@/providers/auth-context';
import { PageHeader } from '@/ui/page-header';
import { ScreenView } from '@/ui/screen';
import { EmptyState, ErrorState, Loading } from '@/ui/states';
import { Text } from '@/ui/text';
import { formatReaderNumber } from '../format';
import { useQuranCatalog } from '../use-quran-catalog';
import { NotesPanel } from '../components/notes-panel';

/**
 * The selected ayah's notes as a page of its own.
 *
 * It used to be a full-height sheet inside the reader. A sheet is for a task
 * that interrupts reading; notes are a destination the reader stays in while
 * composing, scrolling and reacting, so they live on a pushed page with a
 * normal back control. The ayah identity is assembled from the same catalog
 * the reader uses, which also keeps `/quran/notes?surah=2&ayah=255` shareable.
 */
export type NotesScreenProps = {
  surah: number | null;
  ayah: number | null;
};

export function NotesScreen({ surah, ayah }: NotesScreenProps) {
  const { t } = useTranslation();
  const { language } = useDirection();
  const router = useRouter();
  const auth = useOptionalAuth();
  const catalog = useQuranCatalog();

  const back = () => {
    if (router.canGoBack()) {
      router.back();

      return;
    }

    router.replace('/quran');
  };

  let selected: NoteAyah | null = null;
  let surahName: string | null = null;

  if (catalog.state.status === 'ready' && surah !== null && ayah !== null) {
    const surahs = catalog.state.data.surahs;
    const absolute = absoluteAyahNumber(
      { surah, ayah },
      (number) => surahs[String(number)]?.ayahCount ?? null,
    );

    if (absolute !== null) {
      selected = { surah, ayah, absoluteNumber: absolute };
    }

    const meta = surahs[String(surah)];
    if (meta) surahName = language === 'ar' ? meta.name : meta.nameEnglish;
  }

  const identity = selected
    ? t('reader.selectedAyah', {
        ayah: formatReaderNumber(selected.ayah, language),
        surah: surahName ?? formatReaderNumber(selected.surah, language),
      })
    : null;

  return (
    <ScreenView testID="notes-page">
      <Head>
        <title>{`${t('reader.panelNotesTitle')} · ${t('app.name')}`}</title>
      </Head>

      <PageHeader
        title={t('reader.panelNotesTitle')}
        onBack={back}
        testID="notes-page-header"
        backTestID="notes-page-back"
        afterTitle={
          identity ? (
            <Text
              variant="caption"
              tone="muted"
              numberOfLines={1}
              className="min-w-0 shrink"
              testID="notes-page-identity"
            >
              {identity}
            </Text>
          ) : null
        }
      />

      {catalog.state.status === 'pending' ? (
        <Loading label={t('action.loading')} testID="notes-page-loading" />
      ) : null}

      {catalog.state.status === 'error' ? (
        <ErrorState
          title={t('state.errorTitle')}
          description={t('state.errorDescription')}
          onRetry={catalog.state.retry}
          testID="notes-page-error"
        />
      ) : null}

      {catalog.state.status === 'ready' && selected === null ? (
        <EmptyState
          title={t('reader.panelNotesTitle')}
          description={t('reader.panelNeedsSelection')}
          actionLabel={t('action.back')}
          onAction={back}
          testID="notes-page-empty"
        />
      ) : null}

      {selected ? (
        <NotesPanel
          key={`${notesNamespace(auth?.user?.uid)}:${selected.absoluteNumber}`}
          namespace={notesNamespace(auth?.user?.uid)}
          ayah={selected}
          groups={auth?.groups ?? []}
          author={
            auth?.user
              ? {
                  id: auth.user.uid,
                  name: auth.user.displayName ?? auth.user.email ?? '',
                }
              : null
          }
          surahName={surahName}
        />
      ) : null}
    </ScreenView>
  );
}
