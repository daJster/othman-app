import { act, renderHook } from '@testing-library/react-native';
import { READER_BOOT_HOLD_MS, useBootGate } from '../use-boot-gate';

/**
 * The hold is a product decision — one second of "something is being prepared"
 * on the reader screen, counted from its first focus — so the number is pinned
 * here rather than left to drift with a render test that happens to wait long
 * enough.
 */
describe('useBootGate', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('stays closed until the screen is armed', async () => {
    const { result } = await renderHook(() => useBootGate(false));

    expect(result.current).toBe(false);

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    expect(result.current).toBe(false);
  });

  it('is open for a second after it is armed, then closes', async () => {
    const view = await renderHook(
      (props: unknown) => useBootGate((props as { armed: boolean }).armed),
      { initialProps: { armed: false } },
    );

    expect(view.result.current).toBe(false);

    await view.rerender({ armed: true });
    expect(view.result.current).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(900);
    });
    expect(view.result.current).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(view.result.current).toBe(false);
  });

  it('does not re-open when the screen is armed again', async () => {
    const view = await renderHook(
      (props: unknown) => useBootGate((props as { armed: boolean }).armed),
      { initialProps: { armed: true } },
    );

    await act(async () => {
      jest.advanceTimersByTime(1100);
    });
    expect(view.result.current).toBe(false);

    await view.rerender({ armed: true });
    expect(view.result.current).toBe(false);
  });

  it('ships the hold the reader actually uses', () => {
    expect(READER_BOOT_HOLD_MS).toBe(1000);
  });
});
