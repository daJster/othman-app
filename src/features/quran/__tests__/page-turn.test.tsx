import { act, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { State } from 'react-native-gesture-handler';
import {
  fireGestureHandler,
  getByGestureTestId,
} from 'react-native-gesture-handler/jest-utils';
import type { QuranEdition } from '@/core/types';
import { render } from '@/test-utils/render';
import { PageTurn } from '../components/page-turn';

/**
 * The pager, driven through gesture-handler's own test utilities rather than
 * simulated touches. The pixels belong to the device; what is pinned here is
 * the mapping from a physical drag to a page, including the reversed mushaf
 * lanes (next page to the left) and both boundaries.
 */

const EDITION: QuranEdition = {
  key: '1',
  name: 'Tajweed',
  riwaya: 'hafs',
  baseUrl: 'https://cdn.test/1',
  bboxUrl: 'https://cdn.test/1/bbox.json',
  bboxReversedUrl: 'https://cdn.test/1/bbox_reversed.json',
  bboxNormUrl: 'https://cdn.test/1/bbox_norm.json',
  bboxReversedNormUrl: 'https://cdn.test/1/bbox_reversed_norm.json',
  firstPage: 1,
  lastPage: 604,
  themeColor: '#FFFFD7',
};

/** A drag that passes the pager's 20% threshold on any test window. */
const DRAG = Dimensions.get('window').width * 0.3;

async function renderTurn(page = 10) {
  const onPageChange = jest.fn();

  await render(
    <PageTurn
      edition={EDITION}
      page={page}
      ayat={undefined}
      selectedAyahKey={null}
      onSelectAyah={jest.fn()}
      onBackdropPress={jest.fn()}
      onPageChange={onPageChange}
    />,
  );

  return { onPageChange };
}

async function swipe(translationX: number, velocityX = 0) {
  await act(async () => {
    fireGestureHandler(getByGestureTestId('page-turn'), [
      { state: State.BEGAN, translationX: 0 },
      { state: State.ACTIVE, translationX: 0 },
      { state: State.ACTIVE, translationX },
      { state: State.END, translationX, velocityX },
    ]);
    // The pager commits when its settle animation ends.
    jest.advanceTimersByTime(400);
  });
}

describe('PageTurn', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });
  it('renders the current page and both neighbours', async () => {
    await renderTurn(10);

    expect(screen.getByTestId('mushaf-page:10')).toBeTruthy();
    // The preview is what makes the turn follow the finger from frame one.
    expect(screen.getByTestId('mushaf-page:11')).toBeTruthy();
    expect(screen.getByTestId('mushaf-page:9')).toBeTruthy();
  });

  it('sits the scan on the edition’s paper, not on the theme background', async () => {
    await renderTurn(10);

    const paper = screen.getByTestId('mushaf-paper').props.style;

    const background = StyleSheet.flatten(paper)?.backgroundColor;

    expect(background).toBe(EDITION.themeColor);
  });

  it('turns forward on a rightward drag', async () => {
    const { onPageChange } = await renderTurn();

    await swipe(DRAG);

    expect(onPageChange).toHaveBeenCalledWith(11);
  });

  it('turns backward on a leftward drag', async () => {
    const { onPageChange } = await renderTurn();

    await swipe(-DRAG);

    expect(onPageChange).toHaveBeenCalledWith(9);
  });

  it('ignores a tap', async () => {
    const { onPageChange } = await renderTurn();

    await swipe(2);

    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('accepts a quick flick even before the distance threshold', async () => {
    const { onPageChange } = await renderTurn();

    await swipe(6, 900);

    expect(onPageChange).toHaveBeenCalledWith(11);
  });

  it('refuses to turn past the last page', async () => {
    const { onPageChange } = await renderTurn(604);

    await swipe(DRAG);

    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('refuses to turn before the first page', async () => {
    const { onPageChange } = await renderTurn(1);

    await swipe(-DRAG);

    expect(onPageChange).not.toHaveBeenCalled();
  });
});
