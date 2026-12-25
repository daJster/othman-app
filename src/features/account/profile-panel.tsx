/* eslint-disable react-hooks/refs -- the field-offset and keyboard refs are read
 * only from layout, focus and keyboard handlers, never during render. */
import { Host, Picker } from '@expo/ui';
import * as ImagePicker from 'expo-image-picker';
import {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  type LayoutChangeEvent,
  useColorScheme,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import type { AccountProfile } from '@/core/domain/account/merge-profile';
import {
  isProfileDraftDirty,
  normalizePhoneNumber,
  toProfileDraft,
  validateProfileDraft,
} from '@/core/domain/account/profile-validation';
import type { AccountData, UserRole } from '@/core/types';
import { Avatar } from '@/ui/avatar';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { FOCUS_RING } from '@/ui/focus';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { Text } from '@/ui/text';
import { ProfileCompleteness, profileCompletion } from './profile-completeness';
import { ASSIGNABLE_ROLES, canEditRoles, roleLabelKey } from './role-label';
import { useUpdateAccount } from './use-account';

/**
 * The profile, as one surface with two modes.
 *
 * The critique's finding was structural: the same record had two homes — a side
 * panel to read it and a form sheet to change it — so every edit was a context
 * switch, the two surfaces ordered the same facts differently, and only one of
 * them was reachable while the keyboard was up. This component is the one home.
 *
 * - **View** shows the person and the facts. Tapping a fact enters edit mode
 *   *on that fact*; the identity block and the completeness chip do the same at
 *   the top. The email is the one inert row: it cannot be changed, so it says so
 *   instead of pretending to be a field.
 * - **Edit** shows the same facts as fields in the same order (photo, name,
 *   phone, email, role), with the completeness rail at the top where it names
 *   the reason for the form. Nothing is written until Save; a failed save keeps
 *   every keystroke.
 *
 * The panel never navigates and never closes itself. It reports `onDirtyChange`
 * and asks the host to leave; the host owns the confirm-and-discard rule so the
 * drawer and the page cannot disagree about it.
 */
export type ProfileField = 'photo' | 'displayName' | 'phoneNumber' | 'role';

export type ProfilePanelMode = 'view' | 'edit';

export type ProfilePanelProps = {
  account: AccountData;
  mode: ProfilePanelMode;
  /** Which control takes focus when edit mode opens. */
  focus?: ProfileField | null;
  /** View → edit. A row names its field; the actions name none. */
  onEdit: (focus?: ProfileField) => void;
  /** Edit → leave without saving. The host asks first when the draft is dirty. */
  onCancel: () => void;
  /** The write succeeded; the host closes the surface. */
  onSaved: () => void;
  /** Edit mode reports dirtiness so the host can guard an exit. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Edit mode reports an in-flight write so a page can block dismissal. */
  onPendingChange?: (pending: boolean) => void;
  /** `account.edit` capability. False turns the panel into a read-only sheet. */
  writable?: boolean;
};

const ZERO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

export function ProfilePanel(props: ProfilePanelProps) {
  return props.mode === 'view' ? (
    <ProfileView {...props} />
  ) : (
    <ProfileEdit {...props} />
  );
}

/* ── view ─────────────────────────────────────────────────────────────────── */

function ProfileView({ account, onEdit, writable = true }: ProfilePanelProps) {
  const { t } = useTranslation();
  const { done, total, complete } = profileCompletion(account);
  const roleValue = t(roleLabelKey(account.role));

  return (
    <PanelBody
      footer={
        writable ? (
          <PanelFooter>
            <Button
              label={
                complete
                  ? t('account.details.edit')
                  : t('account.completeness.action')
              }
              onPress={() => onEdit()}
              testID="account-details-edit"
            />
          </PanelFooter>
        ) : null
      }
    >
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-panel px-4 py-4"
        showsVerticalScrollIndicator={false}
      >
        <View className="items-center gap-3">
          <Pressable
            accessibilityRole={writable ? 'button' : undefined}
            accessibilityLabel={t('account.a11y.profilePhoto')}
            onPress={writable ? () => onEdit('photo') : undefined}
            disabled={!writable}
            className={cn(
              'rounded-full border-2 border-brass/40 p-1',
              writable && 'active:opacity-80',
              FOCUS_RING,
            )}
            testID="profile-avatar"
          >
            <Avatar
              size="xl"
              src={account.photoURL}
              name={account.displayName}
              accessibilityLabel={t('account.a11y.profilePhoto')}
            />
          </Pressable>

          <Pressable
            accessibilityRole={writable ? 'button' : undefined}
            accessibilityLabel={t('account.details.open')}
            onPress={writable ? () => onEdit('displayName') : undefined}
            disabled={!writable}
            className={cn(
              'items-center gap-1',
              writable && 'active:opacity-80',
            )}
          >
            <Text variant="subtitle" align="center">
              {account.displayName ?? t('account.profile.anonymous')}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t('account.completeness.title')} — ${t(
              'account.completeness.progress',
              { done, total },
            )}`}
            onPress={writable ? () => onEdit() : undefined}
            disabled={!writable}
            className={cn(
              'flex-row flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-chip border border-border bg-muted/40 px-3 py-1.5',
              writable && 'active:opacity-80',
              FOCUS_RING,
            )}
            testID="profile-completeness-chip"
          >
            <Icon
              name={complete ? 'check-circle' : 'info'}
              size={14}
              tone={complete ? 'success' : 'muted'}
            />
            <Text variant="caption" tone="muted">
              {t('account.completeness.progress', { done, total })}
            </Text>
            {!complete ? (
              <Text variant="caption" tone="primary">
                · {t('account.completeness.action')}
              </Text>
            ) : null}
          </Pressable>
        </View>

        <View className="border-t border-border">
          <ViewRow
            label={t('account.details.phone')}
            value={account.phoneNumber ?? t('account.details.noPhone')}
            muted={!account.phoneNumber}
            onPress={writable ? () => onEdit('phoneNumber') : undefined}
            testID="profile-row-phone"
          />
          <ViewRow
            label={t('account.details.email')}
            value={account.email ?? t('account.profile.noEmail')}
            hint={t('account.edit.emailHint')}
            testID="profile-row-email"
          />
          <ViewRow
            label={t('account.details.role')}
            value={roleValue}
            onPress={
              writable && canEditRoles(account.role)
                ? () => onEdit('role')
                : undefined
            }
            last
            testID="profile-row-role"
          />
        </View>

        <View className="flex-row items-start gap-2 rounded-panel border border-border bg-muted/40 p-3">
          <Icon name="info" size={16} tone="muted" />
          <Text variant="caption" tone="muted" className="flex-1">
            {t('account.details.note')}
          </Text>
        </View>
      </ScrollView>
    </PanelBody>
  );
}

/* ── edit ─────────────────────────────────────────────────────────────────── */

function ProfileEdit({
  account,
  focus = null,
  onCancel,
  onSaved,
  onDirtyChange,
  onPendingChange,
}: ProfilePanelProps) {
  const { t } = useTranslation();
  const scheme = useColorScheme();
  const update = useUpdateAccount();

  const [draft, setDraft] = useState(() => toProfileDraft(account));
  const [photoURL, setPhotoURL] = useState(account.photoURL ?? null);
  const [role, setRole] = useState<UserRole>(account.role ?? 'user');
  const [photoError, setPhotoError] = useState(false);
  const saved = useRef(false);
  /*
   * A focused field must be visible above the footer. The shell shrinks when the
   * keyboard appears, and the platform's own scroll-to-input does not fire for a
   * field that was focused by *entering the mode* rather than by a tap, so the
   * panel scrolls the focused row to the top of the viewport itself.
   */
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const offsets = useRef<Record<string, number>>({});
  const focusedY = useRef<number | null>(null);

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      if (focusedY.current === null) return;

      scroller.current?.scrollTo({
        y: Math.max(0, focusedY.current - 24),
        animated: true,
      });
    });

    return () => sub.remove();
  }, []);

  const trackField = (key: ProfileField) => (event: LayoutChangeEvent) => {
    offsets.current[key] = event.nativeEvent.layout.y;
  };

  const trackFocus = (key: ProfileField) => () => {
    focusedY.current = offsets.current[key] ?? null;
  };

  const errors = validateProfileDraft(draft);
  const roleEditable = canEditRoles(account.role);
  const roleChanged = roleEditable && role !== (account.role ?? 'user');
  const photoChanged = photoURL !== (account.photoURL ?? null);
  const dirty =
    isProfileDraftDirty(draft, account) || roleChanged || photoChanged;
  const valid = Object.keys(errors).length === 0;
  const canSave = dirty && valid && !update.isPending;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    onPendingChange?.(update.isPending);
  }, [onPendingChange, update.isPending]);

  const nameEdited =
    draft.displayName.trim() !== (account.displayName ?? '').trim();
  const phoneEdited =
    normalizePhoneNumber(draft.phoneNumber.trim()) !==
    normalizePhoneNumber((account.phoneNumber ?? '').trim());

  const nameError =
    nameEdited && errors.displayName
      ? errors.displayName === 'required'
        ? t('account.validation.displayNameRequired')
        : t('account.validation.displayNameLength')
      : null;
  const phoneError =
    phoneEdited && errors.phoneNumber ? t('account.validation.phone') : null;

  const clearFailure = () => {
    if (update.isError) update.reset();
  };

  const pickPhoto = async () => {
    setPhotoError(false);
    clearFailure();

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (result.canceled) return;

      const asset = result.assets?.[0];
      if (asset) setPhotoURL(asset.uri);
    } catch {
      setPhotoError(true);
    }
  };

  const save = () => {
    if (!canSave || saved.current) return;

    const patch: Partial<AccountProfile> = {};

    const displayName = draft.displayName.trim();
    if (displayName !== (account.displayName ?? '').trim()) {
      patch.displayName = displayName;
    }

    const phoneNumber = normalizePhoneNumber(draft.phoneNumber.trim());
    if (
      phoneNumber !== normalizePhoneNumber((account.phoneNumber ?? '').trim())
    ) {
      // An empty field clears the stored number rather than writing "" — the
      // difference matters to a view that renders `?? ''`.
      patch.phoneNumber = phoneNumber.length > 0 ? phoneNumber : null;
    }

    if (roleChanged) patch.role = role;
    if (photoChanged) patch.photoURL = photoURL;

    update.mutate(
      { uid: account.uid, patch },
      {
        onSuccess: () => {
          saved.current = true;
          onSaved();
        },
      },
    );
  };

  const invalid = dirty && !valid;
  const caption = invalid
    ? t('account.edit.invalidHint')
    : !dirty
      ? t('account.edit.noChanges')
      : null;

  return (
    <PanelBody
      footer={
        <PanelFooter>
          {caption ? (
            <Text
              variant="caption"
              tone={invalid ? 'destructive' : 'muted'}
              accessibilityRole={invalid ? 'alert' : undefined}
            >
              {caption}
            </Text>
          ) : null}
          <View className="flex-row items-center gap-2">
            <Button
              variant="ghost"
              label={t('action.cancel')}
              onPress={onCancel}
              disabled={update.isPending}
              className="flex-1"
              testID="account-edit-cancel"
            />
            <Button
              label={
                update.isPending ? t('account.edit.saving') : t('action.save')
              }
              onPress={save}
              disabled={!canSave}
              className="flex-1"
              testID="account-edit-save"
            />
          </View>
        </PanelFooter>
      }
    >
      <ScrollView
        ref={scroller}
        className="flex-1"
        contentContainerClassName="gap-panel px-4 py-4"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ProfilePhotoField
          photoURL={photoURL}
          name={draft.displayName}
          error={photoError}
          disabled={update.isPending}
          onChange={() => void pickPhoto()}
        />

        <ProfileCompleteness
          account={account}
          onEdit={() => undefined}
          showAction={false}
          compact
          className="gap-2 border-b-0 px-0 py-0"
        />

        <Field
          label={t('account.edit.displayName')}
          onLayout={trackField('displayName')}
        >
          <Input
            autoFocus={focus === 'displayName'}
            onFocus={trackFocus('displayName')}
            value={draft.displayName}
            onChangeText={setDisplayName}
            placeholder={t('account.edit.displayNamePlaceholder')}
            accessibilityLabel={t('account.edit.displayName')}
            invalid={nameError !== null}
            editable={!update.isPending}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            maxLength={80}
            testID="account-name-input"
          />
          {nameError ? (
            <Text
              variant="caption"
              tone="destructive"
              accessibilityRole="alert"
            >
              {nameError}
            </Text>
          ) : null}
        </Field>

        <Field
          label={t('account.edit.phone')}
          onLayout={trackField('phoneNumber')}
        >
          <Input
            autoFocus={focus === 'phoneNumber'}
            onFocus={trackFocus('phoneNumber')}
            value={draft.phoneNumber}
            onChangeText={setPhoneNumber}
            placeholder={t('account.edit.phonePlaceholder')}
            accessibilityLabel={t('account.edit.phone')}
            invalid={phoneError !== null}
            editable={!update.isPending}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            maxLength={24}
            testID="account-phone-input"
          />
          {phoneError ? (
            <Text
              variant="caption"
              tone="destructive"
              accessibilityRole="alert"
            >
              {phoneError}
            </Text>
          ) : (
            <Text variant="caption" tone="muted">
              {t('account.edit.phoneHint')}
            </Text>
          )}
        </Field>

        {/* The email is a fact, not a field: it is shown where it stands in the
            order, with the note that says why it cannot be changed. */}
        <View className="gap-1">
          <Text variant="overline" tone="muted">
            {t('account.edit.email')}
          </Text>
          <Text variant="body" selectable>
            {account.email ?? t('account.profile.noEmail')}
          </Text>
          <Text variant="caption" tone="muted">
            {t('account.edit.emailHint')}
          </Text>
        </View>

        {roleEditable ? (
          <Field label={t('account.edit.role')}>
            <View className="overflow-hidden rounded-panel">
              <Host
                matchContents={{ vertical: true }}
                colorScheme={scheme ?? 'dark'}
              >
                <Picker
                  selectedValue={role}
                  onValueChange={(value) => setSelectedRole(value as UserRole)}
                  enabled={!update.isPending}
                  testID="account-role-picker"
                >
                  {ASSIGNABLE_ROLES.map((option) => (
                    <Picker.Item
                      key={option}
                      label={t(roleLabelKey(option))}
                      value={option}
                    />
                  ))}
                </Picker>
              </Host>
            </View>
          </Field>
        ) : (
          <View className="gap-1">
            <Text variant="overline" tone="muted">
              {t('account.edit.role')}
            </Text>
            <Text variant="body">{t(roleLabelKey(account.role))}</Text>
            <Text variant="caption" tone="muted">
              {t('account.edit.roleHint')}
            </Text>
          </View>
        )}

        {update.isError ? (
          <Text variant="caption" tone="destructive" accessibilityRole="alert">
            {t('account.edit.saveFailed')}
          </Text>
        ) : null}
      </ScrollView>
    </PanelBody>
  );

  function setDisplayName(value: string) {
    clearFailure();
    setDraft((current) => ({ ...current, displayName: value }));
  }

  function setPhoneNumber(value: string) {
    clearFailure();
    setDraft((current) => ({ ...current, phoneNumber: value }));
  }

  function setSelectedRole(value: UserRole) {
    clearFailure();
    setRole(value);
  }
}

/* ── pieces ───────────────────────────────────────────────────────────────── */

/**
 * The panel body: a scrolling surface and a footer that never leaves.
 *
 * `KeyboardAvoidingView` is what makes the footer ride the keyboard inside a
 * `Modal`: the window does not resize there, so the shell shrinks instead — the
 * scroll area shrinks with it, the footer stays pinned above the keyboard, and
 * the platform's own scroll-to-focused-input still has a viewport to work in.
 * (Padding the footer by the keyboard height lifted the action but left the
 * focused field underneath it.)
 */
function PanelBody({
  children,
  footer,
}: {
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <KeyboardAvoidingView
      className="flex-1"
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {children}
      {footer}
    </KeyboardAvoidingView>
  );
}

function PanelFooter({ children }: { children: ReactNode }) {
  const insets = useContext(SafeAreaInsetsContext) ?? ZERO_INSETS;

  return (
    <Animated.View
      className="gap-2 border-t border-border bg-background px-4 pt-3"
      style={{ paddingBottom: Math.max(insets.bottom, 12) + 12 }}
    >
      {children}
    </Animated.View>
  );
}

function ViewRow({
  label,
  value,
  hint,
  muted = false,
  last = false,
  onPress,
  testID,
}: {
  label: string;
  value: string;
  hint?: string;
  muted?: boolean;
  last?: boolean;
  onPress?: () => void;
  testID?: string;
}) {
  const content = (
    <>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text variant="overline" tone="muted">
          {label}
        </Text>
        <Text variant="body" tone={muted ? 'muted' : 'default'} selectable>
          {value}
        </Text>
        {hint ? (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        ) : null}
      </View>
      {onPress ? <Icon name="chevron-right" size={18} tone="muted" /> : null}
    </>
  );

  if (!onPress) {
    return (
      <View
        className={cn(
          'flex-row items-start gap-3 py-3',
          !last && 'border-b border-border',
        )}
        testID={testID}
      >
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      className={cn(
        'flex-row items-start gap-3 py-3 active:opacity-70',
        !last && 'border-b border-border',
        FOCUS_RING,
      )}
      testID={testID}
    >
      {content}
    </Pressable>
  );
}

function ProfilePhotoField({
  photoURL,
  name,
  error,
  disabled,
  onChange,
}: {
  photoURL: string | null;
  name: string;
  error: boolean;
  disabled: boolean;
  onChange: () => void;
}) {
  const { t } = useTranslation();

  return (
    <View className="items-center gap-2">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('account.edit.photo')}
        onPress={onChange}
        disabled={disabled}
        className={cn(
          'rounded-full border-2 border-brass/40 p-1',
          !disabled && 'active:opacity-80',
          FOCUS_RING,
        )}
        testID="account-change-photo"
      >
        <View className="relative">
          <Avatar
            size="xl"
            src={photoURL}
            name={name}
            accessibilityLabel={t('account.a11y.profilePhoto')}
          />
          <View className="absolute -right-1 -bottom-1 h-9 w-9 items-center justify-center rounded-full border-2 border-background bg-primary">
            <Icon name="camera" size={16} tone="primary-foreground" />
          </View>
        </View>
      </Pressable>
      <Text
        variant="caption"
        tone={error ? 'destructive' : 'muted'}
        className="text-center"
        accessibilityRole={error ? 'alert' : undefined}
      >
        {error ? t('account.edit.photoFailed') : t('account.edit.photoHint')}
      </Text>
    </View>
  );
}

function Field({
  label,
  children,
  onLayout,
}: {
  label: string;
  children: ReactNode;
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  return (
    <View className="gap-1.5" onLayout={onLayout}>
      <Text variant="overline" tone="muted">
        {label}
      </Text>
      {children}
    </View>
  );
}

/* ── leaving ──────────────────────────────────────────────────────────────── */

/**
 * The confirm-before-discard rule, owned once.
 *
 * Both presentations (drawer and page) funnel every exit through the returned
 * `guard`, so Cancel, close, back and a scrim tap cannot disagree about whether
 * a dirty draft is thrown away.
 */
export function useDiscardGuard(dirty: boolean) {
  const [pending, setPending] = useState<{ run: () => void } | null>(null);

  const guard = useCallback(
    (run: () => void) => {
      if (dirty) {
        setPending({ run });

        return;
      }

      run();
    },
    [dirty],
  );

  const keep = useCallback(() => setPending(null), []);
  const discard = useCallback(() => {
    const next = pending;
    setPending(null);
    next?.run();
  }, [pending]);

  return { guard, keep, discard, open: pending !== null };
}

/**
 * The confirm is an **in-panel** overlay, not a portal dialog.
 *
 * Both hosts can show it: the page fills the screen, the drawer fills the
 * panel. A portal-based `AlertDialog` is the wrong tool here because the drawer
 * *is* a modal window — the portal mounts at the app root, underneath that
 * window, so the confirmation would never be seen (it was invisible on device
 * even though it rendered).
 */
export function DiscardChangesDialog({
  open,
  onKeep,
  onDiscard,
}: {
  open: boolean;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  const { t } = useTranslation();

  if (!open) return null;

  return (
    <Animated.View
      entering={FadeIn.duration(120)}
      className="absolute inset-0 items-center justify-center bg-black/50 p-6"
      testID="profile-discard-dialog"
    >
      <View className="w-full max-w-sm gap-4 rounded-card border border-glass-edge bg-background p-panel">
        <View className="gap-1.5">
          <Text variant="subtitle">{t('account.edit.discardTitle')}</Text>
          <Text variant="caption" tone="muted">
            {t('account.edit.discardMessage')}
          </Text>
        </View>
        <View className="flex-row items-center gap-2">
          <Button
            variant="outline"
            label={t('account.edit.keepEditing')}
            onPress={onKeep}
            className="flex-1"
            testID="profile-keep-editing"
          />
          <Button
            variant="destructive"
            label={t('account.edit.discardConfirm')}
            onPress={onDiscard}
            className="flex-1"
            testID="profile-discard"
          />
        </View>
      </View>
    </Animated.View>
  );
}
