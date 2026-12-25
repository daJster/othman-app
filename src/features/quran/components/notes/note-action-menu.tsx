import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ContextMenu } from 'panelui-native/components/context-menu';
import type { NoteReaction, QuranNote } from '@/core/domain/notes/notes';
import type { IconName } from '@/core/config';
import { cn } from '@/ui/cn';
import { Icon, type IconTone } from '@/ui/icon';
import { Pressable } from '@/ui/pressable';
import { Text } from '@/ui/text';
import { NoteReactionPalette } from './reaction-menu';

/**
 * Hold actions for one note.
 *
 * Holding the bubble lifts it through ContextMenu.Preview and opens a compact
 * strip anchored beside it. React morphs the same strip into the three-emoji
 * palette without closing; Copy fires and closes; Edit is present only for the
 * note's author and hands off to the existing editor dialog.
 */
export type NoteActionMenuProps = {
  note: QuranNote;
  own: boolean;
  canModerate: boolean;
  align: 'start' | 'end';
  pending: boolean;
  error: string | null;
  children: ReactNode;
  onCopy: (note: QuranNote) => void | Promise<void>;
  onEdit: (note: QuranNote) => void;
  onDelete: (note: QuranNote) => Promise<void>;
  onToggleHidden: (note: QuranNote) => Promise<void>;
  onReact: (note: QuranNote, reaction: NoteReaction | null) => Promise<void>;
};

function MenuActionButton({
  icon,
  label,
  tone = 'foreground',
  disabled = false,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  tone?: IconTone;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className="h-11 w-11 items-center justify-center rounded-panel active:bg-foreground/10"
      testID={testID}
    >
      <Icon name={icon} size={19} tone={tone} />
    </Pressable>
  );
}

export function NoteActionMenu({
  note,
  own,
  canModerate,
  align,
  pending,
  error,
  children,
  onCopy,
  onEdit,
  onDelete,
  onToggleHidden,
  onReact,
}: NoteActionMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'actions' | 'react' | 'delete'>('actions');
  const [localPending, setLocalPending] = useState(false);

  const busy = pending || localPending;

  const closeMenu = () => {
    setOpen(false);
    setMode('actions');
    setLocalPending(false);
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setMode('actions');
      setLocalPending(false);
    }
  };

  const handleReact = async (reaction: NoteReaction | null) => {
    if (busy) return;

    setLocalPending(true);
    try {
      await onReact(note, reaction);
      closeMenu();
    } catch {
      // The parent exposes the failure inside the same palette so the reader
      // can retry without losing the menu.
    } finally {
      setLocalPending(false);
    }
  };

  const runConfirmedAction = async (action: () => Promise<void>) => {
    if (busy) return;

    setLocalPending(true);
    try {
      await action();
      closeMenu();
    } catch {
      // Keep the menu open so the error copy stays beside the action.
    } finally {
      setLocalPending(false);
    }
  };

  return (
    <ContextMenu open={open} onOpenChange={handleOpenChange} haptics>
      <ContextMenu.Trigger
        className="max-w-full"
        haptics
        accessibilityLabel={note.text}
        accessibilityHint={t('reader.notesReactHint')}
        testID={`note-hold:${note.id}`}
      >
        {children}
      </ContextMenu.Trigger>

      <ContextMenu.Content
        placement="bottom"
        align="start"
        offset={8}
        width="content-fit"
        minWidth={0}
        scrollable={false}
        className="rounded-panel p-1"
        testID="note-action-menu"
      >
        <ContextMenu.Preview className="max-w-full">
          <View
            className={cn(
              'max-w-full rounded-2xl px-4 py-3',
              align === 'end'
                ? 'rounded-ee-md bg-primary'
                : 'rounded-es-md bg-muted',
            )}
          >
            <Text
              variant="body"
              numberOfLines={8}
              className={cn(
                'leading-relaxed',
                align === 'end' ? 'text-primary-foreground' : 'text-foreground',
              )}
            >
              {note.text}
            </Text>
          </View>
        </ContextMenu.Preview>

        {mode === 'react' ? (
          <NoteReactionPalette
            note={note}
            pending={busy}
            error={error}
            onSelect={(reaction) => void handleReact(reaction)}
          />
        ) : mode === 'delete' ? (
          <View className="gap-2 p-2" testID="note-delete-confirm">
            <Text
              variant="caption"
              tone="muted"
              className="max-w-52"
              testID="note-delete-message"
            >
              {t('reader.notesDeleteMessage')}
            </Text>
            <View className="flex-row items-center justify-end gap-1">
              <MenuActionButton
                icon="close"
                label={t('action.cancel')}
                disabled={busy}
                onPress={() => setMode('actions')}
                testID="note-delete-cancel"
              />
              <MenuActionButton
                icon="trash"
                label={t('reader.notesDeleteConfirm')}
                tone="destructive"
                disabled={busy}
                onPress={() => void runConfirmedAction(() => onDelete(note))}
                testID="note-delete-confirm-button"
              />
            </View>
            {error ? (
              <Text
                variant="caption"
                tone="destructive"
                className="max-w-52 px-1"
                testID="note-actions-error"
              >
                {error}
              </Text>
            ) : null}
          </View>
        ) : (
          <View
            className="flex-row items-center gap-0.5 p-0.5"
            testID="note-action-menu-actions"
          >
            <MenuActionButton
              icon="heart"
              label={t('reader.notesReact')}
              onPress={() => setMode('react')}
              testID="note-action-react"
            />
            {own ? (
              <MenuActionButton
                icon="pencil"
                label={t('action.edit')}
                disabled={busy}
                onPress={() => {
                  closeMenu();
                  onEdit(note);
                }}
                testID="note-action-edit"
              />
            ) : null}
            <MenuActionButton
              icon="copy"
              label={t('reader.notesCopy')}
              onPress={() => {
                closeMenu();
                void onCopy(note);
              }}
              testID="note-action-copy"
            />
            {canModerate && note.scope === 'shared' ? (
              <MenuActionButton
                icon={note.hidden ? 'eye' : 'eye-off'}
                label={
                  note.hidden ? t('reader.notesUnhide') : t('reader.notesHide')
                }
                disabled={busy}
                onPress={() =>
                  void runConfirmedAction(() => onToggleHidden(note))
                }
                testID={note.hidden ? 'note-action-unhide' : 'note-action-hide'}
              />
            ) : null}
            {own ? (
              <MenuActionButton
                icon="trash"
                label={t('action.delete')}
                tone="destructive"
                disabled={busy}
                onPress={() => setMode('delete')}
                testID="note-action-delete"
              />
            ) : null}
          </View>
        )}
      </ContextMenu.Content>
    </ContextMenu>
  );
}
