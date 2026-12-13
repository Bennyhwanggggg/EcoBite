import { formatLocalDeviceClock } from '../ui/hudModel';
import {
  countUnreadEvents,
  type EventLog,
  type WorldEvent,
  type WorldEventCategory,
} from './eventLog';

export const EVENT_CATEGORY_LABELS: Record<WorldEventCategory, string> = {
  meal: 'Meal effect',
  health: 'Health effect',
  ecology: 'Ecology shift',
  wildlife: 'Wildlife',
  land: 'Land stress',
  water: 'Water quality',
  time: 'While you were away',
  journal: 'Journal',
  system: 'App',
};

export type EventHistoryRow = {
  id: string;
  category: WorldEventCategory;
  categoryLabel: string;
  text: string;
  timeLabel: string;
  /** Present when the row stands for several occurrences: `×4 since 2:05 PM`, or `×4` within a minute. */
  repeatLabel: string | null;
  isNew: boolean;
  accessibilityLabel: string;
};

export type EventHistorySection = {
  key: string;
  title: string;
  rows: EventHistoryRow[];
};

export type NotificationBellModel = {
  unreadCount: number;
  /** Badge text, or null when everything is read. */
  badgeLabel: string | null;
  accessibilityLabel: string;
};

type Formatters = {
  clock: (ms: number) => string;
  dayTitle: (dayStartMs: number) => string;
};

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function startOfLocalDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * One set of formatters per history build: constructing `Intl.DateTimeFormat` is
 * slow on device, so never once per row. Not kept between builds, so a time-zone
 * or locale change shows up the next time the history renders.
 */
function createFormatters(todayStartMs: number): Formatters {
  let clockFormat: Intl.DateTimeFormat | null = null;
  let dayFormat: Intl.DateTimeFormat | null = null;
  try {
    clockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
    dayFormat = new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    clockFormat = null;
    dayFormat = null;
  }

  const yesterday = new Date(todayStartMs);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStartMs = yesterday.getTime();

  return {
    clock: (ms) =>
      clockFormat
        ? clockFormat
            .format(new Date(ms))
            .replace(/[\u202F\u00A0]/g, ' ')
            .trim()
        : formatLocalDeviceClock(new Date(ms)).formattedTime,
    dayTitle: (dayStartMs) => {
      if (dayStartMs === todayStartMs) return 'Today';
      if (dayStartMs === yesterdayStartMs) return 'Yesterday';
      const date = new Date(dayStartMs);
      return dayFormat
        ? dayFormat.format(date)
        : `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
    },
  };
}

function buildRow(event: WorldEvent, newSinceSeq: number, fmt: Formatters): EventHistoryRow {
  const categoryLabel = EVENT_CATEGORY_LABELS[event.category];
  const timeLabel = fmt.clock(event.at);
  const repeated = event.count > 1;
  const firstLabel = repeated ? fmt.clock(event.firstAt) : null;
  // Repeats inside one clock minute need no "since": the row's own time says it.
  const since = firstLabel && firstLabel !== timeLabel ? ` since ${firstLabel}` : '';
  const isNew = event.seq > newSinceSeq;
  return {
    id: event.id,
    category: event.category,
    categoryLabel,
    text: event.text,
    timeLabel,
    repeatLabel: repeated ? `×${event.count}${since}` : null,
    isNew,
    accessibilityLabel: [
      isNew ? 'New' : null,
      categoryLabel,
      timeLabel,
      repeated ? `${event.count} times${since}` : null,
      event.text,
    ]
      .filter(Boolean)
      .join(', '),
  };
}

/**
 * Newest-first rows grouped under a heading per local day.
 * `newSinceSeq` is the read mark from before the history was opened, so rows that
 * were unread at that moment stay flagged while the user looks at them.
 */
export function buildEventHistorySections(
  log: EventLog,
  now: Date = new Date(),
  newSinceSeq: number = log.readSeq,
): EventHistorySection[] {
  const safeNow = Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
  const todayStart = startOfLocalDay(safeNow);
  const fmt = createFormatters(todayStart);
  const sections: EventHistorySection[] = [];
  let currentDay = Number.NaN;

  for (let i = log.events.length - 1; i >= 0; i -= 1) {
    const event = log.events[i]!;
    const dayStart = startOfLocalDay(event.at);
    if (dayStart !== currentDay) {
      currentDay = dayStart;
      sections.push({
        key: `${dayStart}-${sections.length}`,
        title: fmt.dayTitle(dayStart),
        rows: [],
      });
    }
    sections[sections.length - 1]!.rows.push(buildRow(event, newSinceSeq, fmt));
  }
  return sections;
}

export function buildNotificationBellModel(log: EventLog): NotificationBellModel {
  const unreadCount = countUnreadEvents(log);
  return {
    unreadCount,
    badgeLabel: unreadCount === 0 ? null : unreadCount > 9 ? '9+' : `${unreadCount}`,
    accessibilityLabel:
      unreadCount === 0
        ? 'Notifications, no unread events'
        : `Notifications, ${unreadCount} unread ${unreadCount === 1 ? 'event' : 'events'}`,
  };
}
