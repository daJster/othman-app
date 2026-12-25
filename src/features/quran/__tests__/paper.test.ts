import { paperTheme } from '../paper';

/**
 * The reader's chrome is scoped to the paper it sits on, so this decides the
 * ink: both shipped editions are paper-white, and dark mode otherwise put white
 * icons on them.
 */
describe('paperTheme', () => {
  it('gives the Tajweed paper dark ink', () => {
    expect(paperTheme('#FFFFD7')).toBe('light');
    expect(paperTheme('#FEEFD5')).toBe('light');
  });

  it('keeps light ink for a dark scan', () => {
    expect(paperTheme('#101010')).toBe('dark');
    expect(paperTheme('#000')).toBe('dark');
  });

  it('accepts short hex and missing hashes', () => {
    expect(paperTheme('fff')).toBe('light');
    expect(paperTheme('FFFFD7')).toBe('light');
  });

  it('falls back to dark ink before an edition is attached', () => {
    expect(paperTheme(null)).toBe('light');
    expect(paperTheme(undefined)).toBe('light');
    expect(paperTheme('not-a-colour')).toBe('light');
  });
});
