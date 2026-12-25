import Head from 'expo-router/head';
import { useRouter, usePathname } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Animated,
  Easing,
  FlatList,
  Platform,
  RefreshControl,
  View,
  type FlatListProps,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { WeekStrip } from 'panelui-native/components/week-strip';
import {
  formatDateKey,
  isDateKey,
  parseDateKey,
} from '@/core/domain/meetings/date-key';
import type { CalendarSystem } from '@/core/utils/calendar';
import type { Meeting } from '@/core/types';
import { MeetingCalendar } from '@/features/meetings/meeting-calendar';
import { MeetingCard } from '@/features/meetings/meeting-card';
import { MeetingFormDialog } from '@/features/meetings/meeting-form-dialog';
import { RequireAuth } from '@/features/auth/require-auth';
import { useSessionRole } from '@/features/auth/use-session-role';
import {
  useMeetingDays,
  useMeetingsByDate,
  useRefreshMeetings,
} from '@/features/meetings/use-meetings';
import {
  formatShortDate,
  formatLongDate,
} from '@/features/meetings/calendar-format';
import { numberLocale, useDirection } from '@/i18n';
import { useAuth } from '@/providers/auth-context';
import { Button, ButtonText } from '@/ui/button';
import { GlassPanel } from '@/ui/glass';
import { Icon } from '@/ui/icon';
import { useReducedMotion } from '@/ui/motion';
import { Page } from '@/ui/page';
import { ScreenView } from '@/ui/screen';
import { Section } from '@/ui/section';
import { Spinner } from '@/ui/spinner';
import { EmptyState, ErrorState } from '@/ui/states';
import { Text } from '@/ui/text';
import { FeatureGate } from '@/features/flags/gates';

/**
 * Meetings tab.
 *
 * The calendar and the list share one scroll container: the calendar is the
 * `ListHeaderComponent`, so a short day still scrolls as one surface and the
 * list keeps FlatList's virtualisation and pull-to-refresh.
 *
 * Four states, in the order the user can meet them:
 *  - pending — the shared spinner under the calendar (the calendar must not
 *    vanish when a day is loading);
 *  - error — `ErrorState` with the query's own retry;
 *  - empty — the selected day has no meetings;
 *  - ready — the cards.
 *
 * "Today" is captured once for the initial selection, then days come from the
 * calendar as local dates. The query key is the `YYYY-MM-DD` key, so changing
 * the selected day changes the key and fetches that day exactly once.
 */
export default function MeetingsScreen() {
  return (
    <RequireAuth>
      <MeetingsGate />
    </RequireAuth>
  );
}

/**
 * Real session, not the development identity.
 *
 * Gating is off while the app is being built, so the tab stays reachable
 * without a session. The list endpoint scopes a signed-in reader to their own
 * invitations but keeps a public read for an anonymous caller; showing that
 * public list inside "my meetings" is exactly the confusion this gate removes.
 * Signing in is the only way to see a meeting list here, and the sign-in screen
 * carries the one-tap demo accounts.
 */
function MeetingsGate() {
  const { t } = useTranslation();
  const router = useRouter();
  const pathname = usePathname();
  const { user, status } = useAuth();

  if (status === 'restoring') {
    return (
      <ScreenView>
        <Spinner size="lg" label={t('action.loading')} />
      </ScreenView>
    );
  }

  if (!user) {
    return (
      <ScreenView>
        <Head>
          <title>{`${t('nav.meetings')} · ${t('app.name')}`}</title>
        </Head>
        <EmptyState
          title={t('page.meetings.signedOut.title')}
          description={t('page.meetings.signedOut.description')}
          actionLabel={t('account.signedOut.action')}
          onAction={() =>
            router.push({
              pathname: '/auth/sign-in',
              params: { returnTo: pathname },
            })
          }
        />
      </ScreenView>
    );
  }

  return <MeetingsContent />;
}

/**
 * The week strip's first-frame height, before its own layout reports. Folding
 * the calendar starts from here, so the strip never opens at zero height.
 */
const WEEK_STRIP_ESTIMATE = 92;
/** How long the month folds into the week and back. */
const CALENDAR_FOLD_MS = 320;

function MeetingsContent() {
  const { t } = useTranslation();
  const { language } = useDirection();
  const { groups = [] } = useAuth();
  const session = useSessionRole();
  const groupName =
    groups.length > 0
      ? groups
          .map((group) =>
            language === 'ar' ? (group.nameAr ?? group.name) : group.name,
          )
          .join(' · ')
      : undefined;
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [createOpen, setCreateOpen] = useState(false);

  /*
   * Two calendars, one fold. The week is the default: this page exists to show
   * a day's sessions, and a month of mostly empty squares pushes them off
   * screen. The month is one press away for picking another date, and folds
   * back into the strip when the reader is done with it.
   *
   * The fold animates the panel's height between the two calendars' measured
   * heights while they cross-fade, so the list below travels with the panel
   * instead of jumping under a different-sized one.
   */
  const [monthOpen, setMonthOpen] = useState(false);
  const [monthMounted, setMonthMounted] = useState(false);
  const [weekMounted, setWeekMounted] = useState(true);
  const [weekHeight, setWeekHeight] = useState(WEEK_STRIP_ESTIMATE);
  const [monthHeight, setMonthHeight] = useState(0);
  const [calendarSystem, setCalendarSystem] =
    useState<CalendarSystem>('gregorian');
  const reducedMotion = useReducedMotion();
  // A state slot, not a ref: the value is read while rendering the interpolations.
  const [fold] = useState(() => new Animated.Value(0));

  const calendarHeight = fold.interpolate({
    inputRange: [0, 1],
    outputRange: [weekHeight, monthHeight > 0 ? monthHeight : weekHeight],
  });
  const weekStyle = {
    opacity: fold.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    transform: [
      {
        scale: fold.interpolate({
          inputRange: [0, 1],
          outputRange: [1, 0.98],
        }),
      },
    ],
  };
  const monthStyle = {
    opacity: fold.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }),
  };

  // The last fold this effect asked for. The week is already at rest on mount,
  // so animating towards zero would schedule work for a value that cannot move.
  const lastFold = useRef(0);

  useEffect(() => {
    // The first month has to exist and lay itself out before there is a
    // height to unfold to. The effect runs again as soon as it reports one.
    if (monthOpen && monthHeight === 0) return;

    const target = monthOpen ? 1 : 0;

    if (target === lastFold.current) return;

    lastFold.current = target;

    const animation = Animated.timing(fold, {
      toValue: target,
      // Reduced motion keeps the change but drops the travel: the panel jumps
      // scale instead of folding, and the inactive calendar still leaves the
      // tree when the (zero-length) animation completes.
      duration: reducedMotion ? 0 : CALENDAR_FOLD_MS,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    });

    animation.start(({ finished }) => {
      if (!finished) return;

      // Keep the inactive calendar out of the tree once the fold settles, so
      // its 42 day buttons never sit invisibly in the tab order.
      if (monthOpen) setWeekMounted(false);
      else setMonthMounted(false);
    });

    return () => animation.stop();
  }, [fold, monthHeight, monthOpen, reducedMotion]);

  const toggleCalendar = useCallback(() => {
    if (monthOpen) {
      setWeekMounted(true);
      setMonthOpen(false);
    } else {
      setMonthMounted(true);
      setMonthOpen(true);
    }

    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => {},
      );
    }
  }, [monthOpen]);

  /** The strip is a day choice; the list below already shows the result. */
  const selectDay = useCallback((day: Date) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }

    setSelectedDate(day);
  }, []);

  const dateKey = formatDateKey(selectedDate);
  const { state, isFetching } = useMeetingsByDate(dateKey);
  const markedDays = useMeetingDays();
  const refresh = useRefreshMeetings();

  const meetings = state.status === 'ready' ? state.data : [];

  /**
   * The next day that holds a session, when the selected one is empty.
   *
   * A blank day is a dead end unless the page offers a way out; the calendar
   * dots show *where*, this names *when* and takes the reader there in one
   * press. Derived from the same density map the grid marks, so it can never
   * point at a day the calendar does not show as occupied.
   */
  const nextSessionDay = useMemo(() => {
    if (state.status !== 'empty') return null;

    const nextKey = [...markedDays.keys()]
      .filter((key) => key > dateKey)
      .sort()
      .find(isDateKey);

    return nextKey ? parseDateKey(nextKey) : null;
  }, [dateKey, markedDays, state.status]);

  /*
   * The list is the page's scroller, and on web the document does not move, so
   * a keyboard user needs the list itself to be a focusable, named region —
   * the same fix the home surface uses.
   */
  const regionProps = (
    Platform.OS === 'web'
      ? {
          tabIndex: 0,
          role: 'region',
          'aria-label': t('page.meetings.header.title'),
        }
      : {}
  ) as FlatListProps<Meeting>;

  return (
    <>
      <Head>
        <title>{`${t('nav.meetings')} · ${t('app.name')}`}</title>
      </Head>

      {/*
       * The gutter belongs to `Page`, which already applies `PAGE_GUTTER`. The
       * list used to repeat it on its content container, so the page carried a
       * double gutter (32 px on a phone, 40 px from `sm` up) and its cards sat
       * narrower than every other screen. The list now only owns its vertical
       * rhythm, and the safe-area inset moves to the page so it applies to the
       * scroll viewport rather than to the content that scrolls under the bar.
       */}
      <Page width="default" className="flex-1 pt-safe">
        <View className="flex-1">
          <FlatList<Meeting>
            {...regionProps}
            data={meetings}
            keyExtractor={(meeting) => String(meeting.id)}
            renderItem={({ item }) => <MeetingCard meeting={item} />}
            className="flex-1 bg-background"
            contentContainerClassName="gap-3 py-4 pb-10"
            contentInsetAdjustmentBehavior="automatic"
            refreshControl={
              <RefreshControl
                refreshing={isFetching && state.status === 'ready'}
                onRefresh={() => void refresh()}
              />
            }
            ListHeaderComponent={
              <View className="gap-4">
                <View className="flex-row items-center justify-between gap-3">
                  <Section
                    title={t('page.meetings.header.title')}
                    description={groupName}
                    descriptionVariant="caption"
                    className="flex-1"
                  />

                  {/*
                   * The month is not the default, so this is the one control
                   * that changes how much calendar the page shows. It sits with
                   * the screen's actions, out of the title's way.
                   */}
                  <View className="shrink-0 flex-row items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      testID="meeting-calendar-toggle"
                      accessibilityState={{ expanded: monthOpen }}
                      onPress={toggleCalendar}
                    >
                      <Icon
                        name={monthOpen ? 'chevron-up' : 'calendar'}
                        size={16}
                      />
                      <ButtonText variant="ghost" size="sm">
                        {t(
                          monthOpen
                            ? 'meeting.calendar.showWeek'
                            : 'meeting.calendar.showMonth',
                        )}
                      </ButtonText>
                    </Button>

                    {session.isAdmin ? (
                      <FeatureGate feature="meetings.create">
                        <Button
                          size="sm"
                          testID="meeting-create"
                          onPress={() => setCreateOpen(true)}
                        >
                          <Icon
                            name="plus"
                            size={16}
                            tone="primary-foreground"
                          />
                          <ButtonText size="sm">
                            {t('meeting.create')}
                          </ButtonText>
                        </Button>
                      </FeatureGate>
                    ) : null}
                  </View>
                </View>

                {/*
                 * One calendar panel, two scales. At rest only the scale on
                 * screen is in the tree; the other is mounted just long enough
                 * to fold across (and, on the first open, to be measured).
                 */}
                <Animated.View
                  testID="meeting-calendar-fold"
                  style={{ height: calendarHeight }}
                  className="overflow-hidden"
                >
                  {weekMounted ? (
                    <Animated.View
                      style={weekStyle}
                      className="absolute inset-x-0 top-0"
                      pointerEvents={monthOpen ? 'none' : 'auto'}
                      accessibilityElementsHidden={monthOpen}
                      importantForAccessibility={
                        monthOpen ? 'no-hide-descendants' : 'auto'
                      }
                      onLayout={(event) =>
                        setWeekHeight(event.nativeEvent.layout.height)
                      }
                    >
                      <GlassPanel
                        weight="panel"
                        radius="card"
                        className="w-full max-w-lg self-center p-2"
                      >
                        <WeekStrip
                          value={selectedDate}
                          onValueChange={selectDay}
                          week={selectedDate}
                          // The month grid is Sunday-first in both languages,
                          // so the strip must be too; `auto` would ask the
                          // locale and could put a different day at the start
                          // of the same week.
                          weekStartsOn={0}
                          size="sm"
                          locale={numberLocale(language)}
                          marks={(day) =>
                            (markedDays.get(formatDateKey(day)) ?? 0) > 0
                              ? { dots: ['primary'] }
                              : undefined
                          }
                          testID="meeting-week-strip"
                        />
                      </GlassPanel>
                    </Animated.View>
                  ) : null}

                  {monthMounted ? (
                    <Animated.View
                      style={monthStyle}
                      className="absolute inset-x-0 top-0"
                      pointerEvents={monthOpen ? 'auto' : 'none'}
                      accessibilityElementsHidden={!monthOpen}
                      importantForAccessibility={
                        !monthOpen ? 'no-hide-descendants' : 'auto'
                      }
                      onLayout={(event) => {
                        const { height } = event.nativeEvent.layout;

                        if (height > 0) setMonthHeight(height);
                      }}
                    >
                      <MeetingCalendar
                        system={calendarSystem}
                        onSystemChange={setCalendarSystem}
                        selectedDate={selectedDate}
                        onSelect={setSelectedDate}
                        markedDays={markedDays}
                      />
                    </Animated.View>
                  ) : null}
                </Animated.View>

                {/* The empty state carries the date itself as its overline. */}
                {state.status !== 'empty' ? (
                  <View className="flex-row items-baseline justify-between gap-3">
                    <Text variant="subtitle" className="min-w-0 flex-1">
                      {formatLongDate(selectedDate, language)}
                    </Text>
                    {state.status === 'ready' ? (
                      <Text
                        variant="caption"
                        tone="muted"
                        className="shrink-0"
                        align="end"
                      >
                        {t('meeting.found', { count: meetings.length })}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            }
            ListEmptyComponent={
              state.status === 'pending' ? (
                <View
                  testID="meetings-loading"
                  className="items-center justify-center py-16"
                >
                  <Spinner size="lg" label={t('home.rail.loading')} />
                </View>
              ) : state.status === 'error' ? (
                <ErrorState
                  className="py-10"
                  title={t('state.errorTitle')}
                  description={t('state.errorDescription')}
                  onRetry={state.retry}
                />
              ) : (
                /*
                 * Typographic, not an illustration: the selected date as a quiet
                 * brass overline (the header omits its own copy for this state),
                 * the copy the screen already owns, and a muted second line. No
                 * icon, no new locale keys, no action that would invent a flow.
                 */
                <View className="items-center gap-1.5 border-t border-border py-10">
                  <Text variant="subtitle" className="text-center">
                    {formatLongDate(selectedDate, language)}
                  </Text>
                  <Text variant="caption" tone="muted" className="text-center">
                    {t('page.meetings.list.empty')}
                  </Text>
                  {nextSessionDay ? (
                    <Button
                      variant="link"
                      size="sm"
                      testID="meeting-next-session"
                      label={t('meeting.nextSession', {
                        date: formatShortDate(nextSessionDay, language),
                      })}
                      onPress={() => setSelectedDate(nextSessionDay)}
                    />
                  ) : null}
                </View>
              )
            }
          />
        </View>
      </Page>

      {createOpen ? (
        <MeetingFormDialog
          open
          meeting={null}
          onClose={() => setCreateOpen(false)}
        />
      ) : null}
    </>
  );
}
