import { Platform } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';

/**
 * Screen orientation, owned in one place.
 *
 * Only the Quran reader earns landscape: the scan is taller than it is wide, so
 * in portrait it can only be shown small, and a rotated phone gives it the whole
 * width with the rest of the page a vertical slide away. Every other surface is
 * a phone-shaped layout — forms, the tab shell, the calendar — and rotating them
 * would only reflow work that was composed for portrait.
 *
 * The manifest allows rotation (`orientation: 'default'`) because a portrait-only
 * manifest cannot be re-opened for one screen at runtime. The lock therefore has
 * to be re-applied on every navigation, which the root navigator does from the
 * current path. Web has no such lock; `lockAsync` is a no-op there.
 */
const NATIVE = Platform.OS === 'android' || Platform.OS === 'ios';

export async function applyReaderOrientation(inReader: boolean): Promise<void> {
  if (!NATIVE) return;

  try {
    await ScreenOrientation.lockAsync(
      inReader
        ? ScreenOrientation.OrientationLock.DEFAULT
        : ScreenOrientation.OrientationLock.PORTRAIT_UP,
    );
  } catch {
    // A device or an OS that refuses the lock is not a reader failure: the
    // screen still works in whatever orientation it is in.
  }
}

/** True for both reader presentations: the tab and the modal route. */
export function isReaderPath(pathname: string): boolean {
  return pathname === '/quran' || pathname.startsWith('/reader');
}

/** The reader's scroll direction follows the page's shape, not the platform. */
export function isLandscape(size: { width: number; height: number }): boolean {
  return size.width > size.height;
}
