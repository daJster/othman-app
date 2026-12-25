import { useWindowDimensions, View } from 'react-native';
import { ScopedTheme } from 'uniwind';
import type { PageAyahBboxes, QuranEdition } from '@/core/types';
import { SwipePager } from '@/ui/swipe-pager';
import { paperTheme } from '../paper';
import { MushafPage } from './mushaf-page';

/**
 * The reader's page pager.
 *
 * A mushaf turns with the thumb: the next page lives to the left of the
 * current one, so the strip is reversed from a left-to-right carousel and a
 * rightward drag moves forward. `SwipePager` owns the finger-following strip,
 * the settle and the commit; this wrapper only names the reader's lanes and
 * decides which page gets its ayah hit-boxes.
 *
 * Both neighbours are mounted as scans only (`preview`), which is what makes
 * the turn possible on the first pixel of the drag: there is no network, no
 * layout and no React update between the finger and the page. The active page
 * keeps its overlay; a neighbour gets one the moment it commits and the store
 * re-renders, exactly when it becomes the page the reader is reading.
 *
 * **The paper belongs to the page.** The container is painted with the
 * edition's paper colour, so a letterboxed scan sits in paper rather than in
 * the theme's gutter — and the pager's *ink* is scoped to that paper, not to
 * the app theme: an ayah highlight is a mark on a printed page, so it stays
 * dark-on-paper in dark mode instead of drawing white over the text. The chrome
 * above and the loading states around it stay in the app's theme.
 */
export type PageTurnProps = {
  edition: QuranEdition;
  page: number;
  /** The current page's rows; neighbours render without them. */
  ayat: Readonly<Record<string, PageAyahBboxes>> | undefined;
  selectedAyahKey: string | null;
  onSelectAyah: (ayahKey: string) => void;
  onBackdropPress: () => void;
  /** Called once the strip has settled on a new page. */
  onPageChange: (page: number) => void;
};

export function PageTurn({
  edition,
  page,
  ayat,
  selectedAyahKey,
  onSelectAyah,
  onBackdropPress,
  onPageChange,
}: PageTurnProps) {
  const { width } = useWindowDimensions();
  const count = Math.max(1, edition.lastPage - edition.firstPage + 1);
  const index = Math.min(Math.max(page - edition.firstPage, 0), count - 1);

  return (
    <View
      className="flex-1"
      style={{ backgroundColor: edition.themeColor }}
      testID="mushaf-paper"
    >
      <ScopedTheme theme={paperTheme(edition.themeColor)}>
        <SwipePager
          index={index}
          count={count}
          width={width}
          fill
          reverse
          // Two pages each side: a reader who turns twice in one second still
          // finds the second page mounted and decoded, not a blank lane.
          windowRadius={2}
          testID="page-turn"
          onIndexChange={(next) => onPageChange(edition.firstPage + next)}
          renderItem={(lane, { active }) => (
            <MushafPage
              edition={edition}
              page={edition.firstPage + lane}
              ayat={active ? ayat : undefined}
              selectedAyahKey={active ? selectedAyahKey : null}
              onSelectAyah={onSelectAyah}
              onBackdropPress={onBackdropPress}
              preview={!active}
            />
          )}
        />
      </ScopedTheme>
    </View>
  );
}
