import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import type { NoteScope } from '@/core/domain/notes/notes';
import { Button } from '@/ui/button';
import { Textarea } from '@/ui/textarea';
import { Text } from '@/ui/text';
import { NotesModal } from './notes-modal';

/**
 * The one place a note is written.
 *
 * The composer used to sit under the list, which cost the list a third of its
 * height and kept a save button on screen while nothing was being written. Now
 * the panel has a single action that opens this dialog; the field and its post
 * button live here, together, and the panel stays a list.
 *
 * The draft is local to this mounted dialog; the parent keys it by the job
 * (create or a note id), so a new job starts from that job's text. A failed
 * write keeps both the draft and the dialog so the reader can retry without
 * retyping; the parent owns the error copy.
 */
export type NoteEditorDialogProps = {
  open: boolean;
  mode: 'create' | 'edit';
  initialText: string;
  scope: NoteScope;
  pending: boolean;
  error: string | null;
  onSubmit: (text: string) => Promise<void>;
  onOpenChange: (open: boolean) => void;
};

export function NoteEditorDialog({
  open,
  mode,
  initialText,
  scope,
  pending,
  error,
  onSubmit,
  onOpenChange,
}: NoteEditorDialogProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initialText);

  const trimmed = draft.trim();
  const canSubmit = trimmed.length > 0 && !pending;
  const placeholder =
    scope === 'shared'
      ? t('reader.notesSharedPlaceholder')
      : t('reader.notesPlaceholder');

  const submit = async () => {
    if (!canSubmit) return;

    try {
      await onSubmit(trimmed);
    } catch {
      // The parent keeps the draft and exposes the failure below the field.
    }
  };

  return (
    <NotesModal
      visible={open}
      onClose={() => onOpenChange(false)}
      title={
        mode === 'edit'
          ? t('reader.notesEditorTitleEdit')
          : t('reader.notesEditorTitleCreate')
      }
      testID="note-editor"
    >
      <Text variant="caption" tone="muted">
        {scope === 'shared'
          ? t('reader.notesEditorSharedHint')
          : t('reader.notesEditorPersonalHint')}
      </Text>

      <Textarea
        value={draft}
        onChangeText={setDraft}
        rows={4}
        autoGrow
        maxRows={8}
        placeholder={placeholder}
        accessibilityLabel={placeholder}
        editable={!pending}
        testID="note-editor-text"
      />

      {error ? (
        <Text variant="caption" tone="destructive" testID="note-editor-error">
          {error}
        </Text>
      ) : null}

      <View className="flex-row justify-end gap-2">
        <Button
          variant="ghost"
          size="sm"
          label={t('action.cancel')}
          disabled={pending}
          onPress={() => onOpenChange(false)}
          testID="note-editor-cancel"
        />
        <Button
          size="sm"
          label={
            pending
              ? t('reader.notesSaving')
              : mode === 'edit'
                ? t('reader.notesSave')
                : t(
                    scope === 'shared'
                      ? 'reader.notesShare'
                      : 'reader.notesSave',
                  )
          }
          disabled={!canSubmit}
          onPress={() => void submit()}
          testID="note-editor-submit"
        />
      </View>
    </NotesModal>
  );
}
