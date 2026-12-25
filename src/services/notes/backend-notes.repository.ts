import type { QuranNote } from '@/core/domain/notes/notes';
import { backendClient } from '@/platform/backend';
import type { BackendClient } from '@/platform/backend';
import type { RequestOptions } from '@/platform/http';
import { NotesWriteError, type NotesRepository } from './notes.types';

/**
 * Notes repository backed by the mock server, with a local fallback for the
 * guest namespace.
 *
 * Notes are the one piece of reader data that is still device-local for a guest
 * (D7). In mock-backend mode a signed-in reader's notes go to the server so the
 * CRUD surface can be exercised end-to-end; a signed-out reader keeps the
 * device behaviour, because the server correctly rejects anonymous writes and
 * losing a guest's note would be worse than not syncing it.
 *
 * Shared lists have no local equivalent. When the server cannot be reached the
 * personal list falls back to the device, while a shared list surfaces its
 * error instead of relabelling private rows as the group's.
 */

function uidFromNamespace(namespace: string): string | null {
  return namespace.startsWith('user:') ? namespace.slice('user:'.length) : null;
}

function writeError(error: unknown): NotesWriteError {
  return error instanceof NotesWriteError
    ? error
    : new NotesWriteError('The note could not be saved on the server');
}

export function createBackendNotesRepository(
  local: NotesRepository,
  client: BackendClient = backendClient,
): NotesRepository {
  return {
    async list(
      namespace: string,
      scope: 'personal' | 'shared',
      groupId: string | null,
      options?: RequestOptions,
    ): Promise<QuranNote[]> {
      if (!uidFromNamespace(namespace)) {
        return local.list(namespace, scope, groupId);
      }

      try {
        const { notes } = await client.listNotes(
          { scope, groupId: groupId ?? undefined },
          options,
        );

        return notes;
      } catch (error) {
        // A cancelled read is not an outage: the reader has left, so there is
        // nothing to fall back to and no reason to read the device.
        if (options?.signal?.aborted) throw error;

        if (scope === 'shared') throw error;

        return local.list(namespace, 'personal', null);
      }
    },

    async save(namespace: string, note: QuranNote): Promise<void> {
      if (!uidFromNamespace(namespace)) {
        await local.save(namespace, note);

        return;
      }

      try {
        // The mock server is idempotent by id, matching the app's retry model.
        await client.saveNote({
          id: note.id,
          surah: note.ayah.surah,
          ayah: note.ayah.ayah,
          absoluteNumber: note.ayah.absoluteNumber,
          text: note.text,
          createdAt: note.createdAt,
          scope: note.scope,
          groupId: note.groupId ?? undefined,
        });
      } catch (error) {
        throw writeError(error);
      }
    },

    async update(
      namespace: string,
      id: string,
      text: string,
    ): Promise<QuranNote> {
      if (!uidFromNamespace(namespace)) {
        return local.update(namespace, id, text);
      }

      try {
        const { note } = await client.updateNote(id, text);

        return note;
      } catch (error) {
        throw writeError(error);
      }
    },

    async remove(namespace: string, id: string): Promise<void> {
      if (!uidFromNamespace(namespace)) {
        await local.remove(namespace, id);

        return;
      }

      try {
        await client.deleteNote(id);
      } catch (error) {
        throw writeError(error);
      }
    },

    async setHidden(
      namespace: string,
      id: string,
      hidden: boolean,
    ): Promise<QuranNote> {
      if (!uidFromNamespace(namespace)) {
        return local.setHidden(namespace, id, hidden);
      }

      try {
        const { note } = await client.setNoteHidden(id, hidden);

        return note;
      } catch (error) {
        throw writeError(error);
      }
    },

    async react(namespace: string, id: string, reaction): Promise<QuranNote> {
      if (!uidFromNamespace(namespace)) {
        return local.react(namespace, id, reaction);
      }

      try {
        const { note } = await client.reactToNote(id, reaction);

        return note;
      } catch (error) {
        throw writeError(error);
      }
    },
  };
}
