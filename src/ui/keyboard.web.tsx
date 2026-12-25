import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView as NativeKeyboardAvoidingView,
  ScrollView,
} from 'react-native';

/**
 * The web half of `@/ui/keyboard`.
 *
 * `react-native-keyboard-controller` has no web build, and the browser already
 * keeps a focused field visible: the page scrolls, and on a phone the browser
 * pans. So the provider is a pass-through, the scroll is a plain `ScrollView`
 * (it accepts the same props the native one does) and the avoiding view is
 * React Native's own, which behaves on web.
 */
export function KeyboardProvider({ children }: { children: ReactNode }) {
  return children as React.ReactElement;
}

export const KeyboardAvoidingView = NativeKeyboardAvoidingView;

export const KeyboardAwareScrollView = ScrollView;
