import { act, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { State } from 'react-native-gesture-handler';
import {
  fireGestureHandler,
  getByGestureTestId,
} from 'react-native-gesture-handler/jest-utils';
import { render } from '@/test-utils/render';
import { Swipeable } from '../swipeable';

/**
 * One wrapped component, one axis. These pin the pair of callbacks that is
 * allowed to fire, the sides that must not commit (no callback, disabled,
 * boundary), and the start/end state the wrapper reports.
 */

type HorizontalProps = Omit<
  Extract<Parameters<typeof Swipeable>[0], { axis: 'horizontal' }>,
  'children'
>;

async function renderSwipeable(props: Partial<HorizontalProps> = {}) {
  const onLeft = jest.fn();
  const onRight = jest.fn();
  const onSwipeStart = jest.fn();
  const onSwipeEnd = jest.fn();

  await render(
    <Swipeable
      axis="horizontal"
      onLeft={onLeft}
      onRight={onRight}
      onSwipeStart={onSwipeStart}
      onSwipeEnd={onSwipeEnd}
      testID="row"
      {...props}
    >
      <Text>row</Text>
    </Swipeable>,
  );

  return { onLeft, onRight, onSwipeStart, onSwipeEnd };
}

async function drag(translationX: number, translationY = 0, velocity = 0) {
  await act(async () => {
    fireGestureHandler(getByGestureTestId('row'), [
      { state: State.BEGAN, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, translationX: 0, translationY: 0 },
      {
        state: State.ACTIVE,
        translationX,
        translationY,
      },
      {
        state: State.END,
        translationX,
        translationY,
        velocityX: translationX === 0 ? 0 : velocity,
        velocityY: translationY === 0 ? 0 : velocity,
      },
    ]);
    // Flush the post-commit return spring.
    jest.advanceTimersByTime(400);
  });
}

describe('Swipeable', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });
  it('runs the left callback on a leftward swipe', async () => {
    const { onLeft, onRight, onSwipeEnd } = await renderSwipeable();

    await drag(-400);

    expect(onLeft).toHaveBeenCalled();
    expect(onRight).not.toHaveBeenCalled();
    expect(onSwipeEnd).toHaveBeenCalledWith('left', true);
  });

  it('runs the right callback on a rightward swipe', async () => {
    const { onLeft, onRight } = await renderSwipeable();

    await drag(400);

    expect(onRight).toHaveBeenCalled();
    expect(onLeft).not.toHaveBeenCalled();
  });

  it('reports the side under the finger while dragging', async () => {
    const { onSwipeStart } = await renderSwipeable();

    await drag(400);

    expect(onSwipeStart).toHaveBeenCalledWith('right');
  });

  it('does not commit a short drag', async () => {
    const { onLeft, onRight, onSwipeEnd } = await renderSwipeable();

    await drag(40);

    expect(onLeft).not.toHaveBeenCalled();
    expect(onRight).not.toHaveBeenCalled();
    expect(onSwipeEnd).toHaveBeenCalledWith('right', false);
  });

  it('does not commit a side without a callback', async () => {
    const { onLeft } = await renderSwipeable({ onRight: undefined });

    await drag(400);

    expect(onLeft).not.toHaveBeenCalled();
  });

  it('can be disabled', async () => {
    const { onRight } = await renderSwipeable({ enabled: false });

    await drag(400);

    expect(onRight).not.toHaveBeenCalled();
  });

  it('supports the vertical axis and its own pair of sides', async () => {
    const onTop = jest.fn();
    const onBottom = jest.fn();

    await render(
      <Swipeable
        axis="vertical"
        onTop={onTop}
        onBottom={onBottom}
        testID="column"
      >
        <Text>column</Text>
      </Swipeable>,
    );

    await act(async () => {
      fireGestureHandler(getByGestureTestId('column'), [
        { state: State.BEGAN, translationY: 0 },
        { state: State.ACTIVE, translationY: 800 },
        { state: State.END, translationY: 800, velocityY: 0 },
      ]);
    });

    expect(onBottom).toHaveBeenCalled();
    expect(onTop).not.toHaveBeenCalled();
    expect(screen.getByText('column')).toBeTruthy();
  });
});
