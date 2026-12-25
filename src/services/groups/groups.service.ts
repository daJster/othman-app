import type { Group } from '@/core/types';
import type { BackendClient } from '@/platform/backend';
import { backendClient } from '@/platform/backend';
import type { RequestOptions } from '@/platform/http';

/**
 * The signed-in reader's groups.
 *
 * Groups are a mock-backend capability in this pass; the endpoint is marked
 * `demo`, so a build without the local server never asks and the account keeps
 * its normal profile. The service is still a seam: the real deployment can
 * replace `backendClient.getMyGroups` with a Firestore read without touching the
 * account or reader screens.
 */
export type GroupsService = {
  mine(options?: RequestOptions): Promise<Group[]>;
};

export function createGroupsService(
  client: Pick<BackendClient, 'getMyGroups'> = backendClient,
): GroupsService {
  return {
    async mine(options) {
      const { groups } = await client.getMyGroups(options);

      return groups;
    },
  };
}

export const groupsService = createGroupsService();
