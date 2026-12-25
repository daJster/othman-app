import {
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import { AyahActionsBubble } from '../components/ayah-actions-bubble';

jest.mock('@/ui/icon', () => {
  const { View } =
    jest.requireActual<typeof import('react-native')>('react-native');

  return {
    Icon: ({ name }: { name: string }) => <View testID={`icon:${name}`} />,
  };
});

/**
 * The selected-ayah actions, in the order the reader meets them.
 *
 * The bubble is a presentation surface; the screen decides what each action
 * opens. This pins the vocabulary, the icon mapping, and the callbacks, while
 * the reader-screen suite covers the sheet each one reaches.
 */
describe('AyahActionsBubble', () => {
  it('offers listen, tafsir and notes in one row', async () => {
    const onSelect = jest.fn();

    await render(<AyahActionsBubble onSelect={onSelect} />);

    expect(screen.getByText('Listen')).toBeTruthy();
    expect(screen.getByText('Tafsir')).toBeTruthy();
    expect(screen.getByText('Notes')).toBeTruthy();

    expect(
      within(screen.getByTestId('ayah-action-listen')).getByTestId(
        'icon:headphones',
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('ayah-action-tafsir')).getByTestId(
        'icon:book-open-text',
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('ayah-action-notes')).getByTestId(
        'icon:notebook-pen',
      ),
    ).toBeTruthy();

    await fireEvent.press(screen.getByTestId('ayah-action-listen'));
    await fireEvent.press(screen.getByTestId('ayah-action-tafsir'));
    await fireEvent.press(screen.getByTestId('ayah-action-notes'));

    expect(onSelect).toHaveBeenNthCalledWith(1, 'listen');
    expect(onSelect).toHaveBeenNthCalledWith(2, 'tafsir');
    expect(onSelect).toHaveBeenNthCalledWith(3, 'notes');
  });

  it('keeps each action labelled for assistive technology', async () => {
    await render(<AyahActionsBubble onSelect={jest.fn()} />);

    expect(
      screen.getByTestId('ayah-action-listen').props.accessibilityLabel,
    ).toBe('Listen');
    expect(
      screen.getByTestId('ayah-action-tafsir').props.accessibilityLabel,
    ).toBe('Tafsir');
    expect(
      screen.getByTestId('ayah-action-notes').props.accessibilityLabel,
    ).toBe('Notes');
  });

  it('marks the active action while its overlay owns the flow', async () => {
    await render(
      <AyahActionsBubble onSelect={jest.fn()} activeAction="tafsir" />,
    );

    expect(
      screen.getByTestId('ayah-action-tafsir').props.accessibilityState,
    ).toMatchObject({ selected: true });
    expect(
      screen.getByTestId('ayah-action-listen').props.accessibilityState,
    ).toMatchObject({ selected: false });
    expect(
      screen.getByTestId('ayah-action-notes').props.accessibilityState,
    ).toMatchObject({ selected: false });
  });

  it('stays mounted while hidden and accepts pointer events again when shown', async () => {
    const onSelect = jest.fn();
    const view = await render(<AyahActionsBubble onSelect={onSelect} />);

    expect(
      screen.getByTestId('ayah-actions-bubble', { includeHiddenElements: true })
        .props.pointerEvents,
    ).toBe('box-none');

    await view.rerender(
      <AyahActionsBubble onSelect={onSelect} visible={false} />,
    );

    expect(
      screen.getByTestId('ayah-actions-bubble', { includeHiddenElements: true })
        .props.pointerEvents,
    ).toBe('none');
    expect(
      screen.getByTestId('ayah-actions-bubble', { includeHiddenElements: true })
        .props.accessibilityElementsHidden,
    ).toBe(true);

    await view.rerender(<AyahActionsBubble onSelect={onSelect} visible />);

    expect(
      screen.getByTestId('ayah-actions-bubble', { includeHiddenElements: true })
        .props.pointerEvents,
    ).toBe('box-none');
    expect(
      screen.getByTestId('ayah-actions-bubble', { includeHiddenElements: true })
        .props.accessibilityElementsHidden,
    ).toBe(false);

    await fireEvent.press(screen.getByTestId('ayah-action-notes'));

    expect(onSelect).toHaveBeenCalledWith('notes');
  });
});
