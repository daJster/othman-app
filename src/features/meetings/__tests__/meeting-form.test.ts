import type { Meeting } from '@/core/types';
import {
  addClockMinutes,
  clockMinutes,
  createEmptyDraft,
  durationBetween,
  endsOnNextDay,
  isMeetingDraftDirty,
  toMeetingDraft,
  toMeetingInput,
  validateMeetingDraft,
} from '../meeting-form';

const meeting: Meeting = {
  id: 7,
  title: 'Weekly review',
  titleAr: 'مراجعة الأسبوع',
  description: 'Juz 3',
  descriptionAr: 'الجزء الثالث',
  date: '2026-11-14',
  time: '18:00',
  durationMinutes: 60,
  meetLink: 'https://meet.google.com/abc',
  status: 'scheduled',
  attendees: [{ name: 'Othman', userId: 'demo-student', status: 'invited' }],
  organizer: 'Shaykh',
  organizerAr: 'الشيخ',
  location: 'Kuttab',
  locationAr: 'الكُتّاب',
};

describe('meeting form', () => {
  it('accepts a complete draft', () => {
    const draft = toMeetingDraft(meeting, 'en');

    expect(validateMeetingDraft(draft)).toEqual({});
  });

  it('rejects an impossible day, clock, duration and link', () => {
    const errors = validateMeetingDraft({
      ...createEmptyDraft(),
      title: 'x',
      date: '2026-02-30',
      time: '25:00',
      durationMinutes: '0',
      meetLink: 'meet.google.com/abc',
      attendees: [
        { userId: 'demo-student', name: 'Othman', status: 'invited' },
      ],
    });

    expect(Object.keys(errors).sort()).toEqual([
      'date',
      'durationMinutes',
      'meetLink',
      'time',
    ]);
  });

  it('requires at least one invitation', () => {
    const errors = validateMeetingDraft({
      ...createEmptyDraft(),
      title: 'Weekly review',
    });

    expect(errors.attendees).toBe('meeting.form.validation.attendees');
  });

  it('reads a clock time as minutes since midnight', () => {
    expect(clockMinutes('00:00')).toBe(0);
    expect(clockMinutes('18:15')).toBe(1095);
    expect(clockMinutes('nonsense')).toBe(0);
  });

  it('derives the length from the two clock times', () => {
    expect(durationBetween('18:00', '19:30')).toBe(90);
    expect(durationBetween('23:00', '00:30')).toBe(90);
    expect(durationBetween('18:00', '18:00')).toBe(1440);
  });

  it('moves an end time across midnight and names the next day', () => {
    expect(addClockMinutes('23:30', 90)).toBe('01:00');
    expect(endsOnNextDay('23:30', 90)).toBe(true);
    expect(endsOnNextDay('18:00', 90)).toBe(false);
    expect(endsOnNextDay('18:00', 1440)).toBe(false);
  });

  it('prefills the language the reader is looking at', () => {
    expect(toMeetingDraft(meeting, 'ar')).toMatchObject({
      title: 'مراجعة الأسبوع',
      location: 'الكُتّاب',
      organizer: 'الشيخ',
      description: 'الجزء الثالث',
    });

    expect(toMeetingDraft(meeting, 'en')).toMatchObject({
      title: 'Weekly review',
      location: 'Kuttab',
    });
  });

  it('writes both language variants from one input', () => {
    const input = toMeetingInput({
      ...createEmptyDraft(),
      title: '  مراجعة  ',
      location: 'الكُتّاب',
    });

    expect(input.title).toBe('مراجعة');
    expect(input.titleAr).toBe('مراجعة');
    expect(input.locationAr).toBe('الكُتّاب');
    expect(input.durationMinutes).toBe(60);
  });

  it('is clean when nothing changed and dirty after an edit', () => {
    const draft = toMeetingDraft(meeting, 'en');

    expect(isMeetingDraftDirty(draft, meeting, 'en')).toBe(false);
    expect(
      isMeetingDraftDirty({ ...draft, title: 'New title' }, meeting, 'en'),
    ).toBe(true);
  });

  it('treats an untouched new draft as clean', () => {
    expect(isMeetingDraftDirty(createEmptyDraft(), null)).toBe(false);
  });
});
