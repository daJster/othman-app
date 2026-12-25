#!/usr/bin/env node
/**
 * Metro, wired to the local mock backend.
 *
 * `expo start` alone leaves `EXPO_PUBLIC_MOCK_BACKEND` unset, and the app then
 * falls back to Firebase auth: the seeded accounts do not exist there, the dev
 * account buttons are compiled out, and "sign-in is down" is the only thing a
 * tester can report. Starting Metro through this wrapper makes the development
 * default explicit and reproducible:
 *
 *   npm start           Metro + mock auth (run `npm run mock`, or `npm run dev`)
 *   npm start:offline   the old behaviour: fixture data, Firebase auth
 *
 * The flag is an `EXPO_PUBLIC_` variable because Metro inlines it; setting it
 * after the process starts has no effect, which is why this has to be the
 * launcher rather than a runtime check.
 */

import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const expoBin = resolve(root, 'node_modules', 'expo', 'bin', 'cli');
const isWindows = process.platform === 'win32';

const env = {
  ...process.env,
  // An explicit value wins, so `EXPO_PUBLIC_MOCK_BACKEND=0 npm start` still
  // means offline for someone who needs it.
  EXPO_PUBLIC_MOCK_BACKEND:
    process.env.EXPO_PUBLIC_MOCK_BACKEND === '0' ? '0' : '1',
  // Development serves one SPA bundle; the static export for deploy keeps
  // per-route HTML. See `web.output` in app.config.ts.
  EXPO_WEB_OUTPUT: process.env.EXPO_WEB_OUTPUT ?? 'single',
};

const child = spawn(
  process.execPath,
  ['--max-old-space-size=8192', expoBin, 'start', ...process.argv.slice(2)],
  { cwd: root, env, stdio: 'inherit', shell: false },
);

function stop(code) {
  if (isWindows && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      shell: false,
    });
  } else {
    child.kill('SIGTERM');
  }

  process.exit(code);
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
child.on('exit', (code) => process.exit(code ?? 0));

if (env.EXPO_PUBLIC_MOCK_BACKEND === '1') {
  console.log('');
  console.log('  Metro is running against the mock backend on :9000.');
  console.log(
    '  If the API is not up yet, run `npm run mock` in another terminal.',
  );
  console.log('');
}
