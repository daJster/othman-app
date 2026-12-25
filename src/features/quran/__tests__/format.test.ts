import {
  formatNoteDate,
  formatNoteDayKey,
  formatNoteTime,
  formatReaderNumber,
} from '../format';

/**
 * The reader prints numbers in three places (header, footer, picker). They all
 * go through the shared number locale, which keeps digits Latin in both
 * languages so Arabic copy never falls back to Arabic-Indic numerals.
 */
describe('formatReaderNumber', () => {
  it('formats with the app digit policy, not the device locale', () => {
    expect(formatReaderNumber(604, 'en')).toBe('604');
    expect(formatReaderNumber(604, 'ar')).toBe('604');
  });

  it('formats the sticky notes date as day, short weekday, month and year', () => {
    expect(formatNoteDate(Date.UTC(2024, 2, 8, 12))).toBe('08 Fri. March 2024');
    expect(formatNoteDate(Date.UTC(2024, 2, 9, 12))).toMatch(
      /^09 \w+\. March 2024$/,
    );
  });

  it('formats a message time and groups days by local calendar date', () => {
    const createdAt = new Date(2024, 2, 8, 14, 5).getTime();

    expect(formatNoteTime(createdAt)).toBe('14:05');
    expect(formatNoteTime(new Date(2024, 2, 8, 0, 7).getTime())).toBe('00:07');
    expect(formatNoteDayKey(createdAt)).toBe('2024-03-08');
    expect(formatNoteDayKey(new Date(2024, 2, 8, 23, 59).getTime())).toBe(
      '2024-03-08',
    );
    expect(formatNoteDayKey(new Date(2024, 2, 9, 0, 1).getTime())).toBe(
      '2024-03-09',
    );
  });

  it('never returns an empty string for a real position', () => {
    expect(formatReaderNumber(1, 'ar').length).toBeGreaterThan(0);
    expect(formatReaderNumber(604, 'en').length).toBeGreaterThan(0);
  });
});
