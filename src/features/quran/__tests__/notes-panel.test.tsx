import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { PortalHost } from '@rn-primitives/portal';
import type { ReactElement } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '@/ui/panel';
import type {
  NoteAyah,
  NoteReaction,
  QuranNote,
} from '@/core/domain/notes/notes';
import {
  EMPTY_NOTE_REACTIONS,
  withNoteReaction,
} from '@/core/domain/notes/notes';
import type { Group } from '@/core/types';
import { formatNoteDate, formatNoteDayKey, formatNoteTime } from '../format';
import type {
  AsyncPresentResult,
  AsyncState,
} from '@/features/query/async-state';
import { NotesAyahMorph, NotesPanel } from '../components/notes-panel';
import type { NotesController } from '../use-notes';

/**
 * The Notes panel's contract.
 *
 * Persistence and cache reconciliation are covered by the repository and
 * `use-notes` tests. What matters here is the chat-transcript surface across
 * every state the reader can be in: loading, empty, failure, multiple
 * organizations, role differences, the always-expanded message list, the
 * composer, reactions, and the read/edit/delete/hide dialog flow. Dialogs
 * render through the app's portal host, so every render includes one.
 */
const mockUseAyahNotes = jest.fn();
let mockAyahContent: AsyncPresentResult<{ text: string }>;

// PanelUI's KeyboardAvoider falls back to Reanimated's deprecated
// `useAnimatedKeyboard` when the keyboard controller's native module is absent
// (as it is under Jest). Input's focus border also uses `interpolateColor`.
// The repo's manual Reanimated mock does not expose those, so extend it here.
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const mock = jest.requireActual(
    '../../../../__mocks__/react-native-reanimated.js',
  );

  return {
    ...mock,
    useSharedValue: (initial: unknown) => {
      const ref = React.useRef({ value: initial });
      return ref.current;
    },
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

jest.mock('panelui-native/components/context-menu', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Pressable, View } =
    jest.requireActual<typeof import('react-native')>('react-native');
  const MenuContext = React.createContext<{
    open: boolean;
    setOpen: (next: boolean) => void;
  }>({ open: false, setOpen: () => undefined });

  function ContextMenuRoot({
    open,
    defaultOpen = false,
    onOpenChange,
    children,
  }: {
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    haptics?: boolean;
    children?: React.ReactNode;
  }) {
    const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
    const current = open ?? internalOpen;
    const setOpen = (next: boolean) => {
      if (open === undefined) setInternalOpen(next);
      onOpenChange?.(next);
    };

    return React.createElement(
      MenuContext.Provider,
      { value: { open: current, setOpen } },
      children,
    );
  }

  function Trigger({
    children,
    testID,
    accessibilityLabel,
    accessibilityHint,
  }: {
    children?: React.ReactNode;
    testID?: string;
    accessibilityLabel?: string;
    accessibilityHint?: string;
  }) {
    const { open, setOpen } = React.useContext(MenuContext);

    return React.createElement(
      Pressable,
      {
        testID,
        accessibilityRole: 'button',
        accessibilityLabel,
        accessibilityHint,
        onPress: () => setOpen(!open),
      },
      children,
    );
  }

  function Content({
    children,
    testID,
  }: {
    children?: React.ReactNode;
    testID?: string;
  }) {
    const { open } = React.useContext(MenuContext);
    if (!open) return null;

    return React.createElement(View, { testID }, children);
  }

  function Preview() {
    return null;
  }

  return {
    ContextMenu: Object.assign(ContextMenuRoot, {
      Trigger,
      Content,
      Preview,
    }),
  };
});

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(async () => undefined),
}));

jest.mock('../use-notes', () => ({
  useAyahNotes: (...args: unknown[]) => mockUseAyahNotes(...args),
}));

jest.mock('../use-ayah-content', () => ({
  useAyahContent: () => mockAyahContent,
}));

const AYAH: NoteAyah = { surah: 2, ayah: 255, absoluteNumber: 262 };

const NOTE: QuranNote = {
  id: 'n1',
  ayah: AYAH,
  text: 'memorize this',
  createdAt: 1_700_000_000_000,
  scope: 'personal',
  groupId: null,
  authorId: null,
  authorName: null,
  hidden: false,
  reactions: EMPTY_NOTE_REACTIONS,
};

const HALQA: Group = {
  id: 'halqa-othman',
  name: 'Othman Circle',
  nameAr: 'حلقة عثمان',
  kind: 'halqa',
  description: 'Weekly circle',
  role: 'member',
  memberCount: 3,
};

const TAJWEED: Group = {
  ...HALQA,
  id: 'jamiyat-tajweed',
  name: 'Tajweed Association',
  nameAr: 'جمعية التجويد',
  kind: 'association',
  role: 'leader',
};

const SHARED: QuranNote = {
  ...NOTE,
  id: 'shared-1',
  scope: 'shared',
  groupId: HALQA.id,
  authorId: 'uid-b',
  authorName: 'Sister',
};

function controller(
  state: AsyncState<QuranNote[]>,
  overrides: Partial<NotesController> = {},
): NotesController {
  return {
    state,
    add: jest.fn(async () => NOTE),
    update: jest.fn(async (id: string, text: string) => ({
      ...NOTE,
      id,
      text,
    })),
    remove: jest.fn(async () => undefined),
    setHidden: jest.fn(async (id: string, hidden: boolean) => ({
      ...NOTE,
      id,
      hidden,
    })),
    react: jest.fn(async (id: string, reaction: NoteReaction | null) => ({
      ...NOTE,
      id,
      reactions: withNoteReaction(NOTE.reactions, reaction),
    })),
    isSaving: false,
    addError: null,
    hasOlder: false,
    isLoadingOlder: false,
    loadOlder: jest.fn(),
    ...overrides,
  };
}

const SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};

function renderPanel(element: ReactElement) {
  return render(
    <GestureHandlerRootView>
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <PortalHost />
        <ToastProvider>{element}</ToastProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
}

type RenderedNode = {
  type: string;
  props: Record<string, unknown>;
  children: (RenderedNode | string)[] | null;
};

type RenderedTree = RenderedNode | string | (RenderedNode | string)[] | null;

function testIdOrder(ids: readonly string[]) {
  const wanted = new Set(ids);
  const order: string[] = [];

  const walk = (node: RenderedTree) => {
    if (!node) return;
    if (typeof node === 'string') return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }

    const testID = node.props.testID;
    if (typeof testID === 'string' && wanted.has(testID)) {
      order.push(testID);
    }
    walk(node.children);
  };

  walk(screen.toJSON() as unknown as RenderedNode);
  return order;
}

function lastHookCall() {
  const calls = mockUseAyahNotes.mock.calls;
  const call = calls[calls.length - 1] as unknown[];

  return {
    namespace: call[0] as string,
    scope: call[2] as 'personal' | 'shared',
    groupId: call[3] as string | null,
  };
}

async function typeAndSend(text: string) {
  await fireEvent.changeText(screen.getByTestId('note-composer-input'), text);
  await fireEvent.press(screen.getByLabelText('Send'));
}

beforeEach(() => {
  mockAyahContent = {
    state: {
      status: 'ready',
      data: { text: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ' },
    },
    isFetching: false,
  };
  mockUseAyahNotes.mockReset();
  mockUseAyahNotes.mockReturnValue(controller({ status: 'empty' }));
  (Clipboard.setStringAsync as jest.Mock).mockReset();
  (Clipboard.setStringAsync as jest.Mock).mockResolvedValue(undefined);
});

describe('NotesPanel', () => {
  it('renders nothing without a selected ayah', async () => {
    await renderPanel(<NotesPanel namespace="guest" ayah={null} />);

    expect(screen.queryByTestId('notes-panel')).toBeNull();
  });

  it('shows loading while the ayah notes are pending', async () => {
    mockUseAyahNotes.mockReturnValue(controller({ status: 'pending' }));

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    expect(screen.getByTestId('notes-loading')).toBeTruthy();
    expect(screen.queryByTestId('notes-empty')).toBeNull();
  });

  it('shows a recoverable error and retries the query', async () => {
    const retry = jest.fn();
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'error', error: new Error('disk'), retry }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);
    await fireEvent.press(screen.getByText('Try again'));

    expect(retry).toHaveBeenCalled();
  });

  it('shows the empty state when the ayah has no notes', async () => {
    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    expect(screen.getByTestId('notes-empty')).toBeTruthy();
  });

  it('hides the shared scope and switcher for a reader without a group', async () => {
    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    expect(screen.queryByTestId('notes-scope-shared')).toBeNull();
    expect(screen.queryByTestId('notes-org-switcher')).toBeNull();
    expect(screen.queryByTestId('notes-add')).toBeNull();
    expect(screen.getByTestId('notes-footer')).toBeTruthy();
    expect(screen.getByTestId('note-composer-input').props.placeholder).toBe(
      'Write a note for this ayah',
    );
  });

  it('shows the shared empty state and organization trigger for a member', async () => {
    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        groups={[HALQA]}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('notes-scope-shared'));

    expect(screen.getByTestId('notes-shared-empty')).toBeTruthy();
    expect(screen.getByTestId('notes-shared-hint')).toHaveTextContent(
      'Visible to everyone in Othman Circle.',
    );
    expect(screen.getByTestId('notes-org-switcher')).toHaveTextContent(
      'Othman Circle',
    );
    expect(screen.getByTestId('note-composer-input').props.placeholder).toBe(
      'Share a note with the group',
    );
    expect(lastHookCall()).toEqual({
      namespace: 'user:uid-a',
      scope: 'shared',
      groupId: HALQA.id,
    });
  });

  it('keeps the ayah card first and the scope buttons under it in the private subpage', async () => {
    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        groups={[HALQA, TAJWEED]}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    expect(screen.queryByTestId('notes-personal-hint')).toBeNull();
    expect(screen.queryByTestId('notes-scope-hint')).toBeNull();
    expect(screen.queryByTestId('notes-org-slot')).toBeNull();
    expect(screen.queryByTestId('notes-org-spacer')).toBeNull();
    expect(screen.queryByTestId('notes-org-switcher')).toBeNull();
    expect(
      testIdOrder(['notes-ayah-section', 'notes-scope', 'notes-list-section']),
    ).toEqual(['notes-ayah-section', 'notes-scope', 'notes-list-section']);
  });

  it('places the scope buttons and shared halqa dropdown under the ayah card', async () => {
    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        groups={[HALQA, TAJWEED]}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('notes-scope-shared'));

    expect(
      String(screen.getByTestId('notes-scope-hint').props.className),
    ).toContain('h-5');
    expect(
      String(screen.getByTestId('notes-org-slot').props.className),
    ).toContain('h-11');
    expect(screen.getByTestId('notes-shared-hint')).toBeTruthy();
    expect(screen.getByTestId('notes-org-switcher')).toBeTruthy();
    expect(
      testIdOrder([
        'notes-ayah-section',
        'notes-scope',
        'notes-scope-hint',
        'notes-org-switcher',
        'notes-list-section',
      ]),
    ).toEqual([
      'notes-ayah-section',
      'notes-scope',
      'notes-scope-hint',
      'notes-org-switcher',
      'notes-list-section',
    ]);
  });

  it('builds the compact sticky card with a vertical divider and ghost chevron', async () => {
    await renderPanel(
      <NotesAyahMorph
        rect={{ top: 40, left: 16, width: 358, height: 180 }}
        frameWidth={390}
        scrollY={{ value: 0 } as never}
        badgeLabel="Al-Baqarah · 255"
        dateLabel={formatNoteDate(NOTE.createdAt)}
        content={mockAyahContent as never}
        ayahNumber={255}
        onRetry={jest.fn()}
        onReturnTop={jest.fn()}
      />,
    );

    const stickyBadge = screen.getByTestId('notes-ayah-sticky-badge', {
      includeHiddenElements: true,
    });
    const stickyDate = screen.getByTestId('notes-ayah-date', {
      includeHiddenElements: true,
    });
    expect(stickyBadge).toHaveTextContent('Al-Baqarah · 255');
    expect(stickyDate).toHaveTextContent(formatNoteDate(NOTE.createdAt));
    expect(stickyBadge.parent).toBe(stickyDate.parent);
    const divider = screen.getByTestId('notes-ayah-sticky-divider', {
      includeHiddenElements: true,
    });
    expect(divider.props.role).toBe('none');
    expect(String(divider.props.className)).toContain('h-4');
    const returnTop = screen.getByTestId('notes-ayah-return-top', {
      includeHiddenElements: true,
    });
    expect(String(returnTop.props.className)).not.toContain('rounded');
    expect(String(returnTop.props.className)).not.toContain('border');
    expect(String(returnTop.props.className)).not.toContain('bg-');
  });

  it('switches the shared list between organizations', async () => {
    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        groups={[HALQA, TAJWEED]}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('notes-scope-shared'));
    await fireEvent.press(screen.getByTestId('notes-org-switcher'));

    expect(screen.getByTestId('notes-org-option:halqa-othman')).toBeTruthy();
    expect(
      screen.getByTestId('notes-org-option:halqa-othman').props
        .accessibilityState,
    ).toEqual({ selected: true });

    await fireEvent.press(
      screen.getByTestId('notes-org-option:jamiyat-tajweed'),
    );

    expect(screen.getByTestId('notes-org-switcher')).toHaveTextContent(
      'Tajweed Association',
    );
    expect(lastHookCall()).toEqual({
      namespace: 'user:uid-a',
      scope: 'shared',
      groupId: TAJWEED.id,
    });
  });

  it('renders personal notes as outgoing messages with no author header or avatar', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [NOTE] }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    const row = screen.getByTestId('note-row:n1');
    expect(String(row.props.className)).toContain('flex-row-reverse');
    expect(screen.queryByTestId('note-author:n1')).toBeNull();
    expect(within(row).queryByLabelText('Anonymous')).toBeNull();
    expect(within(row).getByTestId('note:n1')).toHaveTextContent(
      'memorize this',
    );
    expect(screen.queryByTestId('note-timestamp:n1')).toBeNull();
    expect(screen.getByTestId('note-time:n1')).toHaveTextContent(
      formatNoteTime(NOTE.createdAt),
    );

    await fireEvent.press(screen.getByTestId('note-hold:n1'));
    expect(screen.getByTestId('note-action-edit')).toBeTruthy();
  });

  it('names shared note authors, omits the You header for own notes, and avatars other authors', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({
        status: 'ready',
        data: [
          { ...SHARED, authorName: 'Sister Maryam' },
          {
            ...SHARED,
            id: 'shared-2',
            authorId: 'uid-a',
            authorName: 'Account A',
          },
        ],
      }),
    );

    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        groups={[HALQA]}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('notes-scope-shared'));

    expect(screen.getByTestId('note-author:shared-1')).toHaveTextContent(
      'Sister Maryam',
    );
    expect(screen.queryByTestId('note-author:shared-2')).toBeNull();
    expect(screen.queryByText('You')).toBeNull();
    expect(screen.queryByTestId('note-timestamp:shared-1')).toBeNull();
    expect(screen.getByTestId('note-time:shared-1')).toHaveTextContent(
      formatNoteTime(SHARED.createdAt),
    );
    expect(screen.getByTestId('note-time:shared-2')).toHaveTextContent(
      formatNoteTime(SHARED.createdAt),
    );

    const otherRow = screen.getByTestId('note-row:shared-1');
    expect(String(otherRow.props.className)).toContain(
      'flex-row justify-start',
    );
    const avatar = within(otherRow).getByLabelText('Sister Maryam');
    expect(within(avatar).getByText('SM')).toBeTruthy();

    const ownRow = screen.getByTestId('note-row:shared-2');
    expect(String(ownRow.props.className)).toContain('flex-row-reverse');
    expect(within(ownRow).queryByLabelText('Account A')).toBeNull();
  });

  it('keeps every note fully expanded with no expand or list toggle control', async () => {
    const longText =
      'This note is intentionally long so the transcript shows the whole message without clamping it to two lines or hiding it behind an expand chevron.';
    mockUseAyahNotes.mockReturnValue(
      controller({
        status: 'ready',
        data: [
          { ...NOTE, text: longText },
          { ...NOTE, id: 'n2', text: 'second note' },
        ],
      }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    const note = screen.getByTestId('note:n1');
    expect(note).toHaveTextContent(longText);
    expect(note.props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('note:n2')).toHaveTextContent('second note');
    expect(screen.queryByTestId('note-expand:n1')).toBeNull();
    expect(screen.queryByTestId('note-expand:n2')).toBeNull();
    expect(screen.queryByTestId('notes-list-toggle')).toBeNull();
  });

  it('shows no action icon under notes and defers copy and edit to the hold list', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [NOTE] }),
    );

    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    expect(screen.queryByTestId('note-open:n1')).toBeNull();
    expect(screen.queryByTestId('note-dialog')).toBeNull();

    await fireEvent.press(screen.getByTestId('note-hold:n1'));

    expect(screen.getByTestId('note-action-react')).toBeTruthy();
    expect(screen.getByTestId('note-action-edit')).toBeTruthy();
    expect(screen.getByTestId('note-action-copy')).toBeTruthy();
    expect(screen.getByTestId('note-action-delete')).toBeTruthy();
    expect(screen.queryByTestId('note-dialog')).toBeNull();

    await fireEvent.press(screen.getByTestId('note-action-copy'));
    await waitFor(() =>
      expect(Clipboard.setStringAsync).toHaveBeenCalledWith('memorize this'),
    );
    expect(screen.getByText('Note copied')).toBeTruthy();
  });

  it('opens the hold action strip and keeps Edit for own notes only', async () => {
    const ownNote: QuranNote = {
      ...NOTE,
      authorId: 'uid-a',
      authorName: 'Account A',
    };
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [ownNote] }),
    );

    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('note-hold:n1'));

    expect(screen.getByTestId('note-action-menu')).toBeTruthy();
    expect(screen.getByTestId('note-action-react')).toBeTruthy();
    expect(screen.getByTestId('note-action-copy')).toBeTruthy();
    expect(screen.getByTestId('note-action-edit')).toBeTruthy();
    expect(screen.queryByTestId('note-dialog')).toBeNull();

    await fireEvent.press(screen.getByTestId('note-action-edit'));

    expect(screen.queryByTestId('note-action-menu')).toBeNull();
    expect(screen.getByTestId('note-editor')).toBeTruthy();
    expect(screen.getByTestId('note-editor-text').props.value).toBe(
      'memorize this',
    );
  });

  it('omits Edit from another author note hold menu', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [SHARED] }),
    );

    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        groups={[HALQA]}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('notes-scope-shared'));
    await fireEvent.press(screen.getByTestId('note-hold:shared-1'));

    expect(screen.getByTestId('note-action-react')).toBeTruthy();
    expect(screen.getByTestId('note-action-copy')).toBeTruthy();
    expect(screen.queryByTestId('note-action-edit')).toBeNull();
  });

  it('morphs the action strip into the reaction palette and applies a reaction', async () => {
    const react = jest.fn(
      async (id: string, reaction: NoteReaction | null) => ({
        ...NOTE,
        id,
        reactions: withNoteReaction(NOTE.reactions, reaction),
      }),
    );
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [NOTE] }, { react }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    await fireEvent.press(screen.getByTestId('note-hold:n1'));
    await fireEvent.press(screen.getByTestId('note-action-react'));

    expect(screen.getByTestId('note-reaction-palette')).toBeTruthy();
    expect(screen.queryByTestId('note-action-menu-actions')).toBeNull();

    await fireEvent.press(screen.getByTestId('note-react:n1:benefit'));

    expect(react).toHaveBeenLastCalledWith('n1', 'benefit');
    await waitFor(() =>
      expect(screen.queryByTestId('note-action-menu')).toBeNull(),
    );
  });

  it('shows the own reaction first and aggregates other readers in the bottom-left cluster', async () => {
    const reacted: QuranNote = {
      ...NOTE,
      reactions: {
        heart: { count: 3, mine: false },
        benefit: { count: 2, mine: true },
        ameen: { count: 0, mine: false },
      },
    };
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [reacted] }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    expect(screen.getByTestId('note-reaction:n1:benefit')).toHaveTextContent(
      '💡2',
    );
    expect(screen.getByTestId('note-reaction:n1:heart')).toHaveTextContent(
      '❤️3',
    );
    expect(screen.queryByTestId('note-reaction:n1:ameen')).toBeNull();
    expect(
      testIdOrder(['note-reaction:n1:benefit', 'note-reaction:n1:heart']),
    ).toEqual(['note-reaction:n1:benefit', 'note-reaction:n1:heart']);
    expect(screen.queryByTestId('note-timestamp:n1')).toBeNull();
    expect(
      within(screen.getByTestId('note-footer:n1')).queryByTestId(
        'note-timestamp:n1',
      ),
    ).toBeNull();
  });

  it('groups messages under one day marker per calendar day', async () => {
    const sameDayEarlier: QuranNote = {
      ...NOTE,
      id: 'n2',
      createdAt: NOTE.createdAt - 60_000,
    };
    const previousDay: QuranNote = {
      ...NOTE,
      id: 'n3',
      createdAt: NOTE.createdAt - 24 * 60 * 60 * 1000,
    };
    mockUseAyahNotes.mockReturnValue(
      controller({
        status: 'ready',
        data: [NOTE, sameDayEarlier, previousDay],
      }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    const todayKey = formatNoteDayKey(NOTE.createdAt);
    const previousKey = formatNoteDayKey(previousDay.createdAt);
    expect(screen.getByTestId(`note-day-marker:${todayKey}`)).toHaveTextContent(
      formatNoteDate(NOTE.createdAt),
    );
    expect(
      screen.getByTestId(`note-day-marker:${previousKey}`),
    ).toHaveTextContent(formatNoteDate(previousDay.createdAt));
    expect(
      testIdOrder([
        `note-day-marker:${todayKey}`,
        'note-row:n1',
        'note-row:n2',
        `note-day-marker:${previousKey}`,
        'note-row:n3',
      ]),
    ).toEqual([
      `note-day-marker:${todayKey}`,
      'note-row:n1',
      'note-row:n2',
      `note-day-marker:${previousKey}`,
      'note-row:n3',
    ]);
  });

  it('clears an active reaction from the palette', async () => {
    const react = jest.fn(
      async (id: string, reaction: NoteReaction | null) => ({
        ...NOTE,
        id,
        reactions: withNoteReaction(NOTE.reactions, reaction),
      }),
    );
    const reacted: QuranNote = {
      ...NOTE,
      reactions: withNoteReaction(NOTE.reactions, 'benefit'),
    };
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [reacted] }, { react }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    expect(screen.getByTestId('note-reaction:n1:benefit')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('note-hold:n1'));
    await fireEvent.press(screen.getByTestId('note-action-react'));
    await fireEvent.press(screen.getByTestId('note-react:n1:benefit'));

    expect(react).toHaveBeenLastCalledWith('n1', null);
  });

  it('keeps the reaction palette open when the write fails', async () => {
    const react = jest.fn(async () => {
      throw new Error('offline');
    });
    mockUseAyahNotes.mockReturnValue(
      controller(
        { status: 'ready', data: [NOTE] },
        { react, addError: new Error('offline') },
      ),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    await fireEvent.press(screen.getByTestId('note-hold:n1'));
    await fireEvent.press(screen.getByTestId('note-action-react'));
    await fireEvent.press(screen.getByTestId('note-react:n1:heart'));

    expect(react).toHaveBeenCalledWith('n1', 'heart');
    expect(screen.getByTestId('note-reaction-palette')).toBeTruthy();
    expect(screen.getByTestId('note-reactions-error')).toBeTruthy();
  });

  it('copies the note body from the hold menu and confirms with a toast', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [NOTE] }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    await fireEvent.press(screen.getByTestId('note-hold:n1'));
    await fireEvent.press(screen.getByTestId('note-action-copy'));

    await waitFor(() =>
      expect(Clipboard.setStringAsync).toHaveBeenCalledWith('memorize this'),
    );
    expect(screen.getByText('Note copied')).toBeTruthy();
    expect(screen.queryByTestId('note-action-menu')).toBeNull();
  });

  it('shows the ayah card, separator and message list in one transcript scroller by default', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [NOTE] }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    const scroller = screen.getByTestId('notes-panel-scroll');
    expect(within(scroller).getByTestId('notes-ayah-section')).toBeTruthy();
    const ayahCard = within(scroller).getByTestId('notes-ayah-card');
    expect(within(ayahCard).getByTestId('notes-ayah')).toBeTruthy();
    expect(within(ayahCard).getByTestId('notes-ayah-expanded')).toBeTruthy();
    expect(within(ayahCard).getByTestId('notes-ayah-badge')).toHaveTextContent(
      '2 · 255',
    );
    expect(within(scroller).getByTestId('notes-list-section')).toBeTruthy();
    expect(within(scroller).getByTestId('notes-list')).toBeTruthy();
    expect(within(scroller).getByTestId('notes-footer-spacer')).toBeTruthy();
    expect(screen.queryByTestId('notes-list-toggle')).toBeNull();
  });

  it('shows the ayah card as a full non-collapsible card with no toggle', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [NOTE] }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    expect(screen.queryByTestId('notes-ayah-toggle')).toBeNull();
    expect(screen.queryByTestId('notes-ayah-scroll')).toBeNull();
    expect(
      screen.getByTestId('ayah-block:quran').props.numberOfLines,
    ).toBeUndefined();
  });

  it('shows the older-notes spinner only while a lazy page is loading', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller(
        { status: 'ready', data: [NOTE] },
        { hasOlder: true, isLoadingOlder: true },
      ),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    expect(screen.getByTestId('notes-older-loader')).toBeTruthy();
  });

  it('renders no separator between the controls and the note list', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [NOTE] }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    expect(screen.queryByTestId('notes-ayah-separator')).toBeNull();
  });

  it('shows the surah name and ayah number in a badge above the ayah without a heading or medallion', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [NOTE] }),
    );

    await renderPanel(
      <NotesPanel namespace="guest" ayah={AYAH} surahName="Al-Baqarah" />,
    );

    expect(screen.getByTestId('notes-ayah-badge')).toHaveTextContent(
      'Al-Baqarah · 255',
    );
    expect(screen.queryByTestId('notes-ayah-toggle')).toBeNull();
    expect(screen.queryByText('Ayah')).toBeNull();
    expect(
      screen.queryByTestId('ayah-medallion', {
        includeHiddenElements: true,
      }),
    ).toBeNull();
    expect(screen.getByTestId('ayah-block:quran').props.children).toContain(
      'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ',
    );
  });

  it('pins the composer in a footer outside the transcript scroller', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [NOTE] }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    const scroll = screen.getByTestId('notes-panel-scroll');
    const footer = screen.getByTestId('notes-footer');

    expect(within(scroll).queryByTestId('note-composer-input')).toBeNull();
    expect(within(scroll).queryByTestId('notes-footer')).toBeNull();
    expect(screen.getByTestId('notes-composer-glass')).toBeTruthy();
    expect(within(footer).getByTestId('note-composer-input')).toBeTruthy();
    expect(screen.queryByTestId('notes-add')).toBeNull();
  });

  it('sends trimmed composer text through the PanelUI input and clears the draft on success', async () => {
    const add = jest.fn(async () => NOTE);
    mockUseAyahNotes.mockReturnValue(controller({ status: 'empty' }, { add }));

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    await typeAndSend('  new note  ');

    await waitFor(() => expect(add).toHaveBeenCalledWith('new note'));
    await waitFor(() =>
      expect(screen.getByTestId('note-composer-input').props.value).toBe(''),
    );
    expect(screen.queryByTestId('note-editor')).toBeNull();
  });

  it('keeps the composer draft and shows an error when the send fails', async () => {
    const add = jest.fn(async () => {
      throw new Error('disk full');
    });
    mockUseAyahNotes.mockReturnValue(
      controller(
        { status: 'empty' },
        { add, addError: new Error('disk full') },
      ),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    await typeAndSend('keep me');

    await waitFor(() => expect(add).toHaveBeenCalledWith('keep me'));
    expect(screen.getByTestId('note-composer-input').props.value).toBe(
      'keep me',
    );
    expect(screen.getByTestId('notes-action-error')).toHaveTextContent(
      'The note action failed. Try again.',
    );
    expect(screen.queryByTestId('note-editor')).toBeNull();
  });

  it('disables sending for a blank draft', async () => {
    const add = jest.fn(async () => NOTE);
    mockUseAyahNotes.mockReturnValue(controller({ status: 'empty' }, { add }));

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    await fireEvent.changeText(
      screen.getByTestId('note-composer-input'),
      '   ',
    );

    expect(add).not.toHaveBeenCalled();
    expect(
      screen.getByTestId('note-composer-submit').props.accessibilityState,
    ).toEqual({ disabled: true });
  });

  it('edits the reader own note from the dialog', async () => {
    const update = jest.fn(async (id: string, text: string) => ({
      ...NOTE,
      id,
      text,
    }));
    mockUseAyahNotes.mockReturnValue(
      controller(
        { status: 'ready', data: [{ ...NOTE, authorId: 'uid-a' }] },
        { update },
      ),
    );

    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('note-hold:n1'));
    await fireEvent.press(screen.getByTestId('note-action-edit'));

    expect(screen.getByTestId('note-editor-text').props.value).toBe(
      'memorize this',
    );

    await fireEvent.changeText(
      screen.getByTestId('note-editor-text'),
      'edited',
    );
    await fireEvent.press(screen.getByTestId('note-editor-submit'));

    expect(update).toHaveBeenCalledWith('n1', 'edited');
    await waitFor(() => expect(screen.queryByTestId('note-editor')).toBeNull());
  });

  it('keeps the editor open with the draft and an error when the edit fails', async () => {
    const update = jest.fn(async () => {
      throw new Error('offline');
    });
    mockUseAyahNotes.mockReturnValue(
      controller(
        { status: 'ready', data: [{ ...NOTE, authorId: 'uid-a' }] },
        { update, addError: new Error('offline') },
      ),
    );

    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('note-hold:n1'));
    await fireEvent.press(screen.getByTestId('note-action-edit'));
    await fireEvent.changeText(
      screen.getByTestId('note-editor-text'),
      'keep the change',
    );
    await fireEvent.press(screen.getByTestId('note-editor-submit'));

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('n1', 'keep the change'),
    );
    expect(screen.getByTestId('note-editor')).toBeTruthy();
    expect(screen.getByTestId('note-editor-text').props.value).toBe(
      'keep the change',
    );
    expect(screen.getByTestId('note-editor-error')).toBeTruthy();
    expect(screen.queryByTestId('notes-action-error')).toBeNull();
  });

  it('deletes the reader own note after an inline confirmation', async () => {
    const remove = jest.fn(async () => undefined);
    mockUseAyahNotes.mockReturnValue(
      controller(
        { status: 'ready', data: [{ ...NOTE, authorId: 'uid-a' }] },
        { remove },
      ),
    );

    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('note-hold:n1'));
    await fireEvent.press(screen.getByTestId('note-action-delete'));

    expect(screen.getByTestId('note-delete-confirm')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('note-delete-confirm-button'));

    expect(remove).toHaveBeenCalledWith('n1');
    await waitFor(() =>
      expect(screen.queryByTestId('note-action-menu')).toBeNull(),
    );
  });

  it('lets a leader hide another member note and badge a hidden one', async () => {
    const setHidden = jest.fn(async (id: string, hidden: boolean) => ({
      ...SHARED,
      id,
      hidden,
    }));
    mockUseAyahNotes.mockReturnValue(
      controller(
        {
          status: 'ready',
          data: [SHARED, { ...SHARED, id: 'shared-2', hidden: true }],
        },
        { setHidden },
      ),
    );

    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        groups={[TAJWEED]}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('notes-scope-shared'));

    expect(screen.getByTestId('notes-hidden-hint')).toHaveTextContent(
      'Hidden notes are visible to leaders only.',
    );
    expect(screen.getByTestId('note-hidden:shared-2')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('note-hold:shared-1'));

    expect(screen.queryByTestId('note-action-edit')).toBeNull();
    expect(screen.queryByTestId('note-action-delete')).toBeNull();
    expect(screen.getByTestId('note-action-hide')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('note-action-hide'));

    expect(setHidden).toHaveBeenCalledWith('shared-1', true);
  });

  it('shows unhide for an already hidden note', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [{ ...SHARED, hidden: true }] }),
    );

    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        groups={[TAJWEED]}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('notes-scope-shared'));
    await fireEvent.press(screen.getByTestId('note-hold:shared-1'));

    expect(screen.getByTestId('note-hidden:shared-1')).toBeTruthy();
    expect(screen.getByTestId('note-action-unhide')).toBeTruthy();
  });

  it('denies a member the moderation and foreign-edit actions', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [SHARED] }),
    );

    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        groups={[HALQA]}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('notes-scope-shared'));
    await fireEvent.press(screen.getByTestId('note-hold:shared-1'));

    expect(screen.queryByTestId('note-action-hide')).toBeNull();
    expect(screen.queryByTestId('note-action-unhide')).toBeNull();
    expect(screen.queryByTestId('note-action-edit')).toBeNull();
    expect(screen.queryByTestId('note-action-delete')).toBeNull();
    expect(screen.getByTestId('note-action-react')).toBeTruthy();
    expect(screen.getByTestId('note-action-copy')).toBeTruthy();
  });

  it('keeps personal notes author-owned with no moderation action', async () => {
    mockUseAyahNotes.mockReturnValue(
      controller({
        status: 'ready',
        data: [{ ...NOTE, authorId: 'uid-a', authorName: 'Account A' }],
      }),
    );

    await renderPanel(
      <NotesPanel
        namespace="user:uid-a"
        ayah={AYAH}
        groups={[TAJWEED]}
        author={{ id: 'uid-a', name: 'Account A' }}
      />,
    );

    await fireEvent.press(screen.getByTestId('note-hold:n1'));

    expect(screen.getByTestId('note-action-edit')).toBeTruthy();
    expect(screen.getByTestId('note-action-delete')).toBeTruthy();
    expect(screen.queryByTestId('note-action-hide')).toBeNull();
  });

  it('shows the ayah loading state immediately', async () => {
    mockAyahContent = { state: { status: 'pending' }, isFetching: true };
    mockUseAyahNotes.mockReturnValue(
      controller({ status: 'ready', data: [NOTE] }),
    );

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    expect(screen.getByTestId('notes-ayah')).toBeTruthy();
    expect(screen.getByTestId('notes-ayah-loading')).toBeTruthy();
  });

  it('shows the ayah error state and retries it', async () => {
    const retry = jest.fn();
    mockAyahContent = {
      state: {
        status: 'error',
        error: new Error('offline'),
        retry,
      },
      isFetching: false,
    };

    await renderPanel(<NotesPanel namespace="guest" ayah={AYAH} />);

    expect(screen.getByTestId('notes-ayah')).toBeTruthy();
    expect(screen.getByTestId('notes-ayah-error')).toBeTruthy();

    await fireEvent.press(screen.getByText('Try again'));
    expect(retry).toHaveBeenCalled();
  });
});
