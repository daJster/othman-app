import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import type { Meeting } from '@/core/types';
import { useDirection } from '@/i18n';
import { Button, ButtonText } from '@/ui/button';
import { Card } from '@/ui/card';
import { cn } from '@/ui/cn';
import { FOCUS_RING } from '@/ui/focus';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/text';
import { formatClockTime, formatCount } from './calendar-format';
import { MeetingDetailsDialog } from './meeting-dialog';
import { MeetingFormDialog } from './meeting-form-dialog';
import { meetingTitle } from './meeting-display';
import {
  DeclinedMark,
  MeetingResponseActions,
  useMeetingResponse,
} from './meeting-response';
import { MeetingStatusMarker } from './meeting-status';
import { MeetingStatusRail } from './meeting-status-rail';
import { openMeetLink } from './open-meet-link';

/**
 * One session, as a glance.
 *
 * Two lines: the day is already named above the list, so a card does not repeat
 * the date, and the attendee faces live in the dialog.
 *
 *   1. title — meeting state, or the quiet "Declined" mark when the reader
 *      declined;
 *   2. start time and length, the headcount, and the reader's answer:
 *      accept/decline until they reply, otherwise Join when accepted.
 *
 * Everything else moved into `MeetingDetailsDialog`: the card is a row in a
 * day's schedule, not a place to read a description. The whole card is the
 * target, so the dialog opens from anywhere except the Join button, which keeps
 * its own destination.
 *
 * The answer controls draw at 32 pt and keep their 44 pt touch target through
 * `hitSlop`, so the card can be thin without shrinking the target.
 *
 * A past or canceled session renders no Join at all: the room is gone or never
 * opened, and a disabled button would be a promise to nowhere.
 */
export type MeetingCardProps = {
  meeting: Meeting;
};

export function MeetingCard({ meeting }: MeetingCardProps) {
  const { t } = useTranslation();
  const { language } = useDirection();
  const [mode, setMode] = useState<'closed' | 'details' | 'edit'>('closed');
  const response = useMeetingResponse(meeting);

  const title = meetingTitle(meeting, language);
  const schedule = `${formatClockTime(meeting.time, language)} · ${t(
    'meeting.duration',
    {
      minutes: formatCount(meeting.durationMinutes, language),
    },
  )}`;
  const showJoin =
    meeting.status !== 'past' &&
    meeting.status !== 'canceled' &&
    response.answer === 'accepted';

  return (
    <Animated.View layout={LinearTransition.duration(180)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={t('meeting.details')}
        testID="meeting-card"
        onPress={() => setMode('details')}
        className={cn('rounded-panel active:opacity-90', FOCUS_RING)}
      >
        <Card
          className="gap-1.5 rounded-panel p-3"
          testID="meeting-card-surface"
        >
          <View className="flex-row gap-2.5">
            <MeetingStatusRail status={meeting.status} />

            <View className="min-w-0 flex-1 gap-1.5">
              <View className="flex-row items-start gap-2">
                <Text
                  variant="subtitle"
                  className="min-w-0 flex-1"
                  numberOfLines={1}
                >
                  {title}
                </Text>
                {response.answer === 'declined' ? (
                  <DeclinedMark />
                ) : (
                  <MeetingStatusMarker status={meeting.status} />
                )}
              </View>

              <View className="flex-row items-center gap-2">
                <Text
                  variant="caption"
                  tone="muted"
                  className="shrink"
                  numberOfLines={1}
                >
                  {schedule}
                </Text>

                {meeting.attendees.length > 0 ? (
                  <View
                    testID="meeting-headcount"
                    className="shrink-0 flex-row items-center gap-1"
                  >
                    <Icon name="users" size={13} tone="muted" />
                    <Text variant="caption" tone="muted">
                      {formatCount(meeting.attendees.length, language)}
                    </Text>
                  </View>
                ) : null}

                <View className="ms-auto shrink-0 flex-row items-center gap-1.5">
                  {response.answer === 'unknown' && response.canRespond ? (
                    <MeetingResponseActions
                      answer={response.answer}
                      disabled={response.pending}
                      compact
                      onRespond={response.respond}
                    />
                  ) : null}

                  {showJoin ? (
                    <Button
                      size="sm"
                      className="h-8 px-2.5"
                      hitSlop={6}
                      onPress={(event) => {
                        // The card opens the dialog; Join navigates instead.
                        event.stopPropagation();
                        void openMeetLink(meeting.meetLink);
                      }}
                      testID={`meeting-join:${meeting.id}`}
                    >
                      <Icon name="video" size={15} tone="primary-foreground" />
                      <ButtonText size="sm">{t('action.join')}</ButtonText>
                    </Button>
                  ) : null}
                </View>
              </View>
            </View>
          </View>
        </Card>
      </Pressable>

      <MeetingDetailsDialog
        meeting={meeting}
        open={mode === 'details'}
        onOpenChange={(next) => setMode(next ? 'details' : 'closed')}
        onEdit={() => setMode('edit')}
      />

      {mode === 'edit' ? (
        <MeetingFormDialog
          open
          meeting={meeting}
          onClose={() => setMode('closed')}
        />
      ) : null}
    </Animated.View>
  );
}
