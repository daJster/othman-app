import type { QuranNote } from '@/core/domain/notes/notes';
import { EMPTY_NOTE_REACTIONS } from '@/core/domain/notes/notes';
import type { BackendClient } from '@/platform/backend';
import { createBackendNotesRepository } from '../backend-notes.repository';
import { NotesWriteError } from '../notes.types';

/**
 * The backend notes repository has two behaviours that are easy to undo by
 * accident: a server failure falls back to the device so a reader keeps the
 * notes already there, and a *cancelled* read does not, because the reader has
 * left and nothing will use the result.
 *
 * Writes are server-first for a signed-in reader. Update/remove/hide forward the
 * note id and surface a failure as `NotesWriteError`, so the panel can roll the
 * optimistic row back. A guest keeps the device path.
 */

const NOTE: QuranNote = {
  id: 'n1',
  ayah: { surah: 2, ayah: 255, absoluteNumber: 262 },
  text: 'Ayat al-Kursi',
  createdAt: 1_700_000_000_000,
  scope: 'personal',
  groupId: null,
  authorId: 'uid-a',
  authorName: 'Account A',
  hidden: false,
  reactions: EMPTY_NOTE_REACTIONS,
};

const SHARED: QuranNote = {
  ...NOTE,
  scope: 'shared',
  groupId: 'halqa-othman',
};

function local(notes: QuranNote[] = []) {
  return {
    list: jest.fn(async () => notes),
    save: jest.fn(async () => undefined),
    update: jest.fn(async (_namespace: string, id: string, text: string) => ({
      ...NOTE,
      id,
      text,
    })),
    remove: jest.fn(async () => undefined),
    setHidden: jest.fn(
      async (_namespace: string, _id: string, _hidden: boolean) => {
        // Device notes cannot be shared, so the real repository refuses this.
        throw new NotesWriteError('Only shared notes can be hidden');
      },
    ),
    react: jest.fn(
      async (
        _namespace: string,
        id: string,
        reaction: 'heart' | 'benefit' | 'ameen' | null,
      ) => ({
        ...NOTE,
        id,
        reactions: {
          heart: {
            count: reaction === 'heart' ? 1 : 0,
            mine: reaction === 'heart',
          },
          benefit: {
            count: reaction === 'benefit' ? 1 : 0,
            mine: reaction === 'benefit',
          },
          ameen: {
            count: reaction === 'ameen' ? 1 : 0,
            mine: reaction === 'ameen',
          },
        },
      }),
    ),
  };
}

function backend(
  overrides: Partial<
    Record<
      | 'listNotes'
      | 'saveNote'
      | 'updateNote'
      | 'deleteNote'
      | 'setNoteHidden'
      | 'reactToNote',
      jest.Mock
    >
  > = {},
) {
  return {
    listNotes: jest.fn(async () => ({ notes: [NOTE] })),
    saveNote: jest.fn(async () => ({ note: NOTE })),
    updateNote: jest.fn(async (_id: string, text: string) => ({
      note: { ...NOTE, text },
    })),
    deleteNote: jest.fn(async () => undefined),
    setNoteHidden: jest.fn(async (_id: string, hidden: boolean) => ({
      note: { ...NOTE, hidden },
    })),
    reactToNote: jest.fn(
      async (_id: string, reaction: 'heart' | 'benefit' | 'ameen' | null) => ({
        note: {
          ...NOTE,
          reactions: {
            ...EMPTY_NOTE_REACTIONS,
            ...(reaction ? { [reaction]: { count: 1, mine: true } } : {}),
          },
        },
      }),
    ),
    ...overrides,
  } as unknown as BackendClient;
}

describe('createBackendNotesRepository', () => {
  describe('list', () => {
    it('reads a signed-in reader from the server and forwards the signal', async () => {
      const client = backend();
      const device = local();
      const repository = createBackendNotesRepository(device, client);
      const controller = new AbortController();

      await expect(
        repository.list('user:a', 'personal', null, {
          signal: controller.signal,
        }),
      ).resolves.toEqual([NOTE]);

      expect(client.listNotes).toHaveBeenCalledWith(
        { scope: 'personal' },
        { signal: controller.signal },
      );
      expect(device.list).not.toHaveBeenCalled();
    });

    it('forwards the active organization for a shared list', async () => {
      const client = backend();
      const repository = createBackendNotesRepository(local(), client);

      await repository.list('user:a', 'shared', 'jamiyat-tajweed');

      expect(client.listNotes).toHaveBeenCalledWith(
        { scope: 'shared', groupId: 'jamiyat-tajweed' },
        undefined,
      );
    });

    it('reads a guest from the device without a request', async () => {
      const client = backend();
      const device = local([NOTE]);
      const repository = createBackendNotesRepository(device, client);

      await expect(repository.list('guest', 'personal', null)).resolves.toEqual(
        [NOTE],
      );
      expect(client.listNotes).not.toHaveBeenCalled();
    });

    it('falls back to the device when the server fails', async () => {
      const client = backend({
        listNotes: jest.fn(async () => {
          throw new Error('offline');
        }),
      });
      const repository = createBackendNotesRepository(local([NOTE]), client);

      await expect(
        repository.list('user:a', 'personal', null),
      ).resolves.toEqual([NOTE]);
    });

    it('does not label private device notes as a shared list on failure', async () => {
      const client = backend({
        listNotes: jest.fn(async () => {
          throw new Error('offline');
        }),
      });
      const repository = createBackendNotesRepository(local([NOTE]), client);

      await expect(
        repository.list('user:a', 'shared', 'halqa-othman'),
      ).rejects.toThrow('offline');
    });

    it('rethrows a cancelled read instead of replacing it with device data', async () => {
      const controller = new AbortController();
      controller.abort();
      const client = backend({
        listNotes: jest.fn(async () => {
          throw new Error('aborted');
        }),
      });
      const repository = createBackendNotesRepository(local([NOTE]), client);

      await expect(
        repository.list('user:a', 'personal', null, {
          signal: controller.signal,
        }),
      ).rejects.toThrow('aborted');
    });
  });

  describe('save', () => {
    it('writes a signed-in reader to the server', async () => {
      const client = backend();
      const repository = createBackendNotesRepository(local(), client);

      await repository.save('user:a', NOTE);

      expect(client.saveNote).toHaveBeenCalledWith({
        id: NOTE.id,
        surah: 2,
        ayah: 255,
        absoluteNumber: 262,
        text: NOTE.text,
        createdAt: NOTE.createdAt,
        scope: 'personal',
        groupId: undefined,
      });
    });

    it('names the organization when saving a shared note', async () => {
      const client = backend();
      const repository = createBackendNotesRepository(local(), client);

      await repository.save('user:a', SHARED);

      expect(client.saveNote).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: 'shared',
          groupId: 'halqa-othman',
        }),
      );
    });

    it('throws NotesWriteError when the server rejects the write', async () => {
      const client = backend({
        saveNote: jest.fn(async () => {
          throw new Error('server said no');
        }),
      });
      const repository = createBackendNotesRepository(local(), client);

      await expect(repository.save('user:a', NOTE)).rejects.toBeInstanceOf(
        NotesWriteError,
      );
    });
  });

  describe('react', () => {
    it('forwards a signed-in reaction to the server', async () => {
      const client = backend();
      const repository = createBackendNotesRepository(local(), client);

      await expect(
        repository.react('user:a', 'n1', 'heart'),
      ).resolves.toMatchObject({
        id: 'n1',
        reactions: { heart: { count: 1, mine: true } },
      });
      expect(client.reactToNote).toHaveBeenCalledWith('n1', 'heart');

      await repository.react('user:a', 'n1', null);
      expect(client.reactToNote).toHaveBeenLastCalledWith('n1', null);
    });

    it('uses the device for a guest', async () => {
      const device = local();
      const client = backend();
      const repository = createBackendNotesRepository(device, client);

      await expect(
        repository.react('guest', 'n1', 'benefit'),
      ).resolves.toMatchObject({
        reactions: { benefit: { count: 1, mine: true } },
      });
      expect(device.react).toHaveBeenCalledWith('guest', 'n1', 'benefit');
      expect(client.reactToNote).not.toHaveBeenCalled();
    });

    it('surfaces a rejected server reaction as NotesWriteError', async () => {
      const client = backend({
        reactToNote: jest.fn(async () => {
          throw new Error('server said no');
        }),
      });
      const repository = createBackendNotesRepository(local(), client);

      await expect(
        repository.react('user:a', 'n1', 'ameen'),
      ).rejects.toBeInstanceOf(NotesWriteError);
    });
  });

  describe('update / remove / hide', () => {
    it('edits a signed-in note on the server', async () => {
      const client = backend();
      const repository = createBackendNotesRepository(local(), client);

      await expect(
        repository.update('user:a', 'n1', 'edited'),
      ).resolves.toMatchObject({ id: 'n1', text: 'edited' });
      expect(client.updateNote).toHaveBeenCalledWith('n1', 'edited');
    });

    it('removes a signed-in note on the server', async () => {
      const client = backend();
      const repository = createBackendNotesRepository(local(), client);

      await repository.remove('user:a', 'n1');

      expect(client.deleteNote).toHaveBeenCalledWith('n1');
    });

    it('hides a shared note on the server', async () => {
      const client = backend();
      const repository = createBackendNotesRepository(local(), client);

      await expect(
        repository.setHidden('user:a', 'n1', true),
      ).resolves.toMatchObject({ hidden: true });
      expect(client.setNoteHidden).toHaveBeenCalledWith('n1', true);
    });

    it('uses the device for a guest and refuses to hide there', async () => {
      const device = local([NOTE]);
      const client = backend();
      const repository = createBackendNotesRepository(device, client);

      await repository.update('guest', 'n1', 'edited');
      await repository.remove('guest', 'n1');

      expect(device.update).toHaveBeenCalledWith('guest', 'n1', 'edited');
      expect(device.remove).toHaveBeenCalledWith('guest', 'n1');
      expect(client.updateNote).not.toHaveBeenCalled();

      await expect(
        repository.setHidden('guest', 'n1', true),
      ).rejects.toBeInstanceOf(NotesWriteError);
    });

    it.each(['updateNote', 'deleteNote', 'setNoteHidden'] as const)(
      'surfaces a rejected %s as NotesWriteError',
      async (method) => {
        const client = backend({
          [method]: jest.fn(async () => {
            throw new Error('server said no');
          }),
        });
        const repository = createBackendNotesRepository(local(), client);

        if (method === 'updateNote') {
          await expect(
            repository.update('user:a', 'n1', 'edited'),
          ).rejects.toBeInstanceOf(NotesWriteError);
        } else if (method === 'deleteNote') {
          await expect(
            repository.remove('user:a', 'n1'),
          ).rejects.toBeInstanceOf(NotesWriteError);
        } else {
          await expect(
            repository.setHidden('user:a', 'n1', true),
          ).rejects.toBeInstanceOf(NotesWriteError);
        }
      },
    );
  });
});
