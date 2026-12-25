import { useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DiscardChangesDialog,
  ProfilePanel,
  useDiscardGuard,
} from '@/features/account/profile-panel';
import { useCurrentAccount } from '@/features/account/use-current-account';
import { RequireAuth } from '@/features/auth/require-auth';
import { FeatureScreen } from '@/features/flags/gates';
import { PageHeader } from '@/ui/page-header';
import { ScreenView } from '@/ui/screen';
import { EmptyState, ErrorState, Loading } from '@/ui/states';
// Expo Router 57 does not re-export this hook yet (it becomes public in SDK 58),
// but the native stack already ships the implementation. The deep import keeps
// a save in progress from being orphaned by a swipe-down or the Android back
// button. Replace it with the barrel import when the SDK exposes it.
import { usePreventRemove } from 'expo-router/build/react-navigation/core/usePreventRemove';

/**
 * Edit profile, as a page.
 *
 * This route is the *page* presentation of the same `ProfilePanel` the account
 * drawer hosts: web navigates here (so the URL and Back stay honest), a deep
 * link lands here, and the `account.edit` feature flag keeps this path as its
 * gated surface. On a phone the account screen opens the panel in its drawer
 * instead, with the same component, the same field order and the same rules.
 *
 * `usePreventRemove` is armed only while a write is in flight: blocking every
 * dismissal would trap someone who simply changed their mind, which is what the
 * discard guard is for.
 */
export default function EditAccountScreen() {
  return (
    <RequireAuth>
      <FeatureScreen feature="account.edit">
        <EditAccountContent />
      </FeatureScreen>
    </RequireAuth>
  );
}

function EditAccountContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const { authUser, state } = useCurrentAccount();
  const [pending, setPending] = useState(false);
  const [dirty, setDirty] = useState(false);
  const { guard, keep, discard, open } = useDiscardGuard(dirty);

  usePreventRemove(pending, () => {
    // Intentionally quiet: the page refusing to leave is the feedback.
  });

  const leave = useCallback(() => {
    guard(() => router.back());
  }, [guard, router]);

  const title = `${t('account.edit.title')} · ${t('app.name')}`;

  if (!authUser) {
    return (
      <ScreenView>
        <Head>
          <title>{title}</title>
        </Head>
        <EmptyState
          title={t('account.signedOut.title')}
          description={t('account.signedOut.description')}
          actionLabel={t('action.back')}
          onAction={leave}
        />
      </ScreenView>
    );
  }

  if (state.status === 'pending') {
    return (
      <ScreenView>
        <Head>
          <title>{title}</title>
        </Head>
        <Loading label={t('action.loading')} />
      </ScreenView>
    );
  }

  if (state.status === 'error') {
    return (
      <ScreenView>
        <Head>
          <title>{title}</title>
        </Head>
        <ErrorState
          title={t('state.errorTitle')}
          description={t('state.errorDescription')}
          onRetry={state.retry}
        />
      </ScreenView>
    );
  }

  return (
    <ScreenView>
      <Head>
        <title>{title}</title>
      </Head>
      <PageHeader title={t('account.edit.title')} />
      <ProfilePanel
        account={state.data}
        mode="edit"
        focus={null}
        writable
        onEdit={() => undefined}
        onCancel={leave}
        onSaved={() => router.back()}
        onDirtyChange={setDirty}
        onPendingChange={setPending}
      />
      <DiscardChangesDialog open={open} onKeep={keep} onDiscard={discard} />
    </ScreenView>
  );
}
