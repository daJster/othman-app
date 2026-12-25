import * as ScreenOrientation from 'expo-screen-orientation';
import {
  applyReaderOrientation,
  isLandscape,
  isReaderPath,
} from '../orientation';

/**
 * Orientation is a route property: the reader may rotate, everything else is
 * locked back to portrait. The lock itself is native, so these pin the decision
 * and the lock it asks for; the rotation itself is verified on a device.
 */
describe('isReaderPath', () => {
  it('matches the tab and the modal reader', () => {
    expect(isReaderPath('/quran')).toBe(true);
    expect(isReaderPath('/reader/12')).toBe(true);
    expect(isReaderPath('/reader/604')).toBe(true);
  });

  it('does not match the rest of the app', () => {
    expect(isReaderPath('/')).toBe(false);
    expect(isReaderPath('/account')).toBe(false);
    expect(isReaderPath('/quran/records')).toBe(false);
  });
});

describe('isLandscape', () => {
  it('reads the shape of the surface, not the device', () => {
    expect(isLandscape({ width: 800, height: 400 })).toBe(true);
    expect(isLandscape({ width: 400, height: 800 })).toBe(false);
    expect(isLandscape({ width: 500, height: 500 })).toBe(false);
  });
});

describe('applyReaderOrientation', () => {
  afterEach(() => {
    jest.mocked(ScreenOrientation.lockAsync).mockClear();
  });

  it('unlocks rotation in the reader', async () => {
    await applyReaderOrientation(true);

    expect(ScreenOrientation.lockAsync).toHaveBeenCalledWith(
      ScreenOrientation.OrientationLock.DEFAULT,
    );
  });

  it('locks portrait everywhere else', async () => {
    await applyReaderOrientation(false);

    expect(ScreenOrientation.lockAsync).toHaveBeenCalledWith(
      ScreenOrientation.OrientationLock.PORTRAIT_UP,
    );
  });
});
