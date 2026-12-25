import { numberLocale, type Language } from '@/i18n';

/**
 * Reader labels.
 *
 * Numbers keep Latin digits in every language, next to Arabic reader copy. The
 * reader is where digits sit beside Arabic text constantly (page, ayah, surah
 * numbers), so this is shared rather than re-derived per component.
 */
export function formatReaderNumber(value: number, language: Language): string {
  return new Intl.NumberFormat(numberLocale(language)).format(value);
}

/**
 * Compact message date for the notes transcript: `09 Fri. March 2024`.
 *
 * The product brief pins this exact shape in both languages: a two-digit day,
 * the short Latin weekday with a period, the full month and the year. Keeping
 * one pattern also keeps bidi punctuation in the same place everywhere.
 */
export function formatNoteDate(createdAt: number): string {
  const parts = new Intl.DateTimeFormat('en-u-nu-latn', {
    day: '2-digit',
    weekday: 'short',
    month: 'long',
    year: 'numeric',
  }).formatToParts(new Date(createdAt));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';

  return `${part('day')} ${part('weekday')}. ${part('month')} ${part('year')}`;
}

/** Local calendar-day key used to group notes under one day marker. */
export function formatNoteDayKey(createdAt: number): string {
  const date = new Date(createdAt);

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    '0',
  )}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * `HH:mm` for a note's message timestamp, with Latin digits and 24-hour time so
 * it reads the same beside the pinned date pattern in every language.
 */
export function formatNoteTime(createdAt: number): string {
  const date = new Date(createdAt);

  return `${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes(),
  ).padStart(2, '0')}`;
}

/**
 * `m:ss` for the audio progress labels.
 *
 * A missing or not-yet-known duration is `--:--`, not `00:00`: at boot the
 * duration is genuinely unknown, and showing zero would suggest a broken file.
 * Seconds are floored, because a label that jumps to `0:01` before playback
 * starts reads as a false start.
 */
export function formatAudioTime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) {
    return '--:--';
  }

  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const remainder = total % 60;

  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}
