import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { GlassPanel } from '@/ui/glass';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/text';

/**
 * A window-level overlay for note content.
 *
 * The notes panel lives inside a native `@expo/ui` BottomSheet, which is its own
 * Android/iOS window. The overlay is rendered in the same React subtree as the
 * notes panel so it stays above the sheet content on native and sits inside the
 * web sheet's top-layer dialog. That also keeps the app's embedded fonts and
 * theme context in scope, unlike a separate platform Modal window.
 *
 * The surface keeps the app's overlay material and the 24 px card radius, with
 * an explicit close control, a backdrop that dismisses, and the keyboard
 * avoiding wrapper the editor needs.
 */
export type NotesModalProps = {
  visible: boolean;
  onClose: () => void;
  title: string;
  testID: string;
  /** Rendered beside the title (a hidden badge, a note count). */
  accessory?: ReactNode;
  children: ReactNode;
};

export function NotesModal({
  visible,
  onClose,
  title,
  testID,
  accessory,
  children,
}: NotesModalProps) {
  const { t } = useTranslation();

  if (!visible) return null;

  const panel = (
    <KeyboardAvoidingView behavior="padding" className="flex-1">
      <Pressable
        className="absolute inset-0 bg-black/60"
        accessibilityRole="button"
        accessibilityLabel={t('action.close')}
        onPress={onClose}
      />

      <View
        className="flex-1 items-center justify-center p-4"
        pointerEvents="box-none"
      >
        <GlassPanel
          weight="overlay"
          radius="card"
          className="w-full max-w-lg gap-4 p-panel"
          testID={testID}
        >
          <View className="flex-row items-center gap-2">
            <Text variant="subtitle" className="flex-1 shrink">
              {title}
            </Text>
            {accessory}
            <Button
              variant="ghost"
              size="icon"
              accessibilityLabel={t('action.close')}
              onPress={onClose}
              testID={`${testID}-close`}
            >
              <Icon name="close" size={18} tone="muted" />
            </Button>
          </View>

          {children}
        </GlassPanel>
      </View>
    </KeyboardAvoidingView>
  );

  /*
   * Rendered inside the same React subtree as the notes page, not in a separate
   * portal or platform Modal window. On native this keeps the overlay inside the
   * bottom sheet's RN host view and preserves the embedded font/theme context;
   * on web the `@expo/ui` sheet is a top-layer `<dialog>`, so an in-tree overlay
   * is the only layer that reliably paints above it.
   */
  return (
    <View className="absolute inset-0 z-50" testID={`${testID}-overlay`}>
      {panel}
    </View>
  );
}
