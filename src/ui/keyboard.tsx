/**
 * Keyboard-aware primitives, hidden behind one import.
 *
 * React Native's own `KeyboardAvoidingView` reads a keyboard that Android no
 * longer reports as a window resize: the app is edge-to-edge, so the keyboard is
 * an inset and RN's view simply does not move. `react-native-keyboard-controller`
 * measures it natively (via the `KeyboardProvider` in the root layout) and its
 * `KeyboardAwareScrollView` scrolls the focused field into view, which is what
 * "the keyboard must never hide the field" needs on every form.
 *
 * Both are third-party views, so they get `withUniwind` here: that is what turns
 * the `className` / `contentContainerClassName` the call sites already speak
 * into `style` / `contentContainerStyle`, exactly as React Native's own
 * `ScrollView` does.
 *
 * The library has no web implementation, and this app also ships as a static
 * web export, so `keyboard.web.tsx` maps the same names onto React Native
 * primitives. Consumers import from `@/ui/keyboard` and get the right one per
 * platform; TypeScript reads this file, Metro picks the `.web` twin.
 */
import {
  KeyboardAwareScrollView as NativeKeyboardAwareScrollView,
  KeyboardAvoidingView as NativeKeyboardAvoidingView,
  KeyboardProvider,
} from 'react-native-keyboard-controller';
import { withUniwind } from 'uniwind';

export { KeyboardProvider };

export const KeyboardAwareScrollView = withUniwind(
  NativeKeyboardAwareScrollView,
);

export const KeyboardAvoidingView = withUniwind(NativeKeyboardAvoidingView);
