import { resolveBackendBaseUrl } from '../config';

/**
 * The API address is the difference between "sign-in is down" and a working
 * device. These pin the precedence documented in `config.ts`.
 */
describe('resolveBackendBaseUrl', () => {
  it('prefers an explicit URL and strips trailing slashes', () => {
    expect(
      resolveBackendBaseUrl({
        explicitUrl: 'http://10.1.2.3:9100///',
        hostUri: '192.168.1.24:8081',
        platform: 'ios',
      }),
    ).toBe('http://10.1.2.3:9100');
  });

  it('uses the Metro host a physical device already reached', () => {
    expect(
      resolveBackendBaseUrl({
        hostUri: '192.168.1.24:8081',
        platform: 'ios',
      }),
    ).toBe('http://192.168.1.24:9000');

    expect(
      resolveBackendBaseUrl({
        hostUri: '192.168.1.24:8081',
        platform: 'android',
      }),
    ).toBe('http://192.168.1.24:9000');
  });

  it('falls back to the Android emulator loopback, not the device one', () => {
    expect(
      resolveBackendBaseUrl({ hostUri: 'localhost:8081', platform: 'android' }),
    ).toBe('http://10.0.2.2:9000');
    expect(
      resolveBackendBaseUrl({ hostUri: '127.0.0.1:8081', platform: 'android' }),
    ).toBe('http://10.0.2.2:9000');
  });

  it('keeps localhost for the iOS simulator and web', () => {
    expect(
      resolveBackendBaseUrl({ hostUri: 'localhost:8081', platform: 'ios' }),
    ).toBe('http://localhost:9000');
    expect(
      resolveBackendBaseUrl({ hostUri: 'localhost:8081', platform: 'web' }),
    ).toBe('http://localhost:9000');
  });

  it('uses the platform default when Metro reports no host at all', () => {
    expect(resolveBackendBaseUrl({ platform: 'android' })).toBe(
      'http://10.0.2.2:9000',
    );
    expect(resolveBackendBaseUrl({ hostUri: null, platform: 'ios' })).toBe(
      'http://localhost:9000',
    );
  });

  it('ignores a blank explicit URL the way .env.example spells it', () => {
    expect(
      resolveBackendBaseUrl({
        explicitUrl: '   ',
        hostUri: '10.0.0.5:8081',
        platform: 'android',
      }),
    ).toBe('http://10.0.0.5:9000');
  });

  it('on web, uses the address bar before the Metro host', () => {
    expect(
      resolveBackendBaseUrl({
        webHost: '192.168.1.24',
        hostUri: 'localhost:8081',
        platform: 'web',
      }),
    ).toBe('http://192.168.1.24:9000');

    expect(
      resolveBackendBaseUrl({
        webHost: 'localhost',
        hostUri: '192.168.1.24:8081',
        platform: 'web',
      }),
    ).toBe('http://192.168.1.24:9000');
  });

  it('never treats a phone address as the API host when it is loopback', () => {
    expect(
      resolveBackendBaseUrl({
        webHost: 'localhost',
        hostUri: 'localhost:8081',
        platform: 'web',
      }),
    ).toBe('http://localhost:9000');
  });
});
