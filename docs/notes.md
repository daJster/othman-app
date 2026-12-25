# Selected-ayah notes

The reader's Notes panel keeps **two lists per ayah**: a personal one, private to
its author, and a shared one owned by one of the reader's groups (a ḥalaqah or an
association). A reader may belong to several organizations, so the shared list is
per organization and the panel has an organization switcher; personal notes are
the same whichever organization is selected.

Transport follows the app's normal two-mode rule. With the mock backend
(`npm run dev` / `npm start`) a signed-in reader's notes live on the server and a
shared note is visible to the members of that group. Without it — or for the
guest namespace, or for a personal list while the server is unreachable — notes
come from device storage. Shared notes have no local equivalent, so their read
surfaces its error rather than relabelling private rows as the group's.

## Roles

- **Author** — owns the text. Can edit and delete their own note, personal or
  shared. Nobody else can rewrite it, including a group leader.
- **Group leader** — can hide or unhide any shared note in their group. Hidden
  notes disappear for members and remain visible (badged) to leaders so they can
  restore them. Hiding is moderation, not editing.
- **Member** — reads every visible shared note in their group and owns their own.
- **No group** — personal notes only; a shared request answers `412`.

The server derives the group from the authenticated session. A client `groupId`
is accepted only for an organization the session belongs to.

## Layers

| Layer      | File                                                  | Responsibility                                        |
| ---------- | ----------------------------------------------------- | ----------------------------------------------------- |
| Domain     | `src/core/domain/notes/notes.ts`                      | Payload shape, parsing, add/remove helpers.           |
| Repository | `src/services/notes/local-notes.repository.ts`        | `storageService` read/write (personal only).          |
| Repository | `src/services/notes/backend-notes.repository.ts`      | Server CRUD with the local fallback above.            |
| Service    | `src/services/notes/notes.service.ts`                 | Use-cases over the active repository.                 |
| Service    | `src/services/groups/groups.service.ts`               | The caller's group memberships.                       |
| Query      | `src/features/quran/use-notes.ts`                     | Cache keys, optimistic writes, rollback.              |
| Query      | `src/features/groups/use-group.ts`                    | Group list, enabled only for a mock-backend session.  |
| Surface    | `src/features/quran/components/notes-panel.tsx`       | Collapsible sections, list, scope switch, org button. |
| Surface    | `src/features/quran/components/notes/note-dialog.tsx` | Read a note; edit/delete/hide actions.                |
| Surface    | `src/features/quran/components/notes/*`               | Editor dialog, organization drawer.                   |

`src/services/notes/index.ts` is the only place that constructs the notes
service; screens never import a repository.

## Stored payload (device)

One key holds every namespace:

```
storage key: quran:notes
{
  "version": 1,
  "byNamespace": {
    "user:<uid>": [ { id, ayah: { surah, ayah, absoluteNumber }, text, createdAt, scope, hidden, … } ],
    "guest": [ … ]
  }
}
```

- `version` is checked first. An unknown version reads as **no notes**; it is not
  reinterpreted with today's rules.
- `ayah` carries the canonical identity (surah + ayah + absolute number), not an
  ayah-in-surah string. Page 2 crosses a surah boundary, so `"1"` alone is
  ambiguous.
- A corrupt row is dropped, not thrown. A hand-edited payload degrades to "no
  notes" instead of taking the panel down.
- `id` is generated before the write and kept across a retry. `withNote`
  replaces by id, so retrying a rejected save cannot append a duplicate.
- Shared notes are never written to the device: the local repository rejects a
  shared save, returns an empty shared list and refuses to hide.

## Account, organization and query keys

`notesNamespace(userId)` returns `user:<uid>` or `guest`. The namespace, scope,
organization and ayah are part of the query key:

```
['othman', 'notes', namespace, scope, groupId, absoluteNumber]
```

Consequences:

- A signed-in user never sees another account's notes, and one organization's
  cache cannot answer another organization's key.
- Signing out clears the `notes` and `groups` query roots (the provider's cache
  reset), so the next account cannot read a previous account's cached rows.
- Guest notes stay under `guest`; they are not merged into an account, and a
  guest has no shared list because there is no session to derive a membership.

## Optimistic writes and retry

`useAyahNotes` patches the cached list before persistence resolves, then
reconciles:

- Create appends a row; edit updates text; hide toggles `hidden`; remove drops
  the row.
- Success invalidates that ayah's list for the scope/group that was written, so
  the server or storage is the source of truth.
- Failure restores the previous list and exposes `addError`; the dialog shows a
  translated failure and stays open.
- The editor clears only after `add`/`update` resolves, and a rejected create
  keeps the draft. A retry with the same text reuses the note id. A changed draft
  is a new note.
- Switching ayah, scope, organization or namespace discards the pending id, so a
  draft can never be saved under a different list's identity.

## Panel behavior

- The panel is a stack of collapsible sections: the ayah (text + medallion, via
  `AyahDisplayer`), then the notes. Opening one closes the other, so the sheet
  never shows two long texts at once.
- The ayah text is the same `AyahDisplayer`/`buildAyahBlocks` the Read panel used,
  including the ayah-end medallion; a reader can confirm what the notes are about
  without leaving the sheet.
- A note row is clamped to two lines. Its chevron expands it inline and expands
  only one row at a time; tapping the row opens the read dialog instead, where
  the full text scrolls in a measured-height `ScrollView`.
- The editor is a dialog with the textarea and post button; the list no longer
  keeps a composer on screen. The action that opens it names the scope ("Add
  note" / "Share note").
- The read and editor dialogs are React Native `Modal` windows, not the shared
  portal `Dialog`. The panel lives inside a native `@expo/ui` sheet, which is its
  own window on Android; a portal renders behind it, so the modal primitive is
  the one that is actually visible over the sheet. The same reason the
  organization drawer is a `Modal`.
- The panel is bounded to a viewport and scrolls as one surface. The native
  sheet is presented full-height, and the RN bridge only receives touches inside
  the host view's box; a viewport that fits inside it keeps every control
  reachable (the add action is at the end of the scroll).
- The organization switcher is a button that opens a side drawer listing the
  memberships with role and member count. The choice is per panel session.
- Pending, empty, ready and recoverable error states each have a distinct
  surface; the shared tab has its own empty copy and group hint. A hidden note
  carries a badge and the leader sees a hint above the list.
- With no selected ayah the panel renders nothing (the sheet asks for a
  selection).

## Privacy notes

- Personal notes may contain private reflections. On the device they are stored
  unencrypted in app storage; on the server they are filtered by `user_id` in SQL.
- Shared notes are readable by the caller's organization and by nobody else. The
  server chooses the organization from the session, not from the request.
- Hidden notes are still readable by that organization's leaders. Do not present
  hiding as deletion.
- No analytics request is made for note text.

## Verification

- `server/__tests__/backend.test.ts` — multi-membership, per-organization lists,
  cross-group isolation, author-only edit/delete, leader-only hide/unhide, hidden
  visibility, `400`/`403`/`404`/`412` paths, multi-group meeting scope.
- `src/core/domain/notes/__tests__/notes.test.ts` — payload versioning, corrupt
  rows, insert/replace/remove, canonical identity, scope/hidden defaults.
- `src/services/notes/__tests__/notes.repository.test.ts` — round trip across a
  relaunch, namespace isolation, rejected writes, corrupt payloads, copies.
- `src/services/notes/__tests__/backend-notes.repository.test.ts` — organization
  forwarding, personal offline fallback, shared failures surfacing, CRUD paths,
  guest device fallback and refusal to hide.
- `src/services/groups/__tests__/groups.service.test.ts` — membership list and
  the empty case.
- `src/features/quran/__tests__/use-notes.test.tsx` — pending/empty/ready,
  namespace/scope/organization keys, optimistic create/edit/remove/hide,
  rollback, retry identity, switches.
- `src/features/quran/__tests__/notes-panel.test.tsx` — four states, collapsible
  ayah/list, row expansion, read/edit/delete/hide dialogs and role gating,
  organization drawer switching, editor draft/error/pending behavior.

Native/web runtime acceptance (relaunch restore, keyboard/sheet/back behavior)
remains blocked with the other device work: this machine has no iOS/Android
target or authorized web host.
