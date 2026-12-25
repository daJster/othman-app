import { api, useApiQuery } from '@/api';
import type { AuthUser, Group } from '@/core/types';
import { MOCK_BACKEND_ENABLED } from '@/platform/backend';

/**
 * The signed-in reader's groups.
 *
 * Called by `AuthProvider`, which is above the auth context it provides, so the
 * session is passed in explicitly and the request is enabled only for a real
 * user on the mock backend. A signed-out app, or a build without the local
 * server, resolves to `[]` instead of an error; every surface then falls back to
 * its personal / attendee-scoped behaviour.
 */
export function useMyGroups(user: AuthUser | null): {
  groups: Group[];
  isPending: boolean;
  isError: boolean;
  retry: () => void;
} {
  const query = useApiQuery(api.groups.mine, {
    enabled: user !== null && MOCK_BACKEND_ENABLED,
  });

  return {
    groups: query.data ?? [],
    isPending: query.isPending,
    isError: query.isError,
    retry: () => void query.refetch(),
  };
}
