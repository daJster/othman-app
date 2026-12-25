import type { NoteReaction, QuranNote } from '@/core/domain/notes/notes';
import type { RequestOptions } from '@/platform/http';

/**
 * Note persistence contract.
 *
 * `namespace` is passed on every call rather than held by the repository: the
 * same repository serves every account on the device, and a repository that
 * remembered "the current user" would be one stale closure away from writing
 * account A's note into account B's list.
 */
export interface NotesRepository {
  /** Reads take `RequestOptions` so a left screen cancels a server read. */
  list(
    namespace: string,
    scope: 'personal' | 'shared',
    groupId: string | null,
    options?: RequestOptions,
  ): Promise<QuranNote[]>;
  /** Idempotent by note id, so a retried save cannot duplicate. */
  save(namespace: string, note: QuranNote): Promise<void>;
  /** Author-only text change; rejects when the note is not in the list. */
  update(namespace: string, id: string, text: string): Promise<QuranNote>;
  /** Author-only removal. */
  remove(namespace: string, id: string): Promise<void>;
  /** Leader-only moderation of a shared note. */
  setHidden(namespace: string, id: string, hidden: boolean): Promise<QuranNote>;
  /** Sets, replaces or clears the viewer reaction on a visible note. */
  react(
    namespace: string,
    id: string,
    reaction: NoteReaction | null,
  ): Promise<QuranNote>;
}

export class NotesWriteError extends Error {
  constructor(message = 'The note could not be written') {
    super(message);

    this.name = 'NotesWriteError';
  }
}
