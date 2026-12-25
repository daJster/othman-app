/**
 * A study group / association, as its member sees it.
 *
 * A reader may belong to several groups, so the list returned for the session
 * is the set of records and `role` is the reader's role *in that group*.
 * `role` and `memberCount` are membership facts rather than group properties,
 * so they travel with the record the account screen and notes panel receive.
 */
export type GroupKind = 'halqa' | 'association';
export type GroupRole = 'leader' | 'member';

export type Group = {
  id: string;
  name: string;
  nameAr?: string;
  kind: GroupKind;
  description: string;
  descriptionAr?: string;
  role: GroupRole;
  memberCount: number;
};
