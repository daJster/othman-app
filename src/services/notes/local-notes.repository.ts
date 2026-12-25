import {
  EMPTY_NOTES,
  notesIn,
  parseNoteReactions,
  parseNotesPayload,
  withNote,
  withNoteReaction,
  withoutNote,
} from '@/core/domain/notes/notes';
import type { StorageService } from '@/platform/storage';
import { STORAGE_KEYS } from '@/platform/storage';
import { NotesWriteError, type NotesRepository } from './notes.types';

/**
 * Local notes repository.
 *
 * One storage key holds every namespace, because notes are small and a
 * per-account key would need a key scheme the storage service does not model.
 * Reads parse through the domain validator, so a partially written or
 * hand-edited payload degrades to "no notes" instead of crashing the panel.
 *
 * A `setItem` that resolves `false` is a real failure (`storage.backend`
 * reports a rejected write that way), and it must reject: the panel's
 * optimistic row has to be rolled back.
 */
export function createLocalNotesRepository(
  storage: StorageService,
): NotesRepository {
  async function readPayload() {
    const raw = await storage.getItem<unknown>(
      STORAGE_KEYS.quranNotes,
      EMPTY_NOTES,
    );

    return parseNotesPayload(raw);
  }

  return {
    async list(namespace: string, scope: 'personal' | 'shared') {
      // Shared notes are a server/group capability. Device-local storage has no
      // group membership, so an offline shared read is honestly empty rather
      // than a personal list with the wrong label.
      if (scope === 'shared') return [];

      const payload = await readPayload();

      // A copy: the cached array must not be mutable through a caller.
      return notesIn(payload, namespace).map((note) => ({
        ...note,
        ayah: { ...note.ayah },
        reactions: parseNoteReactions(note.reactions),
      }));
    },

    async save(namespace: string, note) {
      if (note.scope === 'shared') throw new NotesWriteError();

      const payload = await readPayload();
      const next = withNote(payload, namespace, {
        ...note,
        reactions: parseNoteReactions(note.reactions),
      });
      const written = await storage.setItem(STORAGE_KEYS.quranNotes, next);

      if (!written) throw new NotesWriteError();
    },

    async update(namespace: string, id: string, text: string) {
      const payload = await readPayload();
      const note = notesIn(payload, namespace).find((row) => row.id === id);

      if (!note) throw new NotesWriteError('The note does not exist');

      const updated = { ...note, text: text.trim() };
      const next = withNote(payload, namespace, updated);
      const written = await storage.setItem(STORAGE_KEYS.quranNotes, next);

      if (!written) throw new NotesWriteError();

      return updated;
    },

    async remove(namespace: string, id: string) {
      const payload = await readPayload();
      const next = withoutNote(payload, namespace, id);
      const written = await storage.setItem(STORAGE_KEYS.quranNotes, next);

      if (!written) throw new NotesWriteError();
    },

    async setHidden() {
      // A device-local note cannot be shared, so there is nothing to moderate.
      throw new NotesWriteError('Only shared notes can be hidden');
    },

    async react(namespace: string, id: string, reaction) {
      const payload = await readPayload();
      const note = notesIn(payload, namespace).find((row) => row.id === id);

      if (!note) throw new NotesWriteError('The note does not exist');

      const updated = {
        ...note,
        reactions: withNoteReaction(note.reactions, reaction),
      };
      const next = withNote(payload, namespace, updated);
      const written = await storage.setItem(STORAGE_KEYS.quranNotes, next);

      if (!written) throw new NotesWriteError();

      return updated;
    },
  };
}
