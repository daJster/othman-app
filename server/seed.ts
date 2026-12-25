import { existsSync, readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import type {
  NoteReaction,
  QuranCatalogRecord,
  QuranEditionRecord,
  SurahMetadataRecord,
  UserRole,
} from './contracts.ts';
import { fixturePath } from './config.ts';
import { hashPassword } from './lib/password.ts';
import { createGroupsRepository } from './repositories/groups.ts';
import { createUsersRepository } from './repositories/users.ts';
import { createMeetingsRepository } from './repositories/meetings.ts';
import { createQuranRepository } from './repositories/quran.ts';
import type { DocumentStore } from './stores/documents.ts';
import { ensureProfile, writeProfile } from './stores/profiles.ts';

/**
 * Development seed.
 *
 * Seed data is written only when the users table is empty, so a developer's
 * edits, notes and sessions survive a restart. The catalog documents are
 * written independently because they are derived from repository fixtures and
 * can be regenerated if someone deletes `server/data/documents`.
 *
 * Credentials are printed at boot; they are development-only and deliberately
 * obvious. `google@kuttab.test` is the account the demo Google button signs in.
 */

export const SEED_PASSWORD = 'kuttab1234';

export const DEFAULT_GROUP_ID = 'halqa-othman';
export const SECOND_GROUP_ID = 'jamiyat-tajweed';
export const ISOLATED_GROUP_ID = 'maktab-noor';

const SEED_GROUPS = [
  {
    id: DEFAULT_GROUP_ID,
    name: 'Othman Circle',
    nameAr: 'حلقة عثمان',
    kind: 'halqa' as const,
    description: 'The weekly memorisation and recitation circle.',
    descriptionAr: 'حلقة الحفظ والتلاوة الأسبوعية.',
  },
  {
    id: SECOND_GROUP_ID,
    name: 'Tajweed Association',
    nameAr: 'جمعية التجويد',
    kind: 'association' as const,
    description: 'A larger association for the multi-organization demo.',
    descriptionAr: 'جمعية أكبر لتوضيح الانتماء لأكثر من جهة.',
  },
  {
    id: ISOLATED_GROUP_ID,
    name: 'Noor School',
    nameAr: 'مدرسة النور',
    kind: 'association' as const,
    description: 'A separate school used to prove cross-group isolation.',
    descriptionAr: 'مدرسة منفصلة لإثبات عزل بيانات الجهات.',
  },
  {
    id: 'halqa-furqan',
    name: 'Al-Furqan Circle',
    nameAr: 'حلقة الفرقان',
    kind: 'halqa' as const,
    description: 'A weekly circle for careful recitation and reflection.',
    descriptionAr: 'حلقة أسبوعية للتلاوة المتأنية والتدبر.',
  },
  {
    id: 'halqa-hikmah',
    name: 'Al-Hikmah Circle',
    nameAr: 'حلقة الحكمة',
    kind: 'halqa' as const,
    description: 'A morning circle for memorisation review.',
    descriptionAr: 'حلقة صباحية لمراجعة الحفظ.',
  },
  {
    id: 'halqa-sakinah',
    name: 'Al-Sakinah Circle',
    nameAr: 'حلقة السكينة',
    kind: 'halqa' as const,
    description: 'A calm evening circle for new students.',
    descriptionAr: 'حلقة مسائية هادئة للطلاب الجدد.',
  },
  {
    id: 'halqa-tibyan',
    name: 'Al-Tibyan Circle',
    nameAr: 'حلقة التبيان',
    kind: 'halqa' as const,
    description: 'A circle focused on clear pronunciation and tajweed.',
    descriptionAr: 'حلقة تركز على وضوح النطق وأحكام التجويد.',
  },
] as const;

/**
 * Membership is many-to-many. The demo deliberately mixes roles: the student
 * leads the Tajweed association but is only a member of the halqa, so the same
 * session exercises both the author and the moderator paths.
 */
const SEED_MEMBERSHIPS = [
  { userId: 'demo-shaykh', groupId: DEFAULT_GROUP_ID, role: 'leader' as const },
  {
    userId: 'demo-student',
    groupId: DEFAULT_GROUP_ID,
    role: 'member' as const,
  },
  { userId: 'demo-google', groupId: DEFAULT_GROUP_ID, role: 'member' as const },
  { userId: 'demo-student', groupId: SECOND_GROUP_ID, role: 'leader' as const },
  { userId: 'demo-google', groupId: SECOND_GROUP_ID, role: 'member' as const },
  { userId: 'demo-shaykh', groupId: SECOND_GROUP_ID, role: 'member' as const },
  {
    userId: 'demo-google',
    groupId: ISOLATED_GROUP_ID,
    role: 'leader' as const,
  },
  ...(
    ['halqa-furqan', 'halqa-hikmah', 'halqa-sakinah', 'halqa-tibyan'] as const
  ).flatMap((groupId) =>
    (['demo-student', 'demo-shaykh', 'demo-google'] as const).map((userId) => ({
      userId,
      groupId,
      role: 'member' as const,
    })),
  ),
] as const;

export type SeedAccount = {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
};

export const SEED_ACCOUNTS: readonly SeedAccount[] = [
  {
    uid: 'demo-superadmin',
    email: 'admin@kuttab.test',
    displayName: 'Admin Demo',
    role: 'superadmin',
  },
  {
    uid: 'demo-shaykh',
    email: 'shaykh@kuttab.test',
    displayName: 'الشيخ عبد الرحمن',
    role: 'admin',
  },
  {
    uid: 'demo-student',
    email: 'student@kuttab.test',
    displayName: 'عثمان الفارسي',
    role: 'user',
  },
  {
    uid: 'demo-google',
    email: 'google@kuttab.test',
    displayName: 'Google Demo',
    role: 'user',
  },
];

type RawMeeting = {
  id: number;
  dayOffset: number;
  time: string;
  durationMinutes: number;
  title: string;
  titleAr?: string;
  description: string;
  descriptionAr?: string;
  meetLink: string;
  canceled?: boolean;
  attendees: {
    name: string;
    nameAr?: string;
    avatar?: string;
    status?: 'invited' | 'going' | 'declined';
  }[];
  organizer: string;
  organizerAr?: string;
  location: string;
  locationAr?: string;
};

/**
 * Which demo accounts are invited to which fixture meeting (fixture ids, not
 * database ids). A fresh database needs real memberships or the authenticated
 * meeting list — which the server scopes to the reader — would be empty on the
 * first launch. Statuses are mixed so the card shows both an unanswered
 * invitation and an accepted one.
 *
 * These are only written while seeding an empty database; a developer's own
 * RSVPs are never overwritten.
 */
const DEMO_MEETING_MEMBERS: Readonly<
  Record<
    number,
    readonly {
      userId: string;
      status: 'invited' | 'going' | 'declined';
    }[]
  >
> = {
  1: [{ userId: 'demo-student', status: 'invited' }],
  2: [{ userId: 'demo-google', status: 'invited' }],
  3: [{ userId: 'demo-student', status: 'going' }],
  4: [
    { userId: 'demo-student', status: 'invited' },
    { userId: 'demo-google', status: 'going' },
  ],
  5: [{ userId: 'demo-google', status: 'going' }],
  6: [{ userId: 'demo-student', status: 'going' }],
  7: [{ userId: 'demo-google', status: 'invited' }],
  8: [{ userId: 'demo-student', status: 'invited' }],
  9: [{ userId: 'demo-google', status: 'invited' }],
  10: [{ userId: 'demo-student', status: 'going' }],
  11: [{ userId: 'demo-google', status: 'invited' }],
  12: [
    { userId: 'demo-student', status: 'going' },
    { userId: 'demo-google', status: 'invited' },
  ],
  13: [{ userId: 'demo-student', status: 'going' }],
  14: [{ userId: 'demo-google', status: 'declined' }],
};

type RawSurah = {
  name: string;
  name_en: string;
  location: 'makka' | 'madina';
  number_of_ayat: number;
};

type RawEdition = {
  name: string;
  riwaya: string;
  base_url: string;
  bbox_url: string;
  bbox_reversed_url: string;
  bbox_norm_url: string;
  bbox_reversed_norm_url: string;
  first_page: number;
  last_page: number;
  theme_color: string;
};

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) {
    console.warn(`[seed] fixture missing: ${path}`);
    return null;
  }

  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch (error) {
    console.warn(`[seed] could not parse ${path}:`, error);
    return null;
  }
}

/** Local day key, matching the app's `formatDateKey` (not UTC). */
function dateKey(offsetDays: number): string {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  day.setDate(day.getDate() + offsetDays);

  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-');
}

function seedCatalog(documents: DocumentStore): void {
  const existing = documents.get<QuranCatalogRecord>('quran', 'catalog');
  if (existing) return;

  const rawSurahs = readJson<Record<string, RawSurah>>(
    fixturePath('services', 'quran', '__fixtures__', 'surah-metadata.json'),
  );
  const rawEditions = readJson<Record<string, RawEdition>>(
    fixturePath('services', 'quran', '__fixtures__', 'editions.json'),
  );

  const surahs: Record<string, SurahMetadataRecord> = {};

  for (const [key, row] of Object.entries(rawSurahs ?? {})) {
    surahs[key] = {
      number: Number(key),
      name: row.name,
      nameEnglish: row.name_en,
      location: row.location,
      ayahCount: row.number_of_ayat,
    };
  }

  // A fixture-free checkout must still boot; the reader's own CDN remains the
  // primary source, so placeholders here are a last resort, not the demo path.
  if (Object.keys(surahs).length === 0) {
    for (let number = 1; number <= 114; number += 1) {
      surahs[String(number)] = {
        number,
        name: `سورة ${number}`,
        nameEnglish: `Surah ${number}`,
        location: number <= 49 ? 'makka' : 'madina',
        ayahCount: number === 1 ? 7 : 10,
      };
    }
  }

  const editions: Record<string, QuranEditionRecord> = {};

  for (const [key, row] of Object.entries(rawEditions ?? {})) {
    editions[key] = {
      key,
      name: row.name,
      riwaya: row.riwaya,
      baseUrl: row.base_url,
      bboxUrl: row.bbox_url,
      bboxReversedUrl: row.bbox_reversed_url,
      bboxNormUrl: row.bbox_norm_url,
      bboxReversedNormUrl: row.bbox_reversed_norm_url,
      firstPage: row.first_page,
      lastPage: row.last_page,
      themeColor: row.theme_color,
    };
  }

  documents.set('quran', 'catalog', { surahs, editions });
  documents.set('quran', 'editions', editions);
}

function seedProgress(
  db: DatabaseSync,
  userId: string,
  reviewedDaysAgo: (surahNumber: number) => number,
  percentFor: (surahNumber: number) => number,
): void {
  const repo = createQuranRepository(db);

  for (let surahNumber = 1; surahNumber <= 114; surahNumber += 1) {
    const percent = percentFor(surahNumber);

    repo.putProgress(userId, {
      surahNumber,
      percent,
      lastReviewed:
        percent === 0 ? null : dateKey(-reviewedDaysAgo(surahNumber)),
    });
  }
}

export function seedIfEmpty(input: {
  db: DatabaseSync;
  documents: DocumentStore;
}): void {
  const { db, documents } = input;

  seedCatalog(documents);

  const users = createUsersRepository(db);

  /*
   * A developer's database predates the group tables. The migration creates
   * them; this pass backfills membership and meeting ownership so an existing
   * checkout gets the same demo as a fresh one, without overwriting the rows a
   * developer already edited.
   */
  if (users.countAll() > 0) {
    seedGroups(db);
    assignUngroupedMeetings(db);
    seedExtraGroupMeetings(db);
    seedDemoNotes(db);

    return;
  }

  const passwordHash = hashPassword(SEED_PASSWORD);

  for (const account of SEED_ACCOUNTS) {
    users.insert({
      id: account.uid,
      email: account.email,
      passwordHash,
      displayName: account.displayName,
      photoURL: null,
      phoneNumber: null,
      role: account.role,
    });

    ensureProfile(documents, account.uid);

    if (account.uid === 'demo-student') {
      writeProfile(documents, account.uid, {
        bio: 'طالب في حلقة تحفيظ القرآن.',
        locale: 'ar',
        notifications: true,
      });
    }
  }

  seedGroups(db);
  seedMeetings(db);
  seedExtraGroupMeetings(db);
  seedStudentQuran(db);
  seedDemoNotes(db);
}

function seedGroups(db: DatabaseSync): void {
  const groups = createGroupsRepository(db);

  for (const group of SEED_GROUPS) {
    groups.save(group);
  }

  for (const member of SEED_MEMBERSHIPS) {
    groups.addMember(member.groupId, member.userId, member.role);
  }
}

function assignUngroupedMeetings(db: DatabaseSync): void {
  db.prepare('UPDATE meetings SET group_id = ? WHERE group_id IS NULL').run(
    DEFAULT_GROUP_ID,
  );
}

function seedMeetings(db: DatabaseSync): void {
  const fixture = readJson<{ meetings: RawMeeting[] }>(
    fixturePath('data', 'mock', 'MeetingsMock.json'),
  );
  const repo = createMeetingsRepository(db);
  const accounts = new Map(
    SEED_ACCOUNTS.map((account) => [account.uid, account]),
  );

  for (const row of fixture?.meetings ?? []) {
    if (!Number.isFinite(row.dayOffset)) continue;

    const meeting = repo.create({
      title: row.title,
      titleAr: row.titleAr ?? null,
      description: row.description,
      descriptionAr: row.descriptionAr ?? null,
      date: dateKey(row.dayOffset),
      time: row.time,
      durationMinutes: row.durationMinutes,
      meetLink: row.meetLink,
      canceled: row.canceled ?? false,
      organizer: row.organizer,
      organizerAr: row.organizerAr ?? null,
      location: row.location,
      locationAr: row.locationAr ?? null,
      groupId: DEFAULT_GROUP_ID,
      attendees: (row.attendees ?? []).map((attendee) => ({
        name: attendee.name,
        nameAr: attendee.nameAr ?? null,
        avatar: attendee.avatar ?? null,
        userId: null,
        status: attendee.status ?? 'invited',
      })),
    });

    for (const member of DEMO_MEETING_MEMBERS[row.id] ?? []) {
      const account = accounts.get(member.userId);
      if (!account) continue;

      repo.addAttendee(meeting.id, {
        userId: account.uid,
        name: account.displayName,
        status: member.status,
      });
    }
  }
}

/**
 * One meeting in each additional organization, so a multi-group reader sees a
 * schedule that actually differs per group. Written only when that group has no
 * meeting yet, so a developer's own rows are never duplicated.
 */
function seedExtraGroupMeetings(db: DatabaseSync): void {
  const repo = createMeetingsRepository(db);
  const hasMeeting = (groupId: string): boolean => {
    const row = db
      .prepare('SELECT COUNT(*) AS count FROM meetings WHERE group_id = ?')
      .get(groupId) as { count: number } | undefined;

    return Number(row?.count ?? 0) > 0;
  };

  if (!hasMeeting(SECOND_GROUP_ID)) {
    repo.create({
      title: 'Tajweed review',
      titleAr: 'مراجعة التجويد',
      description: 'Listen, correct and repeat before the next recitation.',
      descriptionAr: 'استمع وصحّح وأعد قبل التلاوة القادمة.',
      date: dateKey(3),
      time: '17:00',
      durationMinutes: 45,
      meetLink: '',
      organizer: 'Tajweed Association',
      organizerAr: 'جمعية التجويد',
      location: 'Online',
      locationAr: 'عن بعد',
      groupId: SECOND_GROUP_ID,
    });
  }

  if (!hasMeeting(ISOLATED_GROUP_ID)) {
    repo.create({
      title: 'Noor school circle',
      titleAr: 'حلقة مدرسة النور',
      description: 'A school-only circle used to prove group isolation.',
      descriptionAr: 'حلقة خاصة بالمدرسة لإثبات عزل الجهات.',
      date: dateKey(2),
      time: '16:00',
      durationMinutes: 30,
      meetLink: '',
      organizer: 'Noor School',
      organizerAr: 'مدرسة النور',
      location: 'School hall',
      locationAr: 'قاعة المدرسة',
      groupId: ISOLATED_GROUP_ID,
    });
  }
}

function seedStudentQuran(db: DatabaseSync): void {
  const student = 'demo-student';
  const repo = createQuranRepository(db);

  // Shaped like a student working through Juz' Amma first: short surahs are
  // complete, the long middle is patchy. Deterministic so screenshots and tests
  // do not drift between launches.
  const percentFor = (surahNumber: number): number => {
    if (surahNumber >= 112) return 100;
    if (surahNumber >= 78) return Math.min(100, 60 + ((surahNumber * 7) % 41));
    if (surahNumber <= 20) return (surahNumber * 11) % 101;

    return (surahNumber * 13 + 17) % 61;
  };

  seedProgress(
    db,
    student,
    (surahNumber) => 2 + ((surahNumber * 7) % 40),
    percentFor,
  );

  repo.createBookmark(student, {
    id: 'bookmark-fatiha',
    surah: 1,
    ayah: 1,
    absoluteNumber: 1,
    label: 'الفاتحة',
  });
  repo.createBookmark(student, {
    id: 'bookmark-ikhlas',
    surah: 112,
    ayah: 1,
    absoluteNumber: 6222,
    label: 'الإخلاص',
  });

  repo.saveNote(student, {
    id: 'note-fatiha-1',
    surah: 1,
    ayah: 1,
    absoluteNumber: 1,
    text: 'بسم الله الرحمن الرحيم — بداية كل شيء بخير.',
    createdAt: Date.now() - 86_400_000,
  });
  repo.saveNote(student, {
    id: 'note-ikhlas-1',
    surah: 112,
    ayah: 1,
    absoluteNumber: 6222,
    text: 'قل هو الله أحد — أسهل سورة للحفظ في البداية.',
    createdAt: Date.now() - 3_600_000,
  });
}

type SeedNote = {
  userId: string;
  id: string;
  surah: number;
  ayah: number;
  absoluteNumber: number;
  text: string;
  hoursAgo: number;
  scope: 'personal' | 'shared';
  /** Shared notes default to the halqa; the other organizations pass their id. */
  groupId?: string;
  /** A leader hid this note from members. */
  hidden?: boolean;
};

/** Long enough to force the note dialog to scroll on a phone. */
const LONG_SHARED_NOTE = [
  'تأمل طويل في الآية: الإيمان ليس كلمة تُقال، بل عمل يظهر في السلوك اليومي.',
  'لاحظ كيف قدّم الله الإيمان ثم العمل الصالح، وكيف ربط الجزاء بالعمل لا بالدعوى.',
  'اكتب مثالًا واحدًا من يومك: موقف كان فيه قولك أسبق من فعلك، ثم موقف عكسه.',
  'ثم اقرأ الآية مرة أخرى بصوت مسموع، وتوقف عند كل كلمة تفتح لك معنى جديدًا.',
  'وأخيرًا اجعل لنفسك وردًا أسبوعيًا لمراجعة هذه الآية مع أحد إخوانك في الحلقة.',
  'هذه الملاحظة طويلة عمدًا لتختبر تمرير النص داخل نافذة الملاحظة على الهاتف.',
].join(' ');

/** A personal note long enough to make its dialog scroll. */
const LONG_PERSONAL_NOTE = [
  'تدبّر شخصي طويل في آية الميثاق: أخذ الله الميثاق على بني إسرائيل ورفع فوقهم الطور، ثم أمرهم أن يأخذوا ما آتاهم بقوة.',
  'الدرس الأول أن العلم ليس ترفًا ذهنيًا، بل أمانة تُحمّل صاحبها مسؤولية العمل به قبل أن يطالب به غيره.',
  'الدرس الثاني أن «بقوة» لا تعني الشدة على الناس، بل الصدق مع النفس في تنفيذ ما عرفته من الحق ولو كلف ذلك مجهودًا.',
  'اكتب الآن موقفًا واحدًا كنت فيه ضعيفًا في تنفيذ ما تعلمته، ثم حدد خطوة صغيرة تصلح بها ذلك اليوم.',
  'ثم أعد قراءة الآية بصوت مسموع وتوقف عند كلمة «بقوة»، واسأل نفسك: أين موضع القوة في وردي اليوم؟',
  'وأخيرًا اجعل هذه الملاحظة في ورد المراجعة، وشارك خلاصتها مع إخوانك في الحلقة دون إطالة.',
].join(' ');

const LONG_BAQARAH_63_SHARED_NOTE = [
  'تأمل جماعي في آية الميثاق ورفع الطور: بدأت القصة بميثاق واضح، ثم جاء الأمر بأخذ ما أُعطي بقوة، ثم تذكّر ما فيه.',
  'لاحظ الترتيب: علمٌ وميثاق، ثم قوة في التنفيذ، ثم ذكرٌ دائم يمنع النسيان. أي حلقة تحفظ بلا عمل تبقى معلقة فوق رؤوس أصحابها.',
  'في حلقتنا نريد ثلاثة أمور: أن نحفظ بصدق، أن نفهم المعنى قبل الحفظ، وأن نعيش آية واحدة كل أسبوع لا أن نمرّ عليها مرورًا سريعًا.',
  'اقتراح عملي: يقسم الأعضاء الآية أربع وقفات، يشرح كل واحد وقفة بكلماته، ثم يعيد الجميع الآية من حفظهم أمام المجموعة.',
  'تذكير مهم: من رفع الله فوقه كتابه لا ينبغي أن يخفضه بالعمل، فالحجة التي قامت علينا هي نفسها التي تشفع لنا إن صدقنا.',
  'هذه الملاحظة طويلة عمدًا لتختبر تمرير النص داخل نافذة الملاحظة وعلى قائمة الملاحظات في الهاتف.',
].join(' ');

const LONG_BAQARAH_64_SHARED_NOTE = [
  'وقفة طويلة عند قوله تعالى «ثم توليتم من بعد ذلك»: التولي ليس بالضرورة ترك الدين كله، بل قد يكون فتورًا بعد عهد قريب.',
  'لكن الآية لا تترك الإنسان في لومه، فتذكر فضل الله ورحمته، ولولا ذلك لكنا من الخاسرين. الرحمة هنا سابقة للتوفيق.',
  'فائدة للحلقة: نبدأ المراجعة بذكر نعمة تذكرناها من الله في يومنا، ثم نقرأ الآية بتمهل، ثم نكتب خطوة توبة صغيرة محددة.',
  'تنبيه: لا تجعل كثرة الزلات مدخلًا لليأس؛ فالتولي بعد الميثاق وقع من خيار الأمة، ومع ذلك فتح الله باب الفضل والرحمة.',
  'اسأل نفسك: ما العهد الذي عاهدت الله عليه في صغري؟ وكيف أجدده اليوم بعمل واضح لا بشعار عام؟',
  'هذه الملاحظة طويلة عمدًا لتختبر تمرير النص داخل نافذة الملاحظة وعلى قائمة الملاحظات في الهاتف.',
].join(' ');

/**
 * Notes that cover every state the panel can show.
 *
 * - `1:1`, `2:62`, `2:255`, `112:1` have both personal and shared notes.
 * - `2:3` is personal-only; `2:153` is shared-only.
 * - `1:3` has neither, for both empty states.
 * - Shared notes come from the leader and two members, so a row can identify
 *   its author and the current reader can see their own ("you").
 * - `2:63` has several personal notes (including long and English ones) and
 *   rich shared lists in both groups; `2:64` is shared-only for the student.
 * - Long shared notes force scrolling/overflow, hidden notes differ between
 *   leader and member views, and seeded reactions exercise every tally.
 */
const DEMO_NOTES: readonly SeedNote[] = [
  {
    userId: 'demo-student',
    id: 'note-fatiha-1',
    surah: 1,
    ayah: 1,
    absoluteNumber: 1,
    text: 'بسم الله الرحمن الرحيم — بداية كل شيء بخير.',
    hoursAgo: 24,
    scope: 'personal',
  },
  {
    userId: 'demo-student',
    id: 'note-ikhlas-1',
    surah: 112,
    ayah: 1,
    absoluteNumber: 6222,
    text: 'قل هو الله أحد — أسهل سورة للحفظ في البداية.',
    hoursAgo: 1,
    scope: 'personal',
  },
  {
    userId: 'demo-student',
    id: 'note-baqarah-62-personal',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'أراجع معاني هذه الآية قبل حلقة الغد.',
    hoursAgo: 6,
    scope: 'personal',
  },
  {
    userId: 'demo-student',
    id: 'note-baqarah-255-personal',
    surah: 2,
    ayah: 255,
    absoluteNumber: 262,
    text: 'آية الكرسي: أثبتها في وردي اليومي.',
    hoursAgo: 30,
    scope: 'personal',
  },
  {
    userId: 'demo-student',
    id: 'note-baqarah-3-personal',
    surah: 2,
    ayah: 3,
    absoluteNumber: 10,
    text: 'الخشوع في الصلاة — ملاحظة خاصة.',
    hoursAgo: 48,
    scope: 'personal',
  },
  {
    userId: 'demo-google',
    id: 'note-ikhlas-google-personal',
    surah: 112,
    ayah: 1,
    absoluteNumber: 6222,
    text: 'A private note that should never appear in the student list.',
    hoursAgo: 12,
    scope: 'personal',
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-fatiha-shaykh',
    surah: 1,
    ayah: 1,
    absoluteNumber: 1,
    text: 'نبدأ بتدبّر معاني الفاتحة في الحلقة القادمة.',
    hoursAgo: 5,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-fatiha-google',
    surah: 1,
    ayah: 1,
    absoluteNumber: 1,
    text: 'الفاتحة تجمع أصول الدعاء؛ تأمّلها قبل الحلقة.',
    hoursAgo: 4,
    scope: 'shared',
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-baqarah-62-shaykh',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'هذه الآية تجمع بين الإيمان والعمل الصالح؛ اكتب مثالًا من حياتك.',
    hoursAgo: 3,
    scope: 'shared',
  },
  {
    userId: 'demo-student',
    id: 'shared-baqarah-62-student',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'سؤال للحلقة: هل يسبق الإيمان العمل أم العكس؟',
    hoursAgo: 2,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-baqarah-62-google',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'تذكير: نراجع الآية بصوت مسموع في بداية اللقاء.',
    hoursAgo: 1,
    scope: 'shared',
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-baqarah-62-shaykh-2',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'لاحظ ترتيب الآية: الإيمان أولًا، ثم العمل الصالح. ابدأ بقلبك قبل جوارحك.',
    hoursAgo: 7,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-baqarah-62-google-2',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'وقفة على قوله «ولا خوف عليهم ولا هم يحزنون»: الأمن الحقيقي يبدأ من اليقين بالله.',
    hoursAgo: 9,
    scope: 'shared',
  },
  {
    userId: 'demo-student',
    id: 'shared-baqarah-62-student-2',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'أجمل ما في الآية أنها جمعت أهل الملل جميعًا على ميزان واحد: الإيمان والعمل الصالح.',
    hoursAgo: 10,
    scope: 'shared',
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-baqarah-62-shaykh-3',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'احفظ الآية على خمس وقفات: الإيمان، اليوم الآخر، العمل الصالح، الأجر، ونفي الخوف والحزن. ثم أعدها من حفظك.',
    hoursAgo: 12,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-baqarah-62-google-3',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'سؤال للمراجعة: كيف يظهر العمل الصالح في يومك العادي خارج الحلقة؟',
    hoursAgo: 14,
    scope: 'shared',
  },
  {
    userId: 'demo-student',
    id: 'shared-baqarah-62-student-3',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'ربطت الآية بورد الصباح: أقرأها بعد الفجر، ثم أكتب عملًا واحدًا أنويه لهذا اليوم.',
    hoursAgo: 16,
    scope: 'shared',
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-baqarah-62-shaykh-4',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'تنبيه لغوي لطيف: «هَادُوا» و«الصابئين» أسماء أمم، فلا تجعلها وقفًا تامًا عند القراءة. راجع الوقف مع شيخك.',
    hoursAgo: 18,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-baqarah-62-google-4',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'أعادتني الآية إلى معنى الرجاء: من آمن وعمل لا يضيع أجره عند ربه.',
    hoursAgo: 20,
    scope: 'shared',
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-baqarah-255-shaykh',
    surah: 2,
    ayah: 255,
    absoluteNumber: 262,
    text: 'آية الكرسي — اقرأها بعد كل صلاة، وتأمّل أسماء الله فيها.',
    hoursAgo: 8,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-baqarah-153-google',
    surah: 2,
    ayah: 153,
    absoluteNumber: 160,
    text: 'الصبر والصلاة — محور حديث الأسبوع.',
    hoursAgo: 7,
    scope: 'shared',
  },
  {
    userId: 'demo-student',
    id: 'shared-ikhlas-student',
    surah: 112,
    ayah: 1,
    absoluteNumber: 6222,
    text: 'الإخلاص: سورة قصيرة لكن معانيها عظيمة.',
    hoursAgo: 3,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-ikhlas-google',
    surah: 112,
    ayah: 1,
    absoluteNumber: 6222,
    text: 'أحب قراءتها في الوتر؛ شاركوا تلاوتكم.',
    hoursAgo: 2,
    scope: 'shared',
  },

  /*
   * The second organization. Its notes are different text at the same ayat, so
   * switching the organization visibly changes the list while the ayah stays
   * put. The student leads here and is only a member of the halqa.
   */
  {
    userId: 'demo-student',
    id: 'shared-jamiyat-62-student',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'قيادة جمعية التجويد: نبدأ اللقاء بمراجعة معاني الآية ثم التلاوة.',
    hoursAgo: 6,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },
  {
    userId: 'demo-google',
    id: 'shared-jamiyat-62-google',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'ملاحظة عضو في جمعية التجويد: أحب أن نركز على مخارج الحروف.',
    hoursAgo: 4,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },
  {
    userId: 'demo-google',
    id: 'shared-jamiyat-long-google',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: LONG_SHARED_NOTE,
    hoursAgo: 5,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },
  {
    userId: 'demo-google',
    id: 'shared-jamiyat-62-hidden-google',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'هذه الملاحظة مخفية بواسطة قائد الجمعية، ولا يراها الأعضاء.',
    hoursAgo: 3,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
    hidden: true,
  },
  {
    userId: 'demo-student',
    id: 'shared-jamiyat-255-student',
    surah: 2,
    ayah: 255,
    absoluteNumber: 262,
    text: 'في جمعية التجويد نقرأ آية الكرسي بتدبر قبل كل لقاء.',
    hoursAgo: 9,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },

  /*
   * The third organization exists only for isolation: the student is not a
   * member, so none of these notes or its meetings may leak into his session.
   */
  {
    userId: 'demo-google',
    id: 'shared-noor-62-google',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'مدرسة النور: ملاحظة خاصة بأعضاء المدرسة فقط.',
    hoursAgo: 7,
    scope: 'shared',
    groupId: ISOLATED_GROUP_ID,
  },

  /* A hidden halqa note: the shaykh sees it, the students do not. */
  {
    userId: 'demo-google',
    id: 'shared-halqa-62-hidden-google',
    surah: 2,
    ayah: 62,
    absoluteNumber: 69,
    text: 'ملاحظة أخفاها قائد الحلقة لمراجعتها مع صاحبها.',
    hoursAgo: 2,
    scope: 'shared',
    hidden: true,
  },

  /*
   * 2:63 (absolute 70). Personal notes are populated for the student with a
   * long and an English example; 2:64 below stays personal-empty.
   */
  {
    userId: 'demo-student',
    id: 'note-baqarah-63-personal-arabic',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'الميثاق ورفع الطور: خذ ما آتاك الله بقوة، ولا تؤخر العمل بما تعلم.',
    hoursAgo: 1,
    scope: 'personal',
  },
  {
    userId: 'demo-student',
    id: 'note-baqarah-63-personal-english',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'Personal reflection: the covenant at Mount Tur is a reminder that hearing revelation is not enough — I must act on what I know.',
    hoursAgo: 3,
    scope: 'personal',
  },
  {
    userId: 'demo-student',
    id: 'note-baqarah-63-personal-long',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: LONG_PERSONAL_NOTE,
    hoursAgo: 7,
    scope: 'personal',
  },
  {
    userId: 'demo-student',
    id: 'note-baqarah-63-personal-question',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'سؤال أراجعه مع الشيخ: ما معنى «خذوا ما آتيناكم بقوة» في واجباتي اليومية؟',
    hoursAgo: 11,
    scope: 'personal',
  },

  /* Halqa-othman shared notes at 2:63. */
  {
    userId: 'demo-student',
    id: 'shared-halqa-63-student',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'سؤال للحلقة: كيف نأخذ ما آتانا الله بقوة في الحفظ والمراجعة؟',
    hoursAgo: 2,
    scope: 'shared',
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-halqa-63-shaykh',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'الميثاق ورفع الطور: عظم الأمانة التي حملها بنو إسرائيل، وكيف نستقبل كلام الله اليوم.',
    hoursAgo: 4,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-halqa-63-google',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'وقفة عند «واذكروا ما فيه»: الذكر حفظ مع عمل، لا مجرد تلاوة عابرة.',
    hoursAgo: 6,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-halqa-63-english-google',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'Shared halqa note in English: take the covenant seriously — remember what is in it and act on it.',
    hoursAgo: 9,
    scope: 'shared',
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-halqa-63-long-shaykh',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: LONG_BAQARAH_63_SHARED_NOTE,
    hoursAgo: 12,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-halqa-63-hidden-google',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'ملاحظة مخفية في حلقة عثمان: راجعوا الوقف والابتداء في آية الميثاق قبل اللقاء القادم.',
    hoursAgo: 3,
    scope: 'shared',
    hidden: true,
  },

  /* Jamiyat-tajweed shared notes at 2:63. */
  {
    userId: 'demo-student',
    id: 'shared-jamiyat-63-student',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'في جمعية التجويد: نراجع مخارج الحروف في «خذوا ما آتيناكم بقوة» قبل التلاوة.',
    hoursAgo: 2,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-jamiyat-63-shaykh',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'الجمعية: لاحظوا المدود في «وإذ أخذنا» و«ما آتيناكم» عند القراءة الجماعية.',
    hoursAgo: 4,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },
  {
    userId: 'demo-google',
    id: 'shared-jamiyat-63-google',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'سؤال للأعضاء: ما الفرق بين أخذ الكتاب بقوة وأخذه بهدوء؟',
    hoursAgo: 6,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },
  {
    userId: 'demo-google',
    id: 'shared-jamiyat-63-long-google',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: LONG_BAQARAH_63_SHARED_NOTE,
    hoursAgo: 10,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },
  {
    userId: 'demo-google',
    id: 'shared-jamiyat-63-hidden-google',
    surah: 2,
    ayah: 63,
    absoluteNumber: 70,
    text: 'ملاحظة مخفية بواسطة قائد جمعية التجويد: نراجع أحكام النون الساكنة قبل اللقاء.',
    hoursAgo: 3,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
    hidden: true,
  },

  /*
   * 2:64 (absolute 71). The student has no personal notes here, so the
   * personal tab shows its empty state while both shared groups stay rich.
   */
  {
    userId: 'demo-student',
    id: 'shared-halqa-64-student',
    surah: 2,
    ayah: 64,
    absoluteNumber: 71,
    text: 'بعد التولي يبقى فضل الله ورحمته: مدخل للتوبة لا لليأس.',
    hoursAgo: 1,
    scope: 'shared',
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-halqa-64-shaykh',
    surah: 2,
    ayah: 64,
    absoluteNumber: 71,
    text: 'وقفة عند «فلولا فضل الله عليكم ورحمته»: الفضل والرحمة أسبق من العمل.',
    hoursAgo: 3,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-halqa-64-google',
    surah: 2,
    ayah: 64,
    absoluteNumber: 71,
    text: 'سؤال: كيف نذكر فضل الله في يومنا بدلًا من لوم أنفسنا فقط؟',
    hoursAgo: 5,
    scope: 'shared',
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-halqa-64-long-shaykh',
    surah: 2,
    ayah: 64,
    absoluteNumber: 71,
    text: LONG_BAQARAH_64_SHARED_NOTE,
    hoursAgo: 8,
    scope: 'shared',
  },
  {
    userId: 'demo-google',
    id: 'shared-halqa-64-hidden-google',
    surah: 2,
    ayah: 64,
    absoluteNumber: 71,
    text: 'ملاحظة مخفية في حلقة عثمان حول التولي بعد الميثاق: تحتاج مراجعة مع صاحبها.',
    hoursAgo: 2,
    scope: 'shared',
    hidden: true,
  },
  {
    userId: 'demo-student',
    id: 'shared-jamiyat-64-student',
    surah: 2,
    ayah: 64,
    absoluteNumber: 71,
    text: 'جمعية التجويد: الوقف على «من الخاسرين» وبيان معنى الفضل والرحمة.',
    hoursAgo: 1,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },
  {
    userId: 'demo-shaykh',
    id: 'shared-jamiyat-64-shaykh',
    surah: 2,
    ayah: 64,
    absoluteNumber: 71,
    text: 'الجمعية: نقرأ الآية بترتيل ونتوقف عند «ثم توليتم» لنستشعر العهد.',
    hoursAgo: 3,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },
  {
    userId: 'demo-google',
    id: 'shared-jamiyat-64-google',
    surah: 2,
    ayah: 64,
    absoluteNumber: 71,
    text: 'سؤال للأعضاء: ما الفرق بين الخسران المبين والرجاء في رحمة الله؟',
    hoursAgo: 5,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },
  {
    userId: 'demo-google',
    id: 'shared-jamiyat-64-long-google',
    surah: 2,
    ayah: 64,
    absoluteNumber: 71,
    text: LONG_BAQARAH_64_SHARED_NOTE,
    hoursAgo: 8,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
  },
  {
    userId: 'demo-google',
    id: 'shared-jamiyat-64-hidden-google',
    surah: 2,
    ayah: 64,
    absoluteNumber: 71,
    text: 'ملاحظة مخفية في جمعية التجويد: راجعوا مخارج الحروف في «توليتم» قبل التسجيل.',
    hoursAgo: 2,
    scope: 'shared',
    groupId: SECOND_GROUP_ID,
    hidden: true,
  },
];

type SeedNoteReaction = {
  noteId: string;
  userId: string;
  reaction: NoteReaction;
};

/**
 * Seeded tallies on 2:63/2:64 notes. They are applied through the repository
 * after the notes exist, so every reaction count and `mine` state on the notes
 * screen has a live example without tests creating fresh notes seeing any.
 */
const DEMO_NOTE_REACTIONS: readonly SeedNoteReaction[] = [
  // Personal notes at 2:63 (author reactions only).
  {
    noteId: 'note-baqarah-63-personal-arabic',
    userId: 'demo-student',
    reaction: 'heart',
  },
  {
    noteId: 'note-baqarah-63-personal-english',
    userId: 'demo-student',
    reaction: 'benefit',
  },

  // Halqa-othman at 2:63.
  {
    noteId: 'shared-halqa-63-shaykh',
    userId: 'demo-student',
    reaction: 'heart',
  },
  {
    noteId: 'shared-halqa-63-shaykh',
    userId: 'demo-google',
    reaction: 'benefit',
  },
  {
    noteId: 'shared-halqa-63-student',
    userId: 'demo-google',
    reaction: 'heart',
  },
  {
    noteId: 'shared-halqa-63-student',
    userId: 'demo-shaykh',
    reaction: 'heart',
  },
  {
    noteId: 'shared-halqa-63-google',
    userId: 'demo-student',
    reaction: 'benefit',
  },
  {
    noteId: 'shared-halqa-63-google',
    userId: 'demo-shaykh',
    reaction: 'ameen',
  },
  {
    noteId: 'shared-halqa-63-long-shaykh',
    userId: 'demo-google',
    reaction: 'heart',
  },
  {
    noteId: 'shared-halqa-63-long-shaykh',
    userId: 'demo-student',
    reaction: 'ameen',
  },

  // Jamiyat-tajweed at 2:63.
  {
    noteId: 'shared-jamiyat-63-shaykh',
    userId: 'demo-student',
    reaction: 'heart',
  },
  {
    noteId: 'shared-jamiyat-63-shaykh',
    userId: 'demo-google',
    reaction: 'benefit',
  },
  {
    noteId: 'shared-jamiyat-63-student',
    userId: 'demo-google',
    reaction: 'heart',
  },
  {
    noteId: 'shared-jamiyat-63-student',
    userId: 'demo-shaykh',
    reaction: 'heart',
  },
  {
    noteId: 'shared-jamiyat-63-google',
    userId: 'demo-student',
    reaction: 'benefit',
  },
  {
    noteId: 'shared-jamiyat-63-google',
    userId: 'demo-shaykh',
    reaction: 'ameen',
  },
  {
    noteId: 'shared-jamiyat-63-long-google',
    userId: 'demo-shaykh',
    reaction: 'benefit',
  },

  // Halqa-othman at 2:64.
  {
    noteId: 'shared-halqa-64-shaykh',
    userId: 'demo-student',
    reaction: 'ameen',
  },
  {
    noteId: 'shared-halqa-64-shaykh',
    userId: 'demo-google',
    reaction: 'heart',
  },
  {
    noteId: 'shared-halqa-64-student',
    userId: 'demo-google',
    reaction: 'heart',
  },
  {
    noteId: 'shared-halqa-64-student',
    userId: 'demo-shaykh',
    reaction: 'heart',
  },
  {
    noteId: 'shared-halqa-64-google',
    userId: 'demo-student',
    reaction: 'benefit',
  },
  {
    noteId: 'shared-halqa-64-google',
    userId: 'demo-shaykh',
    reaction: 'heart',
  },
  {
    noteId: 'shared-halqa-64-long-shaykh',
    userId: 'demo-google',
    reaction: 'benefit',
  },

  // Jamiyat-tajweed at 2:64.
  {
    noteId: 'shared-jamiyat-64-shaykh',
    userId: 'demo-student',
    reaction: 'benefit',
  },
  {
    noteId: 'shared-jamiyat-64-shaykh',
    userId: 'demo-google',
    reaction: 'heart',
  },
  {
    noteId: 'shared-jamiyat-64-student',
    userId: 'demo-google',
    reaction: 'heart',
  },
  {
    noteId: 'shared-jamiyat-64-student',
    userId: 'demo-shaykh',
    reaction: 'heart',
  },
  {
    noteId: 'shared-jamiyat-64-google',
    userId: 'demo-student',
    reaction: 'ameen',
  },
  {
    noteId: 'shared-jamiyat-64-google',
    userId: 'demo-shaykh',
    reaction: 'heart',
  },
  {
    noteId: 'shared-jamiyat-64-long-google',
    userId: 'demo-shaykh',
    reaction: 'benefit',
  },
];

function seedDemoNotes(db: DatabaseSync): void {
  const repo = createQuranRepository(db);

  for (const note of DEMO_NOTES) {
    repo.saveNote(note.userId, {
      id: note.id,
      surah: note.surah,
      ayah: note.ayah,
      absoluteNumber: note.absoluteNumber,
      text: note.text,
      createdAt: Date.now() - note.hoursAgo * 3_600_000,
      scope: note.scope,
      groupId:
        note.scope === 'shared' ? (note.groupId ?? DEFAULT_GROUP_ID) : null,
      hidden: note.hidden ?? false,
    });
  }

  for (const reaction of DEMO_NOTE_REACTIONS) {
    repo.setNoteReaction(reaction.userId, reaction.noteId, reaction.reaction);
  }
}
