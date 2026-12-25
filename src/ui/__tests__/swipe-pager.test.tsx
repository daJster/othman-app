import { act, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { State } from 'react-native-gesture-handler';
import {
  fireGestureHandler,
  getByGestureTestId,
} from 'react-native-gesture-handler/jest-utils';
import { render } from '@/test-utils/render';
import { SwipePager } from '../swipe-pager';

/**
 * The pager's contract: a drag commits the neighbour the finger revealed, in
 * the lane order the caller asked for, and never past the ends. The strip's
 * pixels are verified on device; these pin the mapping.
 */

const WIDTH = 300;

function harness(props: Partial<Parameters<typeof SwipePager>[0]> = {}) {
  const onIndexChange = jest.fn();

  return {
    onIndexChange,
    node: (
      <SwipePager
        index={1}
        count={3}
        width={WIDTH}
        onIndexChange={onIndexChange}
        testID="pager"
        renderItem={(lane, { active }) => (
          <Text>{`page-${lane}${active ? '-active' : ''}`}</Text>
        )}
        {...props}
      />
    ),
  };
}

async function drag(translationX: number, velocityX = 0) {
  await act(async () => {
    fireGestureHandler(getByGestureTestId('pager'), [
      { state: State.BEGAN, translationX: 0 },
      { state: State.ACTIVE, translationX: 0 },
      { state: State.ACTIVE, translationX },
      { state: State.END, translationX, velocityX },
    ]);
    // The commit is armed for after the settle; 400 ms clears the slowest one.
    jest.advanceTimersByTime(400);
  });
}

describe('SwipePager', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });
  it('renders the neighbours around the active item', async () => {
    const { node } = harness();

    await render(node);

    expect(screen.getByText('page-1-active')).toBeTruthy();
    expect(screen.getByText('page-0')).toBeTruthy();
    expect(screen.getByText('page-2')).toBeTruthy();
  });

  it('moves to the next item on a leftward drag', async () => {
    const { node, onIndexChange } = harness();

    await render(node);
    await drag(-120);

    expect(onIndexChange).toHaveBeenCalledWith(2);
  });

  it('moves to the previous item on a rightward drag', async () => {
    const { node, onIndexChange } = harness();

    await render(node);
    await drag(120);

    expect(onIndexChange).toHaveBeenCalledWith(0);
  });

  it('reverses the lanes when the list reads right-to-left', async () => {
    const { node, onIndexChange } = harness({ reverse: true });

    await render(node);
    await drag(120);

    expect(onIndexChange).toHaveBeenCalledWith(2);
  });

  it('refuses the ends of the list', async () => {
    const { node, onIndexChange } = harness({ index: 0 });

    await render(node);
    await drag(200);

    expect(onIndexChange).not.toHaveBeenCalled();
  });

  it('settles back below the threshold', async () => {
    const { node, onIndexChange } = harness();

    await render(node);
    await drag(-20);

    expect(onIndexChange).not.toHaveBeenCalled();
  });

  it('takes a flick before the distance threshold', async () => {
    const { node, onIndexChange } = harness();

    await render(node);
    await drag(-8, -900);

    expect(onIndexChange).toHaveBeenCalledWith(2);
  });

  /*
   * The release decision is where the sharp snap came from: the page was
   * reported on the same frame the settle started, so on a device that dropped
   * frames the lane swap landed while the strip was still travelling and the
   * remaining distance was cut in one frame.
   */
  it('reports the page only after the strip has settled', async () => {
    const { node, onIndexChange } = harness();

    await render(node);

    await act(async () => {
      fireGestureHandler(getByGestureTestId('pager'), [
        { state: State.BEGAN, translationX: 0 },
        { state: State.ACTIVE, translationX: 0 },
        { state: State.ACTIVE, translationX: -120 },
        { state: State.END, translationX: -120, velocityX: 0 },
      ]);
      jest.advanceTimersByTime(80);
    });

    expect(onIndexChange).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(400);
    });

    expect(onIndexChange).toHaveBeenCalledWith(2);
  });

  it('takes the direction of a short flick, not of its drift', async () => {
    const { node, onIndexChange } = harness();

    await render(node);

    // Four points right, thrown left: the lane is the one the finger was
    // heading for, so this is "next", not "previous".
    await drag(4, -900);

    expect(onIndexChange).toHaveBeenCalledWith(2);
  });

  it('drops a pending commit when the page changes underneath it', async () => {
    const { node, onIndexChange } = harness();
    const view = await render(node);

    await act(async () => {
      fireGestureHandler(getByGestureTestId('pager'), [
        { state: State.BEGAN, translationX: 0 },
        { state: State.ACTIVE, translationX: 0 },
        { state: State.ACTIVE, translationX: -120 },
        { state: State.END, translationX: -120, velocityX: 0 },
      ]);
      // `runOnJS` hops back to the JS thread on its own tick: let the settle arm.
      jest.advanceTimersByTime(10);
    });

    // The caller moves the pager (a deep link, a footer arrow) before the
    // settle could report; the queued commit belongs to the old index.
    await view.rerender(harness({ index: 2 }).node);

    await act(async () => {
      jest.advanceTimersByTime(400);
    });

    expect(onIndexChange).not.toHaveBeenCalled();
  });
});
