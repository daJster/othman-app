import { useEffect } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated, {
  Extrapolation,
  ReduceMotion,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  NOTE_REACTIONS,
  type NoteReaction,
  type NoteReactions,
  type QuranNote,
} from '@/core/domain/notes/notes';
import { useDirection } from '@/i18n';
import { cn } from '@/ui/cn';
import { Pressable } from '@/ui/pressable';
import { Text } from '@/ui/text';
import { useReducedMotion } from '@/ui/motion';
import { formatReaderNumber } from '../../format';

type ReactionLabelKey =
  | 'reader.notesReactHeart'
  | 'reader.notesReactBenefit'
  | 'reader.notesReactAmeen';

type ReactionMeta = {
  emoji: string;
  labelKey: ReactionLabelKey;
};

/**
 * Reaction vocabulary and presentation.
 *
 * The domain union stays the source of truth: only the presentation changes,
 * from monochrome icons to the three emoji glyphs readers already know. Each
 * key still maps to one translated accessible label.
 */
export const REACTION_META: Readonly<Record<NoteReaction, ReactionMeta>> = {
  heart: { emoji: '❤️', labelKey: 'reader.notesReactHeart' },
  benefit: { emoji: '💡', labelKey: 'reader.notesReactBenefit' },
  ameen: { emoji: '🤲', labelKey: 'reader.notesReactAmeen' },
};

const PALETTE_SPRING = {
  damping: 14,
  stiffness: 340,
  mass: 0.45,
  reduceMotion: ReduceMotion.Never,
} as const;

function paletteLabel(
  reaction: NoteReaction,
  active: boolean,
  count: number,
  t: TFunction<'common'>,
) {
  const label = t(REACTION_META[reaction].labelKey);

  if (count <= 0) return label;

  return t(
    active ? 'reader.notesReactionMineCount' : 'reader.notesReactionCount',
    { reaction: label, count },
  );
}

function PaletteReaction({
  noteId,
  reaction,
  active,
  count,
  index,
  pending,
  onSelect,
}: {
  noteId: string;
  reaction: NoteReaction;
  active: boolean;
  count: number;
  index: number;
  pending: boolean;
  onSelect: (reaction: NoteReaction | null) => void;
}) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const show = useSharedValue(0);
  const press = useSharedValue(0);
  const meta = REACTION_META[reaction];

  useEffect(() => {
    show.value = reduced
      ? 1
      : withDelay(index * 22, withSpring(1, PALETTE_SPRING));
  }, [index, reduced, show]);

  const itemStyle = useAnimatedStyle(() => ({
    opacity: interpolate(show.value, [0, 0.6], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        scale:
          interpolate(show.value, [0, 1], [0.4, 1], Extrapolation.CLAMP) *
          (1 - 0.08 * press.value),
      },
    ],
  }));

  return (
    <Animated.View style={itemStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: active, disabled: pending }}
        accessibilityLabel={paletteLabel(reaction, active, count, t)}
        disabled={pending}
        onPress={() => onSelect(active ? null : reaction)}
        onPressIn={() => {
          press.value = reduced
            ? 0
            : withTiming(1, {
                duration: 70,
                reduceMotion: ReduceMotion.Never,
              });
        }}
        onPressOut={() => {
          press.value = reduced
            ? 0
            : withSpring(0, {
                damping: 16,
                stiffness: 320,
                mass: 0.5,
                reduceMotion: ReduceMotion.Never,
              });
        }}
        className={cn(
          'h-11 w-11 items-center justify-center rounded-panel border',
          active
            ? 'border-primary bg-primary/15'
            : 'border-transparent active:bg-foreground/10',
        )}
        testID={`note-react:${noteId}:${reaction}`}
      >
        <Text style={{ fontSize: 22, lineHeight: 26 }}>{meta.emoji}</Text>
      </Pressable>
    </Animated.View>
  );
}

export type NoteReactionPaletteProps = {
  note: QuranNote;
  pending?: boolean;
  error?: string | null;
  onSelect: (reaction: NoteReaction | null) => void;
};

/** The compact in-place emoji row that replaces the action strip on React. */
export function NoteReactionPalette({
  note,
  pending = false,
  error = null,
  onSelect,
}: NoteReactionPaletteProps) {
  const { t } = useTranslation();

  return (
    <View className="gap-1.5" testID="note-reaction-palette">
      <View className="flex-row items-center gap-1 p-0.5">
        {NOTE_REACTIONS.map((reaction, index) => {
          const tally = note.reactions[reaction];

          return (
            <PaletteReaction
              key={reaction}
              noteId={note.id}
              reaction={reaction}
              active={tally.mine}
              count={tally.count}
              index={index}
              pending={pending}
              onSelect={onSelect}
            />
          );
        })}
      </View>
      {error ? (
        <Text
          variant="caption"
          tone="destructive"
          className="max-w-44 px-1"
          testID="note-reactions-error"
        >
          {error}
        </Text>
      ) : null}
      {pending ? (
        <Text
          variant="caption"
          tone="muted"
          className="px-1"
          testID="note-reactions-pending"
        >
          {t('reader.notesSaving')}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * The reaction cluster under a message.
 *
 * The reader's own reaction leads, tinted so it reads as state, followed by
 * every other reaction type with its total count. Counts already include the
 * reader, so each key appears at most once; zero tallies are omitted.
 */
export function NoteReactionCluster({
  noteId,
  reactions,
}: {
  noteId: string;
  reactions: NoteReactions;
}) {
  const { t } = useTranslation();
  const { language } = useDirection();
  const own =
    NOTE_REACTIONS.find((reaction) => reactions[reaction].mine) ?? null;
  const visible = NOTE_REACTIONS.filter(
    (reaction) => reactions[reaction].count > 0,
  );

  if (visible.length === 0) return null;

  const ordered =
    own === null
      ? visible
      : [own, ...visible.filter((reaction) => reaction !== own)];

  return (
    <View
      className="flex-row flex-wrap items-center gap-1.5"
      testID={`note-reactions:${noteId}`}
    >
      {ordered.map((reaction) => {
        const meta = REACTION_META[reaction];
        const { count, mine } = reactions[reaction];
        const label = t(meta.labelKey);

        return (
          <View
            key={reaction}
            accessible
            accessibilityLabel={t(
              mine
                ? 'reader.notesReactionMineCount'
                : 'reader.notesReactionCount',
              { reaction: label, count },
            )}
            testID={`note-reaction:${noteId}:${reaction}`}
            className={cn(
              'flex-row items-center gap-1 rounded-chip px-1.5 py-0.5',
              mine
                ? 'border border-primary/30 bg-primary/15'
                : 'border border-transparent',
            )}
          >
            <Text style={{ fontSize: 13, lineHeight: 16 }}>{meta.emoji}</Text>
            <Text
              variant="caption"
              tone={mine ? 'primary' : 'muted'}
              className="tabular-nums"
            >
              {formatReaderNumber(count, language)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
