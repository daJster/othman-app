import { DatabaseSync } from 'node:sqlite';

/**
 * SQLite schema.
 *
 * Tabular data only: identities, sessions, meetings, per-user Quran records and
 * the event log. Document-shaped data (profiles, the Quran catalog) lives in the
 * JSON store under `server/stores`. That split is the point of the exercise: the
 * same handler can talk to Postgres/DynamoDB or Firestore later without changing
 * its shape.
 *
 * `user_version` is the migration cursor. Every change to this file must add a
 * new numbered migration at the bottom of `migrate()`; the mock server is run by
 * developers who already have a `server/data` directory, so dropping and
 * recreating would silently wipe their session and notes.
 */

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name  TEXT,
  photo_url     TEXT,
  phone_number  TEXT,
  role          TEXT NOT NULL DEFAULT 'user',
  disabled      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  revoked_at  TEXT
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS meetings (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  title            TEXT NOT NULL,
  title_ar         TEXT,
  description      TEXT NOT NULL DEFAULT '',
  description_ar   TEXT,
  date             TEXT NOT NULL,
  time             TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  meet_link        TEXT NOT NULL DEFAULT '',
  organizer        TEXT NOT NULL DEFAULT '',
  organizer_ar     TEXT,
  location         TEXT NOT NULL DEFAULT '',
  location_ar      TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meetings_date ON meetings(date);

CREATE TABLE IF NOT EXISTS meeting_attendees (
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  user_id    TEXT,
  name       TEXT NOT NULL,
  name_ar    TEXT,
  avatar     TEXT,
  status     TEXT NOT NULL DEFAULT 'invited',
  PRIMARY KEY (meeting_id, user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_attendees_user ON meeting_attendees(user_id);

CREATE TABLE IF NOT EXISTS quran_progress (
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  surah_number  INTEGER NOT NULL,
  percent       INTEGER NOT NULL,
  last_reviewed TEXT,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (user_id, surah_number)
);

CREATE TABLE IF NOT EXISTS quran_bookmarks (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  surah           INTEGER NOT NULL,
  ayah            INTEGER NOT NULL,
  absolute_number INTEGER NOT NULL,
  label           TEXT,
  created_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON quran_bookmarks(user_id);

CREATE TABLE IF NOT EXISTS quran_notes (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  surah           INTEGER NOT NULL,
  ayah            INTEGER NOT NULL,
  absolute_number INTEGER NOT NULL,
  text            TEXT NOT NULL,
  created_at      INTEGER NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notes_user ON quran_notes(user_id);
CREATE INDEX IF NOT EXISTS idx_notes_user_ayah ON quran_notes(user_id, absolute_number);

CREATE TABLE IF NOT EXISTS domain_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  type       TEXT NOT NULL,
  payload    TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path);

  // In-memory databases have no journal to configure, and enabling WAL on them
  // is a no-op that Node warns about on some platforms.
  if (path !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  db.exec('PRAGMA foreign_keys = ON;');
  migrate(db);

  return db;
}

function migrate(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as
    { user_version?: number } | undefined;
  const version = Number(row?.user_version ?? 0);

  if (version < 1) {
    db.exec(SCHEMA_V1);
    db.exec('PRAGMA user_version = 1;');
  }

  if (version < 2) {
    // Cancellation is a stored fact, not a clock reading, so it can outlive the
    // session's time slot. Added rather than folded into SCHEMA_V1: existing
    // developer databases are migrated in place instead of being dropped.
    db.exec(
      'ALTER TABLE meetings ADD COLUMN canceled INTEGER NOT NULL DEFAULT 0;',
    );
    db.exec('PRAGMA user_version = 2;');
  }

  if (version < 3) {
    /*
     * Groups and the two group-scoped domains.
     *
     * A user belongs to at most one group (`user_id` is the membership primary
     * key). That is the simple model the UI needs: one group badge on the
     * account, one group's meetings, one shared-notes bucket. A real deployment
     * can relax the key later without changing the record shape.
     *
     * Existing meetings and notes are migrated in place: meetings join the
     * seeded halqa (seed backfills nulls), personal notes keep their owner and
     * become `personal` scope.
     */
    db.exec(`
      CREATE TABLE IF NOT EXISTS groups (
        id             TEXT PRIMARY KEY,
        name           TEXT NOT NULL,
        name_ar        TEXT,
        kind           TEXT NOT NULL DEFAULT 'halqa',
        description    TEXT NOT NULL DEFAULT '',
        description_ar TEXT,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS group_members (
        user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
        role       TEXT NOT NULL DEFAULT 'member',
        joined_at  TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_group_members_group
        ON group_members(group_id);

      ALTER TABLE meetings ADD COLUMN group_id TEXT
        REFERENCES groups(id) ON DELETE SET NULL;

      ALTER TABLE quran_notes ADD COLUMN scope TEXT NOT NULL DEFAULT 'personal';

      ALTER TABLE quran_notes ADD COLUMN group_id TEXT
        REFERENCES groups(id) ON DELETE SET NULL;

      CREATE INDEX IF NOT EXISTS idx_meetings_group
        ON meetings(group_id, date);

      CREATE INDEX IF NOT EXISTS idx_notes_group
        ON quran_notes(group_id, scope, absolute_number);
    `);
    db.exec('PRAGMA user_version = 3;');
  }

  if (version < 4) {
    /*
     * Several groups per user, plus note moderation.
     *
     * `group_members.user_id` was the primary key in v3, which made one group
     * per user a schema fact. The membership is now keyed by
     * `(user_id, group_id)`; SQLite cannot alter a primary key, so the table is
     * rebuilt and its rows copied. `hidden` is the leader's moderation flag on
     * a shared note; personal notes ignore it.
     */
    db.exec(`
      CREATE TABLE group_members_next (
        user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
        role       TEXT NOT NULL DEFAULT 'member',
        joined_at  TEXT NOT NULL,
        PRIMARY KEY (user_id, group_id)
      );

      INSERT OR IGNORE INTO group_members_next
        (user_id, group_id, role, joined_at)
      SELECT user_id, group_id, role, joined_at FROM group_members;

      DROP TABLE group_members;

      ALTER TABLE group_members_next RENAME TO group_members;

      CREATE INDEX IF NOT EXISTS idx_group_members_group
        ON group_members(group_id);

      ALTER TABLE quran_notes ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;

      CREATE INDEX IF NOT EXISTS idx_notes_group_scope
        ON quran_notes(group_id, scope, hidden, absolute_number);
    `);
    db.exec('PRAGMA user_version = 4;');
  }

  if (version < 5) {
    /*
     * One reader reaction per note. Replacing a choice updates the single row,
     * and the composite primary key makes that rule a schema fact. Both foreign
     * keys cascade so deleting a note or an account cannot leave orphan rows.
     */
    db.exec(`
      CREATE TABLE IF NOT EXISTS quran_note_reactions (
        note_id    TEXT NOT NULL REFERENCES quran_notes(id) ON DELETE CASCADE,
        user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reaction   TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (note_id, user_id)
      );
    `);
    db.exec('PRAGMA user_version = 5;');
  }

  // Future migrations:
  // if (version < 6) { db.exec('ALTER TABLE …'); db.exec('PRAGMA user_version = 6;'); }
}

/**
 * Runs `fn` inside a transaction.
 *
 * `node:sqlite` is synchronous, so a callback that throws leaves the database
 * open mid-statement unless it is rolled back here.
 */
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN');

  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
