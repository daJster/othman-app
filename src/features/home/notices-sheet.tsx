import { useTranslation } from 'react-i18next';
import { Platform, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cn } from '@/ui/cn';
import { NativeSheetContent } from '@/ui/native-sheet-content';
import { SheetHeader } from '@/ui/sheet-header';
import { ThemedBottomSheet } from '@/ui/themed-bottom-sheet';
import { NoticesPanel } from './notices-panel';

/** The drag handle and its breathing room sit above the native content host. */
const SHEET_HANDLE_SPACE = 56;
/** Vertical padding, header, and the gap above the tray. */
const SHEET_HEADER_SPACE = 88;

/**
 * The phone inbox.
 *
 * The tray itself is shared with the web popover: newest-first paging, the same
 * unread markers, and a row press that marks only that notice read. The sheet
 * remains native chrome with its drag indicator and platform dismissal.
 *
 * Opening the tray never clears unread state. A notice is marked read only when
 * its row is pressed, so the bell dot and row marker stay in sync with web.
 */
export type NoticesSheetProps = {
  open: boolean;
  onClose: () => void;
};

export function NoticesSheet({ open, onClose }: NoticesSheetProps) {
  const { t } = useTranslation();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Native sheets host RN without a width; web dialogs already constrain it.
  const native = Platform.OS !== 'web';
  const sheetHeight = Math.max(
    0,
    window.height - insets.top - insets.bottom - SHEET_HANDLE_SPACE,
  );
  const trayHeight = Math.max(0, sheetHeight - SHEET_HEADER_SPACE);
  const sheetStyle = native
    ? {
        // Edge to edge: the sheet is already the width of the phone, and the
        // native host's own side inset is removed below.
        width: Math.max(0, window.width),
        height: sheetHeight,
      }
    : undefined;

  return (
    <ThemedBottomSheet
      isPresented={open}
      onDismiss={onClose}
      showDragIndicator={Platform.OS !== 'web'}
      /*
       * The native host normally holds its RN subtree 16dp off each edge. A
       * tray is a list of full-width rows, so that gutter is what made the
       * content look narrower than the phone. Keep the top inset for the drag
       * handle and drop the sides.
       */
      contentPadding={{ top: 16, bottom: 0, left: 0, right: 0 }}
      // Native fills the screen; web sizes its dialog to the tray's content.
      snapPoints={Platform.OS === 'web' ? undefined : ['full']}
      testID="notices-sheet"
    >
      <NativeSheetContent>
        {/*
         * A native sheet host has no width to give its RN subtree: without an
         * explicit measure the text lays out at its intrinsic width and runs
         * off the right edge of the sheet. The full window width is the native
         * sheet's width; the side padding now belongs to the rows themselves.
         */}
        <View
          style={sheetStyle}
          className={cn(
            'gap-5 pb-6',
            native && 'flex-1',
            Platform.OS === 'web' && 'mx-auto w-full max-w-xl',
          )}
        >
          <View className="px-4">
            <SheetHeader title={t('home.notices.title')} />
          </View>

          <NoticesPanel
            availableHeight={native ? trayHeight : undefined}
            extended={native}
            limit={native ? 12 : undefined}
          />
        </View>
      </NativeSheetContent>
    </ThemedBottomSheet>
  );
}
