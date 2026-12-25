import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import { i18n, setLanguageState } from '@/i18n';
import { NotesScreen } from '../notes/notes-screen';

/**
 * The Notes page's own contract: the identity header order and the states
 * around selecting an ayah. The panel's chat behaviour is covered by
 * `notes-panel.test.tsx`; here the panel is a stub so the test stays about the
 * page shell and its header.
 */
const mockRouter = {
  canGoBack: jest.fn(() => true),
  back: jest.fn(),
  replace: jest.fn(),
};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
}));

jest.mock('expo-router/head', () => () => null);

jest.mock('@/providers/auth-context', () => ({
  useOptionalAuth: () => null,
}));

const mockUseQuranCatalog = jest.fn();

jest.mock('../use-quran-catalog', () => ({
  useQuranCatalog: () => mockUseQuranCatalog(),
}));

const mockNotesPanelProps = jest.fn();

jest.mock('../components/notes-panel', () => {
  const React = require('react');
  const { Text } = require('react-native');

  return {
    NotesPanel: (props: { surahName?: string | null }) => {
      mockNotesPanelProps(props);

      return React.createElement(
        Text,
        { testID: 'notes-panel-stub' },
        props.surahName ?? '',
      );
    },
  };
});

const CATALOG = {
  editions: {},
  surahs: {
    '1': {
      number: 1,
      name: 'الفاتحة',
      nameEnglish: 'Al-Fatihah',
      location: 'makka',
      ayahCount: 7,
    },
    '2': {
      number: 2,
      name: 'البقرة',
      nameEnglish: 'Al-Baqarah',
      location: 'madina',
      ayahCount: 286,
    },
  },
};

const CATALOG_READY = {
  state: { status: 'ready' as const, data: CATALOG },
  isFetching: false,
};

async function setLanguage(language: 'en' | 'ar') {
  await act(async () => {
    setLanguageState({ language, ready: true });
    await i18n.changeLanguage(language);
  });
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockRouter.canGoBack.mockReturnValue(true);
  mockUseQuranCatalog.mockReturnValue(CATALOG_READY);
  await setLanguage('en');
});

afterEach(async () => {
  await setLanguage('en');
});

describe('NotesScreen', () => {
  it('renders the identity immediately after the title in left-to-right order', async () => {
    await render(<NotesScreen surah={2} ayah={255} />);

    const header = screen.getByTestId('notes-page-header');
    expect(screen.getByTestId('notes-page-back')).toBeTruthy();
    const titleRow = screen.getByTestId('notes-page-header-title-row');
    expect(titleRow.props.style).toMatchObject({ flexDirection: 'row' });

    const heading = within(header).getByRole('heading');
    expect(heading).toHaveTextContent('Notes');
    expect(heading.props['aria-level']).toBe(1);

    const identity = within(header).getByTestId('notes-page-identity');
    expect(identity).toHaveTextContent('Ayah 255 · Al-Baqarah');

    const ordered = within(titleRow).getAllByText(/Notes|Ayah 255/);
    expect(ordered[0]).toHaveTextContent('Notes');
    expect(ordered[1]).toHaveTextContent('Ayah 255 · Al-Baqarah');
    expect(screen.getByTestId('notes-panel-stub')).toHaveTextContent(
      'Al-Baqarah',
    );
  });

  it('keeps the title on the right with the identity to its left in Arabic', async () => {
    await setLanguage('ar');

    await render(<NotesScreen surah={2} ayah={255} />);

    const header = screen.getByTestId('notes-page-header');
    const titleRow = screen.getByTestId('notes-page-header-title-row');
    expect(titleRow.props.style).toMatchObject({
      flexDirection: 'row-reverse',
    });

    const heading = within(header).getByRole('heading');
    expect(heading).toHaveTextContent('الملاحظات');
    expect(heading.props['aria-level']).toBe(1);

    const identity = within(header).getByTestId('notes-page-identity');
    expect(identity).toHaveTextContent('الآية 255 · البقرة');

    const ordered = within(titleRow).getAllByText(/الملاحظات|الآية 255/);
    expect(ordered[0]).toHaveTextContent('الملاحظات');
    expect(ordered[1]).toHaveTextContent('الآية 255 · البقرة');
  });

  it('goes back through the router, falling back to the Quran tab', async () => {
    mockRouter.canGoBack.mockReturnValue(false);

    await render(<NotesScreen surah={2} ayah={255} />);
    await fireEvent.press(screen.getByTestId('notes-page-back'));

    expect(mockRouter.replace).toHaveBeenCalledWith('/quran');
  });

  it('shows the empty state when the link does not select a valid ayah', async () => {
    await render(<NotesScreen surah={2} ayah={999} />);

    expect(screen.getByTestId('notes-page-empty')).toBeTruthy();
    expect(screen.queryByTestId('notes-panel-stub')).toBeNull();
  });
});
