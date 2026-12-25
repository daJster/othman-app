/**
 * Which ink the reader's chrome needs, given the paper it sits on.
 *
 * The reader paints itself with the edition's paper colour so the scan reaches
 * the screen's edges instead of floating on the app background. That makes the
 * header glass sit on a light surface, and the chrome's colours come from the
 * app theme: in dark mode the title and the icons were white on a pale paper
 * (#FFFFD7) — legible in a screenshot only because the screenshot is not being
 * read. A scoped light theme puts dark ink on the paper, and a dark one keeps
 * light ink if an edition ever ships a dark scan.
 *
 * The threshold is the sRGB average at 50%: above it, dark ink reads better.
 */
export type PaperTheme = 'light' | 'dark';

export function paperTheme(hex: string | null | undefined): PaperTheme {
  if (!hex) return 'light';

  const rgb = toRgb(hex);

  if (!rgb) return 'light';

  const luminance = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;

  return luminance > 0.5 ? 'light' : 'dark';
}

function toRgb(hex: string): [number, number, number] | null {
  const value = hex.trim().replace(/^#/, '');
  const full =
    value.length === 3 ? value.replace(/./g, (digit) => digit + digit) : value;

  if (!/^[0-9a-f]{6}$/i.test(full)) return null;

  const number = Number.parseInt(full, 16);

  return [(number >> 16) & 0xff, (number >> 8) & 0xff, number & 0xff];
}
