/**
 * Wire contracts for the mock backend.
 *
 * These are deliberately duplicated from `src/core/types` instead of imported:
 * the server runs under plain Node (`node server/mockServer.ts`) and cannot
 * resolve the app's `@/` Metro alias. The duplication is bounded to the wire
 * shape, and the frontend repositories map these records onto the app's domain
 * types at the boundary.
 *
 * When the real Firebase Functions are extracted, this file becomes the shared
 * `@kuttab/contracts` package and the server keeps importing it — nothing else
 * in the server has to change.
 */

export type UserRole = 'guest' | 'user' | 'admin' | 'superadmin';

export type DateKey = string;

export type GroupKind = 'halqa' | 'association';
export type GroupRole = 'leader' | 'member';

/**
 * One study group / association, as its member sees it.
 *
 * A user may belong to several groups, so `role` is the caller's role *in this
 * group* and the membership list is the set of records returned for the
 * session. `role` and `memberCount` are membership facts, not columns of the
 * group itself, which is why they travel on the same record the account screen
 * and reader consume.
 */
export type GroupRecord = {
  id: string;
  name: string;
  nameAr?: string;
  kind: GroupKind;
  description: string;
  descriptionAr?: string;
  role: GroupRole;
  memberCount: number;
};

export type PublicUser = {
  uid: string;
  email: string;
  displayName: string | null;
  photoURL: string | null;
  role: UserRole;
  phoneNumber: string | null;
  disabled: boolean;
  createdAt: string;
  updatedAt: string;
};

/**
 * Document half of an account.
 *
 * Accounts are tabular (SQLite: identity, role, credentials) but the profile is
 * document-shaped (JSON store: free-form preferences). This split is intentional
 * and mirrors Firestore-vs-SQL in the target architecture.
 */
export type ProfileDocument = {
  bio: string | null;
  locale: 'ar' | 'en';
  notifications: boolean;
  updatedAt: string;
};

export type AccountRecord = PublicUser & {
  profile: ProfileDocument | null;
};

export type AttendeeRecord = {
  name: string;
  nameAr?: string;
  avatar?: string;
  userId: string | null;
  status: 'invited' | 'going' | 'declined';
};

export type MeetingStatus = 'canceled' | 'past' | 'now' | 'soon' | 'scheduled';

export type MeetingRecord = {
  id: number;
  title: string;
  titleAr?: string;
  description: string;
  descriptionAr?: string;
  date: DateKey;
  time: string;
  durationMinutes: number;
  meetLink: string;
  status: MeetingStatus;
  canceled: boolean;
  attendees: AttendeeRecord[];
  organizer: string;
  organizerAr?: string;
  location: string;
  locationAr?: string;
  /** The group whose members see this meeting. `null` is an ungrouped row. */
  groupId: string | null;
  groupName?: string;
  groupNameAr?: string;
  createdAt: string;
  updatedAt: string;
};

export type SurahMetadataRecord = {
  number: number;
  name: string;
  nameEnglish: string;
  location: 'makka' | 'madina';
  ayahCount: number;
};

export type QuranEditionRecord = {
  key: string;
  name: string;
  riwaya: string;
  baseUrl: string;
  bboxUrl: string;
  bboxReversedUrl: string;
  bboxNormUrl: string;
  bboxReversedNormUrl: string;
  firstPage: number;
  lastPage: number;
  themeColor: string;
};

export type QuranCatalogRecord = {
  editions: Record<string, QuranEditionRecord>;
  surahs: Record<string, SurahMetadataRecord>;
};

export type AyahContentRecord = {
  absoluteNumber: number;
  text: string;
  numberInSurah: number;
  juz: number;
  manzil: number;
  page: number;
  ruku: number;
  hizbQuarter: number;
  sajda: boolean;
};

export type QuranProgressRecord = {
  surahNumber: number;
  percent: number;
  lastReviewed: DateKey | null;
};

export type QuranBookmarkRecord = {
  id: string;
  surah: number;
  ayah: number;
  absoluteNumber: number;
  label: string | null;
  createdAt: string;
};

export type NoteScope = 'personal' | 'shared';

export const NOTE_REACTIONS = ['heart', 'benefit', 'ameen'] as const;

export type NoteReaction = (typeof NOTE_REACTIONS)[number];

export type NoteReactionTally = {
  count: number;
  mine: boolean;
};

export type NoteReactions = Readonly<Record<NoteReaction, NoteReactionTally>>;

export function isNoteReaction(value: unknown): value is NoteReaction {
  return (
    typeof value === 'string' &&
    NOTE_REACTIONS.some((candidate) => candidate === value)
  );
}

export type QuranNoteRecord = {
  id: string;
  ayah: {
    surah: number;
    ayah: number;
    absoluteNumber: number;
  };
  text: string;
  createdAt: number;
  /** Personal notes are private; shared notes are readable by the author's group. */
  scope: NoteScope;
  /** Set only for shared notes. */
  groupId: string | null;
  authorId: string;
  authorName: string;
  /**
   * A group leader hid this shared note from the members. Hidden notes are
   * still returned to leaders (so they can unhide them) and never returned to
   * members. Personal notes are never hidden.
   */
  hidden: boolean;
  /** Aggregated reader reactions; `mine` is relative to the requesting reader. */
  reactions: NoteReactions;
};

/** One server-published domain event. `id` is the polling cursor. */
export type DomainEvent = {
  id: number;
  type: string;
  payload: unknown;
  createdAt: string;
};

export type SessionRecord = {
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
};

export type AuthContext = {
  user: PublicUser;
  token: string;
};
