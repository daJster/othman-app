import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import type { NoteAyah, QuranNote } from '@/core/domain/notes/notes';
import {
  EMPTY_NOTE_REACTIONS,
  withNoteReaction,
} from '@/core/domain/notes/notes';
import { useAyahNotes } from '../use-notes';
import { notesService } from '@/services/notes';
import { queryKeys } from '@/services/query';

/**
 * Notes query + optimistic write.
 *
 * The service is mocked at its barrel: persistence is covered by the
 * repository tests. What matters here is the cache contract — namespace/ayah
 * isolation, an addition that is visible before the write resolves, a rollback
 * on failure, and a retry that reuses the note's identity instead of creating a
 * duplicate.
 */

jest.mock('@/services/notes', () => ({
  notesService: {
    list: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    setHidden: jest.fn(),
    react: jest.fn(),
  },
}));

const service = notesService as unknown as {
  list: jest.Mock;
  save: jest.Mock;
  update: jest.Mock;
  remove: jest.Mock;
  setHidden: jest.Mock;
  react: jest.Mock;
};

const AYAH: NoteAyah = { surah: 1, ayah: 1, absoluteNumber: 1 };
const OTHER_AYAH: NoteAyah = { surah: 2, ayah: 255, absoluteNumber: 262 };

const NOTE: QuranNote = {
  id: 'n1',
  ayah: AYAH,
  text: 'first',
  createdAt: 1_700_000_000_000,
  scope: 'personal',
  groupId: null,
  authorId: null,
  authorName: null,
  hidden: false,
  reactions: EMPTY_NOTE_REACTIONS,
};

function makeClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: 0 },
    },
  });
}

function makeWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

let client: QueryClient;
let stored: QuranNote[];

beforeEach(() => {
  jest.clearAllMocks();
  client = makeClient();
  stored = [];
  service.list.mockImplementation(async () => stored);
  service.save.mockImplementation(async (_namespace, note: QuranNote) => {
    stored = [...stored.filter((row) => row.id !== note.id), note];

    return note;
  });
  service.update.mockImplementation(
    async (_namespace: string, id: string, text: string) => {
      const current = stored.find((row) => row.id === id) ?? NOTE;
      const next = { ...current, id, text };

      stored = stored.map((row) => (row.id === id ? next : row));

      return next;
    },
  );
  service.remove.mockImplementation(async (_namespace: string, id: string) => {
    stored = stored.filter((row) => row.id !== id);
  });
  service.setHidden.mockImplementation(
    async (_namespace: string, id: string, hidden: boolean) => {
      const current = stored.find((row) => row.id === id) ?? NOTE;
      const next = { ...current, id, hidden };

      stored = stored.map((row) => (row.id === id ? next : row));

      return next;
    },
  );
  service.react.mockImplementation(
    async (
      _namespace: string,
      id: string,
      reaction: 'heart' | 'benefit' | 'ameen' | null,
    ) => {
      const current = stored.find((row) => row.id === id) ?? NOTE;
      const next = {
        ...current,
        id,
        reactions: withNoteReaction(current.reactions, reaction),
      };

      stored = stored.map((row) => (row.id === id ? next : row));

      return next;
    },
  );
});

afterEach(() => {
  client.clear();
});

describe('useAyahNotes', () => {
  it('reports pending, then empty and ready for the selected ayah only', async () => {
    service.list.mockResolvedValue([
      NOTE,
      { ...NOTE, id: 'n2', ayah: OTHER_AYAH },
    ]);

    const { result } = await renderHook(() => useAyahNotes('guest', AYAH), {
      wrapper: makeWrapper(client),
    });

    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    if (result.current.state.status !== 'ready') throw new Error('unreachable');

    expect(result.current.state.data).toEqual([NOTE]);
    expect(service.list).toHaveBeenCalledWith(
      'guest',
      'personal',
      null,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('reports empty when the ayah has no notes', async () => {
    const { result } = await renderHook(() => useAyahNotes('guest', AYAH), {
      wrapper: makeWrapper(client),
    });

    await waitFor(() => expect(result.current.state.status).toBe('empty'));
  });

  it('orders notes newest first and lazily reveals older pages', async () => {
    const rows = [1, 2, 3, 4].map((index) => ({
      ...NOTE,
      id: `n${index}`,
      text: `note ${index}`,
      createdAt: 1_700_000_000_000 + index * 1_000,
    }));
    service.list.mockResolvedValue(rows);

    const { result } = await renderHook(() => useAyahNotes('guest', AYAH), {
      wrapper: makeWrapper(client),
    });

    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    if (result.current.state.status !== 'ready') throw new Error('unreachable');

    expect(result.current.state.data.map((note) => note.id)).toEqual([
      'n4',
      'n3',
      'n2',
    ]);
    expect(result.current.hasOlder).toBe(true);
    expect(result.current.isLoadingOlder).toBe(false);

    await act(async () => {
      result.current.loadOlder();
    });

    expect(result.current.isLoadingOlder).toBe(true);
    await waitFor(() => expect(result.current.isLoadingOlder).toBe(false), {
      timeout: 1_500,
    });
    if (result.current.state.status !== 'ready') throw new Error('unreachable');
    expect(result.current.state.data.map((note) => note.id)).toEqual([
      'n4',
      'n3',
      'n2',
      'n1',
    ]);
    expect(result.current.hasOlder).toBe(false);
  });

  it('keeps each namespace in its own cache entry', async () => {
    const wrapper = makeWrapper(client);
    service.list.mockResolvedValueOnce([]);

    const a = await renderHook(() => useAyahNotes('user:a', AYAH), { wrapper });
    await waitFor(() => expect(a.result.current.state.status).toBe('empty'));

    service.list.mockResolvedValue([{ ...NOTE, id: 'b1', text: 'b note' }]);
    const b = await renderHook(() => useAyahNotes('user:b', AYAH), { wrapper });
    await waitFor(() => expect(b.result.current.state.status).toBe('ready'));

    // The second read did not reuse the first namespace's cached empty list.
    expect(service.list).toHaveBeenCalledTimes(2);
    expect(service.list).toHaveBeenLastCalledWith(
      'user:b',
      'personal',
      null,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(
      client.getQueryData(
        queryKeys.notes.byAyah('user:a', 'personal', null, 1),
      ),
    ).toEqual([]);
    expect(
      client.getQueryData(
        queryKeys.notes.byAyah('user:b', 'personal', null, 1),
      ),
    ).toEqual([{ ...NOTE, id: 'b1', text: 'b note' }]);
  });

  it('shows an optimistic note before the write resolves', async () => {
    let resolveSave: (note: QuranNote) => void = () => undefined;
    const gate = new Promise<QuranNote>((resolve) => {
      resolveSave = resolve;
    });

    service.save.mockReturnValue(gate);

    const { result } = await renderHook(() => useAyahNotes('guest', AYAH), {
      wrapper: makeWrapper(client),
    });
    await waitFor(() => expect(result.current.state.status).toBe('empty'));

    let write: Promise<QuranNote> | null = null;
    await act(async () => {
      write = result.current.add('  memorize  ');
    });

    // Still pending, but the row is already in the list.
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    if (result.current.state.status !== 'ready') throw new Error('unreachable');
    expect(result.current.state.data).toHaveLength(1);
    expect(result.current.state.data[0]).toMatchObject({
      ayah: AYAH,
      text: 'memorize',
    });

    const optimistic =
      result.current.state.status === 'ready'
        ? result.current.state.data[0]
        : NOTE;

    await act(async () => {
      resolveSave(optimistic);
      await write;
    });

    await waitFor(() => expect(result.current.isSaving).toBe(false));
    expect(service.save).toHaveBeenCalledWith(
      'guest',
      expect.objectContaining({ text: 'memorize' }),
    );
  });

  it('rolls back a rejected write and retries with the same id', async () => {
    service.save.mockRejectedValueOnce(new Error('disk full'));

    const { result } = await renderHook(() => useAyahNotes('guest', AYAH), {
      wrapper: makeWrapper(client),
    });
    await waitFor(() => expect(result.current.state.status).toBe('empty'));

    await act(async () => {
      await expect(result.current.add('retry me')).rejects.toThrow('disk full');
    });

    // The failed row is gone, and the failure is exposed for the composer.
    expect(result.current.state.status).toBe('empty');
    expect(result.current.addError).toBeInstanceOf(Error);

    await act(async () => {
      await result.current.add('retry me');
    });

    const first = service.save.mock.calls[0][1] as QuranNote;
    const second = service.save.mock.calls[1][1] as QuranNote;

    expect(second.id).toBe(first.id);
    expect(second.text).toBe(first.text);
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
  });

  it('does not show a write started for one account under another account', async () => {
    let resolveSave: (note: QuranNote) => void = () => undefined;
    const gate = new Promise<QuranNote>((resolve) => {
      resolveSave = resolve;
    });

    service.save.mockReturnValue(gate);

    const wrapper = makeWrapper(client);
    const { result, rerender } = await renderHook(
      (props: { namespace: string }) => useAyahNotes(props.namespace, AYAH),
      { wrapper, initialProps: { namespace: 'user:a' } },
    );
    await waitFor(() => expect(result.current.state.status).toBe('empty'));

    let write: Promise<QuranNote> | null = null;
    await act(async () => {
      write = result.current.add('account a note');
    });
    await waitFor(() => expect(result.current.state.status).toBe('ready'));

    // The account changes while the write is still in flight.
    await rerender({ namespace: 'user:b' });
    await waitFor(() => expect(result.current.state.status).toBe('empty'));

    const optimistic = client.getQueryData<QuranNote[]>(
      queryKeys.notes.byAyah('user:a', 'personal', null, 1),
    );

    expect(optimistic).toHaveLength(1);

    await act(async () => {
      resolveSave(optimistic?.[0] ?? NOTE);
      await write;
    });

    // The other account's list never inherits the first account's note.
    expect(result.current.state.status).toBe('empty');
    expect(
      client.getQueryData(
        queryKeys.notes.byAyah('user:b', 'personal', null, 1),
      ),
    ).toEqual([]);
  });

  it('does not carry a failed note identity to a different ayah', async () => {
    service.save.mockRejectedValueOnce(new Error('disk full'));

    const wrapper = makeWrapper(client);
    const { result, rerender } = await renderHook(
      (props: { ayah: NoteAyah }) => useAyahNotes('guest', props.ayah),
      { wrapper, initialProps: { ayah: AYAH } },
    );
    await waitFor(() => expect(result.current.state.status).toBe('empty'));

    await act(async () => {
      await expect(result.current.add('same text')).rejects.toThrow(
        'disk full',
      );
    });

    await rerender({ ayah: OTHER_AYAH });
    await waitFor(() => expect(result.current.state.status).toBe('empty'));

    await act(async () => {
      await result.current.add('same text');
    });

    const notes = service.save.mock.calls.map((call) => call[1] as QuranNote);

    expect(notes[0].ayah).toEqual(AYAH);
    expect(notes[1].ayah).toEqual(OTHER_AYAH);
    expect(notes[1].id).not.toBe(notes[0].id);
  });

  it('keeps shared lists apart by organization', async () => {
    const wrapper = makeWrapper(client);
    service.list.mockResolvedValueOnce([]);

    const halqa = await renderHook(
      () => useAyahNotes('user:a', AYAH, 'shared', 'halqa-othman', null),
      { wrapper },
    );
    await waitFor(() =>
      expect(halqa.result.current.state.status).toBe('empty'),
    );

    service.list.mockResolvedValue([
      { ...NOTE, id: 'tajweed-1', scope: 'shared', groupId: 'jamiyat-tajweed' },
    ]);
    const tajweed = await renderHook(
      () => useAyahNotes('user:a', AYAH, 'shared', 'jamiyat-tajweed', null),
      { wrapper },
    );
    await waitFor(() =>
      expect(tajweed.result.current.state.status).toBe('ready'),
    );

    expect(service.list).toHaveBeenLastCalledWith(
      'user:a',
      'shared',
      'jamiyat-tajweed',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(
      client.getQueryData(
        queryKeys.notes.byAyah('user:a', 'shared', 'halqa-othman', 1),
      ),
    ).toEqual([]);
    expect(
      client.getQueryData(
        queryKeys.notes.byAyah('user:a', 'shared', 'jamiyat-tajweed', 1),
      ),
    ).toHaveLength(1);
  });

  it('edits a note optimistically and reconciles to the stored text', async () => {
    stored = [NOTE];

    let resolveUpdate: (note: QuranNote) => void = () => undefined;
    const gate = new Promise<QuranNote>((resolve) => {
      resolveUpdate = resolve;
    });
    service.update.mockReturnValueOnce(gate);

    const { result } = await renderHook(() => useAyahNotes('guest', AYAH), {
      wrapper: makeWrapper(client),
    });
    await waitFor(() => expect(result.current.state.status).toBe('ready'));

    let write: Promise<QuranNote> | null = null;
    await act(async () => {
      write = result.current.update('n1', 'edited');
    });

    await waitFor(() => {
      if (result.current.state.status !== 'ready') {
        throw new Error('unreachable');
      }
      expect(result.current.state.data[0].text).toBe('edited');
    });

    await act(async () => {
      stored = [{ ...NOTE, text: 'edited' }];
      resolveUpdate({ ...NOTE, text: 'edited' });
      await write;
    });

    expect(service.update).toHaveBeenCalledWith('guest', 'n1', 'edited');
    if (result.current.state.status !== 'ready') throw new Error('unreachable');
    expect(result.current.state.data[0].text).toBe('edited');
  });

  it('rolls back a rejected edit', async () => {
    stored = [NOTE];
    service.update.mockRejectedValueOnce(new Error('no permission'));

    const { result } = await renderHook(() => useAyahNotes('guest', AYAH), {
      wrapper: makeWrapper(client),
    });
    await waitFor(() => expect(result.current.state.status).toBe('ready'));

    await act(async () => {
      await expect(result.current.update('n1', 'edited')).rejects.toThrow(
        'no permission',
      );
    });

    if (result.current.state.status !== 'ready') throw new Error('unreachable');
    expect(result.current.state.data[0].text).toBe('first');
    await waitFor(() => expect(result.current.addError).toBeInstanceOf(Error));
  });

  it('removes a note optimistically and rolls the row back on failure', async () => {
    stored = [NOTE];
    const remove = service.remove as jest.Mock;

    let rejectRemove: (error: Error) => void = () => undefined;
    const gate = new Promise<void>((_resolve, reject) => {
      rejectRemove = reject;
    });
    remove.mockReturnValueOnce(gate);

    const { result } = await renderHook(() => useAyahNotes('guest', AYAH), {
      wrapper: makeWrapper(client),
    });
    await waitFor(() => expect(result.current.state.status).toBe('ready'));

    let write!: Promise<void>;
    await act(async () => {
      write = result.current.remove('n1');
    });

    // The optimistic row is gone before the server answers.
    await waitFor(() => expect(result.current.state.status).toBe('empty'));

    await act(async () => {
      rejectRemove(new Error('no permission'));
      await write.catch(() => undefined);
    });

    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    expect(service.remove).toHaveBeenCalledWith('guest', 'n1');
  });

  it('sets, replaces and clears a reaction optimistically', async () => {
    stored = [NOTE];

    let resolveReact: (note: QuranNote) => void = () => undefined;
    const gate = new Promise<QuranNote>((resolve) => {
      resolveReact = resolve;
    });
    service.react.mockReturnValueOnce(gate);

    const { result } = await renderHook(() => useAyahNotes('guest', AYAH), {
      wrapper: makeWrapper(client),
    });
    await waitFor(() => expect(result.current.state.status).toBe('ready'));

    let write: Promise<QuranNote> | null = null;
    await act(async () => {
      write = result.current.react('n1', 'heart');
    });

    await waitFor(() => {
      if (result.current.state.status !== 'ready') {
        throw new Error('unreachable');
      }
      expect(result.current.state.data[0].reactions.heart).toEqual({
        count: 1,
        mine: true,
      });
    });

    await act(async () => {
      stored = [
        {
          ...NOTE,
          reactions: withNoteReaction(EMPTY_NOTE_REACTIONS, 'heart'),
        },
      ];
      resolveReact(stored[0]);
      await write;
    });

    expect(service.react).toHaveBeenCalledWith('guest', 'n1', 'heart');
    await waitFor(() => {
      if (result.current.state.status !== 'ready') {
        throw new Error('unreachable');
      }
      expect(result.current.state.data[0].reactions.heart).toEqual({
        count: 1,
        mine: true,
      });
    });

    let replaced!: QuranNote;
    await act(async () => {
      replaced = await result.current.react('n1', 'benefit');
    });
    expect(service.react).toHaveBeenLastCalledWith('guest', 'n1', 'benefit');
    expect(replaced.reactions).toEqual({
      heart: { count: 0, mine: false },
      benefit: { count: 1, mine: true },
      ameen: { count: 0, mine: false },
    });

    let cleared!: QuranNote;
    await act(async () => {
      cleared = await result.current.react('n1', null);
    });
    expect(service.react).toHaveBeenLastCalledWith('guest', 'n1', null);
    expect(cleared.reactions).toEqual(EMPTY_NOTE_REACTIONS);
  });

  it('rolls back a rejected reaction', async () => {
    const heart = {
      ...NOTE,
      reactions: withNoteReaction(EMPTY_NOTE_REACTIONS, 'heart'),
    };
    stored = [heart];
    service.react.mockRejectedValueOnce(new Error('not allowed'));

    const { result } = await renderHook(() => useAyahNotes('user:a', AYAH), {
      wrapper: makeWrapper(client),
    });
    await waitFor(() => expect(result.current.state.status).toBe('ready'));

    await act(async () => {
      await expect(result.current.react('n1', 'ameen')).rejects.toThrow(
        'not allowed',
      );
    });

    await waitFor(() => {
      if (result.current.state.status !== 'ready') {
        throw new Error('unreachable');
      }
      expect(result.current.state.data[0].reactions).toEqual(heart.reactions);
      expect(result.current.addError).toBeInstanceOf(Error);
    });
  });

  it('toggles the hidden flag optimistically and rolls it back on failure', async () => {
    stored = [{ ...NOTE, scope: 'shared', groupId: 'halqa-othman' }];
    service.setHidden.mockRejectedValueOnce(new Error('not a leader'));

    const { result } = await renderHook(
      () => useAyahNotes('user:a', AYAH, 'shared', 'halqa-othman', null),
      { wrapper: makeWrapper(client) },
    );
    await waitFor(() => expect(result.current.state.status).toBe('ready'));

    await act(async () => {
      await expect(result.current.setHidden('n1', true)).rejects.toThrow(
        'not a leader',
      );
    });

    if (result.current.state.status !== 'ready') throw new Error('unreachable');
    expect(result.current.state.data[0].hidden).toBe(false);
    expect(service.setHidden).toHaveBeenCalledWith('user:a', 'n1', true);
  });
});
