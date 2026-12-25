import type { AttendeeInput, MeetingPatch } from '../repositories/meetings.ts';
import { createGroupsRepository } from '../repositories/groups.ts';
import { createMeetingsRepository } from '../repositories/meetings.ts';
import { ApiError } from '../lib/errors.ts';
import {
  asObject,
  optionalBoolean,
  optionalInteger,
  optionalNullableString,
  optionalString,
  parseId,
  parseLimit,
  parseOffset,
  requiredClock,
  requiredDateKey,
  requiredInteger,
  requiredString,
} from '../lib/validation.ts';
import { hasRole, requireAuth, requireRole } from './guards.ts';
import { created, defineFunction, noContent, ok } from './types.ts';
import type { FunctionResult } from './types.ts';

/**
 * Meeting CRUD + RSVP.
 *
 * List reads are personalised on the server: a signed-in reader only sees the
 * meetings they belong to (an attendee row with their uid), so the Meetings tab
 * is their cohort's schedule, not every meeting in the database. Admins keep
 * the full calendar because they manage it, and anonymous reads keep the public
 * list for the sign-in/landing surface. The client never filters: a page or a
 * calendar range is scoped before it is serialised, so `total` matches what the
 * reader can see.
 *
 * Writes are admin-only. RSVP is the one mutation a normal user owns, and it is
 * scoped to their own attendee row.
 */

/** Read the optional attendee array from a create or update body. */
function parseAttendees(
  body: Record<string, unknown>,
): AttendeeInput[] | undefined {
  if (body.attendees === undefined) return undefined;
  if (!Array.isArray(body.attendees)) {
    throw ApiError.invalid('"attendees" must be an array');
  }

  return body.attendees.map((raw, index) => {
    const attendee = asObject(raw, `attendees[${index}]`);

    return {
      name: requiredString(attendee, 'name', { max: 120 }),
      nameAr: optionalNullableString(attendee, 'nameAr', { max: 120 }),
      avatar: optionalNullableString(attendee, 'avatar', { max: 2048 }),
      userId: optionalNullableString(attendee, 'userId', { max: 128 }),
      status:
        attendee.status === 'going' || attendee.status === 'declined'
          ? attendee.status
          : 'invited',
    };
  });
}

const list = defineFunction((event, context): FunctionResult => {
  const repo = createMeetingsRepository(context.db);
  const { date, from, to } = event.query;
  const auth = context.auth;
  const groups = auth ? createGroupsRepository(context.db) : null;
  const memberships = auth ? (groups?.membershipsFor(auth.user.uid) ?? []) : [];
  const superadmin = auth ? hasRole(auth.user, 'superadmin') : false;
  const requestedGroup =
    event.query.groupId === undefined
      ? undefined
      : optionalString(asObject({ groupId: event.query.groupId }), 'groupId', {
          max: 128,
        });

  let groupId: string | undefined;
  let groupIds: string[] | undefined;
  let attendeeUid: string | undefined;

  if (superadmin) {
    // The superadmin manages every group; `?groupId=` only narrows the view.
    groupId = requestedGroup;
  } else if (auth) {
    if (requestedGroup !== undefined) {
      if (!memberships.some((row) => row.groupId === requestedGroup)) {
        throw ApiError.forbidden('You are not a member of this group');
      }

      groupId = requestedGroup;
    } else if (memberships.length > 0) {
      // Every group's calendar, because the organization switcher scopes notes
      // only. A reader in two circles sees both schedules.
      groupIds = memberships.map((row) => row.groupId);
    } else {
      // A reader without a group keeps the invitation definition of "my
      // meeting".
      attendeeUid = auth.user.uid;
    }
  }

  const { rows, total } = repo.list({
    date,
    from,
    to,
    groupId,
    groupIds,
    attendeeUid,
    limit: parseLimit(event.query, 100, 500),
    offset: parseOffset(event.query),
  });

  return ok({ meetings: rows, total });
});

const get = defineFunction((event, context): FunctionResult => {
  const id = parseId(event.params.id ?? '');
  const meeting = createMeetingsRepository(context.db).get(id);

  if (!meeting) throw ApiError.notFound(`Meeting ${id} does not exist`);

  return ok({ meeting });
});

const create = defineFunction((event, context): FunctionResult => {
  const auth = requireRole(context, 'admin');
  const body = asObject(event.body);
  const groups = createGroupsRepository(context.db);
  const myGroups = groups.membershipsFor(auth.user.uid);
  const requestedGroupId = optionalNullableString(body, 'groupId', {
    max: 128,
  });
  // With several memberships, the author's first group is the default; the
  // form sends the chosen one explicitly once the switcher exists.
  const groupId =
    requestedGroupId === undefined
      ? (myGroups[0]?.groupId ?? null)
      : requestedGroupId;

  if (groupId && !groups.findById(groupId)) {
    throw ApiError.notFound(`Group ${groupId} does not exist`);
  }

  if (
    groupId &&
    !hasRole(auth.user, 'superadmin') &&
    !groups.isMember(groupId, auth.user.uid)
  ) {
    throw ApiError.forbidden('You can only schedule for your own group');
  }

  const meeting = createMeetingsRepository(context.db).create({
    title: requiredString(body, 'title', { max: 200 }),
    titleAr: optionalNullableString(body, 'titleAr', { max: 200, min: 0 }),
    description:
      optionalString(body, 'description', {
        max: 5_000,
        min: 0,
      }) ?? '',
    descriptionAr: optionalNullableString(body, 'descriptionAr', {
      max: 5_000,
      min: 0,
    }),
    date: requiredDateKey(body, 'date'),
    time: requiredClock(body, 'time'),
    durationMinutes: requiredInteger(body, 'durationMinutes', {
      min: 1,
      max: 24 * 60,
    }),
    meetLink: optionalString(body, 'meetLink', { max: 2_048, min: 0 }) ?? '',
    canceled: optionalBoolean(body, 'canceled'),
    organizer: optionalString(body, 'organizer', { max: 200, min: 0 }) ?? '',
    organizerAr: optionalNullableString(body, 'organizerAr', {
      max: 200,
      min: 0,
    }),
    location: optionalString(body, 'location', { max: 200, min: 0 }) ?? '',
    locationAr: optionalNullableString(body, 'locationAr', {
      max: 200,
      min: 0,
    }),
    groupId,
    attendees: parseAttendees(body),
  });

  context.events.publish('meetings.created', { id: meeting.id });

  return created({ meeting });
});

const update = defineFunction((event, context): FunctionResult => {
  const auth = requireRole(context, 'admin');
  const id = parseId(event.params.id ?? '');
  const body = asObject(event.body);
  const groups = createGroupsRepository(context.db);
  const requestedGroupId = optionalNullableString(body, 'groupId', {
    max: 128,
  });

  if (requestedGroupId && !groups.findById(requestedGroupId)) {
    throw ApiError.notFound(`Group ${requestedGroupId} does not exist`);
  }

  if (
    requestedGroupId &&
    !hasRole(auth.user, 'superadmin') &&
    !groups.isMember(requestedGroupId, auth.user.uid)
  ) {
    throw ApiError.forbidden('You can only schedule for your own group');
  }

  const patch: MeetingPatch = {
    title: optionalString(body, 'title', { max: 200 }),
    titleAr: optionalNullableString(body, 'titleAr', { max: 200, min: 0 }),
    description: optionalString(body, 'description', {
      max: 5_000,
      min: 0,
    }),
    descriptionAr: optionalNullableString(body, 'descriptionAr', {
      max: 5_000,
      min: 0,
    }),
    date: body.date === undefined ? undefined : requiredDateKey(body, 'date'),
    time: body.time === undefined ? undefined : requiredClock(body, 'time'),
    durationMinutes: optionalInteger(body, 'durationMinutes', {
      min: 1,
      max: 24 * 60,
    }),
    meetLink: optionalString(body, 'meetLink', { max: 2_048, min: 0 }),
    canceled: optionalBoolean(body, 'canceled'),
    organizer: optionalString(body, 'organizer', { max: 200, min: 0 }),
    organizerAr: optionalNullableString(body, 'organizerAr', {
      max: 200,
      min: 0,
    }),
    location: optionalString(body, 'location', { max: 200, min: 0 }),
    locationAr: optionalNullableString(body, 'locationAr', {
      max: 200,
      min: 0,
    }),
    groupId: requestedGroupId,
    attendees: parseAttendees(body),
  };

  const repo = createMeetingsRepository(context.db);
  const meeting = repo.update(id, patch);

  if (!meeting) throw ApiError.notFound(`Meeting ${id} does not exist`);

  if (patch.attendees) {
    // A PATCH that includes `attendees` replaces the list; an omitted list
    // leaves the existing rows alone.
    repo.clearAttendees(id);
    for (const attendee of patch.attendees) {
      repo.addAttendee(id, attendee);
    }

    context.events.publish('meetings.updated', { id });

    return ok({ meeting: repo.get(id) });
  }

  context.events.publish('meetings.updated', { id });

  return ok({ meeting });
});

const remove = defineFunction((event, context): FunctionResult => {
  requireRole(context, 'admin');
  const id = parseId(event.params.id ?? '');

  if (!createMeetingsRepository(context.db).remove(id)) {
    throw ApiError.notFound(`Meeting ${id} does not exist`);
  }

  context.events.publish('meetings.deleted', { id });

  return noContent();
});

const rsvp = defineFunction((event, context): FunctionResult => {
  const auth = requireAuth(context);
  const id = parseId(event.params.id ?? '');
  const repo = createMeetingsRepository(context.db);

  if (!repo.get(id)) throw ApiError.notFound(`Meeting ${id} does not exist`);

  const body = event.body == null ? {} : asObject(event.body);
  const going = optionalBoolean(body, 'going') ?? true;
  const status = going ? 'going' : 'declined';

  // Remove first so a display-name change cannot leave two rows for one user.
  // A decline is stored as a row, not a deletion: "no answer" and "said no"
  // are different answers the card must be able to tell apart.
  repo.removeAttendee(id, auth.user.uid);
  repo.addAttendee(id, {
    userId: auth.user.uid,
    name: auth.user.displayName ?? auth.user.email,
    status,
  });

  context.events.publish('meetings.rsvp', {
    id,
    uid: auth.user.uid,
    status,
  });

  return ok({ meeting: repo.get(id) });
});

const unrsvp = defineFunction((event, context): FunctionResult => {
  const auth = requireAuth(context);
  const id = parseId(event.params.id ?? '');
  const repo = createMeetingsRepository(context.db);

  if (!repo.get(id)) throw ApiError.notFound(`Meeting ${id} does not exist`);

  repo.removeAttendee(id, auth.user.uid);
  context.events.publish('meetings.rsvp', {
    id,
    uid: auth.user.uid,
    status: 'declined',
  });

  return ok({ meeting: repo.get(id) });
});

export const meetingFunctions = {
  'meetings.list': list,
  'meetings.get': get,
  'meetings.create': create,
  'meetings.update': update,
  'meetings.remove': remove,
  'meetings.rsvp': rsvp,
  'meetings.unrsvp': unrsvp,
};
