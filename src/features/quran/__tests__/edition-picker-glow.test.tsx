import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import type { QuranEdition } from '@/core/types';
import { EditionPickerSheet } from '../components/edition-picker-sheet';

jest.mock('@expo/ui', () => ({
  BottomSheet: ({
    isPresented,
    children,
  }: {
    isPresented?: boolean;
    children?: ReactNode;
  }) => (isPresented ? children : null),
  RNHostView: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));

const EDITIONS: Record<string, QuranEdition> = {
  '1': {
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
  },
  '2': {
    key: '2',
    name: 'MedinaOld',
    riwaya: 'warsh',
    baseUrl: 'https://cdn.test/2',
    bboxUrl: 'https://cdn.test/2/bbox.json',
    bboxReversedUrl: 'https://cdn.test/2/bbox_reversed.json',
    bboxNormUrl: 'https://cdn.test/2/bbox_norm.json',
    bboxReversedNormUrl: 'https://cdn.test/2/bbox_reversed_norm.json',
    firstPage: 4,
    lastPage: 605,
    themeColor: '#FFFFD7',
  },
};

const HIDDEN = { includeHiddenElements: true } as const;

describe('EditionPickerSheet selected glow', () => {
  it('marks only the selected mushaf with the golden glow', async () => {
    const view = await render(
      <EditionPickerSheet
        isPresented
        editions={EDITIONS}
        currentKey="1"
        onDismiss={jest.fn()}
        onSelect={jest.fn()}
      />,
    );

    const glow = screen.getByTestId('edition-glow:1', HIDDEN);
    expect(glow).toBeTruthy();
    expect(screen.queryByTestId('edition-glow:2', HIDDEN)).toBeNull();
    expect(StyleSheet.flatten(glow.props.style).boxShadow).toContain('-20px');
    expect(
      screen.getByTestId('edition-row:1').props.accessibilityState,
    ).toMatchObject({ selected: true });

    await act(async () => {
      view.rerender(
        <EditionPickerSheet
          isPresented
          editions={EDITIONS}
          currentKey="2"
          onDismiss={jest.fn()}
          onSelect={jest.fn()}
        />,
      );
    });

    expect(screen.queryByTestId('edition-glow:1', HIDDEN)).toBeNull();
    expect(screen.getByTestId('edition-glow:2', HIDDEN)).toBeTruthy();
    expect(
      screen.getByTestId('edition-row:2').props.accessibilityState,
    ).toMatchObject({ selected: true });
  });
});
