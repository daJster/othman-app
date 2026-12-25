import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWindowDimensions, View } from 'react-native';
import { api, useApiQuery } from '@/api';
import {
  isGoldenDay,
  type PracticeEntry,
} from '@/core/domain/practice/practice';
import { useDirection } from '@/i18n';
import { Icon } from '@/ui/icon';
import { Pressable } from '@/ui/pressable';
import { SwipePager } from '@/ui/swipe-pager';
import { Text } from '@/ui/text';
import { ActivityGrid } from './activity-grid';
import {
  currentMonthKey,
  formatMonthRange,
  MONTH_HISTORY,
  MONTHS_PER_PAGE,
  shiftMonthKey,
  spanActivity,
} from './use-monthly-activity';

/**
 * The reading board (Recent activity, on Home).
 *
 * A rolling three-month window, GitHub-style: full weeks of seven rows,
 * neighbouring-month cells faded out. The header is two rows: row 1 pairs the
 * window title (left, truncated) with the summary (right) in an `ltr` row, and
 * row 2 pairs the window length (left) with the chevron toggles (right) in an
 * `ltr` row so the order holds in both languages, and left still means older.
 *
 * **The board is a physical pager.** The current window and its two neighbours
 * are mounted, so the map follows the thumb from the first pixel — rightward
 * drags the older window in from the left, leftward the newer one from the
 * right, in both languages. That is the same `SwipePager` the mushaf uses; only
 * the lane order and the content differ. Without the neighbours there is
 * nothing to reveal, and the old "swipe, then an entrance" was the delay the
 * board kept showing.
 *
 * The header (title, summary, chevrons) stays put and updates when the strip
 * settles, because it is text, not a surface that can be dragged.
 *
 * Cells are small on purpose (28px max): a three-month quarter fits the phone
 * column, so the map itself is the swipe surface rather than a nested scroller.
 * The data is a seeded demo grid for now (see `use-monthly-activity`), overlaid
 * by any stored practice day: a completed day paints gold, a partly practised
 * one keeps a reading tint. The summary counts in-window days read.
 */
const GAP = 6;
const CELL_MIN = 10;
const CELL_MAX = 28;

/** `Page width="default"` is `max-w-3xl`. */
const PAGE_MAX_WIDTH = 768;
/** Tailwind's `sm`, where `Page` grows its gutter from `px-4` to `px-5`. */
const SM_BREAKPOINT = 640;
const BASE_GUTTER = 32;
const SM_GUTTER = 40;

/** Pages of three months the toggles can reach, newest first. */
const PAGE_COUNT = MONTH_HISTORY / MONTHS_PER_PAGE;

/*
 * There are only four pages in the whole history, so every window is built up
 * front and kept. That is the board's version of the reader's page preload: a
 * turn no longer constructs the window it reveals, it only moves the strip over
 * a grid that already exists. The build is keyed on the data and the language,
 * never on `index`, so a swipe cannot trigger it.
 */

export type ActivityBandGeometry = {
  /** Width the grid may occupy inside the page column. */
  available: number;
  /** Cell edge in px. */
  cell: number;
  /** Exact grid width from its columns and gaps. */
  width: number;
};

/**
 * Cell size for the span band.
 *
 * The page column is `min(window, max-w-3xl)` minus the gutter its breakpoint
 * uses. The cell fills the column up to 28px; wider grids (the quarter, the
 * year) overflow into the band's horizontal scroll instead of shrinking past
 * the 10px floor.
 */
export function activityBandGeometry(
  windowWidth: number,
  columns: number,
): ActivityBandGeometry {
  const safeColumns = Number.isFinite(columns)
    ? Math.max(1, Math.floor(columns))
    : 1;
  const column = Math.min(Math.max(windowWidth, 0), PAGE_MAX_WIDTH);
  const gutter = windowWidth >= SM_BREAKPOINT ? SM_GUTTER : BASE_GUTTER;
  const available = Math.max(0, column - gutter);
  const raw = (available - (safeColumns - 1) * GAP) / safeColumns;
  const cell = Math.min(
    CELL_MAX,
    Math.max(CELL_MIN, Math.floor(raw * 100) / 100),
  );
  const width = safeColumns * cell + (safeColumns - 1) * GAP;

  return { available, cell, width };
}

type ActivityWindow = {
  days: ReturnType<typeof spanActivity>['days'];
  columns: number;
  weekStart: ReturnType<typeof spanActivity>['weekStart'];
  title: string;
};

export function ActivityBand() {
  const { t } = useTranslation();
  const { language } = useDirection();
  const { width } = useWindowDimensions();

  const [page, setPage] = useState(0); // 0 is newest; negative is older.
  const base = useMemo(() => currentMonthKey(), []);
  const practice = useApiQuery(api.practice.history);

  // Pager index: 0 is the newest window and grows towards older history.
  const index = -page;

  const byDay = useMemo(() => {
    const entries = practice.data ?? [];

    return new Map<string, PracticeEntry>(
      entries.map((entry) => [entry.day, entry]),
    );
  }, [practice.data]);

  /*
   * Every window, oldest to newest, built from the same seeded span. A
   * neighbour is the page the finger is about to reveal, so it has to exist
   * before the gesture starts; building it at commit time would put a
   * network-free but still visible React delay inside the drag. Building *all*
   * four pages means the commit reveals a grid that was rendered long ago — the
   * same guarantee the mushaf gets from its mounted neighbours.
   */
  const windows = useMemo(() => {
    const built = new Map<number, ActivityWindow>();

    for (let lane = 0; lane < PAGE_COUNT; lane += 1) {
      const end = shiftMonthKey(base, -lane * MONTHS_PER_PAGE);
      const span = spanActivity(end, language);

      built.set(lane, {
        days: span.days.map((day) => {
          const entry = byDay.get(day.day);

          if (!entry) return day;

          const golden = isGoldenDay(entry);

          return {
            ...day,
            count: entry.pages,
            level: (golden ? 4 : entry.pages > 0 ? 1 : 0) as 0 | 1 | 2 | 3 | 4,
            golden,
          };
        }),
        columns: span.columns,
        weekStart: span.weekStart,
        title: formatMonthRange(
          shiftMonthKey(end, -(MONTHS_PER_PAGE - 1)),
          end,
          language,
        ),
      });
    }

    return built;
  }, [base, byDay, language]);

  const current = windows.get(index);
  const days = current?.days ?? [];
  const columns = current?.columns ?? 1;
  const title = current?.title ?? '';

  const geometry = activityBandGeometry(width, columns);

  /*
   * A month with fourteen week columns gets smaller cells than a thirteen-column
   * one (the grid is fitted to the same width), so the maps differ in height by
   * a cell. The strip is given the tallest lane's height instead of its own, so
   * a turn cannot resize the section under the legend.
   */
  const laneHeight = useMemo(() => {
    let cell = CELL_MIN;

    for (const window of windows.values()) {
      cell = Math.max(cell, activityBandGeometry(width, window.columns).cell);
    }

    return Math.round(cell * 7 + (7 - 1) * GAP);
  }, [width, windows]);

  const canOlder = index < PAGE_COUNT - 1;
  const canNewer = index > 0;
  const windowDays = days.filter((day) => !day.outside);
  const readDays = windowDays.filter((day) => day.count > 0).length;

  const turn = (delta: 1 | -1) =>
    setPage((previous) =>
      Math.min(0, Math.max(-(PAGE_COUNT - 1), previous + delta)),
    );

  return (
    <View testID="quran-activity-band" className="w-full py-7 md:py-8">
      <View>
        <Text variant="overline" tone="muted">
          {t('quran.activity.title')}
        </Text>

        <View
          className="mt-3 flex-row flex-wrap items-center gap-2"
          style={{ direction: 'ltr' }}
        >
          <Text
            testID="quran-activity-title"
            variant="label"
            numberOfLines={1}
            className="min-w-0 flex-1"
          >
            {title}
          </Text>
          <Text
            testID="quran-activity-summary"
            variant="caption"
            tone="muted"
            className="shrink-0"
          >
            {t('quran.activity.summary', {
              read: readDays,
              total: windowDays.length,
            })}
          </Text>
        </View>

        <View
          className="mt-1 flex-row items-center justify-end"
          style={{ direction: 'ltr' }}
        >
          <View className="flex-row items-center gap-1.5">
            <Pressable
              testID="quran-activity-prev"
              accessibilityRole="button"
              accessibilityLabel={t('meeting.calendar.previous')}
              accessibilityState={{ disabled: !canOlder }}
              disabled={!canOlder}
              onPress={() => turn(-1)}
              className="h-11 w-11 items-center justify-center rounded-md active:opacity-70 disabled:opacity-40"
            >
              <Icon
                name="chevron-left"
                size={18}
                tone={canOlder ? 'foreground' : 'muted'}
              />
            </Pressable>
            <Pressable
              testID="quran-activity-next"
              accessibilityRole="button"
              accessibilityLabel={t('meeting.calendar.next')}
              accessibilityState={{ disabled: !canNewer }}
              disabled={!canNewer}
              onPress={() => turn(1)}
              className="h-11 w-11 items-center justify-center rounded-md active:opacity-70 disabled:opacity-40"
            >
              <Icon
                name="chevron-right"
                size={18}
                tone={canNewer ? 'foreground' : 'muted'}
              />
            </Pressable>
          </View>
        </View>
      </View>

      <View
        testID="quran-activity-map"
        className="mt-4 w-full"
        style={{ alignItems: 'center' }}
      >
        <SwipePager
          index={index}
          count={PAGE_COUNT}
          // The lane is the page column, not the active grid: a month with one
          // more week must not resize the strip under the finger.
          width={geometry.available}
          height={laneHeight}
          reverse
          enabled={canOlder || canNewer}
          threshold={0.16}
          testID="quran-activity-swipe"
          onIndexChange={(next) => setPage(Math.min(0, -next))}
          renderItem={(lane, { active }) => {
            const window = windows.get(lane);

            if (!window) return null;

            const laneGeometry = activityBandGeometry(width, window.columns);

            return (
              <View
                className="w-full items-center justify-center"
                style={{ height: laneHeight }}
              >
                <ActivityGrid
                  days={window.days}
                  columns={window.columns}
                  cellSize={laneGeometry.cell}
                  weekStart={window.weekStart}
                  testID={
                    active
                      ? 'quran-activity-window'
                      : `quran-activity-window-${lane}`
                  }
                />
              </View>
            );
          }}
        />
      </View>

      <View className="mt-3 flex-row flex-wrap items-center justify-center gap-x-4 gap-y-2">
        <LegendSwatch className="bg-primary" label={t('quran.activity.met')} />
        <LegendSwatch className="bg-muted" label={t('quran.activity.missed')} />
      </View>
    </View>
  );
}

function LegendSwatch({
  className,
  label,
}: {
  className: string;
  label: string;
}) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className={`h-2.5 w-2.5 rounded-[2px] ${className}`} />
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </View>
  );
}
