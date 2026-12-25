import { fireEvent, render, screen } from '@testing-library/react-native';
import { formatDateKey } from '@/core/domain/meetings/date-key';
import type { Meeting } from '@/core/types';
import type { AsyncState } from '@/features/query/async-state';
import MeetingsScreen from '@/app/(tabs)/meetings';

/**
 * The screen is tested against a faked hook rather than a real `QueryClient`:
 * `use-meetings.test.tsx` already covers the query, and what is left to verify
 * here is the screen's own four-state contract and its reaction to a day being
 * picked.
 *
 * `Head` needs a navigation container (it reads `useIsFocused`), which says
 * nothing about this screen, so it is stubbed out.
 */
const mockUseMeetingsByDate = jest.fn();
const mockRefresh = jest.fn();
let mockMarkedDays: ReadonlyMap<string, number> = new Map();

jest.mock('@/features/meetings/use-meetings', () => ({
  useMeetingsByDate: (dateKey: string) => mockUseMeetingsByDate(dateKey),
  useRefreshMeetings: () => mockRefresh,
  // The calendar's density marks are covered by their own test; the screen only
  // needs the hook to exist, and one test below feeds it a next session.
  useMeetingDays: () => mockMarkedDays,
}));

jest.mock('expo-router/head', () => () => null);

jest.mock('@/providers/auth-context', () => ({
  useAuth: () => ({
    user: { uid: 'uid-1' },
    status: 'signed-in',
    account: {
      state: { status: 'ready', data: { uid: 'uid-1', role: 'user' } },
    },
  }),
}));

jest.mock('expo-router', () => ({
  usePathname: () => '/meetings',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  Redirect: () => null,
}));

// Meeting cards mount admin mutations; this screen test owns no QueryClient.
jest.mock('@/api/hooks', () => ({
  useApiMutation: () => ({ mutate: jest.fn(), isPending: false }),
  useApiQuery: jest.fn(),
}));

const MEETING: Meeting = {
  id: 1,
  title: 'Tafsir circle',
  description: 'Weekly tafsir of Surah Al-Kahf.',
  date: '2026-04-02',
  time: '18:00',
  durationMinutes: 60,
  meetLink: 'https://meet.example.test/abc',
  status: 'scheduled',
  attendees: [{ name: 'Sara K.', avatar: '' }],
  organizer: 'Shaykh Ahmad',
  location: 'Online',
};

function given(state: AsyncState<Meeting[]>, isFetching = false) {
  mockUseMeetingsByDate.mockReturnValue({ state, isFetching });
}

beforeEach(() => {
  mockUseMeetingsByDate.mockReset();
  mockRefresh.mockReset();
});

describe('MeetingsScreen', () => {
  it('shows the shared spinner while the first read is in flight', async () => {
    given({ status: 'pending' });

    await render(<MeetingsScreen />);

    expect(screen.getByTestId('meetings-loading')).toBeTruthy();
    // "Empty" must never be shown while the answer is still unknown.
    expect(screen.queryByText('No sessions')).toBeNull();
  });

  it("shows the selected day's meetings and how many there are", async () => {
    const second: Meeting = { ...MEETING, id: 2, title: 'Hifz circle' };
    given({ status: 'ready', data: [MEETING, second] });

    await render(<MeetingsScreen />);

    expect(screen.getByText('Tafsir circle')).toBeTruthy();
    expect(screen.getByText('Hifz circle')).toBeTruthy();
    expect(screen.getByText('2 sessions')).toBeTruthy();
  });

  it('reports an empty day without inventing content', async () => {
    given({ status: 'empty' });

    await render(<MeetingsScreen />);

    expect(screen.getByText('No sessions on this day.')).toBeTruthy();
    expect(screen.queryByTestId('meetings-loading')).toBeNull();
  });

  it('offers the next session from an empty day', async () => {
    given({ status: 'empty' });

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowKey = formatDateKey(tomorrow);

    mockMarkedDays = new Map([[tomorrowKey, 1]]);

    try {
      await render(<MeetingsScreen />);

      const link = screen.getByTestId('meeting-next-session');
      expect(link).toBeTruthy();

      await fireEvent.press(link);

      expect(mockUseMeetingsByDate).toHaveBeenCalledWith(tomorrowKey);
    } finally {
      mockMarkedDays = new Map();
    }
  });

  it('offers the query retry when the day failed to load', async () => {
    const retry = jest.fn();
    given({ status: 'error', error: new Error('offline'), retry });

    await render(<MeetingsScreen />);

    expect(screen.getByText('Something went wrong')).toBeTruthy();

    await fireEvent.press(screen.getByText('Try again'));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('asks for the day picked from the month behind the toggle', async () => {
    given({ status: 'pending' });

    await render(<MeetingsScreen />);

    const today = formatDateKey(new Date());
    expect(mockUseMeetingsByDate).toHaveBeenLastCalledWith(today);

    // The week is the page's default calendar; the month is one press away.
    expect(screen.getByTestId('meeting-week-strip')).toBeTruthy();

    // The grid always contains today, so tomorrow is always a cell it renders
    // — no dependency on which month the test happens to run in.
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowKey = formatDateKey(tomorrow);

    expect(screen.queryByTestId(`calendar-day:${tomorrowKey}`)).toBeNull();

    await fireEvent.press(screen.getByTestId('meeting-calendar-toggle'));
    await fireEvent.press(screen.getByTestId(`calendar-day:${tomorrowKey}`));

    expect(mockUseMeetingsByDate).toHaveBeenLastCalledWith(tomorrowKey);
  });
});
