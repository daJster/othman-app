import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import { BlurTargetView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  ReduceMotion,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Input } from 'panelui-native/components/input';
import { Avatar } from 'panelui-native/components/avatar';
import { Badge } from 'panelui-native/components/badge';
import { Button as PanelButton } from 'panelui-native/components/button';
import { ButtonGroup } from 'panelui-native/components/button-group';
import { Fragment } from 'react';
import { Message } from 'panelui-native/components/message';
import { Marker } from 'panelui-native/components/marker';
import { Swipe } from 'panelui-native/components/swipe';
import { Separator } from 'panelui-native/components/separator';
import { KeyboardAvoider } from 'panelui-native/primitives/keyboard-avoider';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useResolveClassNames } from 'uniwind';
import type {
  NoteAyah,
  NoteReaction,
  NoteScope,
  QuranNote,
} from '@/core/domain/notes/notes';
import type { Group } from '@/core/types';
import { useDirection } from '@/i18n';
import { cn } from '@/ui/cn';
import { GlassFill } from '@/ui/glass';
import { useReducedMotion } from '@/ui/motion';
import { Icon } from '@/ui/icon';
import { Pressable } from '@/ui/pressable';
import { Spinner } from '@/ui/spinner';
import { EmptyState, ErrorState, Loading } from '@/ui/states';
import { Text } from '@/ui/text';
import { useToast } from '@/ui/panel';
import { buildAyahBlocks } from '../ayah-content';
import {
  formatNoteDate,
  formatNoteDayKey,
  formatNoteTime,
  formatReaderNumber,
} from '../format';
import { useAyahContent } from '../use-ayah-content';
import { useAyahNotes } from '../use-notes';
import { AyahDisplayer } from './ayah-displayer';
import { GroupSwitcher } from './notes/group-switcher';
import { copyNoteText } from './notes/copy-note';
import { NoteActionMenu } from './notes/note-action-menu';
import { NoteEditorDialog } from './notes/note-editor-dialog';
import { NoteReactionCluster } from './notes/reaction-menu';

/**
 * Selected-ayah notes.
 *
 * The panel is a chat transcript: the ayah the notes belong to sits at the top
 * of the bounded scroller, followed by the notes as messages. Personal notes
 * and the reader's own shared notes align to the outgoing side; other shared
 * authors align to the incoming side with their avatar. Notes are always shown
 * in full. Long-pressing a message opens the reaction picker, and its open
 * button opens the read/edit/delete/hide dialog.
 *
 * A fixed composer below the transcript writes a new note in the active scope.
 * Failed sends keep the draft and show the error beside the composer.
 *
 * Personal notes are private to the reader. Shared notes belong to one of the
 * reader's groups; the organization switcher chooses which, and the server
 * derives the group from the session. A group leader sees hidden notes (badged)
 * and can restore them; members never receive them. The author owns the text:
 * edit and delete are author actions, hiding is a leader action.
 */
export type NotesPanelProps = {
  namespace: string;
  /** Selected ayah, or `null` when nothing is selected. */
  ayah: NoteAyah | null;
  /** The reader's groups; empty hides the shared scope and the switcher. */
  groups?: readonly Group[];
  /** The signed-in author used by the optimistic shared row. */
  author?: { id: string | null; name: string | null } | null;
  /** Localized surah label for the ayah line. */
  surahName?: string | null;
};

const ZERO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const COMPOSER_MIN_HEIGHT = 48;
const COMPOSER_MAX_HEIGHT = 144;
/** A small visible gap between the docked composer and the open keyboard. */
const KEYBOARD_GAP = 10;
/** The morphed sticky card's compact face. */
const STICKY_HEIGHT = 52;
const STICKY_MAX_WIDTH = 512;
const STICKY_INSET = 16;
const STICKY_PIN_TOP = 0;
const MORPH_RELEASE_GAP = 24;
const MORPH_SPRING = {
  damping: 19,
  stiffness: 140,
  mass: 1,
  reduceMotion: ReduceMotion.Never,
} as const;
const MORPH_LIFT_IN_MS = 100;
const MORPH_LIFT_OUT_MS = 320;
const MORPH_LIFT_SCALE = 0.018;
/** How close to the bottom the reader gets before older notes load. */
const OLDER_LOAD_DISTANCE = 160;
/** Roughly the top notes that count as the currently displayed message. */
const ACTIVE_NOTE_LOOKAHEAD = 168;
const SCROLL_ACTIVE_BUCKET = 64;

export type AyahMorphRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export function NotesPanel({
  namespace,
  ayah,
  groups = [],
  author = null,
  surahName = null,
}: NotesPanelProps) {
  const { t } = useTranslation();
  const { language } = useDirection();
  const toast = useToast();
  const window = useWindowDimensions();
  // A component rendered outside the app shell has no safe-area provider; zero
  // insets are the correct fallback there.
  const insets = useContext(SafeAreaInsetsContext) ?? ZERO_INSETS;
  const notesTop = useResolveClassNames('bg-notes-top').backgroundColor;
  const notesMid = useResolveClassNames('bg-notes-mid').backgroundColor;
  const notesBottom = useResolveClassNames('bg-notes-bottom').backgroundColor;
  const surfaceGradient: readonly [string, string, string] = [
    String(notesTop ?? 'transparent'),
    String(notesMid ?? 'transparent'),
    String(notesBottom ?? 'transparent'),
  ];
  const blurTargetRef = useRef<ComponentRef<typeof View>>(null);
  const frameRef = useRef<ComponentRef<typeof View>>(null);
  const cardRef = useRef<ComponentRef<typeof View>>(null);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const frameOrigin = useRef<{ x: number; y: number } | null>(null);
  const cardWindow = useRef<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const scrollY = useSharedValue(0);
  const nearBottom = useSharedValue(false);
  const activeBucket = useSharedValue(-1);
  const listSectionY = useRef(0);
  const notesListY = useRef(0);
  const noteOffsets = useRef(new Map<string, number>());
  const contentHeight = useRef(0);
  const viewportHeight = useRef(0);
  const [morphRect, setMorphRect] = useState<AyahMorphRect | null>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const [ghostHidden, setGhostHidden] = useState(false);
  const [nearBottomJS, setNearBottomJS] = useState(false);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [footerHeight, setFooterHeight] = useState(0);
  const [scope, setScope] = useState<NoteScope>('personal');
  const [activeGroupId, setActiveGroupId] = useState<string | null>(
    groups[0]?.id ?? null,
  );
  const [draft, setDraft] = useState('');
  const [composerFocused, setComposerFocused] = useState(false);
  const [composerHeight, setComposerHeight] = useState(COMPOSER_MIN_HEIGHT);
  const [editor, setEditor] = useState<{
    mode: 'edit';
    note: QuranNote;
  } | null>(null);

  const commitCard = useCallback(() => {
    const card = cardWindow.current;
    const origin = frameOrigin.current;

    if (!card || !origin || card.width <= 0 || card.height <= 0) return;

    setMorphRect({
      top: card.y - origin.y + scrollY.value,
      left: card.x - origin.x,
      width: card.width,
      height: card.height,
    });
    setGhostHidden(true);
  }, [scrollY]);

  const measureFrame = useCallback(() => {
    frameRef.current?.measureInWindow?.((x, y, width) => {
      if (width <= 0) return;

      frameOrigin.current = { x, y };
      setFrameWidth(width);
      commitCard();
    });
  }, [commitCard]);

  const reportCard = useCallback(() => {
    cardRef.current?.measureInWindow?.((x, y, width, height) => {
      if (width <= 0 || height <= 0) return;

      cardWindow.current = { x, y, width, height };
      commitCard();
    });
  }, [commitCard]);

  useEffect(() => {
    measureFrame();
  }, [measureFrame, window.width, window.height]);

  const activeGroup = useMemo(
    () =>
      groups.find((group) => group.id === activeGroupId) ?? groups[0] ?? null,
    [activeGroupId, groups],
  );

  const effectiveScope: NoteScope = activeGroup ? scope : 'personal';
  const groupId =
    effectiveScope === 'shared' ? (activeGroup?.id ?? null) : null;

  const notes = useAyahNotes(namespace, ayah, effectiveScope, groupId, author);
  const content = useAyahContent(ayah?.absoluteNumber ?? null);

  /*
   * A new list is a new subject: a note dialog, a reaction picker, an editor or
   * a draft from the previous ayah/organization must not survive the switch.
   * This is the React "adjust state when props change" pattern rather than an
   * effect: the reset happens in the same render as the new subject, so no
   * frame can paint the previous list's dialog over the new one.
   */
  const subject = `${ayah?.absoluteNumber ?? 0}:${effectiveScope}:${groupId ?? ''}`;
  const [subjectKey, setSubjectKey] = useState(subject);

  if (subjectKey !== subject) {
    setSubjectKey(subject);
    setEditor(null);
    setDraft('');
    setComposerFocused(false);
    setComposerHeight(COMPOSER_MIN_HEIGHT);
    setActiveNoteId(null);
    setNearBottomJS(false);
  }

  const rows = useMemo(
    () => (notes.state.status === 'ready' ? notes.state.data : []),
    [notes.state],
  );

  useEffect(() => {
    noteOffsets.current.clear();
    nearBottom.value = false;
    activeBucket.value = -1;
    // Switching ayah/scope/group opens its newest note at the top and clears
    // the sticky card's old measured position.
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    const frame = requestAnimationFrame(() => reportCard());
    return () => cancelAnimationFrame(frame);
  }, [subjectKey, nearBottom, activeBucket, scrollRef, reportCard]);

  const maybeLoadOlder = useCallback(() => {
    if (notes.hasOlder && !notes.isLoadingOlder) {
      notes.loadOlder();
    }
  }, [notes]);

  useEffect(() => {
    if (nearBottomJS) maybeLoadOlder();
  }, [nearBottomJS, notes.hasOlder, notes.isLoadingOlder, maybeLoadOlder]);

  const activeNote =
    rows.find((note) => note.id === activeNoteId) ?? rows[0] ?? null;
  const activeDateLabel = activeNote
    ? formatNoteDate(activeNote.createdAt)
    : null;

  const syncActiveNote = useCallback(
    (offset: number) => {
      let current = rows[0]?.id ?? null;
      const threshold =
        offset + STICKY_PIN_TOP + STICKY_HEIGHT + ACTIVE_NOTE_LOOKAHEAD;
      const base = listSectionY.current + notesListY.current;

      for (const note of rows) {
        const rowTop = base + (noteOffsets.current.get(note.id) ?? 0);
        if (rowTop <= threshold) current = note.id;
        else break;
      }

      if (current !== null) {
        setActiveNoteId((previous) =>
          previous === current ? previous : current,
        );
      }
    },
    [rows],
  );

  const handleScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      // Shared values are mutable by design; the compiler rule cannot see
      // into Reanimated worklets.
      // eslint-disable-next-line react-hooks/immutability
      scrollY.value = event.contentOffset.y;
      const bucket = Math.floor(event.contentOffset.y / SCROLL_ACTIVE_BUCKET);
      if (bucket !== activeBucket.value) {
        // eslint-disable-next-line react-hooks/immutability
        activeBucket.value = bucket;
        runOnJS(syncActiveNote)(event.contentOffset.y);
      }
      const near =
        event.contentOffset.y + event.layoutMeasurement.height >=
        event.contentSize.height - OLDER_LOAD_DISTANCE;
      if (near !== nearBottom.value) {
        // eslint-disable-next-line react-hooks/immutability
        nearBottom.value = near;
        runOnJS(setNearBottomJS)(near);
      }
    },
  });

  const scrollToTop = useCallback(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    setActiveNoteId(null);
  }, [scrollRef]);

  const handleViewportLayout = useCallback(
    (event: { nativeEvent: { layout: { height: number } } }) => {
      const height = event.nativeEvent.layout.height;
      viewportHeight.current = height;
      if (contentHeight.current > 0 && contentHeight.current <= height + 80) {
        maybeLoadOlder();
      }
    },
    [maybeLoadOlder],
  );

  const handleContentSizeChange = useCallback(
    (_width: number, height: number) => {
      contentHeight.current = height;
      if (height <= viewportHeight.current + 80) maybeLoadOlder();
    },
    [maybeLoadOlder],
  );

  const registerNoteLayout = useCallback((id: string, y: number) => {
    noteOffsets.current.set(id, y);
  }, []);
  const shared = effectiveScope === 'shared';
  const canModerate = shared && activeGroup?.role === 'leader';
  const hiddenCount = rows.filter((note) => note.hidden).length;

  const groupName = activeGroup
    ? language === 'ar'
      ? (activeGroup.nameAr ?? activeGroup.name)
      : activeGroup.name
    : '';

  const surahLabel =
    surahName ?? formatReaderNumber(ayah?.surah ?? 0, language);
  const ayahNumberLabel = formatReaderNumber(ayah?.ayah ?? 0, language);

  const submitEditor = useCallback(
    async (text: string) => {
      if (!editor) return;
      await notes.update(editor.note.id, text);
      setEditor(null);
    },
    [editor, notes],
  );

  const submitDraft = useCallback(
    async (value: string) => {
      const trimmed = value.trim();
      if (trimmed.length === 0) return;

      try {
        await notes.add(trimmed);
        setDraft('');
        setComposerHeight(COMPOSER_MIN_HEIGHT);
        scrollToTop();
      } catch {
        // Keep the draft and let the composer expose the failure beside it.
      }
    },
    [notes, scrollToTop],
  );

  const handleComposerContentSize = useCallback(
    (event: {
      nativeEvent: { contentSize: { width: number; height: number } };
    }) => {
      if (draft.trim().length === 0) {
        setComposerHeight(COMPOSER_MIN_HEIGHT);

        return;
      }

      const next = Math.ceil(event.nativeEvent.contentSize.height);
      setComposerHeight(
        Math.min(COMPOSER_MAX_HEIGHT, Math.max(COMPOSER_MIN_HEIGHT, next)),
      );
    },
    [draft],
  );

  const reactToNote = useCallback(
    async (note: QuranNote, reaction: NoteReaction | null) => {
      await notes.react(note.id, reaction);
    },
    [notes],
  );

  const copyNote = useCallback(
    async (note: QuranNote) => {
      const copied = await copyNoteText(note.text);
      toast.show(
        copied ? t('reader.notesCopied') : t('reader.notesCopyError'),
        { tone: copied ? 'success' : 'error' },
      );
    },
    [t, toast],
  );

  if (ayah === null) return null;

  const placeholder = shared
    ? t('reader.notesSharedPlaceholder')
    : t('reader.notesPlaceholder');
  const writeError = notes.addError ? t('reader.notesActionError') : null;
  const footerBottom = Math.max(insets.bottom, 12);
  const canSend = draft.trim().length > 0 && !notes.isSaving;

  return (
    <View
      ref={frameRef}
      onLayout={measureFrame}
      className="relative flex-1 overflow-hidden"
      style={{ minHeight: 0 }}
      testID="notes-panel"
    >
      <BlurTargetView
        ref={blurTargetRef}
        style={{ flex: 1, marginBottom: insets.bottom }}
      >
        <LinearGradient
          colors={surfaceGradient}
          locations={[0, 0.5, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
          testID="notes-gradient"
        />

        <Animated.ScrollView
          ref={scrollRef}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onLayout={handleViewportLayout}
          onContentSizeChange={handleContentSizeChange}
          className="flex-1"
          testID="notes-panel-scroll"
        >
          <View className="gap-5">
            <View
              className="items-center px-4 pt-4"
              testID="notes-ayah-section"
            >
              <View
                ref={cardRef}
                onLayout={reportCard}
                pointerEvents={ghostHidden ? 'none' : 'auto'}
                aria-hidden={ghostHidden}
                className={cn(
                  'w-full max-w-lg items-center gap-3 rounded-card border border-notes-card-edge bg-notes-card px-4 py-5 shadow-2xl shadow-notes-shadow',
                  ghostHidden && 'opacity-0',
                )}
                testID="notes-ayah-card"
              >
                <Badge
                  variant="secondary"
                  size="sm"
                  className="self-center"
                  testID="notes-ayah-badge"
                >
                  {`${surahLabel} · ${ayahNumberLabel}`}
                </Badge>
                <AyahBody
                  content={content}
                  ayahNumber={ayah.ayah}
                  onRetry={() => {
                    if (content.state.status === 'error') {
                      content.state.retry();
                    }
                  }}
                  testID="notes-ayah"
                />
              </View>
            </View>

            <View className="gap-3">
              {activeGroup ? (
                <View className="gap-2 px-4">
                  <ButtonGroup
                    fullWidth
                    size="sm"
                    accessibilityRole="tablist"
                    testID="notes-scope"
                  >
                    <PanelButton
                      variant={
                        effectiveScope === 'personal' ? 'primary' : 'ghost'
                      }
                      className="min-h-11 min-w-0"
                      accessibilityState={{
                        selected: effectiveScope === 'personal',
                      }}
                      onPress={() => setScope('personal')}
                      testID="notes-scope-personal"
                    >
                      {t('reader.notesPersonal')}
                    </PanelButton>
                    <PanelButton
                      variant={
                        effectiveScope === 'shared' ? 'primary' : 'ghost'
                      }
                      className="min-h-11 min-w-0"
                      accessibilityState={{
                        selected: effectiveScope === 'shared',
                      }}
                      onPress={() => setScope('shared')}
                      testID="notes-scope-shared"
                    >
                      {t('reader.notesShared')}
                    </PanelButton>
                  </ButtonGroup>

                  {shared ? (
                    <View
                      className="h-5 justify-center"
                      testID="notes-scope-hint"
                    >
                      <Text
                        variant="caption"
                        tone="muted"
                        numberOfLines={1}
                        testID="notes-shared-hint"
                      >
                        {t('reader.notesSharedHint', { group: groupName })}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {shared && activeGroup ? (
                <View
                  className="h-11 justify-center px-4"
                  testID="notes-org-slot"
                >
                  <GroupSwitcher
                    groups={groups}
                    activeGroupId={activeGroup.id}
                    onSelect={(id) => setActiveGroupId(id)}
                  />
                </View>
              ) : null}
            </View>

            <View
              className="gap-3 px-4"
              onLayout={(event) => {
                listSectionY.current = event.nativeEvent.layout.y;
              }}
              testID="notes-list-section"
            >
              {shared && hiddenCount > 0 ? (
                <Text variant="caption" tone="muted" testID="notes-hidden-hint">
                  {t('reader.notesHiddenHint')}
                </Text>
              ) : null}

              {notes.state.status === 'pending' ? (
                <View className="h-32">
                  <Loading label={t('action.loading')} testID="notes-loading" />
                </View>
              ) : null}

              {notes.state.status === 'error' ? (
                <View className="h-40">
                  <ErrorState
                    title={t('state.errorTitle')}
                    description={t('state.errorDescription')}
                    onRetry={notes.state.retry}
                    testID="notes-error-state"
                  />
                </View>
              ) : null}

              {notes.state.status === 'empty' ? (
                <View className="h-40">
                  <EmptyState
                    title={
                      shared
                        ? t('reader.notesSharedEmptyTitle')
                        : t('reader.notesEmptyTitle')
                    }
                    description={
                      shared
                        ? t('reader.notesSharedEmptyDescription')
                        : t('reader.notesEmptyDescription')
                    }
                    testID={shared ? 'notes-shared-empty' : 'notes-empty'}
                  />
                </View>
              ) : null}

              {notes.state.status === 'ready' ? (
                <Swipe.Group
                  className="gap-4"
                  onLayout={(event) => {
                    notesListY.current = event.nativeEvent.layout.y;
                  }}
                  testID={shared ? 'notes-shared-list' : 'notes-list'}
                >
                  {rows.map((note, index) => {
                    const dayKey = formatNoteDayKey(note.createdAt);
                    const previous = rows[index - 1];
                    const newDay =
                      previous === undefined ||
                      formatNoteDayKey(previous.createdAt) !== dayKey;

                    return (
                      <Fragment key={note.id}>
                        {newDay ? (
                          <Marker
                            variant="separator"
                            testID={`note-day-marker:${dayKey}`}
                          >
                            <Marker.Content>
                              {formatNoteDate(note.createdAt)}
                            </Marker.Content>
                          </Marker>
                        ) : null}
                        <View
                          onLayout={(event) =>
                            registerNoteLayout(
                              note.id,
                              event.nativeEvent.layout.y,
                            )
                          }
                        >
                          <NoteMessage
                            note={note}
                            showAuthor={shared}
                            canModerate={canModerate}
                            currentUserId={author?.id ?? null}
                            pending={notes.isSaving}
                            reactError={
                              notes.addError
                                ? t('reader.notesActionError')
                                : null
                            }
                            onEdit={(target) =>
                              setEditor({ mode: 'edit', note: target })
                            }
                            onCopy={copyNote}
                            onDelete={async (target) => {
                              await notes.remove(target.id);
                            }}
                            onToggleHidden={async (target) => {
                              await notes.setHidden(target.id, !target.hidden);
                            }}
                            onReact={reactToNote}
                          />
                        </View>
                      </Fragment>
                    );
                  })}
                </Swipe.Group>
              ) : null}

              {notes.isLoadingOlder ? (
                <View
                  className="items-center justify-center py-4"
                  testID="notes-older-loader"
                >
                  <Spinner size="md" label={t('action.loading')} />
                </View>
              ) : null}
            </View>

            <View
              style={{ height: Math.max(footerHeight, 64) + 20 }}
              testID="notes-footer-spacer"
            />
          </View>
        </Animated.ScrollView>
      </BlurTargetView>

      {morphRect && frameWidth > 0 ? (
        <NotesAyahMorph
          rect={morphRect}
          frameWidth={frameWidth}
          scrollY={scrollY}
          badgeLabel={`${surahLabel} · ${ayahNumberLabel}`}
          dateLabel={activeDateLabel}
          content={content}
          ayahNumber={ayah.ayah}
          onRetry={() => {
            if (content.state.status === 'error') content.state.retry();
          }}
          onReturnTop={scrollToTop}
        />
      ) : null}

      <View
        className="absolute inset-x-0 bottom-0 items-center px-3"
        style={{ paddingBottom: footerBottom }}
        pointerEvents="box-none"
        onLayout={(event) =>
          setFooterHeight(Math.ceil(event.nativeEvent.layout.height))
        }
        testID="notes-footer"
      >
        {notes.addError && !editor ? (
          <Text
            variant="caption"
            tone="destructive"
            className="mb-2 px-2"
            testID="notes-action-error"
          >
            {t('reader.notesActionError')}
          </Text>
        ) : null}

        <KeyboardAvoider
          active={composerFocused}
          mode="dock"
          bottomInset={Math.max(footerBottom - KEYBOARD_GAP, 0)}
          className="w-full max-w-lg flex-row items-end justify-center gap-2"
        >
          <View
            className="relative min-w-0 flex-1 overflow-hidden rounded-full"
            testID="notes-composer-glass"
          >
            <GlassFill
              weight="chrome"
              radius="card"
              blurTarget={blurTargetRef}
            />
            <Input
              multiline
              value={draft}
              onChangeText={setDraft}
              placeholder={placeholder}
              accessibilityLabel={placeholder}
              editable={!notes.isSaving}
              onFocus={() => setComposerFocused(true)}
              onBlur={() => setComposerFocused(false)}
              onContentSizeChange={handleComposerContentSize}
              scrollEnabled={composerHeight >= COMPOSER_MAX_HEIGHT}
              className="min-h-0! rounded-full bg-transparent py-3"
              containerClassName="w-full"
              style={{
                height: composerHeight,
                minHeight: COMPOSER_MIN_HEIGHT,
                maxHeight: COMPOSER_MAX_HEIGHT,
                backgroundColor: 'transparent',
              }}
              testID="note-composer-input"
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('reader.notesSend')}
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            onPress={() => void submitDraft(draft)}
            className="relative h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full active:opacity-85"
            testID="note-composer-submit"
          >
            <GlassFill
              weight="panel"
              radius="card"
              blurTarget={blurTargetRef}
            />
            <Icon name="send" size={18} tone="primary" />
          </Pressable>
        </KeyboardAvoider>
      </View>

      {editor ? (
        <NoteEditorDialog
          // A fresh job gets a fresh draft; the key is what resets it.
          key={editor.note.id}
          open
          mode={editor.mode}
          initialText={editor.note.text}
          scope={editor.note.scope}
          pending={notes.isSaving}
          error={writeError}
          onSubmit={submitEditor}
          onOpenChange={(open) => {
            if (!open) setEditor(null);
          }}
        />
      ) : null}
    </View>
  );
}

export function NotesAyahMorph({
  rect,
  frameWidth,
  scrollY,
  badgeLabel,
  dateLabel,
  content,
  ayahNumber,
  onRetry,
  onReturnTop,
}: {
  rect: AyahMorphRect;
  frameWidth: number;
  scrollY: ReturnType<typeof useSharedValue<number>>;
  badgeLabel: string;
  dateLabel: string | null;
  content: ReturnType<typeof useAyahContent>;
  ayahNumber: number;
  onRetry: () => void;
  onReturnTop: () => void;
}) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const [compact, setCompact] = useState(false);
  const target = useSharedValue(0);
  const progress = useSharedValue(0);
  const lift = useSharedValue(0);
  const compactWidth = Math.min(
    STICKY_MAX_WIDTH,
    Math.max(0, frameWidth - STICKY_INSET * 2),
  );
  const compactLeft = (frameWidth - compactWidth) / 2;

  useAnimatedReaction(
    () => scrollY.value,
    (y) => {
      const start = rect.top - STICKY_PIN_TOP;

      if (target.value === 0 && y >= start) {
        target.value = 1;

        if (reduced) {
          progress.value = withTiming(1, {
            duration: 160,
            reduceMotion: ReduceMotion.Never,
          });
        } else {
          lift.value = withSequence(
            withTiming(1, {
              duration: MORPH_LIFT_IN_MS,
              easing: Easing.out(Easing.quad),
              reduceMotion: ReduceMotion.Never,
            }),
            withTiming(0, {
              duration: MORPH_LIFT_OUT_MS,
              easing: Easing.out(Easing.cubic),
              reduceMotion: ReduceMotion.Never,
            }),
          );
          progress.value = withSpring(1, MORPH_SPRING);
        }
      } else if (target.value === 1 && y < start - MORPH_RELEASE_GAP) {
        target.value = 0;

        if (reduced) {
          progress.value = withTiming(0, {
            duration: 160,
            reduceMotion: ReduceMotion.Never,
          });
        } else {
          lift.value = withTiming(0, {
            duration: MORPH_LIFT_OUT_MS,
            easing: Easing.out(Easing.cubic),
            reduceMotion: ReduceMotion.Never,
          });
          progress.value = withSpring(0, MORPH_SPRING);
        }
      }
    },
    [rect.top, reduced],
  );

  useAnimatedReaction(
    () => progress.value > 0.55,
    (next, previous) => {
      if (next !== previous) runOnJS(setCompact)(next);
    },
  );

  const geometry = useAnimatedStyle(() => ({
    top:
      target.value === 1
        ? STICKY_PIN_TOP
        : Math.max(rect.top - scrollY.value, STICKY_PIN_TOP),
    left: interpolate(progress.value, [0, 1], [rect.left, compactLeft]),
    width: interpolate(progress.value, [0, 1], [rect.width, compactWidth]),
    height: interpolate(progress.value, [0, 1], [rect.height, STICKY_HEIGHT]),
    transform: [{ scale: 1 + lift.value * MORPH_LIFT_SCALE }],
  }));

  const fullStyle = useAnimatedStyle(() => {
    const t = interpolate(
      progress.value,
      [0, 0.42],
      [0, 1],
      Extrapolation.CLAMP,
    );

    return {
      opacity: 1 - t,
      transform: [{ translateY: -18 * t }, { scale: 1 - 0.025 * t }],
    };
  });

  const compactStyle = useAnimatedStyle(() => {
    const t = interpolate(
      progress.value,
      [0.44, 1],
      [0, 1],
      Extrapolation.CLAMP,
    );

    return {
      opacity: t,
      transform: [{ translateY: 18 * (1 - t) }, { scale: 0.88 + 0.12 * t }],
    };
  });

  return (
    <Animated.View
      testID="notes-ayah-morph"
      pointerEvents="box-none"
      className="absolute z-20 overflow-hidden rounded-card border border-notes-card-edge bg-notes-card shadow-2xl shadow-notes-shadow"
      style={[
        {
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        },
        geometry,
      ]}
    >
      <Animated.View
        className="absolute top-0 left-0 items-center justify-center gap-3 px-4 py-5"
        style={[
          {
            width: Math.max(0, rect.width - 2),
            height: Math.max(0, rect.height - 2),
          },
          fullStyle,
        ]}
        pointerEvents="none"
        aria-hidden={compact}
      >
        <Badge variant="secondary" size="sm" className="self-center">
          {badgeLabel}
        </Badge>
        <AyahBody
          content={content}
          ayahNumber={ayahNumber}
          onRetry={onRetry}
          testID="notes-ayah-morph-body"
        />
      </Animated.View>

      <Animated.View
        className="absolute inset-0 flex-row items-center gap-2 px-4"
        style={compactStyle}
        pointerEvents={compact ? 'box-none' : 'none'}
        aria-hidden={!compact}
      >
        <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
          <Badge variant="secondary" size="sm" testID="notes-ayah-sticky-badge">
            {badgeLabel}
          </Badge>
          <Separator
            orientation="vertical"
            thickness={1}
            className="h-4 self-center bg-notes-card-edge"
            testID="notes-ayah-sticky-divider"
          />
          {dateLabel ? (
            <Text
              variant="caption"
              tone="muted"
              numberOfLines={1}
              className="min-w-0 shrink"
              style={{ textAlign: 'left' }}
              testID="notes-ayah-date"
            >
              {dateLabel}
            </Text>
          ) : (
            <View className="flex-1" />
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('reader.notesReturnTop')}
          onPress={onReturnTop}
          hitSlop={4}
          className="h-11 w-11 shrink-0 items-center justify-center active:opacity-60"
          testID="notes-ayah-return-top"
        >
          <Icon name="chevron-up" size={18} tone="muted" />
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

function AyahBody({
  content,
  ayahNumber,
  onRetry,
  testID,
}: {
  content: ReturnType<typeof useAyahContent>;
  ayahNumber: number;
  onRetry: () => void;
  testID: string;
}) {
  const { t } = useTranslation();

  if (content.state.status === 'pending') {
    return (
      <View className="w-full" testID={testID}>
        <View className="h-28" testID={`${testID}-loading`}>
          <Loading label={t('action.loading')} />
        </View>
      </View>
    );
  }

  if (content.state.status === 'error') {
    return (
      <View className="w-full" testID={testID}>
        <View className="h-40" testID={`${testID}-error`}>
          <ErrorState
            title={t('state.errorTitle')}
            description={t('state.errorDescription')}
            onRetry={onRetry}
          />
        </View>
      </View>
    );
  }

  return (
    <View className="w-full" testID={testID}>
      <View className="w-full" testID={`${testID}-expanded`}>
        <AyahDisplayer
          blocks={buildAyahBlocks(content.state.data)}
          ayahNumber={ayahNumber}
          showMedallion={false}
        />
      </View>
    </View>
  );
}

function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';

  return words
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
}

function NoteMessage({
  note,
  showAuthor,
  canModerate,
  currentUserId,
  pending,
  reactError,
  onEdit,
  onCopy,
  onDelete,
  onToggleHidden,
  onReact,
}: {
  note: QuranNote;
  showAuthor: boolean;
  canModerate: boolean;
  currentUserId: string | null;
  pending: boolean;
  reactError: string | null;
  onEdit: (note: QuranNote) => void;
  onCopy: (note: QuranNote) => void | Promise<void>;
  onDelete: (note: QuranNote) => Promise<void>;
  onToggleHidden: (note: QuranNote) => Promise<void>;
  onReact: (note: QuranNote, reaction: NoteReaction | null) => Promise<void>;
}) {
  const { t } = useTranslation();
  const own =
    !showAuthor || (note.authorId !== null && note.authorId === currentUserId);
  const align = !showAuthor || own ? 'end' : 'start';
  const authorLabel = note.authorName ?? t('account.profile.anonymous');
  const showHiddenBadge = canModerate && note.hidden;
  const hasReactions = Object.values(note.reactions).some(
    (tally) => tally.count > 0,
  );

  return (
    <Swipe fullSwipe={false} testID={`note-swipe:${note.id}`}>
      <Swipe.End>
        <Swipe.Action
          label={formatNoteTime(note.createdAt)}
          color="primary"
          labelClassName="text-sm tabular-nums"
          onPress={() => undefined}
          testID={`note-time:${note.id}`}
        />
      </Swipe.End>
      <Message
        align={align}
        accessibilityHint={t('reader.notesReactHint')}
        className="gap-3"
        testID={`note-row:${note.id}`}
      >
        {align === 'start' ? (
          <Message.Avatar>
            <Avatar
              size="sm"
              fallback={initialsFor(authorLabel)}
              accessibilityLabel={authorLabel}
            />
          </Message.Avatar>
        ) : null}
        <Message.Content className="gap-1.5">
          {showAuthor && !own ? (
            <Message.Header testID={`note-author:${note.id}`}>
              {authorLabel}
            </Message.Header>
          ) : null}
          <NoteActionMenu
            note={note}
            own={own}
            canModerate={canModerate}
            align={align}
            pending={pending}
            error={reactError}
            onCopy={onCopy}
            onEdit={onEdit}
            onDelete={onDelete}
            onToggleHidden={onToggleHidden}
            onReact={onReact}
          >
            <Message.Bubble className="px-4 py-3 shadow-lg shadow-notes-shadow">
              <Message.BubbleContent
                selectable={false}
                className="leading-relaxed"
                testID={`note:${note.id}`}
              >
                {note.text}
              </Message.BubbleContent>
            </Message.Bubble>
          </NoteActionMenu>
          {hasReactions || showHiddenBadge ? (
            <View
              className="min-h-8 w-full flex-row items-center justify-between gap-2"
              testID={`note-footer:${note.id}`}
            >
              <View className="min-w-0 flex-1 flex-row items-center">
                <NoteReactionCluster
                  noteId={note.id}
                  reactions={note.reactions}
                />
              </View>
              {showHiddenBadge ? (
                <Badge
                  variant="outline"
                  size="sm"
                  testID={`note-hidden:${note.id}`}
                >
                  {t('reader.notesHiddenBadge')}
                </Badge>
              ) : null}
            </View>
          ) : null}
        </Message.Content>
      </Message>
    </Swipe>
  );
}
