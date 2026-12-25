import type { DatabaseSync } from 'node:sqlite';
import {
  isNoteReaction,
  type NoteReaction,
  type NoteReactions,
  type NoteReactionTally,
  type QuranBookmarkRecord,
  type QuranNoteRecord,
  type QuranProgressRecord,
} from '../contracts.ts';

/**
 * Per-user Qur'an data: memorisation progress, bookmarks, notes.
 *
 * Every query is scoped by `user_id` in SQL, not filtered afterwards. That is
 * the authorization boundary in one place: a handler cannot accidentally return
 * another account's rows by forgetting a `.filter()`.
 */

type ProgressRow = {
  user_id: string;
  surah_number: number;
  percent: number;
  last_reviewed: string | null;
  updated_at: string;
};

type BookmarkRow = {
  id: string;
  user_id: string;
  surah: number;
  ayah: number;
  absolute_number: number;
  label: string | null;
  created_at: string;
};

type NoteRow = {
  id: string;
  user_id: string;
  surah: number;
  ayah: number;
  absolute_number: number;
  text: string;
  created_at: number;
  updated_at: string;
  scope: 'personal' | 'shared';
  group_id: string | null;
  hidden: number;
  author_name: string;
};

type ReactionRow = {
  note_id: string;
  reaction: string;
  count: number;
  mine: number;
};

function toProgress(row: ProgressRow): QuranProgressRecord {
  return {
    surahNumber: row.surah_number,
    percent: row.percent,
    lastReviewed: row.last_reviewed,
  };
}

function toBookmark(row: BookmarkRow): QuranBookmarkRecord {
  return {
    id: row.id,
    surah: row.surah,
    ayah: row.ayah,
    absoluteNumber: row.absolute_number,
    label: row.label,
    createdAt: row.created_at,
  };
}

function emptyNoteReactions(): Record<NoteReaction, NoteReactionTally> {
  return {
    heart: { count: 0, mine: false },
    benefit: { count: 0, mine: false },
    ameen: { count: 0, mine: false },
  };
}

function toNote(row: NoteRow, reactions: NoteReactions): QuranNoteRecord {
  return {
    id: row.id,
    ayah: {
      surah: row.surah,
      ayah: row.ayah,
      absoluteNumber: row.absolute_number,
    },
    text: row.text,
    createdAt: row.created_at,
    scope: row.scope,
    groupId: row.group_id,
    authorId: row.user_id,
    authorName: row.author_name,
    hidden: row.hidden === 1,
    reactions,
  };
}

export function createQuranRepository(db: DatabaseSync) {
  function reactionsByNote(
    noteIds: readonly string[],
    viewerId: string | null,
  ): Map<string, NoteReactions> {
    const tallies = new Map<string, NoteReactions>();
    if (noteIds.length === 0) return tallies;

    const placeholders = noteIds.map(() => '?').join(', ');
    const rows = db
      .prepare(
        `SELECT note_id, reaction, COUNT(*) AS count,
                MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS mine
         FROM quran_note_reactions
         WHERE note_id IN (${placeholders})
         GROUP BY note_id, reaction`,
      )
      .all(viewerId ?? '', ...noteIds) as ReactionRow[];

    for (const row of rows) {
      if (!isNoteReaction(row.reaction)) continue;

      const reactions =
        (tallies.get(row.note_id) as
          Record<NoteReaction, NoteReactionTally> | undefined) ??
        emptyNoteReactions();
      reactions[row.reaction] = {
        count: Number(row.count),
        mine: Number(row.mine) === 1,
      };
      tallies.set(row.note_id, reactions);
    }

    return tallies;
  }

  function withReactions(
    rows: readonly NoteRow[],
    viewerId: string | null,
  ): QuranNoteRecord[] {
    const tallies = reactionsByNote(
      rows.map((row) => row.id),
      viewerId,
    );

    return rows.map((row) =>
      toNote(row, tallies.get(row.id) ?? emptyNoteReactions()),
    );
  }

  return {
    /* ── progress ─────────────────────────────────────────────────── */

    listProgress(userId: string): QuranProgressRecord[] {
      const rows = db
        .prepare(
          `SELECT * FROM quran_progress
           WHERE user_id = ?
           ORDER BY surah_number ASC`,
        )
        .all(userId) as ProgressRow[];

      return rows.map(toProgress);
    },

    putProgress(
      userId: string,
      input: {
        surahNumber: number;
        percent: number;
        lastReviewed: string | null;
      },
    ): QuranProgressRecord {
      db.prepare(
        `INSERT INTO quran_progress
           (user_id, surah_number, percent, last_reviewed, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, surah_number) DO UPDATE SET
           percent = excluded.percent,
           last_reviewed = excluded.last_reviewed,
           updated_at = excluded.updated_at`,
      ).run(
        userId,
        input.surahNumber,
        input.percent,
        input.lastReviewed,
        new Date().toISOString(),
      );

      return {
        surahNumber: input.surahNumber,
        percent: input.percent,
        lastReviewed: input.lastReviewed,
      };
    },

    removeProgress(userId: string, surahNumber: number): boolean {
      const result = db
        .prepare(
          'DELETE FROM quran_progress WHERE user_id = ? AND surah_number = ?',
        )
        .run(userId, surahNumber);

      return Number(result.changes) > 0;
    },

    /* ── bookmarks ─────────────────────────────────────────────────── */

    listBookmarks(userId: string): QuranBookmarkRecord[] {
      const rows = db
        .prepare(
          `SELECT * FROM quran_bookmarks
           WHERE user_id = ?
           ORDER BY created_at DESC`,
        )
        .all(userId) as BookmarkRow[];

      return rows.map(toBookmark);
    },

    createBookmark(
      userId: string,
      input: {
        id: string;
        surah: number;
        ayah: number;
        absoluteNumber: number;
        label: string | null;
      },
    ): QuranBookmarkRecord {
      const createdAt = new Date().toISOString();

      db.prepare(
        `INSERT INTO quran_bookmarks
           (id, user_id, surah, ayah, absolute_number, label, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        userId,
        input.surah,
        input.ayah,
        input.absoluteNumber,
        input.label,
        createdAt,
      );

      return {
        id: input.id,
        surah: input.surah,
        ayah: input.ayah,
        absoluteNumber: input.absoluteNumber,
        label: input.label,
        createdAt,
      };
    },

    findBookmark(userId: string, id: string): QuranBookmarkRecord | null {
      const row = db
        .prepare('SELECT * FROM quran_bookmarks WHERE user_id = ? AND id = ?')
        .get(userId, id) as BookmarkRow | undefined;

      return row ? toBookmark(row) : null;
    },

    updateBookmark(
      userId: string,
      id: string,
      patch: { label?: string | null; ayah?: number; absoluteNumber?: number },
    ): QuranBookmarkRecord | null {
      const assignments: string[] = [];
      const values: (string | number | null)[] = [];

      if (patch.label !== undefined) {
        assignments.push('label = ?');
        values.push(patch.label);
      }
      if (patch.ayah !== undefined) {
        assignments.push('ayah = ?');
        values.push(patch.ayah);
      }
      if (patch.absoluteNumber !== undefined) {
        assignments.push('absolute_number = ?');
        values.push(patch.absoluteNumber);
      }

      if (assignments.length === 0) return this.findBookmark(userId, id);

      values.push(userId, id);
      db.prepare(
        `UPDATE quran_bookmarks SET ${assignments.join(', ')}
         WHERE user_id = ? AND id = ?`,
      ).run(...values);

      return this.findBookmark(userId, id);
    },

    removeBookmark(userId: string, id: string): boolean {
      const result = db
        .prepare('DELETE FROM quran_bookmarks WHERE user_id = ? AND id = ?')
        .run(userId, id);

      return Number(result.changes) > 0;
    },

    /* ── notes ─────────────────────────────────────────────────────── */

    listNotes(input: {
      userId: string;
      scope: 'personal' | 'shared';
      groupId: string | null;
      /** Leaders see hidden notes so they can unhide them; members never do. */
      includeHidden?: boolean;
      absoluteNumber?: number;
    }): QuranNoteRecord[] {
      const clauses = ['n.scope = ?'];
      const values: (string | number)[] = [input.scope];

      if (input.scope === 'personal') {
        clauses.push('n.user_id = ?');
        values.push(input.userId);
      } else {
        if (!input.groupId) return [];

        clauses.push('n.group_id = ?');
        values.push(input.groupId);

        if (!input.includeHidden) clauses.push('n.hidden = 0');
      }

      if (input.absoluteNumber !== undefined) {
        clauses.push('n.absolute_number = ?');
        values.push(input.absoluteNumber);
      }

      const rows = db
        .prepare(
          `SELECT n.*, COALESCE(u.display_name, u.email) AS author_name
           FROM quran_notes n
           JOIN users u ON u.id = n.user_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY n.hidden ASC, n.created_at DESC`,
        )
        .all(...values) as NoteRow[];

      return withReactions(rows, input.userId);
    },

    findNote(userId: string, id: string): QuranNoteRecord | null {
      const row = db
        .prepare(
          `SELECT n.*, COALESCE(u.display_name, u.email) AS author_name
           FROM quran_notes n
           JOIN users u ON u.id = n.user_id
           WHERE n.user_id = ? AND n.id = ?`,
        )
        .get(userId, id) as NoteRow | undefined;

      return row ? withReactions([row], userId)[0] : null;
    },

    /**
     * A note by id, regardless of owner.
     *
     * Moderation and reaction handlers use this: a leader may hide another
     * member's shared note, so the handler needs to read the note before
     * deciding. `viewerId` supplies the `mine` flag on the returned tallies.
     */
    findNoteById(
      id: string,
      viewerId: string | null = null,
    ): QuranNoteRecord | null {
      const row = db
        .prepare(
          `SELECT n.*, COALESCE(u.display_name, u.email) AS author_name
           FROM quran_notes n
           JOIN users u ON u.id = n.user_id
           WHERE n.id = ?`,
        )
        .get(id) as NoteRow | undefined;

      return row ? withReactions([row], viewerId)[0] : null;
    },

    /**
     * Insert-or-replace by id.
     *
     * The app generates the note id once and retries the save, so an idempotent
     * write is what stops a flaky request from duplicating a note.
     */
    saveNote(
      userId: string,
      note: {
        id: string;
        surah: number;
        ayah: number;
        absoluteNumber: number;
        text: string;
        createdAt: number;
        scope?: 'personal' | 'shared';
        groupId?: string | null;
        /** Seed/demo only; the API never creates a hidden note directly. */
        hidden?: boolean;
      },
    ): QuranNoteRecord {
      db.prepare(
        `INSERT INTO quran_notes
           (id, user_id, surah, ayah, absolute_number, text, created_at,
            updated_at, scope, group_id, hidden)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           surah = excluded.surah,
           ayah = excluded.ayah,
           absolute_number = excluded.absolute_number,
           text = excluded.text,
           scope = excluded.scope,
           group_id = excluded.group_id,
           hidden = excluded.hidden,
           updated_at = excluded.updated_at
         WHERE quran_notes.user_id = excluded.user_id`,
      ).run(
        note.id,
        userId,
        note.surah,
        note.ayah,
        note.absoluteNumber,
        note.text,
        note.createdAt,
        new Date().toISOString(),
        note.scope ?? 'personal',
        note.groupId ?? null,
        note.hidden ? 1 : 0,
      );

      // A conflicting id owned by another user is a no-op above; read back
      // through the user-scoped lookup so that case is a 404, never a leak.
      const saved = this.findNote(userId, note.id);
      if (!saved) throw new Error('Note save failed');

      return saved;
    },

    updateNote(
      userId: string,
      id: string,
      patch: { text?: string },
    ): QuranNoteRecord | null {
      if (patch.text !== undefined) {
        db.prepare(
          `UPDATE quran_notes SET text = ?, updated_at = ?
           WHERE user_id = ? AND id = ?`,
        ).run(patch.text, new Date().toISOString(), userId, id);
      }

      return this.findNote(userId, id);
    },

    /** Moderation only: the handler has already checked the leader role. */
    setNoteHidden(
      id: string,
      hidden: boolean,
      viewerId: string | null = null,
    ): QuranNoteRecord | null {
      db.prepare(
        'UPDATE quran_notes SET hidden = ?, updated_at = ? WHERE id = ?',
      ).run(hidden ? 1 : 0, new Date().toISOString(), id);

      return this.findNoteById(id, viewerId);
    },

    /**
     * Sets, replaces or clears the caller's reaction on one note.
     *
     * The handler has already checked that the note is visible and not hidden.
     * Returns the updated note with tallies for the same viewer.
     */
    setNoteReaction(
      userId: string,
      noteId: string,
      reaction: NoteReaction | null,
    ): QuranNoteRecord | null {
      if (reaction === null) {
        db.prepare(
          'DELETE FROM quran_note_reactions WHERE note_id = ? AND user_id = ?',
        ).run(noteId, userId);
      } else {
        db.prepare(
          `INSERT INTO quran_note_reactions
             (note_id, user_id, reaction, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(note_id, user_id) DO UPDATE SET
             reaction = excluded.reaction,
             created_at = excluded.created_at`,
        ).run(noteId, userId, reaction, new Date().toISOString());
      }

      return this.findNoteById(noteId, userId);
    },

    removeNote(userId: string, id: string): boolean {
      const result = db
        .prepare('DELETE FROM quran_notes WHERE user_id = ? AND id = ?')
        .run(userId, id);

      return Number(result.changes) > 0;
    },
  };
}

export type QuranRepository = ReturnType<typeof createQuranRepository>;
