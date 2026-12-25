import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Mock backend location + feature flag.
 *
 * The flag is read from an `EXPO_PUBLIC_` variable so Metro inlines it into the
 * bundle. `npm run dev` and `npm start` both set it; `npm start:offline` leaves
 * the app on its fixtures, so the two modes never disagree by accident.
 */

export const BACKEND_PORT = 9000;

export const MOCK_BACKEND_ENABLED =
  process.env.EXPO_PUBLIC_MOCK_BACKEND === '1' ||
  process.env.EXPO_PUBLIC_MOCK_BACKEND === 'true';

type BackendPlatform = typeof Platform.OS;

/**
 * Where the API lives from the app's point of view.
 *
 * A physical phone cannot reach `localhost` — that is the phone itself — and
 * `10.0.2.2` only exists inside the Android emulator. Hard-coding either makes
 * "sign-in is down" the first thing a real device reports. Metro already knows
 * the machine's reachable address (it is how the phone loaded the bundle), so
 * the dev server's own host is the right default:
 *
 *   1. an explicit `EXPO_PUBLIC_MOCK_API_URL` wins (staging, tunnel, remote box);
 *   2. otherwise the host Metro advertised, unless it is a loopback address;
 *   3. otherwise the platform's loopback (10.0.2.2 on Android, localhost else).
 *
 * Pure and exported so the precedence is unit-tested instead of discovered on a
 * device.
 */
export function resolveBackendBaseUrl(options: {
  explicitUrl?: string;
  /** `host:port` from `Constants.expoConfig.hostUri`, e.g. `192.168.1.24:8081`. */
  hostUri?: string | null;
  /** Web only: the hostname the page was served from. */
  webHost?: string | null;
  platform: BackendPlatform;
}): string {
  const explicit = options.explicitUrl?.trim();

  if (explicit) return explicit.replace(/\/+$/, '');

  const candidates = [options.webHost, options.hostUri];

  for (const candidate of candidates) {
    const host = candidate?.split(':')[0]?.trim();

    if (!host || isLoopback(host)) continue;

    return `http://${host}:${BACKEND_PORT}`;
  }

  if (options.platform === 'android') {
    return `http://10.0.2.2:${BACKEND_PORT}`;
  }

  return `http://localhost:${BACKEND_PORT}`;
}

function isLoopback(host: string): boolean {
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]'
  );
}

/**
 * The address Metro used to serve this bundle.
 *
 * In SDK 58 a dev client exposes it as `expoConfig.hostUri`; Expo Go used
 * `expoGoConfig.debuggerHost`. Both are absent in a production build, which is
 * exactly when the platform fallback applies.
 */
function metroHostUri(): string | null {
  const expoConfig = Constants.expoConfig as { hostUri?: string } | null;
  const expoGo = Constants as unknown as {
    expoGoConfig?: { debuggerHost?: string } | null;
  };

  return expoConfig?.hostUri ?? expoGo.expoGoConfig?.debuggerHost ?? null;
}

export function backendBaseUrl(): string {
  return resolveBackendBaseUrl({
    explicitUrl: process.env.EXPO_PUBLIC_MOCK_API_URL,
    hostUri: metroHostUri(),
    webHost: webHostname(),
    platform: Platform.OS,
  });
}

/**
 * The address bar, not Metro's idea of the host.
 *
 * A browser opened at `http://192.168.1.24:8081` is on the same machine as the
 * API only when the URL says so; `Constants.expoConfig.hostUri` still reports
 * `localhost` on web, which would strand a phone testing the web build.
 */
function webHostname(): string | null {
  if (Platform.OS !== 'web') return null;
  if (typeof window === 'undefined') return null;

  return window.location?.hostname ?? null;
}
