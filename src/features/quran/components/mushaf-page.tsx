import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ScrollView,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Image as ExpoImage, type ImageLoadEventData } from 'expo-image';

import { useCSSVariable } from 'uniwind';
import { getEditionPageSize } from '@/core/config';
import { quranPageImageUrl } from '@/core/domain/quran/page';
import type { PageAyahBboxes, QuranEdition } from '@/core/types';
import { Button } from '@/ui/button';
import { Image } from '@/ui/image';
import { Loading } from '@/ui/states';
import { Text } from '@/ui/text';
import { isLandscape } from '@/platform/orientation';
import { pageFrame, type Size } from '../bbox-geometry';
import { cssNumber } from '../css-value';
import { AyahOverlay } from './ayah-overlay';

/**
 * How much of each side the reader trims once the scan is fitted.
 *
 * The published scans are edge-to-edge: the ink reaches the image border on all
 * four sides, so there is no blank paper to remove. What *is* wasted is the
 * letterbox a fixed 412×600 frame puts around a differently proportioned scan,
 * and that is what `pageFrame` now removes by fitting the frame to the scan's
 * measured ratio instead.
 *
 * This trim is therefore deliberately small: it takes the outermost hairline of
 * the printed border (≈1.2% per side, ~2.5% more page) and stops before the
 * page number, which sits about 1.3% above the bottom edge. Raise it only with a
 * page in hand — the number is the first thing to be clipped.
 */
export const READER_PAGE_TRIM = 0.012;

/**
 * Intrinsic scan sizes, by URL.
 *
 * A page is decoded once per reader session before it can be laid out, so the
 * size is kept where the next mount can find it: revisiting a page in the same
 * session then renders it at its final size on the very first frame. The map is
 * small (one entry per visited scan) and the URLs are edition-qualified, so two
 * editions can never collide.
 */
const scanSizeCache = new Map<string, Size>();

/**
 * One mushaf page: the scan, plus the ayah hit-testing on top.
 *
 * The overlay and the scan are the same rectangle or the boxes lie. That is the
 * whole geometry of this component: the scan's *measured* ratio decides the
 * frame, the frame is fitted into the space the reader gives it, and both the
 * image and `AyahOverlay` are children of that frame — so a bbox fraction is a
 * fraction of the pixels it was authored against. (Fitting a 776×1053 scan into
 * a fixed 412×600 box, as the frame used to, letterboxes it and shifts every
 * line near the top and bottom edges.)
 *
 * The first frame is seeded from the window because `onLayout` reports nothing
 * until after mount, and a blank page is more jarring than a page that resizes
 * once. The layout callback then refines it — in the reader the window and the
 * container differ by the safe-area insets.
 *
 * `cachePolicy="memory-disk"` is what makes a page turn instant after the first
 * visit; `use-page-prefetch` warms the neighbours.
 *
 * `backgroundColor` is the edition's own `themeColor`, the tint printed around
 * the scan. That is data, not a design token, so it travels through `style` like
 * the heatmap ramp.
 *
 * Image failure is a state of *this* page, not of the query that supplied the
 * boxes. A slow or broken CDN must not leave a blank "ready" page, and it must
 * not make the reader believe the catalog failed. Retry remounts only the image
 * (a new `key`), so the rest of the reader — position, selection, exit — stays
 * untouched.
 */
export type MushafPageProps = {
  edition: QuranEdition;
  page: number;
  /** The page's rows, or `undefined` when the payload has none. */
  ayat: Readonly<Record<string, PageAyahBboxes>> | undefined;
  selectedAyahKey: string | null;
  onSelectAyah: (ayahKey: string) => void;
  onBackdropPress: () => void;
  /**
   * A neighbour rendered beside the current page during a swipe. It is a
   * scan only: no hit-testing, no loading chrome, no retry — the reader is not
   * on that page yet and a full page shell there would flicker behind the
   * finger.
   */
  preview?: boolean;
};

/**
 * Memoised on purpose: a page turn re-renders the pager with a shifted window,
 * and the two lanes that did not change must not be rebuilt. The overlay on the
 * incoming page is the only new work, and it is the work the turn is for.
 */
export const MushafPage = memo(function MushafPage({
  edition,
  page,
  ayat,
  selectedAyahKey,
  onSelectAyah,
  onBackdropPress,
  preview = false,
}: MushafPageProps) {
  const { t } = useTranslation();
  const window = useWindowDimensions();
  const [container, setContainer] = useState<Size>({
    width: window.width,
    height: window.height,
  });

  const url = quranPageImageUrl(edition, page);
  const source = useMemo(() => ({ uri: url }), [url]);

  /*
   * Natural size of the scan.
   *
   * It is read from the module cache or fetched with `Image.loadAsync` *before*
   * the `<Image>` is mounted, never measured from a mounted view. A page whose
   * frame changes size after its first paint makes expo-image decode the scan
   * again — the second `onLoad` that used to make a page look like it loaded
   * twice. Rendering at the final size from the first frame removes the cause
   * instead of hiding it.
   *
   * `sizeFailed` is the fallback: if the probe fails, the page is rendered with
   * the configured frame and corrected by `onLoad` as before.
   */
  const [scan, setScan] = useState<Size | null>(
    () => scanSizeCache.get(url) ?? null,
  );
  const [sizeFailed, setSizeFailed] = useState(false);
  const [imageStatus, setImageStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [imageAttempt, setImageAttempt] = useState(0);

  useEffect(() => {
    if (scan || sizeFailed) return;

    let cancelled = false;

    void ExpoImage.loadAsync(source)
      .then((ref) => {
        const width = ref.width;
        const height = ref.height;

        if (!(width > 0) || !(height > 0)) {
          if (!cancelled) setSizeFailed(true);

          return;
        }

        const size = { width, height };

        scanSizeCache.set(url, size);
        if (!cancelled) setScan(size);
      })
      .catch(() => {
        // The probe is an optimisation, not a requirement: fall back to the
        // configured frame and let the mounted image report its real size.
        if (!cancelled) setSizeFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [scan, sizeFailed, source, url]);

  const [tokenWidth, tokenHeight, tokenMaxWidth] = useCSSVariable([
    '--reader-page-width',
    '--reader-page-height',
    '--reader-max-width',
  ]);

  // The configured size is the frame the bbox data was authored in and the
  // best guess until the first decode answers with the scan's real ratio.
  const pageSize = getEditionPageSize(edition.name) ?? {
    width: cssNumber(tokenWidth, 412),
    height: cssNumber(tokenHeight, 600),
  };
  const maxWidth = cssNumber(tokenMaxWidth, 720);

  /*
   * Landscape is the "big text" reading mode. The scan is taller than it is
   * wide, so fitting both dimensions in a landscape viewport would shrink it;
   * instead it is fitted to the width and allowed to run past the bottom, with
   * a vertical scroll over the page. Horizontal drags still belong to the
   * pager — a vertical one fails the pan and reaches the scroll.
   */
  const landscape = isLandscape(container);

  const view = pageFrame(
    scan ?? pageSize,
    {
      // In landscape the scan earns the whole width; the tablet cap exists so a
      // desktop reader does not get a metre-wide page.
      width: landscape ? container.width : Math.min(container.width, maxWidth),
      height: landscape ? Number.POSITIVE_INFINITY : container.height,
    },
    READER_PAGE_TRIM,
  );

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;

    setContainer((current) =>
      current.width === width && current.height === height
        ? current
        : { width, height },
    );
  }, []);

  const handleLoad = useCallback((event: ImageLoadEventData) => {
    setImageStatus('ready');

    const width = event?.source?.width ?? 0;
    const height = event?.source?.height ?? 0;

    if (!(width > 0) || !(height > 0)) return;

    // Only reached on the fallback path (the probe failed): the frame the
    // image was laid out in was a guess, so record the real ratio once.
    setScan((current) =>
      current?.width === width && current.height === height
        ? current
        : { width, height },
    );
  }, []);

  const handleError = useCallback(() => setImageStatus('error'), []);

  const retryImage = useCallback(() => {
    setImageStatus('loading');
    setImageAttempt((attempt) => attempt + 1);
  }, []);

  /*
   * The scan is mounted only once its natural size is known (or the probe
   * failed and the fallback measures it on load). Until then the page is the
   * paper-coloured frame the veil already sits on, so nothing pops in at a
   * wrong ratio and nothing is decoded twice to correct it.
   */
  const showScan = scan !== null || sizeFailed;

  const pageBox =
    view.box.width > 0 ? (
      <View
        className="relative overflow-hidden"
        style={{
          width: view.box.width,
          height: view.box.height,
          backgroundColor: edition.themeColor,
        }}
        testID={`mushaf-page:${page}`}
      >
        {/* The scan at its own ratio, cropped by the box above. The overlay
            lives inside it so a bbox percentage is a fraction of the scan. */}
        <View
          style={{
            position: 'absolute',
            left: -view.offset.width,
            top: -view.offset.height,
            width: view.frame.width,
            height: view.frame.height,
          }}
          testID={preview ? undefined : 'mushaf-scan'}
        >
          {showScan ? (
            <PageScan
              source={source}
              preview={preview}
              label={t('reader.pageImage', { page })}
              attempt={imageAttempt}
              onLoad={handleLoad}
              onError={handleError}
            />
          ) : null}

          {!preview && ayat ? (
            <AyahOverlay
              ayat={ayat}
              selectedAyahKey={selectedAyahKey}
              onSelectAyah={onSelectAyah}
              onBackdropPress={onBackdropPress}
            />
          ) : null}
        </View>

        {!preview && imageStatus === 'loading' ? (
          <View
            className="absolute inset-0 bg-background/70"
            testID="mushaf-image-loading"
            pointerEvents="none"
          >
            <Loading label={t('action.loading')} />
          </View>
        ) : null}

        {!preview && imageStatus === 'error' ? (
          <View
            className="absolute inset-0 items-center justify-center gap-3 bg-background p-4"
            testID="mushaf-image-error"
          >
            <Text variant="label" tone="destructive" className="text-center">
              {t('reader.imageFailed')}
            </Text>
            <Button
              variant="outline"
              size="sm"
              label={t('action.retry')}
              onPress={retryImage}
              testID="mushaf-image-retry"
            />
          </View>
        ) : null}
      </View>
    ) : null;

  return (
    <View
      className="flex-1 items-center"
      onLayout={handleLayout}
      testID="mushaf-frame"
    >
      {landscape ? (
        <ScrollView
          className="w-full flex-1"
          contentContainerStyle={{ alignItems: 'center', paddingVertical: 8 }}
          showsVerticalScrollIndicator={false}
          // Neighbours stay still: only the page being read scrolls.
          scrollEnabled={!preview}
          testID={preview ? undefined : 'mushaf-scroll'}
        >
          {pageBox}
        </ScrollView>
      ) : (
        <View className="flex-1 items-center justify-center">{pageBox}</View>
      )}
    </View>
  );
});

/**
 * The scan itself, behind a memo boundary.
 *
 * `MushafPage` re-renders when the decode reports the scan's ratio, and that
 * re-render used to reach the `<Image>` — expo-image treated the fresh
 * `resolveSources` result as work and loaded the page a second time, which is
 * the flash the reader saw as "the page loads twice". Everything this component
 * needs is passed as a stable value, so a state update higher up (a ratio, a
 * status, a meter) cannot touch the native image view at all.
 */
const PageScan = memo(function PageScan({
  source,
  preview,
  label,
  attempt,
  onLoad,
  onError,
}: {
  source: { uri: string };
  preview: boolean;
  label: string;
  attempt: number;
  onLoad: (event: ImageLoadEventData) => void;
  onError: () => void;
}) {
  return (
    <Image
      key={attempt}
      source={source}
      className="h-full w-full"
      contentFit="contain"
      cachePolicy="memory-disk"
      /*
       * Neighbours are fetched ahead of time, but the page under the reader's
       * eye always wins the connection: on a slow network the queued scans
       * would otherwise delay the one that is visible.
       */
      priority={preview ? 'low' : 'normal'}
      /*
       * No fade. The pager already animates the page into place, and a
       * transition would replay whenever the native view is rebuilt — the
       * second half of the double load.
       */
      transition={0}
      accessibilityLabel={label}
      testID={preview ? undefined : 'mushaf-image'}
      onLoad={onLoad}
      onError={onError}
    />
  );
});
