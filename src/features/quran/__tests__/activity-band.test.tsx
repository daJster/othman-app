import { act, fireEvent, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { State } from 'react-native-gesture-handler';
import {
  fireGestureHandler,
  getByGestureTestId,
} from 'react-native-gesture-handler/jest-utils';
import { render } from '@/test-utils/render';
import type { ContributionDay } from '@/components/catalogs/contribution-graph.native';
import ContributionGraph from '@/components/catalogs/contribution-graph.native';
import {
  ActivityBand,
  activityBandGeometry,
} from '@/features/quran/components/activity-band';
import {
  buildSpanCells,
  currentMonthKey,
  formatMonthRange,
  shiftMonthKey,
} from '@/features/quran/components/use-monthly-activity';

/**
 * The activity band is a glance at the window, not a report: these cases pin
 * the three-month window it asks the grid for, the paging the chevrons move
 * through, and the header that names the window.
 *
 * The platform grid (SVG on web, views on native) is mocked at its boundary for
 * the band cases; the band's job is the window, the geometry, the header and
 * the controls. One case renders the native port directly to pin a cell count,
 * which is the one number the band cannot show through the mock.
 */
type GridProps = {
  days: { day: string; count: number; level: 0 | 1 | 2 | 3 | 4 }[];
  columns: number;
  cellSize: number;
  weekStart?: number;
  testID?: string;
};

let mockGrid: GridProps | null = null;

jest.mock('@/features/quran/components/activity-grid', () => ({
  ActivityGrid: (props: GridProps) => {
    // Three windows are mounted for the swipe; only the active one is the
    // window the header and the assertions are about.
    if (props.testID === 'quran-activity-window') mockGrid = props;

    return null;
  },
}));

/**
 * No stored practice days: the demo grid is the fixture for these cases. The
 * array is a single stable reference, like TanStack's structurally-shared cache
 * data — a fresh `[]` per render would (correctly) rebuild every window.
 */
const mockPracticeData: never[] = [];

jest.mock('@/api', () => ({
  api: { practice: { history: { key: () => ['practice', 'history'] } } },
  useApiQuery: () => ({ data: mockPracticeData, isPending: false }),
}));

/**
 * Counted through a wrapper so the "preload" case can prove that a turn never
 * rebuilds a window. The rest of the module stays real.
 */
const mockSpanActivity = jest.fn();

jest.mock('@/features/quran/components/use-monthly-activity', () => {
  const actual = jest.requireActual(
    '@/features/quran/components/use-monthly-activity',
  );

  return {
    ...actual,
    spanActivity: (end: unknown, language: unknown) => {
      mockSpanActivity(end, language);

      return actual.spanActivity(end, language);
    },
  };
});

function grid(): GridProps {
  if (!mockGrid) throw new Error('ActivityGrid was not rendered');

  return mockGrid;
}

function title(): string {
  return screen.getByTestId('quran-activity-title').props.children;
}

function summary(): string {
  return screen.getByTestId('quran-activity-summary').props.children;
}

function expectedSummary(days: GridProps['days']): string {
  const span = days.filter((day) => {
    const key = (day as { outside?: boolean }).outside;

    return !key;
  });
  const read = span.filter((day) => day.count > 0).length;

  return `${read} of ${span.length} days read`;
}

function isPrevDisabled(): boolean {
  return screen.getByTestId('quran-activity-prev').props.accessibilityState
    .disabled;
}

function isNextDisabled(): boolean {
  return screen.getByTestId('quran-activity-next').props.accessibilityState
    .disabled;
}

async function swipeActivity(translationX: number) {
  await act(async () => {
    fireGestureHandler(getByGestureTestId('quran-activity-swipe'), [
      { state: State.BEGAN, translationX: 0 },
      { state: State.ACTIVE, translationX: 0 },
      { state: State.ACTIVE, translationX },
      { state: State.END, translationX, velocityX: 0 },
    ]);
    // The pager commits after its settle animation.
    jest.advanceTimersByTime(400);
  });
}

beforeEach(() => {
  mockGrid = null;
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('ActivityBand', () => {
  it('defaults to the rolling three-month span', async () => {
    await render(<ActivityBand />);

    const base = currentMonthKey();
    const start = shiftMonthKey(base, -2);
    const expected = buildSpanCells(start, 3, 1);

    expect(screen.getByText('Recent activity')).toBeTruthy();
    expect(title()).toBe(formatMonthRange(start, base, 'en'));
    expect(grid().days.map((day) => day.day)).toEqual(
      expected.map((day) => day.day),
    );
    expect(grid().days).toHaveLength(expected.length);
    expect(grid().columns).toBe(expected.length / 7);
    expect(summary()).toBe(expectedSummary(grid().days));
    expect(isNextDisabled()).toBe(true);
  });

  it('offers no span switch and no redundant window length', async () => {
    await render(<ActivityBand />);

    expect(screen.queryByText('3 months')).toBeNull();
    expect(screen.queryByText('Annual')).toBeNull();
    expect(screen.queryByTestId('quran-activity-span-monthly')).toBeNull();
    expect(screen.queryByTestId('quran-activity-span-annual')).toBeNull();
  });

  it('pages three months at a time across a twelve-month history', async () => {
    await render(<ActivityBand />);

    const base = currentMonthKey();

    await fireEvent.press(screen.getByTestId('quran-activity-prev'));

    const end = shiftMonthKey(base, -3);
    expect(title()).toBe(formatMonthRange(shiftMonthKey(end, -2), end, 'en'));
    expect(grid().days.map((day) => day.day)).toEqual(
      buildSpanCells(shiftMonthKey(end, -2), 3, 1).map((day) => day.day),
    );
    expect(isNextDisabled()).toBe(false);

    await fireEvent.press(screen.getByTestId('quran-activity-prev'));
    expect(isPrevDisabled()).toBe(false);

    await fireEvent.press(screen.getByTestId('quran-activity-prev'));
    expect(title()).toBe(
      formatMonthRange(shiftMonthKey(base, -11), shiftMonthKey(base, -9), 'en'),
    );
    expect(isPrevDisabled()).toBe(true);
  });

  it('pages older on a rightward swipe and newer on a leftward swipe', async () => {
    await render(<ActivityBand />);

    const base = currentMonthKey();

    await swipeActivity(120);
    const older = shiftMonthKey(base, -3);
    expect(title()).toBe(
      formatMonthRange(shiftMonthKey(older, -2), older, 'en'),
    );
    expect(isNextDisabled()).toBe(false);

    await swipeActivity(-120);
    expect(title()).toBe(formatMonthRange(shiftMonthKey(base, -2), base, 'en'));
    expect(isNextDisabled()).toBe(true);
  });

  it('does nothing when swiped past either end of the history', async () => {
    await render(<ActivityBand />);

    const base = currentMonthKey();

    await swipeActivity(-120);
    expect(title()).toBe(formatMonthRange(shiftMonthKey(base, -2), base, 'en'));

    await fireEvent.press(screen.getByTestId('quran-activity-prev'));
    await fireEvent.press(screen.getByTestId('quran-activity-prev'));
    await fireEvent.press(screen.getByTestId('quran-activity-prev'));

    const oldest = formatMonthRange(
      shiftMonthKey(base, -11),
      shiftMonthKey(base, -9),
      'en',
    );
    expect(title()).toBe(oldest);

    await swipeActivity(120);
    expect(title()).toBe(oldest);
    expect(isPrevDisabled()).toBe(true);
  });

  it('centers the three-month map', async () => {
    const { width: windowWidth } = Dimensions.get('window');

    await render(<ActivityBand />);

    const monthly = activityBandGeometry(windowWidth, grid().columns);
    expect(monthly.width).toBeLessThanOrEqual(monthly.available);
    expect(screen.getByTestId('quran-activity-map').props.style).toMatchObject({
      alignItems: 'center',
    });
  });

  it('replaces the five-step ramp with the two-state legend', async () => {
    await render(<ActivityBand />);

    expect(screen.getByText('Read')).toBeTruthy();
    expect(screen.getByText('No reading')).toBeTruthy();
    expect(screen.queryByText('Less')).toBeNull();
    expect(screen.queryByText('More')).toBeNull();
  });

  /*
   * The board's version of the reader's page preload: all four windows are
   * built before the first gesture, and a turn only moves the strip. If this
   * regresses, the build lands inside the interaction again — the delay the
   * neighbours were added to remove.
   */
  it('builds every window once, so a turn never rebuilds one', async () => {
    mockSpanActivity.mockClear();

    await render(<ActivityBand />);

    const pageCount = 4; // twelve months of history, three per page
    expect(mockSpanActivity).toHaveBeenCalledTimes(pageCount);

    await swipeActivity(120);
    await swipeActivity(120);

    expect(mockSpanActivity).toHaveBeenCalledTimes(pageCount);
  });

  it('keeps the section rhythm instead of filling a parent', async () => {
    await render(<ActivityBand />);

    const className = screen.getByTestId('quran-activity-band').props
      .className as string;
    expect(className).toContain('py-7');
    expect(className).not.toContain('flex-1');
  });

  it('caps the cell and scrolls wider grids', () => {
    const phone = activityBandGeometry(390, 14);
    expect(phone.cell).toBe(20);
    expect(phone.width).toBe(14 * 20 + 13 * 6);
    expect(phone.width).toBe(phone.available);

    const desktop = activityBandGeometry(768, 5);
    expect(desktop.cell).toBe(28);
    expect(desktop.width).toBeLessThanOrEqual(desktop.available);

    const year = activityBandGeometry(390, 53);
    expect(year.cell).toBe(10);
    expect(year.width).toBe(53 * 10 + 52 * 6);
    expect(year.width).toBeGreaterThan(year.available);
  });
});

describe('ContributionGraph (native)', () => {
  it('renders one cell per day of a three-month span', async () => {
    const base = currentMonthKey();
    const days: ContributionDay[] = buildSpanCells(
      shiftMonthKey(base, -2),
      3,
      1,
    ).map(({ day, count, level, outside }) => ({
      day,
      count,
      level,
      outside,
    }));

    await render(
      <ContributionGraph
        weeks={days}
        columns={days.length / 7}
        cellSize={20}
        weekStart={1}
      />,
    );

    expect(
      screen.getAllByTestId('contribution-cell', {
        includeHiddenElements: true,
      }),
    ).toHaveLength(days.length);
  });
});
