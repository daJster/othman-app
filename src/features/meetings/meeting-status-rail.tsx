import { View } from 'react-native';
import type { MeetingStatus } from '@/core/types';
import { cn } from '@/ui/cn';

/**
 * The short vertical status rail before a meeting card's title and schedule.
 *
 * It is a colour field, not the label: the status icon and translated text in
 * `MeetingStatusMarker` stay the non-colour and accessible cue. The rail maps
 * statuses to semantic roles only so light and dark follow `global.css`.
 */
const RAIL_TONE: Readonly<Record<MeetingStatus, string>> = {
  now: 'bg-success',
  soon: 'bg-warning',
  scheduled: 'bg-info',
  past: 'bg-muted-foreground/35',
  canceled: 'bg-destructive/70',
};

export type MeetingStatusRailProps = {
  status: MeetingStatus;
};

export function MeetingStatusRail({ status }: MeetingStatusRailProps) {
  return (
    <View
      testID={`meeting-status-rail:${status}`}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={cn(
        'w-1 shrink-0 self-stretch rounded-full',
        RAIL_TONE[status],
      )}
    />
  );
}
