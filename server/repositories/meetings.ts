import type { DatabaseSync } from 'node:sqlite';
import type {
  AttendeeRecord,
  DateKey,
  MeetingRecord,
  MeetingStatus,
} from '../contracts.ts';

/**
 * Meetings repository — the tabular half of the meetings domain.
 *
 * `status` is derived on every read, never stored: a demo row with
 * `status: "soon"` becomes a lie the moment the session starts. The rule is the
 * same one the app uses (`src/core/domain/meetings/status.ts`), duplicated here
 * because the server cannot import through the Metro alias.
 */

type MeetingRow = {
  id: number;
  title: string;
  title_ar: string | null;
  description: string;
  description_ar: string | null;
  date: string;
  time: string;
  duration_minutes: number;
  meet_link: string;
  canceled: number;
  organizer: string;
  organizer_ar: string | null;
  location: string;
  location_ar: string | null;
  group_id: string | null;
  group_name: string | null;
  group_name_ar: string | null;
  created_at: string;
  updated_at: string;
};

/** The join that gives a meeting its group label without a second read. */
const SELECT_MEETING = `
  SELECT meetings.*, groups.name AS group_name, groups.name_ar AS group_name_ar
  FROM meetings
  LEFT JOIN groups ON groups.id = meetings.group_id
`;

type AttendeeRow = {
  meeting_id: number;
  user_id: string | null;
  name: string;
  name_ar: string | null;
  avatar: string | null;
  status: string;
};

export type MeetingInput = {
  title: string;
  titleAr?: string | null;
  description?: string;
  descriptionAr?: string | null;
  date: DateKey;
  time: string;
  durationMinutes: number;
  meetLink?: string;
  canceled?: boolean;
  organizer?: string;
  organizerAr?: string | null;
  location?: string;
  locationAr?: string | null;
  groupId?: string | null;
  attendees?: AttendeeInput[];
};

export type AttendeeInput = {
  name: string;
  nameAr?: string | null;
  avatar?: string | null;
  userId?: string | null;
  status?: 'invited' | 'going' | 'declined';
};

export type MeetingPatch = Partial<MeetingInput>;

const SOON_WINDOW_MS = 2 * 60 * 60 * 1000;

function parseDateKey(key: DateKey): Date {
  const [year, month, day] = key.split('-').map(Number);

  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

export function meetingStatusAt(
  meeting: {
    date: DateKey;
    time: string;
    durationMinutes: number;
    canceled?: boolean;
  },
  now: Date,
): MeetingStatus {
  if (meeting.canceled) return 'canceled';

  const day = parseDateKey(meeting.date);
  const [hours, minutes] = meeting.time.split(':').map(Number);
  const start = new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    Number.isFinite(hours) ? hours : 0,
    Number.isFinite(minutes) ? minutes : 0,
  ).getTime();
  const end = start + Math.max(0, meeting.durationMinutes) * 60_000;
  const at = now.getTime();

  if (at >= end) return 'past';
  if (at >= start) return 'now';
  if (start - at <= SOON_WINDOW_MS) return 'soon';

  return 'scheduled';
}

function toAttendee(row: AttendeeRow): AttendeeRecord {
  return {
    name: row.name,
    ...(row.name_ar ? { nameAr: row.name_ar } : {}),
    ...(row.avatar ? { avatar: row.avatar } : {}),
    userId: row.user_id,
    status:
      row.status === 'going' || row.status === 'declined'
        ? row.status
        : 'invited',
  };
}

export function createMeetingsRepository(db: DatabaseSync) {
  function attendeesFor(meetingId: number): AttendeeRecord[] {
    const rows = db
      .prepare(
        `SELECT * FROM meeting_attendees
         WHERE meeting_id = ?
         ORDER BY status DESC, name ASC`,
      )
      .all(meetingId) as AttendeeRow[];

    return rows.map(toAttendee);
  }

  function toMeeting(row: MeetingRow, now = new Date()): MeetingRecord {
    const canceled = row.canceled === 1;

    return {
      id: row.id,
      title: row.title,
      ...(row.title_ar ? { titleAr: row.title_ar } : {}),
      description: row.description,
      ...(row.description_ar ? { descriptionAr: row.description_ar } : {}),
      date: row.date,
      time: row.time,
      durationMinutes: row.duration_minutes,
      meetLink: row.meet_link,
      status: meetingStatusAt(
        {
          date: row.date,
          time: row.time,
          durationMinutes: row.duration_minutes,
          canceled,
        },
        now,
      ),
      canceled,
      attendees: attendeesFor(row.id),
      organizer: row.organizer,
      ...(row.organizer_ar ? { organizerAr: row.organizer_ar } : {}),
      location: row.location,
      ...(row.location_ar ? { locationAr: row.location_ar } : {}),
      groupId: row.group_id,
      ...(row.group_name ? { groupName: row.group_name } : {}),
      ...(row.group_name_ar ? { groupNameAr: row.group_name_ar } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  const repo = {
    get(id: number): MeetingRecord | null {
      const row = db
        .prepare(`${SELECT_MEETING} WHERE meetings.id = ?`)
        .get(id) as MeetingRow | undefined;

      return row ? toMeeting(row) : null;
    },

    list(options: {
      date?: DateKey;
      from?: DateKey;
      to?: DateKey;
      limit: number;
      offset: number;
      /** Only meetings this user is an attendee of. Omit for the admin view. */
      attendeeUid?: string;
      /** Only meetings owned by these groups. Omit for the unfiltered view. */
      groupIds?: string[];
      /** Only meetings owned by this group. Omit for the unfiltered view. */
      groupId?: string;
    }): { rows: MeetingRecord[]; total: number } {
      const clauses: string[] = [];
      const values: (string | number)[] = [];

      if (options.date) {
        clauses.push('meetings.date = ?');
        values.push(options.date);
      }
      if (options.from) {
        clauses.push('meetings.date >= ?');
        values.push(options.from);
      }
      if (options.to) {
        clauses.push('meetings.date <= ?');
        values.push(options.to);
      }
      if (options.groupId) {
        clauses.push('meetings.group_id = ?');
        values.push(options.groupId);
      }
      if (options.groupIds && options.groupIds.length > 0) {
        clauses.push(
          `meetings.group_id IN (${options.groupIds.map(() => '?').join(', ')})`,
        );
        values.push(...options.groupIds);
      }
      if (options.attendeeUid) {
        // A reader without a group keeps the invitation definition of "my
        // meeting". A group member is scoped by `groupId` above instead, so
        // the cohort's whole schedule is visible.
        clauses.push(
          `EXISTS (
             SELECT 1 FROM meeting_attendees attendee
             WHERE attendee.meeting_id = meetings.id
               AND attendee.user_id = ?
           )`,
        );
        values.push(options.attendeeUid);
      }

      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

      const totalRow = db
        .prepare(`SELECT COUNT(*) AS count FROM meetings ${where}`)
        .get(...values) as { count: number } | undefined;

      const rows = db
        .prepare(
          `${SELECT_MEETING} ${where}
           ORDER BY meetings.date ASC, meetings.time ASC
           LIMIT ? OFFSET ?`,
        )
        .all(...values, options.limit, options.offset) as MeetingRow[];

      const now = new Date();

      return {
        rows: rows.map((row) => toMeeting(row, now)),
        total: Number(totalRow?.count ?? 0),
      };
    },

    create(input: MeetingInput): MeetingRecord {
      const now = new Date().toISOString();

      const result = db
        .prepare(
          `INSERT INTO meetings (
             title, title_ar, description, description_ar, date, time,
             duration_minutes, meet_link, canceled, organizer, organizer_ar,
             location, location_ar, group_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.title,
          input.titleAr ?? null,
          input.description ?? '',
          input.descriptionAr ?? null,
          input.date,
          input.time,
          input.durationMinutes,
          input.meetLink ?? '',
          input.canceled ? 1 : 0,
          input.organizer ?? '',
          input.organizerAr ?? null,
          input.location ?? '',
          input.locationAr ?? null,
          input.groupId ?? null,
          now,
          now,
        );

      const id = Number(result.lastInsertRowid);

      for (const attendee of input.attendees ?? []) {
        repo.addAttendee(id, attendee);
      }

      const created = repo.get(id);
      if (!created) throw new Error('Meeting insert failed');

      return created;
    },

    update(id: number, patch: MeetingPatch): MeetingRecord | null {
      const current = repo.get(id);
      if (!current) return null;

      const assignments: string[] = [];
      const values: (string | number | null)[] = [];
      const push = (column: string, value: string | number | null) => {
        assignments.push(`${column} = ?`);
        values.push(value);
      };

      if (patch.title !== undefined) push('title', patch.title);
      if (patch.titleAr !== undefined) push('title_ar', patch.titleAr);
      if (patch.description !== undefined) {
        push('description', patch.description);
      }
      if (patch.descriptionAr !== undefined) {
        push('description_ar', patch.descriptionAr);
      }
      if (patch.date !== undefined) push('date', patch.date);
      if (patch.time !== undefined) push('time', patch.time);
      if (patch.durationMinutes !== undefined) {
        push('duration_minutes', patch.durationMinutes);
      }
      if (patch.meetLink !== undefined) push('meet_link', patch.meetLink);
      if (patch.canceled !== undefined) {
        push('canceled', patch.canceled ? 1 : 0);
      }
      if (patch.organizer !== undefined) push('organizer', patch.organizer);
      if (patch.organizerAr !== undefined) {
        push('organizer_ar', patch.organizerAr);
      }
      if (patch.location !== undefined) push('location', patch.location);
      if (patch.locationAr !== undefined) push('location_ar', patch.locationAr);
      if (patch.groupId !== undefined) push('group_id', patch.groupId);

      if (assignments.length > 0) {
        push('updated_at', new Date().toISOString());
        values.push(id);

        db.prepare(
          `UPDATE meetings SET ${assignments.join(', ')} WHERE id = ?`,
        ).run(...values);
      }

      return repo.get(id);
    },

    remove(id: number): boolean {
      const result = db.prepare('DELETE FROM meetings WHERE id = ?').run(id);

      return Number(result.changes) > 0;
    },

    addAttendee(meetingId: number, attendee: AttendeeInput): void {
      db.prepare(
        `INSERT INTO meeting_attendees
           (meeting_id, user_id, name, name_ar, avatar, status)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(meeting_id, user_id, name) DO UPDATE SET
           name_ar = excluded.name_ar,
           avatar = excluded.avatar,
           status = excluded.status`,
      ).run(
        meetingId,
        attendee.userId ?? null,
        attendee.name,
        attendee.nameAr ?? null,
        attendee.avatar ?? null,
        attendee.status ?? 'invited',
      );
    },

    removeAttendee(meetingId: number, userId: string): boolean {
      const result = db
        .prepare(
          'DELETE FROM meeting_attendees WHERE meeting_id = ? AND user_id = ?',
        )
        .run(meetingId, userId);

      return Number(result.changes) > 0;
    },

    clearAttendees(meetingId: number): void {
      db.prepare('DELETE FROM meeting_attendees WHERE meeting_id = ?').run(
        meetingId,
      );
    },

    countAll(): number {
      const row = db.prepare('SELECT COUNT(*) AS count FROM meetings').get() as
        { count: number } | undefined;

      return Number(row?.count ?? 0);
    },
  };

  return repo;
}

export type MeetingsRepository = ReturnType<typeof createMeetingsRepository>;
