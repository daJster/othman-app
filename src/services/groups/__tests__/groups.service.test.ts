import type { Group } from '@/core/types';
import type { BackendClient } from '@/platform/backend';
import { createGroupsService } from '../groups.service';

/**
 * The group service is the seam between the account/reader screens and the
 * mock backend. These cases pin the two answers the screens rely on: the full
 * membership list when the reader belongs to groups, and an empty list when
 * they do not.
 */
const GROUP = {
  id: 'halqa-othman',
  name: 'Othman Circle',
  nameAr: 'حلقة عثمان',
  kind: 'halqa' as const,
  description: 'Weekly circle',
  role: 'member' as const,
  memberCount: 3,
};

const OTHER = {
  ...GROUP,
  id: 'jamiyat-tajweed',
  name: 'Tajweed Association',
  role: 'leader' as const,
};

function client(groups: Group[]) {
  return {
    getMyGroups: jest.fn(async () => ({ groups })),
  } as unknown as Pick<BackendClient, 'getMyGroups'>;
}

describe('createGroupsService', () => {
  it('returns every group the reader belongs to', async () => {
    const backend = client([GROUP, OTHER]);
    const service = createGroupsService(backend);

    await expect(service.mine()).resolves.toEqual([GROUP, OTHER]);
    expect(backend.getMyGroups).toHaveBeenCalledWith(undefined);
  });

  it('returns an empty list for a reader without a group', async () => {
    const service = createGroupsService(client([]));

    await expect(service.mine()).resolves.toEqual([]);
  });
});
