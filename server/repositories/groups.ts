import type { DatabaseSync } from 'node:sqlite';
import type { GroupKind, GroupRecord, GroupRole } from '../contracts.ts';

/**
 * Groups and membership.
 *
 * Membership is the authorization boundary for both meetings and shared notes,
 * so every read that needs it asks this repository rather than joining the
 * tables in a handler. A user may belong to several groups; the membership key
 * is `(user_id, group_id)` and `role` is the caller's role inside that group.
 * `ON CONFLICT` makes seeding and a future "move member" write idempotent
 * instead of accumulating rows.
 */

type GroupRow = {
  id: string;
  name: string;
  name_ar: string | null;
  kind: GroupKind;
  description: string;
  description_ar: string | null;
  role: GroupRole;
  member_count: number;
};

export type GroupInput = {
  id: string;
  name: string;
  nameAr?: string | null;
  kind: GroupKind;
  description?: string;
  descriptionAr?: string | null;
};

export type GroupMembership = {
  groupId: string;
  role: GroupRole;
};

export function toGroupRecord(row: GroupRow): GroupRecord {
  return {
    id: row.id,
    name: row.name,
    ...(row.name_ar ? { nameAr: row.name_ar } : {}),
    kind: row.kind,
    description: row.description,
    ...(row.description_ar ? { descriptionAr: row.description_ar } : {}),
    role: row.role,
    memberCount: Number(row.member_count),
  };
}

export function createGroupsRepository(db: DatabaseSync) {
  const listForUserStatement = db.prepare(`
    SELECT g.*, m.role,
      (SELECT COUNT(*) FROM group_members members WHERE members.group_id = g.id)
        AS member_count
    FROM group_members m
    JOIN groups g ON g.id = m.group_id
    WHERE m.user_id = ?
    ORDER BY m.joined_at ASC, g.id ASC
  `);

  const membershipStatement = db.prepare(
    'SELECT role FROM group_members WHERE group_id = ? AND user_id = ?',
  );

  return {
    findById(id: string): GroupRecord | null {
      const row = db
        .prepare(
          `SELECT g.*, 'member' AS role,
             (SELECT COUNT(*) FROM group_members members
              WHERE members.group_id = g.id) AS member_count
           FROM groups g WHERE g.id = ?`,
        )
        .get(id) as GroupRow | undefined;

      return row ? toGroupRecord(row) : null;
    },

    /** Every group the user belongs to, as that user sees them. */
    listForUser(userId: string): GroupRecord[] {
      const rows = listForUserStatement.all(userId) as GroupRow[];

      return rows.map(toGroupRecord);
    },

    /** The user's role in one group, or `null` when they are not a member. */
    membershipFor(groupId: string, userId: string): GroupRole | null {
      const row = membershipStatement.get(groupId, userId) as
        { role?: GroupRole } | undefined;

      return row?.role ?? null;
    },

    isMember(groupId: string, userId: string): boolean {
      return this.membershipFor(groupId, userId) !== null;
    },

    isLeader(groupId: string, userId: string): boolean {
      return this.membershipFor(groupId, userId) === 'leader';
    },

    /** `[{ groupId, role }]` — ids only, for scoping list queries. */
    membershipsFor(userId: string): GroupMembership[] {
      const rows = db
        .prepare(
          'SELECT group_id, role FROM group_members WHERE user_id = ? ORDER BY joined_at ASC',
        )
        .all(userId) as { group_id: string; role: GroupRole }[];

      return rows.map((row) => ({ groupId: row.group_id, role: row.role }));
    },

    save(input: GroupInput): void {
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO groups (
           id, name, name_ar, kind, description, description_ar,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           name_ar = excluded.name_ar,
           kind = excluded.kind,
           description = excluded.description,
           description_ar = excluded.description_ar,
           updated_at = excluded.updated_at`,
      ).run(
        input.id,
        input.name,
        input.nameAr ?? null,
        input.kind,
        input.description ?? '',
        input.descriptionAr ?? null,
        now,
        now,
      );
    },

    addMember(groupId: string, userId: string, role: GroupRole): void {
      db.prepare(
        `INSERT INTO group_members (user_id, group_id, role, joined_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, group_id) DO UPDATE SET
           role = excluded.role`,
      ).run(userId, groupId, role, new Date().toISOString());
    },

    countAll(): number {
      const row = db.prepare('SELECT COUNT(*) AS count FROM groups').get() as
        { count: number } | undefined;

      return Number(row?.count ?? 0);
    },
  };
}

export type GroupsRepository = ReturnType<typeof createGroupsRepository>;
