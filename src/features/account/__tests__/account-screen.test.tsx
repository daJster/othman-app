import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { PortalHost } from '@rn-primitives/portal';
import type { QueryClient } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { AccountData, AuthUser } from '@/core/types';
import AccountScreen from '@/app/(tabs)/account';
import { profileService } from '@/services/profile';
import {
  createFakeAuthService,
  makeTestQueryClient,
  TestProviders,
} from '@/test-utils/auth';

/**
 * The screen is tested end-to-end through the real `useCurrentAccount` query and
 * a real `AuthProvider` backed by a fake service; only the backend repository is
 * faked. That is deliberate: the signed-out branch and the post-sign-out
 * redirect are the two things a screen test is most likely to get wrong (a
 * disabled query is `pending`, not `empty`), and faking the hook would hide
 * exactly that.
 */
const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 900, height: 2000 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockRedirect = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: mockBack,
    replace: jest.fn(),
    canGoBack: () => true,
  }),
  usePathname: () => '/account',
  Redirect: (props: { href: unknown }) => {
    mockRedirect(props.href);
    return null;
  },
}));

jest.mock('expo-router/head', () => () => null);

// The preferences block needs the theme and language providers, which this
// screen test does not mount. It has its own suite; here it is a stub so the
// account screen's own states stay the subject.
jest.mock('@/features/settings/preferences-section', () => ({
  PreferencesSection: () => null,
}));

jest.mock('@/services/profile', () => ({
  profileService: {
    getAccount: jest.fn(),
    update: jest.fn(),
  },
}));

// `AuthProvider` imports the platform barrel, which boots Firebase on import.
// The provider receives a fake service in these tests, so the real one is never
// used; stubbing the barrel keeps the SDK out of the process.
jest.mock('@/platform/auth', () => ({ authService: {} }));

const service = profileService as unknown as {
  getAccount: jest.Mock;
  update: jest.Mock;
};

const USER: AuthUser = {
  uid: 'demo-account',
  email: 'othman@kuttab.test',
  displayName: 'Othman Al-Farsi',
  photoURL: null,
};

const ACCOUNT: AccountData = {
  uid: 'demo-account',
  email: 'othman@kuttab.test',
  displayName: 'Othman Al-Farsi',
  photoURL: null,
  role: 'user',
  phoneNumber: '+212612345678',
};

let client: QueryClient;

async function renderScreen(authUser: AuthUser | null = USER) {
  const auth = createFakeAuthService(authUser);
  client = makeTestQueryClient();

  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <TestProviders client={client} service={auth}>
        <AccountScreen />
        <PortalHost />
      </TestProviders>
    </SafeAreaProvider>,
  );

  return auth;
}

beforeEach(() => {
  jest.clearAllMocks();
  service.getAccount.mockResolvedValue(ACCOUNT);
});

afterEach(() => {
  client?.clear();
});

describe('AccountScreen', () => {
  it('shows the loading state while the profile read is in flight', async () => {
    service.getAccount.mockReturnValue(new Promise(() => undefined));

    await renderScreen();

    expect(screen.getByTestId('account-loading')).toBeTruthy();
    // Signed out is a *different* state; it must not flash while loading.
    expect(screen.queryByText('You are signed out')).toBeNull();
  });

  it('renders the profile header and the settings rows once loaded', async () => {
    await renderScreen();

    await waitFor(() =>
      expect(screen.getByText('Othman Al-Farsi')).toBeTruthy(),
    );

    expect(screen.getByText('othman@kuttab.test')).toBeTruthy();
    expect(screen.getByText('Student')).toBeTruthy();
    expect(screen.getByText('Sign out')).toBeTruthy();
    // The demo affordance is gone from the production screen.
    expect(
      screen.queryByText(
        'Demo account — replaced by sign-in in a later update.',
      ),
    ).toBeNull();
  });

  it('opens the panel in edit mode instead of navigating', async () => {
    await renderScreen();
    await waitFor(() =>
      expect(screen.getByText('Othman Al-Farsi')).toBeTruthy(),
    );

    await fireEvent.press(screen.getByTestId('account-edit-button'));

    // Native opens the same panel the facts live in — no route change.
    expect(screen.getByTestId('account-details-drawer')).toBeTruthy();
    expect(screen.getByTestId('account-name-input')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalledWith('/account/edit');
  });

  it('opens about from the settings rows', async () => {
    await renderScreen();
    await waitFor(() =>
      expect(screen.getByText('Othman Al-Farsi')).toBeTruthy(),
    );

    await fireEvent.press(screen.getByTestId('account-about-row'));
    expect(mockPush).toHaveBeenCalledWith('/about');
  });

  it('opens the profile drawer with the details the header does not show', async () => {
    await renderScreen();
    await waitFor(() =>
      expect(screen.getByText('Othman Al-Farsi')).toBeTruthy(),
    );

    await fireEvent.press(screen.getAllByLabelText('View details')[0]!);

    expect(screen.getByTestId('account-details-drawer')).toBeTruthy();
    expect(screen.getByText('+212612345678')).toBeTruthy();
    expect(screen.getByText('Profile')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('account-details-close'));
  });

  it('turns a tapped fact into the field that changes it', async () => {
    await renderScreen();
    await waitFor(() =>
      expect(screen.getByText('Othman Al-Farsi')).toBeTruthy(),
    );

    await fireEvent.press(screen.getAllByLabelText('View details')[0]!);
    await fireEvent.press(screen.getByTestId('profile-row-phone'));

    // Same panel, edit mode, on the row that was tapped.
    expect(screen.getByTestId('account-details-drawer')).toBeTruthy();
    expect(screen.getByTestId('account-phone-input')).toHaveDisplayValue(
      '+212612345678',
    );
    expect(screen.queryByTestId('profile-row-phone')).toBeNull();
  });

  it('saves feedback from the feedback dialog', async () => {
    await renderScreen();
    await waitFor(() =>
      expect(screen.getByText('Othman Al-Farsi')).toBeTruthy(),
    );

    await fireEvent.press(screen.getByTestId('account-feedback-row'));

    expect(screen.getByTestId('feedback-dialog')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('feedback-rating:4'));
    await fireEvent.changeText(
      screen.getByTestId('feedback-message'),
      'The reader is calm and clear.',
    );
    await fireEvent.press(screen.getByTestId('feedback-submit'));

    await waitFor(() =>
      expect(screen.queryByTestId('feedback-dialog')).toBeNull(),
    );
  });

  it('offers the query retry when the profile read fails', async () => {
    service.getAccount.mockRejectedValueOnce(new Error('offline'));
    service.getAccount.mockResolvedValueOnce(ACCOUNT);

    await renderScreen();

    await waitFor(() =>
      expect(screen.getByText('Something went wrong')).toBeTruthy(),
    );

    await fireEvent.press(screen.getByText('Try again'));

    await waitFor(() =>
      expect(screen.getByText('Othman Al-Farsi')).toBeTruthy(),
    );
  });

  it('asks before signing out, then shows the signed-out account state', async () => {
    const auth = await renderScreen();
    await waitFor(() =>
      expect(screen.getByText('Othman Al-Farsi')).toBeTruthy(),
    );

    await fireEvent.press(screen.getByTestId('account-sign-out-row'));

    expect(screen.getByText('Sign out?')).toBeTruthy();
    expect(screen.getByText('You can sign back in at any time.')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('account-sign-out-confirm'));

    expect(auth.signOutCalls).toHaveBeenCalledTimes(1);
    // A real sign-out leaves the real signed-out screen; it must not fall back
    // to the development mock profile.
    await waitFor(() =>
      expect(screen.getByText('You are signed out')).toBeTruthy(),
    );
    expect(screen.getByText('Sign in')).toBeTruthy();
  });

  it('shows the signed-out state when there is no session', async () => {
    await renderScreen(null);

    expect(screen.getByText('You are signed out')).toBeTruthy();
    expect(screen.getByText('Sign in')).toBeTruthy();
    expect(screen.queryByText('othman@kuttab.test')).toBeNull();
  });
});
