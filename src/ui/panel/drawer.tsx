import { useContext, useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Modal,
  Platform,
  Pressable,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useReducedMotion } from '@/ui/motion';
import { Button } from '../button';
import { Icon } from '../icon';
import { Text } from '../text';

/**
 * A side panel that keeps the page underneath visible.
 *
 * A drawer is for a secondary, self-contained task or a detail view — here it
 * is the profile, which holds both the reference view and the form that changes
 * it. The panel is deliberately *not* the reader's bottom sheet: the reader's
 * sheets are decisions about text, while this is a surface that can stay open
 * beside the page.
 *
 * **It slides.** The panel enters from the physical right edge in `SLIDE_MS`
 * with the same curve as the app's other authored motion, and leaves faster than
 * it arrives. A panel that only fades gives no clue where it came from.
 *
 * **The body belongs to the caller.** The drawer owns the chrome — scrim,
 * header, dismissal — and renders whatever it is given below the header. That
 * is what lets the profile panel put a form with a sticky footer inside it, and
 * the same panel sit inside a page route.
 *
 * On phones the panel covers most of the width, because a 420 px panel on a
 * 375 px screen would be a sheet pretending to be a drawer. The scrim
 * dismisses, the close control dismisses, and Android back dismisses through
 * `onRequestClose`.
 */
export type DrawerProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Rendered after the title, before the close control (a dirty dot, a count). */
  headerAccessory?: ReactNode;
  children: ReactNode;
  testID?: string;
  closeTestID?: string;
};

const SLIDE_MS = 200;
const EXIT_MS = 150;

export function Drawer({
  open,
  onClose,
  title,
  headerAccessory,
  children,
  testID,
  closeTestID,
}: DrawerProps) {
  const { t } = useTranslation();
  // A component rendered outside the app shell (a test, a story) has no
  // provider. Zero insets are the correct fallback there; throwing would turn
  // an optional overlay into a render-time crash.
  const insets = useContext(SafeAreaInsetsContext) ?? {
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  };
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(420, Math.max(300, width - 32));
  const reducedMotion = useReducedMotion();

  /*
   * The entrance is a time-defined transform, not a layout-animation preset:
   * the panel is already mounted when it opens, so the slide is driven from
   * `panelWidth` to 0 on `open`, with the same 200 ms out-cubic the app uses
   * elsewhere. Reduced motion puts it in place instead of moving it.
   */
  const x = useSharedValue(panelWidth);

  useEffect(() => {
    x.value =
      open && !reducedMotion
        ? withTiming(0, {
            duration: SLIDE_MS,
            easing: Easing.out(Easing.cubic),
          })
        : open
          ? 0
          : panelWidth;
  }, [open, panelWidth, reducedMotion, x]);

  const slideStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }],
  }));

  return (
    <Modal
      visible={open}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent={Platform.OS === 'android'}
      onRequestClose={onClose}
    >
      <View className="flex-1 flex-row bg-black/50">
        <Animated.View
          entering={FadeIn.duration(SLIDE_MS).reduceMotion(ReduceMotion.System)}
          exiting={FadeOut.duration(EXIT_MS).reduceMotion(ReduceMotion.System)}
          className="flex-1"
        >
          <Pressable
            className="flex-1"
            accessibilityRole="button"
            accessibilityLabel={t('action.close')}
            onPress={onClose}
          />
        </Animated.View>

        <Animated.View
          testID={testID}
          style={[{ width: panelWidth }, slideStyle]}
          className="h-full border-l border-border bg-background"
          accessibilityViewIsModal
        >
          <View
            className="flex-row items-center gap-3 border-b border-border px-4 py-3"
            style={{ paddingTop: insets.top + 12 }}
          >
            <View className="min-w-0 flex-1 flex-row items-center gap-2">
              <Text variant="subtitle" className="shrink" numberOfLines={1}>
                {title}
              </Text>
              {headerAccessory}
            </View>
            <Button
              variant="ghost"
              size="icon"
              testID={closeTestID}
              accessibilityLabel={t('action.close')}
              onPress={onClose}
            >
              <Icon name="close" size={20} tone="muted" />
            </Button>
          </View>

          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}
