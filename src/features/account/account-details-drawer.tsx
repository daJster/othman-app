import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import type { AccountData } from '@/core/types';
import { Drawer } from '@/ui/panel';
import {
  DiscardChangesDialog,
  ProfilePanel,
  useDiscardGuard,
  type ProfileField,
  type ProfilePanelMode,
} from './profile-panel';

/**
 * The profile, in the side drawer.
 *
 * One surface with two modes: reading the profile and changing it happen in the
 * same rectangle, in the same field order, behind the same header. The mode and
 * the focused field are *initial* state — the screen remounts this host each
 * time it opens the panel, which is what makes a fresh draft and a fresh slide
 * come for free (and keeps `useEffect` out of the reset path).
 *
 * Every way out — the close control, the scrim, Android back, Cancel — runs
 * through `useDiscardGuard`, so a dirty draft cannot be thrown away by a
 * gesture that never mentioned it.
 */
export type AccountProfileDrawerProps = {
  account: AccountData;
  open: boolean;
  initialMode: ProfilePanelMode;
  initialFocus?: ProfileField | null;
  /** `account.edit` capability. */
  writable: boolean;
  onClose: () => void;
  onSaved: () => void;
};

export function AccountProfileDrawer({
  account,
  open,
  initialMode,
  initialFocus = null,
  writable,
  onClose,
  onSaved,
}: AccountProfileDrawerProps) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<ProfilePanelMode>(initialMode);
  const [focus, setFocus] = useState<ProfileField | null>(initialFocus);
  const [dirty, setDirty] = useState(false);
  const { guard, keep, discard, open: confirming } = useDiscardGuard(dirty);

  const leave = () => guard(onClose);

  const cancelEdit = () =>
    guard(() => {
      setDirty(false);
      setFocus(null);
      setMode('view');
    });

  return (
    <>
      <Drawer
        open={open}
        onClose={leave}
        title={
          mode === 'view' ? t('account.details.title') : t('account.edit.title')
        }
        headerAccessory={
          mode === 'edit' && dirty ? (
            <UnsavedDot label={t('account.edit.unsaved')} />
          ) : null
        }
        testID="account-details-drawer"
        closeTestID="account-details-close"
      >
        <ProfilePanel
          account={account}
          mode={mode}
          focus={focus}
          writable={writable}
          onEdit={(field) => {
            setFocus(field ?? null);
            setMode('edit');
          }}
          onCancel={cancelEdit}
          onSaved={onSaved}
          onDirtyChange={setDirty}
        />

        {/* Inside the modal window: a portal confirm renders underneath it. */}
        <DiscardChangesDialog
          open={confirming}
          onKeep={keep}
          onDiscard={discard}
        />
      </Drawer>
    </>
  );
}

/** A dot, not a sentence: the header already says "Edit profile". */
function UnsavedDot({ label }: { label: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View
        accessible
        accessibilityLabel={label}
        className="h-2 w-2 rounded-full bg-clay"
        testID="profile-dirty-dot"
      />
    </View>
  );
}
