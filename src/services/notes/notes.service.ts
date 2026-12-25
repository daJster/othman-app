import type { NoteReaction, QuranNote } from '@/core/domain/notes/notes';
import type { RequestOptions } from '@/platform/http';
import type { NotesRepository } from './notes.types';

export interface NotesService {
  list(
    namespace: string,
    scope: 'personal' | 'shared',
    groupId: string | null,
    options?: RequestOptions,
  ): Promise<QuranNote[]>;
  /** Persists a note that the caller already created with a stable id. */
  save(namespace: string, note: QuranNote): Promise<QuranNote>;
  /** Changes the text of an existing note (author only). */
  update(namespace: string, id: string, text: string): Promise<QuranNote>;
  /** Removes an existing note (author only). */
  remove(namespace: string, id: string): Promise<void>;
  /** Hides or restores a shared note (group leader only). */
  setHidden(namespace: string, id: string, hidden: boolean): Promise<QuranNote>;
  /** Sets, replaces or clears the viewer reaction on a visible note. */
  react(
    namespace: string,
    id: string,
    reaction: NoteReaction | null,
  ): Promise<QuranNote>;
}

/**
 * Note use-cases over an injected repository.
 *
 * A factory, like the other services: tests inject an in-memory repository and
 * this file stays independent of AsyncStorage.
 */
export function createNotesService(repository: NotesRepository): NotesService {
  return {
    list: (namespace, scope, groupId, options) =>
      repository.list(namespace, scope, groupId, options),

    async save(namespace, note) {
      await repository.save(namespace, note);

      return note;
    },

    update: (namespace, id, text) => repository.update(namespace, id, text),

    remove: (namespace, id) => repository.remove(namespace, id),

    setHidden: (namespace, id, hidden) =>
      repository.setHidden(namespace, id, hidden),

    react: (namespace, id, reaction) =>
      repository.react(namespace, id, reaction),
  };
}
