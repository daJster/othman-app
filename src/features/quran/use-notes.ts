import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, useApiMutation, useApiQuery } from '@/api';
import {
  createNote,
  withNoteReaction,
  type NoteAyah,
  type NoteReaction,
  type NoteScope,
  type QuranNote,
} from '@/core/domain/notes/notes';
import { toAsyncResult, type AsyncState } from '@/features/query/async-state';
import { queryKeys } from '@/services/query';

/**
 * Notes for one selected ayah.
 *
 * The namespace, scope, group and absolute ayah number are all in the cache
 * key, so switching accounts, organizations or ayat cannot serve another
 * identity's list from the cache. The query is disabled without a selection: an
 * open panel must not request ayah 0 as a placeholder.
 *
 * A note's id is generated *before* the write and kept across a failed retry.
 * That is what makes `withNote`'s replace-by-id rule useful: persisting a
 * rejected write twice cannot append two copies of the same note. The id is
 * reset when the ayah changes, so a draft can never be saved under the wrong
 * ayah because an earlier failure kept the old note around.
 *
 * Edit, remove and hide patch the cached list first, then reconcile. The
 * rollback is the same contract as the optimistic create: a rejected write
 * leaves the rows exactly as they were and exposes the error.
 */
export type NotesController = {
  state: AsyncState<QuranNote[]>;
  /** Resolves with the persisted note, or rejects so the panel can keep the draft. */
  add: (text: string) => Promise<QuranNote>;
  /** Author-only text change. */
  update: (id: string, text: string) => Promise<QuranNote>;
  /** Author-only removal. */
  remove: (id: string) => Promise<void>;
  /** Leader-only moderation. */
  setHidden: (id: string, hidden: boolean) => Promise<QuranNote>;
  /** Sets, replaces or clears the reader reaction. */
  react: (id: string, reaction: NoteReaction | null) => Promise<QuranNote>;
  /** True while any write (create, edit, remove, hide, react) is in flight. */
  isSaving: boolean;
  addError: Error | null;
  /** True when older notes beyond the visible page still exist. */
  hasOlder: boolean;
  /** True while the older-note page is being revealed. */
  isLoadingOlder: boolean;
  /** Reveals the next page of older notes. */
  loadOlder: () => void;
};

/** How many notes the transcript opens with before lazily revealing older rows. */
const NOTES_PAGE_SIZE = 3;
/** A short, visible lazy-load window before revealing the next older page. */
const OLDER_LOAD_DELAY_MS = 360;

export function useAyahNotes(
  namespace: string,
  ayah: NoteAyah | null,
  scope: NoteScope = 'personal',
  groupId: string | null = null,
  author: { id: string | null; name: string | null } | null = null,
): NotesController {
  const client = useQueryClient();
  const absoluteNumber = ayah?.absoluteNumber ?? null;
  const key = queryKeys.notes.byAyah(
    namespace,
    scope,
    groupId,
    absoluteNumber ?? 0,
  );

  const query = useApiQuery(api.notes.byAyah, {
    namespace,
    scope,
    groupId,
    absoluteNumber,
  });

  /*
   * The transcript reads newest first. The server already orders by
   * created_at DESC, while the local repository appends in write order; one
   * sort here makes both sources agree without teaching each storage layer
   * the others' ordering.
   */
  const orderedNotes = useMemo(() => {
    const rows = query.data ?? [];

    return [...rows].sort(
      (left, right) =>
        right.createdAt - left.createdAt || right.id.localeCompare(left.id),
    );
  }, [query.data]);

  const [visibleCount, setVisibleCount] = useState(NOTES_PAGE_SIZE);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const loadingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const subjectKey = `${namespace}:${scope}:${groupId ?? ''}:${absoluteNumber ?? 0}`;
  const [lastSubjectKey, setLastSubjectKey] = useState(subjectKey);

  if (lastSubjectKey !== subjectKey) {
    setLastSubjectKey(subjectKey);
    setVisibleCount(NOTES_PAGE_SIZE);
    setIsLoadingOlder(false);
  }

  useEffect(
    () => () => {
      if (loadingTimer.current !== null) {
        clearTimeout(loadingTimer.current);
        loadingTimer.current = null;
      }
    },
    [subjectKey],
  );

  const totalNotes = orderedNotes.length;
  const visibleRows = useMemo(
    () => orderedNotes.slice(0, visibleCount),
    [orderedNotes, visibleCount],
  );
  const hasOlder = visibleRows.length < totalNotes;

  const loadOlder = useCallback(() => {
    if (!hasOlder || isLoadingOlder) return;

    setIsLoadingOlder(true);
    loadingTimer.current = setTimeout(() => {
      setVisibleCount((count) => count + NOTES_PAGE_SIZE);
      setIsLoadingOlder(false);
      loadingTimer.current = null;
    }, OLDER_LOAD_DELAY_MS);
  }, [hasOlder, isLoadingOlder]);

  const mutation = useApiMutation(api.notes.save, {
    onMutate: async (variables) => {
      // A refetch that started before this optimistic write must not land on top
      // of it with the old list.
      await client.cancelQueries({ queryKey: key });

      const previous = client.getQueryData<QuranNote[]>(key);

      client.setQueryData<QuranNote[]>(key, (rows) => [
        ...(rows ?? []),
        variables.note,
      ]);

      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous === undefined) {
        client.removeQueries({ queryKey: key });

        return;
      }

      client.setQueryData<QuranNote[]>(key, context.previous);
    },
  });

  /**
   * Patch one row in the cached list, returning the previous list for rollback.
   * `next` returning `null` removes the row.
   */
  const patchRow = useCallback(
    async (
      id: string,
      next: (note: QuranNote) => QuranNote | null,
    ): Promise<{ previous: QuranNote[] | undefined }> => {
      await client.cancelQueries({ queryKey: key });

      const previous = client.getQueryData<QuranNote[]>(key);

      client.setQueryData<QuranNote[]>(key, (rows) =>
        (rows ?? []).flatMap((row) => {
          if (row.id !== id) return [row];

          const patched = next(row);

          return patched === null ? [] : [patched];
        }),
      );

      return { previous };
    },
    [client, key],
  );

  const rollback = useCallback(
    (
      _error: unknown,
      _variables: unknown,
      context?: { previous?: QuranNote[] },
    ) => {
      if (context?.previous === undefined) {
        client.removeQueries({ queryKey: key });

        return;
      }

      client.setQueryData<QuranNote[]>(key, context.previous);
    },
    [client, key],
  );

  const updateMutation = useApiMutation(api.notes.update, {
    onMutate: ({ id, text }) =>
      patchRow(id, (note) => ({ ...note, text: text.trim() })),
    onError: rollback,
  });

  const removeMutation = useApiMutation(api.notes.remove, {
    onMutate: ({ id }) => patchRow(id, () => null),
    onError: rollback,
  });

  const hideMutation = useApiMutation(api.notes.hide, {
    onMutate: ({ id, hidden }) => patchRow(id, (note) => ({ ...note, hidden })),
    onError: rollback,
  });

  const reactMutation = useApiMutation(api.notes.react, {
    onMutate: ({ id, reaction }) =>
      patchRow(id, (note) => ({
        ...note,
        reactions: withNoteReaction(note.reactions, reaction),
      })),
    onError: rollback,
  });

  // A failed note belongs to the ayah it was drafted for. Carrying its id into
  // another ayah would reuse the identity for different text.
  const pending = useRef<QuranNote | null>(null);

  useEffect(() => {
    pending.current = null;
  }, [namespace, absoluteNumber, scope, groupId]);

  const { mutateAsync, isPending, error } = mutation;

  const add = useCallback(
    async (text: string) => {
      if (ayah === null) {
        throw new Error('note added without a selection');
      }

      const trimmed = text.trim();
      if (trimmed.length === 0) {
        throw new Error('note added without text');
      }

      // Retry after a rejected write: keep the same id so persistence stays
      // idempotent. A changed draft is a new note.
      const note =
        pending.current !== null && pending.current.text === trimmed
          ? pending.current
          : createNote(ayah, trimmed, {
              scope,
              groupId,
              authorId: author?.id ?? null,
              authorName: author?.name ?? null,
            });

      pending.current = note;

      try {
        await mutateAsync({ namespace, note });
      } catch (writeError) {
        // `pending.current` intentionally survives: the next save of the same
        // draft reuses this identity.
        throw writeError;
      }

      pending.current = null;

      return note;
    },
    [author, ayah, groupId, mutateAsync, namespace, scope],
  );

  const updateAsync = updateMutation.mutateAsync;
  const removeAsync = removeMutation.mutateAsync;
  const hideAsync = hideMutation.mutateAsync;
  const reactAsync = reactMutation.mutateAsync;

  const update = useCallback(
    (id: string, text: string) =>
      updateAsync({
        namespace,
        scope,
        groupId,
        absoluteNumber: absoluteNumber ?? 0,
        id,
        text,
      }),
    [absoluteNumber, groupId, namespace, scope, updateAsync],
  );

  const remove = useCallback(
    (id: string) =>
      removeAsync({
        namespace,
        scope,
        groupId,
        absoluteNumber: absoluteNumber ?? 0,
        id,
      }),
    [absoluteNumber, groupId, namespace, removeAsync, scope],
  );

  const setHidden = useCallback(
    (id: string, hidden: boolean) =>
      hideAsync({
        namespace,
        scope,
        groupId,
        absoluteNumber: absoluteNumber ?? 0,
        id,
        hidden,
      }),
    [absoluteNumber, groupId, hideAsync, namespace, scope],
  );

  const react = useCallback(
    (id: string, reaction: NoteReaction | null) =>
      reactAsync({
        namespace,
        scope,
        groupId,
        absoluteNumber: absoluteNumber ?? 0,
        id,
        reaction,
      }),
    [absoluteNumber, groupId, namespace, reactAsync, scope],
  );

  const writeError =
    error ??
    updateMutation.error ??
    removeMutation.error ??
    hideMutation.error ??
    reactMutation.error ??
    null;

  const base = toAsyncResult(
    { ...query, data: orderedNotes },
    (notes) => notes.length === 0,
  ).state;
  const state: AsyncState<QuranNote[]> =
    base.status === 'ready' ? { status: 'ready', data: visibleRows } : base;

  return {
    state,
    add,
    update,
    remove,
    setHidden,
    react,
    isSaving:
      isPending ||
      updateMutation.isPending ||
      removeMutation.isPending ||
      hideMutation.isPending ||
      reactMutation.isPending,
    addError: writeError instanceof Error ? writeError : null,
    hasOlder,
    isLoadingOlder,
    loadOlder,
  };
}
