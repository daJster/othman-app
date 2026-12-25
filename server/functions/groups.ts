import { createGroupsRepository } from '../repositories/groups.ts';
import { requireAuth } from './guards.ts';
import { defineFunction, ok } from './types.ts';
import type { FunctionResult } from './types.ts';

/**
 * The signed-in reader's memberships.
 *
 * One endpoint, because the set of groups belongs to the account session.
 * Meetings and shared notes derive their scope from the same memberships on the
 * server; the app only needs this read to label the account and to offer the
 * organization switcher in shared notes.
 */
const mine = defineFunction((event, context): FunctionResult => {
  const auth = requireAuth(context);
  const groups = createGroupsRepository(context.db).listForUser(auth.user.uid);

  return ok({ groups });
});

export const groupFunctions = {
  'groups.mine': mine,
};
