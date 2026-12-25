import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Group } from '@/core/types';
import { GroupSwitcher } from '../components/notes/group-switcher';

/**
 * The halqa dropdown's behaviour.
 *
 * The popover placement is a platform concern; what matters here is the list
 * under the trigger: it opens with an anchored dropdown rather than a drawer,
 * searches with a debounce and spinner, reports an empty result, and pages in
 * longer lists lazily as the reader reaches the end.
 */
jest.mock('panelui-native/components/popover', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } =
    jest.requireActual<typeof import('react-native')>('react-native');
  const PopoverContext = React.createContext<{
    open: boolean;
    setOpen: (next: boolean) => void;
  }>({ open: false, setOpen: () => undefined });

  function Popover({
    open,
    defaultOpen = false,
    onOpenChange,
    children,
  }: {
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    children?: React.ReactNode;
  }) {
    const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
    const current = open ?? internalOpen;
    const setOpen = (next: boolean) => {
      if (open === undefined) setInternalOpen(next);
      onOpenChange?.(next);
    };

    return React.createElement(
      PopoverContext.Provider,
      { value: { open: current, setOpen } },
      children,
    );
  }

  function Trigger({
    children,
  }: {
    children: React.ReactElement<{ onPress?: (...args: unknown[]) => void }>;
  }) {
    const { open, setOpen } = React.useContext(PopoverContext);

    return React.cloneElement(children, {
      onPress: (...args: unknown[]) => {
        children.props.onPress?.(...args);
        setOpen(!open);
      },
    });
  }

  function Content({
    children,
    testID,
  }: {
    children?: React.ReactNode;
    testID?: string;
  }) {
    const { open } = React.useContext(PopoverContext);
    if (!open) return null;

    return React.createElement(View, { testID }, children);
  }

  return { Popover: Object.assign(Popover, { Trigger, Content }) };
});

jest.mock('react-native-reanimated', () => {
  const mock = jest.requireActual(
    '../../../../__mocks__/react-native-reanimated.js',
  );

  return {
    ...mock,
    interpolateColor: (_value: number, _input: number[], output: string[]) =>
      output[0] ?? '#000000',
    useAnimatedKeyboard: () => ({
      height: { value: 0 },
      state: { value: 0 },
    }),
    useFrameCallback: () => ({
      callbackId: -1,
      isActive: false,
      setActive: () => undefined,
    }),
  };
});

const SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};

const GROUP_NAMES = [
  ['halqa-othman', 'Othman Circle', 'حلقة عثمان'],
  ['jamiyat-tajweed', 'Tajweed Association', 'جمعية التجويد'],
  ['maktab-noor', 'Noor School', 'مدرسة النور'],
  ['halqa-furqan', 'Al-Furqan Circle', 'حلقة الفرقان'],
  ['halqa-hikmah', 'Al-Hikmah Circle', 'حلقة الحكمة'],
  ['halqa-sakinah', 'Al-Sakinah Circle', 'حلقة السكينة'],
  ['halqa-tibyan', 'Al-Tibyan Circle', 'حلقة التبيان'],
] as const;

const GROUPS: Group[] = GROUP_NAMES.map(([id, name, nameAr], index) => ({
  id,
  name,
  nameAr,
  kind: id.startsWith('halqa-') ? 'halqa' : 'association',
  description: index === 4 ? 'A morning tajweed review.' : `${name} notes.`,
  descriptionAr: `${nameAr} ملاحظات.`,
  role: index === 1 ? 'leader' : 'member',
  memberCount: 3,
}));

async function renderSwitcher(onSelect = jest.fn()) {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <GroupSwitcher
        groups={GROUPS}
        activeGroupId={GROUPS[0].id}
        onSelect={onSelect}
      />
    </SafeAreaProvider>,
  );

  return onSelect;
}

async function openSwitcher() {
  await fireEvent.press(screen.getByTestId('notes-org-switcher'));
}

async function scrollListToEnd() {
  await fireEvent.scroll(screen.getByTestId('notes-org-list'), {
    nativeEvent: {
      contentOffset: { x: 0, y: 120 },
      contentSize: { width: 280, height: 232 },
      layoutMeasurement: { width: 280, height: 192 },
    },
  });
}

afterEach(() => {
  jest.useRealTimers();
});

describe('GroupSwitcher', () => {
  it('opens an anchored dropdown with the first page and selects an option', async () => {
    const onSelect = await renderSwitcher();

    await openSwitcher();

    expect(screen.getByTestId('notes-org-dropdown')).toBeTruthy();
    expect(
      screen.getByTestId('notes-org-option:halqa-othman').props
        .accessibilityState,
    ).toEqual({ selected: true });
    expect(screen.getByTestId('notes-org-option:jamiyat-tajweed')).toBeTruthy();
    expect(screen.getByTestId('notes-org-option:maktab-noor')).toBeTruthy();
    expect(screen.getByTestId('notes-org-option:halqa-furqan')).toBeTruthy();
    expect(screen.queryByTestId('notes-org-option:halqa-hikmah')).toBeNull();

    await fireEvent.press(
      screen.getByTestId('notes-org-option:jamiyat-tajweed'),
    );

    expect(onSelect).toHaveBeenCalledWith('jamiyat-tajweed');
    expect(screen.queryByTestId('notes-org-dropdown')).toBeNull();
  });

  it('debounces search with a spinner before filtering and shows the empty state', async () => {
    jest.useFakeTimers();
    await renderSwitcher();
    await openSwitcher();

    await fireEvent.changeText(
      screen.getByTestId('notes-org-search'),
      'tajweed',
    );

    expect(screen.getByTestId('notes-halqa-searching')).toBeTruthy();
    expect(screen.getByText('Searching halqat.')).toBeTruthy();
    expect(screen.queryByTestId('notes-org-option:jamiyat-tajweed')).toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(349);
    });
    expect(screen.getByTestId('notes-halqa-searching')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('notes-halqa-searching')).toBeNull();
    expect(screen.getByTestId('notes-org-option:jamiyat-tajweed')).toBeTruthy();
    expect(screen.queryByTestId('notes-org-option:halqa-othman')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('notes-org-search'), 'zzz');
    await act(async () => {
      jest.advanceTimersByTime(350);
    });

    expect(screen.getByTestId('notes-halqa-empty')).toHaveTextContent(
      'No halqat match your search.',
    );
  });

  it('loads the next page of halqat after scrolling to the end', async () => {
    jest.useFakeTimers();
    await renderSwitcher();
    await openSwitcher();

    expect(screen.queryByTestId('notes-org-option:halqa-hikmah')).toBeNull();

    await scrollListToEnd();

    expect(screen.getByTestId('notes-halqa-loading-more')).toBeTruthy();
    expect(screen.queryByTestId('notes-org-option:halqa-hikmah')).toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(319);
    });
    expect(screen.getByTestId('notes-halqa-loading-more')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('notes-halqa-loading-more')).toBeNull();
    expect(screen.getByTestId('notes-org-option:halqa-hikmah')).toBeTruthy();
    expect(screen.getByTestId('notes-org-option:halqa-sakinah')).toBeTruthy();
    expect(screen.getByTestId('notes-org-option:halqa-tibyan')).toBeTruthy();
  });

  it('resets the search and page window when reopened', async () => {
    jest.useFakeTimers();
    await renderSwitcher();
    await openSwitcher();

    await fireEvent.changeText(screen.getByTestId('notes-org-search'), 'noor');
    await act(async () => {
      jest.advanceTimersByTime(350);
    });
    expect(screen.getByTestId('notes-org-option:maktab-noor')).toBeTruthy();
    expect(screen.queryByTestId('notes-org-option:halqa-othman')).toBeNull();

    await openSwitcher();
    await openSwitcher();

    expect(screen.getByTestId('notes-org-search').props.value).toBe('');
    expect(screen.getByTestId('notes-org-option:halqa-othman')).toBeTruthy();
  });
});
