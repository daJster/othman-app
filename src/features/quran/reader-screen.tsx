import { useRouter, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Share, View } from 'react-native';
import {
  ALL_READERS,
  DEFAULT_SHAYKH_IDENTIFIER,
  getShaykh,
  isAyahNumberValid,
  shaykhAudioUrl,
} from '@/core/config';
import {
  absoluteAyahNumber,
  stepAyah,
  type AyahDirection,
  type AyahRef,
} from '@/core/domain/quran/audio';
import { resolveEditionKey } from '@/core/domain/quran/editions';
import type { EditionBboxes, QuranEdition, SurahMetadata } from '@/core/types';
import { useDirection } from '@/i18n';
import { useOptionalThemeMode } from '@/providers/theme-provider';
import { EmptyState, ErrorState } from '@/ui/states';
import { ScreenView } from '@/ui/screen';
import { resolveSelectedAyah } from './ayah-content';
import {
  AyahActionsBubble,
  type AyahAction,
} from './components/ayah-actions-bubble';
import {
  AyahPanelSheet,
  type ReaderPanel,
} from './components/ayah-panel-sheet';
import { AudioSheet } from './components/audio-sheet';
import { EditionPickerSheet } from './components/edition-picker-sheet';
import { PageTurn } from './components/page-turn';
import { ReaderFooter } from './components/reader-footer';
import { ReaderHeader } from './components/reader-header';
import { ReaderLinkError } from './components/reader-link-error';
import { ReaderLoading } from './components/reader-loading';
import {
  ReaderMenuSheet,
  type ReaderMenuAction,
} from './components/reader-menu-sheet';
import { SurahPickerSheet } from './components/surah-picker-sheet';
import { buildQuranShareUrl, resolveQuranLink } from './links';
import {
  useReaderActions,
  useReaderAyahKey,
  useReaderBboxes,
  useReaderEdition,
  useReaderEditionKey,
  useReaderPage,
  useReaderPreferredEditionKey,
  useReaderRestored,
  useReaderStatus,
  useReaderSurah,
  useRestoreReader,
} from './store/use-reader';
import { useAyahAudio } from './use-ayah-audio';
import { useAudioPrefetch } from './use-audio-prefetch';
import { useEditionBboxes } from './use-edition-bboxes';
import { useBootGate } from './use-boot-gate';
import { usePagePrefetch } from './use-page-prefetch';
import { usePageTurn } from './use-page-turn';
import { useQuranCatalog } from './use-quran-catalog';

/**
 * The mushaf reader.
 *
 * Boot order is explicit, because each step depends on the previous one and
 * fetching in the wrong order costs a multi-megabyte download:
 *
 *  1. read the stored edition + page (`useRestoreReader`),
 *  2. load the catalog (editions + surah metadata),
 *  3. resolve the *preferred* edition against it,
 *  4. load that edition's bbox tables,
 *  5. attach both to the reader store, which restores the page and its label.
 *
 * Until step 1 finishes the screen must not resolve an edition: the stored
 * preference is not known yet, so it would fetch the default edition's tables
 * and then fetch the stored one. That is the whole reason `restored` exists on
 * the store.
 *
 * `initialPage` is a deep link. It wins over the stored page, but only once and
 * only after the edition is attached — `goToPage` clamps it into the edition, so
 * `/reader/9999` lands on the last page instead of a blank scan.
 *
 * Chrome (P5.4) is a column, not an overlay: header, page, and — on the web
 * only — a footer. The header stays mounted and visible at all times, including
 * through loading and failure, so the exit action is always reachable. On a
 * phone the page turn is the gesture itself, so the prev/next controls and the
 * page counter would only shrink the scan; web keeps the footer because a mouse
 * has no thumb swipe. The browser's arrows are the pagination control.
 *
 * Edition selection is *requested* here and applied in `ReaderBody` only once
 * that edition's bbox tables exist. A request that is superseded before its
 * query resolves never reaches the store, which is what makes rapid switching
 * safe: the stale response belongs to a component that no longer exists.
 */
export type ReaderScreenProps = {
  initialPage?: number | null;
  initialSurah?: number | null;
  initialAyah?: number | null;
  /**
   * Render the reader as a tab's own screen rather than the modal route.
   *
   * The modal is presented over something, so it owns an exit control that pops
   * the stack. A tab has no stack to pop: the tab bar is the way out, and a
   * close button there would either do nothing or fabricate a destination. The
   * embedded reader therefore renders the header without it.
   */
  embedded?: boolean;
};

/**
 * Which sheet is open. One at a time, so two sheets cannot argue.
 *
 * Audio is a sheet, but its player is not: playback is owned by this screen so
 * closing the panel (or switching sheets) never stops the recitation.
 */
type Sheet = 'surah' | 'edition' | 'menu' | 'audio' | null;

export function ReaderScreen({
  initialPage = null,
  initialSurah = null,
  initialAyah = null,
  embedded = false,
}: ReaderScreenProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const { language } = useDirection();

  useRestoreReader();

  const restored = useReaderRestored();
  const preferredEditionKey = useReaderPreferredEditionKey();
  const catalog = useQuranCatalog();

  // The store's attached edition wins over the stored preference after a
  // switch; the local request wins over both while its data is loading.
  const storeEditionKey = useReaderEditionKey();
  const attachedEdition = useReaderEdition();
  const attachedBboxes = useReaderBboxes();
  const status = useReaderStatus();
  const page = useReaderPage();
  const surahNumber = useReaderSurah();
  const ayahKey = useReaderAyahKey();

  const { clearSelection, goToAyah, goToPage, goToSurah } = useReaderActions();
  const { turnForward, turnBackward } = usePageTurn();

  const [requestedEditionKey, setRequestedEditionKey] = useState<string | null>(
    null,
  );
  // The selected ayah's canonical identity comes from the bbox row the tap
  // landed on, not from the local ayah key: on a page that crosses a surah
  // boundary the key repeats and would fetch the wrong surah's ayah.
  const selectedAyah = resolveSelectedAyah(attachedBboxes, page, ayahKey);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [panel, setPanel] = useState<ReaderPanel | null>(null);
  // Reciter, auto-read and wrap are session state: they reset when the reader
  // is left, unlike the edition (a reading preference worth persisting).
  const [reciterId, setReciterId] = useState<string>(DEFAULT_SHAYKH_IDENTIFIER);
  const [autoRead, setAutoRead] = useState(false);
  const [wrap, setWrap] = useState(false);

  /*
   * The boot surface is timed from the reader's first appearance, not from its
   * mount: the tab navigator mounts tab screens in the background, so a
   * mount-based hold would burn its second before the reader was ever visible.
   */
  const [bootArmed, setBootArmed] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setBootArmed(true);
    }, []),
  );

  const exit = useCallback(() => {
    if (router.canGoBack()) {
      router.back();

      return;
    }

    router.replace('/quran');
  }, [router]);

  // A deep link is applied once, after the edition and its geometry are
  // attached. The flag lives here, not in `ReaderBody`, because `ReaderBody`
  // remounts when the edition changes: a per-body ref would re-apply the link
  // on a switch and undo the reader's new position.
  const linkApplied = useRef(false);
  const linkStartPage = useRef<number | null>(null);
  const hasInitialLink = initialSurah !== null || initialPage !== null;

  const linkTarget =
    hasInitialLink && status === 'ready' && attachedEdition && attachedBboxes
      ? resolveQuranLink(
          { page: initialPage, surah: initialSurah, ayah: initialAyah },
          attachedEdition,
          attachedBboxes,
        )
      : null;

  useEffect(() => {
    if (linkApplied.current || linkTarget === null) return;

    linkApplied.current = true;
    // The route-sync effect below runs in the same commit, still seeing the
    // pre-link page. Remember where we started so it can wait for the store
    // update to render instead of writing the old page into the URL.
    linkStartPage.current = page;

    if (linkTarget.kind === 'ayah') {
      goToAyah(linkTarget.surah, linkTarget.ayah);

      return;
    }

    if (linkTarget.kind === 'page') goToPage(linkTarget.page);
  }, [goToAyah, goToPage, linkTarget, page]);

  // Keep the route segment equal to the page the reader is actually on.
  //
  // Without this, a page turn only changed the store: the URL stayed at
  // `/reader/1`, so refreshing (or sharing the address bar) sent the reader
  // back to the page they started from. The ayah/surah params are dropped once
  // consumed, otherwise a later turn would re-apply the original deep link.
  //
  // Web only. A phone has no address bar to keep in step, and `setParams` is a
  // navigation state update: it re-rendered the whole reader a second time on
  // every turn, right after the pager had already committed the page — work
  // that landed squarely on the frames the user was watching.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (initialPage === null) return;

    // A deep link is resolved after the catalog/bboxes attach. Until it has
    // been applied, syncing would rewrite the URL with the pre-link page and
    // discard the surah/ayah parameters the link needs.
    if (hasInitialLink && !linkApplied.current) return;

    if (linkStartPage.current !== null) {
      if (page === linkStartPage.current) return;

      linkStartPage.current = null;
    }

    if (initialPage === page && initialSurah === null && initialAyah === null) {
      return;
    }

    // A web runtime without a location is the export's render pass or a test
    // renderer: keep the router's params as the record of the current page.
    if (typeof window === 'undefined' || !window.location) {
      router.setParams({
        page: String(page),
        surah: undefined,
        ayah: undefined,
      });

      return;
    }

    const url = new URL(window.location.href);
    url.pathname = `/reader/${page}`;
    // Consumed link params must not survive a turn, or a reload would
    // re-apply the original ayah over the newer page.
    url.searchParams.delete('surah');
    url.searchParams.delete('ayah');
    window.history.replaceState(window.history.state, '', url);
  }, [hasInitialLink, initialAyah, initialPage, initialSurah, page, router]);

  /*
   * One tap on the page margin, one outcome. An open sheet or panel owns the
   * outside tap and only dismisses itself; while the page is bare, clearing a
   * selected ayah is the only thing the margin does. With nothing selected the
   * tap is a no-op so the chrome never disappears under the reader.
   */
  const handleBackdrop = useCallback(() => {
    if (sheet !== null || panel !== null) return;
    if (selectedAyah === null) return;

    clearSelection();
  }, [clearSelection, panel, selectedAyah, sheet]);

  let body: ReactNode;
  let edition: QuranEdition | null = null;
  let editions: Readonly<Record<string, QuranEdition>> = {};
  let surahs: Readonly<Record<string, SurahMetadata>> = {};

  if (!restored || catalog.state.status === 'pending') {
    // Covered by the boot overlay in practice; if it ever shows on its own,
    // the wait has no bound and gets no number.
    body = <ReaderLoading indeterminate />;
  } else if (catalog.state.status === 'error') {
    body = (
      <ErrorState
        title={t('state.errorTitle')}
        description={t('state.errorDescription')}
        onRetry={catalog.state.retry}
      />
    );
  } else {
    editions = catalog.state.data.editions;
    surahs = catalog.state.data.surahs;

    const editionKey = resolveEditionKey(
      editions,
      requestedEditionKey ?? storeEditionKey ?? preferredEditionKey,
    );

    edition = editionKey ? editions[editionKey] : null;

    body = edition ? (
      <ReaderBody
        // Remounting per edition gives the new bbox query its own lifecycle, so
        // a superseded request cannot attach through the old component.
        key={edition.key}
        editions={editions}
        edition={edition}
        onBackdropPress={handleBackdrop}
      />
    ) : (
      <EmptyState
        title={t('nav.quran')}
        description={t('state.emptyDescription')}
      />
    );
  }

  if (linkTarget?.kind === 'invalid') {
    body = <ReaderLinkError />;
  }

  const surah = surahs[String(surahNumber)] ?? null;
  const surahName = surah
    ? language === 'ar'
      ? surah.name
      : surah.nameEnglish
    : null;

  const chromeEdition = attachedEdition ?? edition;

  /*
   * The boot surface.
   *
   * The reader is fast — a warm catalog, warm bbox tables and a cached scan
   * resolve in a handful of frames — so the branded loader used to flash for
   * one paint or never be seen at all. `useBootGate` holds it for a deliberate
   * second after the screen is first focused, *over* the body: the reader still
   * fetches and paints behind it, so nothing is delayed, only covered, and a
   * slower boot simply keeps the same surface up until its data is there.
   *
   * Its own `testID` keeps it distinguishable from the body's loader
   * (`ReaderBody` still owns the "switching edition" case).
   */
  const pageReady =
    restored &&
    catalog.state.status === 'ready' &&
    status === 'ready' &&
    attachedBboxes !== null;
  // A failure, a bad link and an empty catalog are answers, not a wait: the
  // hold must never cover the state that tells the reader what happened.
  const answered =
    catalog.state.status === 'error' ||
    linkTarget?.kind === 'invalid' ||
    (catalog.state.status === 'ready' && edition === null);
  const bootGate = useBootGate(bootArmed);
  const booting = !answered && (bootGate || !pageReady);

  /*
   * What the reader is painted with.
   *
   * The chrome is the app's, not the scan's: the top bar must be dark glass in
   * dark mode and white glass in light, so it resolves from the theme tokens
   * like every other surface. The *paper* belongs to the page and is applied
   * by `PageTurn` behind the scan, so the bands around a letterboxed page read
   * as paper while the loading and error states stay on the theme's ground.
   */
  const appTheme = useOptionalThemeMode();
  const isDark = appTheme?.isDark ?? false;

  // One lookup, shared by every step below: the same surah metadata that
  // auto-advance uses decides what "next" and "previous" mean.
  const ayahCountOf = (surahNumberToCount: number) =>
    surahs[String(surahNumberToCount)]?.ayahCount ?? null;

  const reciter = getShaykh(reciterId);
  const audioSource =
    selectedAyah === null
      ? null
      : shaykhAudioUrl(reciter, selectedAyah.absoluteNumber);

  const step = (direction: AyahDirection): AyahRef | null =>
    selectedAyah === null
      ? null
      : stepAyah(
          { surah: selectedAyah.surah, ayah: selectedAyah.ayah },
          direction,
          ayahCountOf,
          wrap,
        );

  const previousStep = step('backward');
  const nextStep = step('forward');
  const nextAbsolute =
    nextStep === null ? null : absoluteAyahNumber(nextStep, ayahCountOf);

  // Exactly one item is prefetched, and it is the same item auto-advance will
  // select — not `shaykhPrefetchUrls`, which returns a neighbourhood.
  useAudioPrefetch(
    nextAbsolute !== null && isAyahNumberValid(nextAbsolute)
      ? shaykhAudioUrl(reciter, nextAbsolute)
      : null,
  );

  const nextSurah = nextStep?.surah ?? null;
  const nextAyah = nextStep?.ayah ?? null;

  const handleFinished = useCallback(() => {
    if (nextSurah === null || nextAyah === null) return;

    goToAyah(nextSurah, nextAyah);
  }, [goToAyah, nextAyah, nextSurah]);

  const audio = useAyahAudio({
    source: audioSource,
    autoRead,
    onFinished: handleFinished,
  });

  const stepTo = (target: AyahRef | null) => {
    if (target === null) return;

    goToAyah(target.surah, target.ayah);
  };

  const openMenuAction = (action: ReaderMenuAction) => {
    if (action === 'share') {
      const position = selectedAyah
        ? { page, surah: selectedAyah.surah, ayah: selectedAyah.ayah }
        : { page, surah: null, ayah: null };

      // A cancelled share and an unsupported browser both reject; neither is
      // an error the reader needs to see, so the promise is intentionally
      // swallowed rather than turning a dismissal into a modal.
      void Share.share({
        title: t('reader.menuShare'),
        message: buildQuranShareUrl(position),
      }).catch(() => undefined);

      return;
    }

    if (action === 'surah') {
      setSheet('surah');

      return;
    }

    if (action === 'edition') {
      setSheet('edition');

      return;
    }

    if (action === 'records') {
      setSheet(null);
      router.push('/quran/records');
    }
  };

  const openAyahAction = (action: AyahAction) => {
    if (action === 'listen') {
      setPanel(null);
      setSheet('audio');

      return;
    }

    if (action === 'notes') {
      if (selectedAyah === null) return;
      setSheet(null);
      setPanel(null);
      router.push({
        pathname: '/quran/notes',
        params: {
          page: String(page),
          surah: String(selectedAyah.surah),
          ayah: String(selectedAyah.ayah),
        },
      });

      return;
    }

    setSheet(null);
    setPanel(action);
  };

  const overlayOpen = sheet !== null || panel !== null;
  const activeAyahAction: AyahAction | null =
    sheet === 'audio' ? 'listen' : panel;

  return (
    <ScreenView>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <ReaderHeader
        surah={surah}
        ayahKey={ayahKey}
        page={page}
        showPage={Platform.OS === 'web'}
        onExit={embedded ? undefined : exit}
        onOpenSurah={() => setSheet('surah')}
        onOpenMenu={() => setSheet('menu')}
      />

      <View className="flex-1">
        {body}

        {booting ? (
          // The page is already painted underneath; the hold only covers it.
          <View className="absolute inset-0 bg-background" testID="reader-boot">
            <ReaderLoading testID="reader-boot-loading" />
          </View>
        ) : null}

        {selectedAyah ? (
          <AyahActionsBubble
            key={`ayah-actions:${selectedAyah.absoluteNumber}`}
            visible={!overlayOpen}
            activeAction={activeAyahAction}
            onSelect={openAyahAction}
          />
        ) : null}
      </View>

      {Platform.OS === 'web' && chromeEdition ? (
        <ReaderFooter
          page={page}
          firstPage={chromeEdition.firstPage}
          lastPage={chromeEdition.lastPage}
          onPrevious={turnBackward}
          onNext={turnForward}
        />
      ) : null}

      <SurahPickerSheet
        isPresented={sheet === 'surah'}
        surahs={surahs}
        currentSurah={surahNumber}
        onDismiss={() => setSheet(null)}
        onSelect={(surah) => {
          goToSurah(surah);
          setSheet(null);
        }}
      />

      <EditionPickerSheet
        isPresented={sheet === 'edition'}
        editions={editions}
        currentKey={edition?.key ?? storeEditionKey}
        onDismiss={() => setSheet(null)}
        onSelect={(editionKey) => {
          setRequestedEditionKey(editionKey);
          setSheet(null);
        }}
      />

      <ReaderMenuSheet
        isPresented={sheet === 'menu'}
        onDismiss={() => setSheet(null)}
        onSelect={openMenuAction}
      />

      <AudioSheet
        isPresented={sheet === 'audio'}
        selected={selectedAyah}
        surahName={surahName}
        reciters={ALL_READERS}
        reciterId={reciter.identifier}
        autoRead={autoRead}
        wrap={wrap}
        audio={audio}
        canStepPrevious={previousStep !== null}
        canStepNext={nextStep !== null}
        onDismiss={() => setSheet(null)}
        onReciterChange={setReciterId}
        onAutoReadChange={setAutoRead}
        onWrapChange={setWrap}
        onPrevious={() => stepTo(previousStep)}
        onNext={() => stepTo(nextStep)}
      />

      <AyahPanelSheet
        panel={panel}
        surah={selectedAyah?.surah ?? null}
        surahName={surahName}
        ayahKey={selectedAyah ? String(selectedAyah.ayah) : null}
        ayah={selectedAyah}
        onDismiss={() => setPanel(null)}
      />
    </ScreenView>
  );
}

type ReaderBodyProps = {
  editions: Readonly<Record<string, QuranEdition>>;
  edition: QuranEdition;
  onBackdropPress: () => void;
};

function ReaderBody({ editions, edition, onBackdropPress }: ReaderBodyProps) {
  const bboxesQuery = useEditionBboxes(edition);
  const { attachEdition, switchEdition, selectAyah } = useReaderActions();
  const { turnTo } = usePageTurn();

  const status = useReaderStatus();
  const page = useReaderPage();
  const ayahKey = useReaderAyahKey();
  const bboxes = useReaderBboxes();
  const currentEditionKey = useReaderEditionKey();

  const editionBboxes: EditionBboxes | null =
    bboxesQuery.state.status === 'ready' ? bboxesQuery.state.data : null;

  // Attaching writes to the store; depending on the query *result* (a new
  // object every render) instead of its data would re-run this on every write.
  //
  // Two cases, one effect: the same edition (boot or a refetch) attaches and
  // keeps the current page/selection, while a different edition is a switch and
  // clears the selection. `switchEdition` clamps the page into the new range.
  useEffect(() => {
    if (!editionBboxes) return;

    if (currentEditionKey === null || currentEditionKey === edition.key) {
      attachEdition(editions, editionBboxes);

      return;
    }

    switchEdition(editions, editionBboxes, edition.key);
  }, [
    attachEdition,
    currentEditionKey,
    edition.key,
    editionBboxes,
    editions,
    switchEdition,
  ]);

  usePagePrefetch(edition, page);

  if (bboxesQuery.state.status === 'error') {
    return <QueryError onRetry={bboxesQuery.state.retry} />;
  }

  if (!editionBboxes || status !== 'ready' || !bboxes) {
    // This frame can be a retry after the boot gate has closed: a bounded
    // 0–100 claim would be a guess.
    return <ReaderLoading indeterminate />;
  }

  const pageRows = bboxes.byPage[String(page)];

  return (
    <PageTurn
      edition={edition}
      page={page}
      ayat={pageRows}
      selectedAyahKey={ayahKey}
      onSelectAyah={selectAyah}
      onBackdropPress={onBackdropPress}
      onPageChange={turnTo}
    />
  );
}

/**
 * The bbox tables are the slow part (a few megabytes), so their loading and
 * error states are separate from the catalog's: the catalog may have resolved
 * long ago, and retrying it would not fix a failed bbox download.
 *
 * Every loading frame on this screen (boot, catalog and bboxes) uses the same
 * `ReaderLoading` component, so the `testID` the tests assert cannot drift
 * between branches.
 */

function QueryError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();

  return (
    <ErrorState
      title={t('state.errorTitle')}
      description={t('state.errorDescription')}
      onRetry={onRetry}
    />
  );
}
