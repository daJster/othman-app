import { useEffect, useState } from 'react';

/**
 * How long the reader's boot surface is deliberately kept up once the screen is
 * actually on screen.
 *
 * The reader is *fast*: a warm catalog, warm bbox tables and a disk-cached scan
 * resolve in a handful of frames, so a loading state that only lasts as long as
 * the work would flash for a single paint — or never be seen. A second is a
 * product decision, not a technical one: opening the mushaf should read as
 * "something is being prepared", with the emblem and the brass bar doing the
 * work, instead of the page appearing out of nowhere.
 *
 * It applies to this screen only — nothing in the app's own boot is held — and
 * it is timed from the screen's first *focus*, not from its mount: the tab
 * navigator mounts tab screens in the background, so a mount-based hold would
 * be spent before the reader ever came into view.
 *
 * It is a floor, never a delay for the work: the reader fetches and paints
 * behind the surface, so a slow boot keeps the loader up for as long as it
 * needs and the gate only decides how long it is *shown at minimum*.
 */
export const READER_BOOT_HOLD_MS = 1000;

/**
 * True for `minimumMs` after `armed` first becomes true.
 *
 * `armed` is the screen saying "the reader is now visible"; the gate never
 * re-opens once it has closed, so coming back to the tab is instant.
 */
export function useBootGate(
  armed: boolean,
  minimumMs = READER_BOOT_HOLD_MS,
): boolean {
  const [elapsed, setElapsed] = useState(false);

  useEffect(() => {
    if (!armed) return;

    const timer = setTimeout(() => setElapsed(true), minimumMs);

    return () => clearTimeout(timer);
  }, [armed, minimumMs]);

  return armed && !elapsed;
}
