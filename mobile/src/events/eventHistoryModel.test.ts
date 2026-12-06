import { describe, expect, it } from 'vitest';

import { formatLocalDeviceClock } from '../ui/hudModel';
import {
  buildEventHistorySections,
  buildNotificationBellModel,
  EVENT_CATEGORY_LABELS,
} from './eventHistoryModel';
import {
  appendEvent,
  createEmptyEventLog,
  markEventLogRead,
  type EventLog,
} from './eventLog';

function localMs(day: number, hour: number, minute = 0, second = 0): number {
  return new Date(2026, 11, day, hour, minute, second).getTime();
}

function clock(ms: number): string {
  return formatLocalDeviceClock(new Date(ms)).formattedTime;
}

function seedLog(): EventLog {
  let log = createEmptyEventLog();
  log = appendEvent(log, { category: 'ecology', text: 'Three days back.' }, localMs(3, 18, 5));
  log = appendEvent(log, { category: 'time', text: 'Evolved while away.' }, localMs(5, 8, 0));
  log = appendEvent(log, { category: 'land', text: 'Lava spreading.' }, localMs(5, 21, 0));
  log = appendEvent(log, { category: 'land', text: 'Lava spreading.' }, localMs(5, 21, 4));
  log = markEventLogRead(log);
  log = appendEvent(log, { category: 'meal', text: 'Pollution rose.' }, localMs(6, 9, 15));
  log = appendEvent(log, { category: 'health', text: 'Recovery bias rose.' }, localMs(6, 10, 30));
  return log;
}

describe('event history view model', () => {
  it('lists events newest first, grouped under Today, Yesterday and a dated heading', () => {
    const log = seedLog();
    const sections = buildEventHistorySections(log, new Date(localMs(6, 12)));

    expect(sections.map((s) => s.title)).toEqual([
      'Today',
      'Yesterday',
      new Intl.DateTimeFormat(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }).format(new Date(localMs(3, 0))),
    ]);
    expect(sections.map((s) => s.rows.map((r) => r.text))).toEqual([
      ['Recovery bias rose.', 'Pollution rose.'],
      ['Lava spreading.', 'Evolved while away.'],
      ['Three days back.'],
    ]);
    expect(new Set(sections.map((s) => s.key)).size).toBe(3);
  });

  it('gives each row a time, a category and a repeat note when it stands for several', () => {
    const sections = buildEventHistorySections(seedLog(), new Date(localMs(6, 12)));
    const newest = sections[0]!.rows[0]!;
    expect(newest).toMatchObject({
      category: 'health',
      categoryLabel: EVENT_CATEGORY_LABELS.health,
      timeLabel: clock(localMs(6, 10, 30)),
      repeatLabel: null,
    });

    const lava = sections[1]!.rows[0]!;
    expect(lava.timeLabel).toBe(clock(localMs(5, 21, 4)));
    expect(lava.repeatLabel).toBe(`×2 since ${clock(localMs(5, 21, 0))}`);
    expect(lava.accessibilityLabel).toBe(
      `Land stress, ${clock(localMs(5, 21, 4))}, 2 times since ${clock(localMs(5, 21, 0))}, Lava spreading.`,
    );
  });

  it('drops the "since" when every repeat fell inside the same clock minute', () => {
    let log = createEmptyEventLog();
    for (let i = 0; i < 4; i += 1) {
      log = appendEvent(log, { category: 'water', text: 'Pond oxygen dropped.' }, localMs(6, 9, 15, i * 12));
    }
    const row = buildEventHistorySections(log, new Date(localMs(6, 12)))[0]!.rows[0]!;
    expect(row.repeatLabel).toBe('×4');
    expect(row.accessibilityLabel).toBe(
      `New, Water quality, ${clock(localMs(6, 9, 15))}, 4 times, Pond oxygen dropped.`,
    );
  });

  it('flags the rows that were unread before the history opened', () => {
    const log = seedLog();
    const beforeOpen = log.readSeq;
    const opened = markEventLogRead(log);

    const flagged = buildEventHistorySections(opened, new Date(localMs(6, 12)), beforeOpen)
      .flatMap((s) => s.rows)
      .filter((r) => r.isNew)
      .map((r) => r.text);
    expect(flagged).toEqual(['Recovery bias rose.', 'Pollution rose.']);

    const newRow = buildEventHistorySections(opened, new Date(localMs(6, 12)), beforeOpen)[0]!
      .rows[0]!;
    expect(newRow.accessibilityLabel.startsWith('New, Health effect, ')).toBe(true);

    const reopened = buildEventHistorySections(opened, new Date(localMs(6, 12)));
    expect(reopened.flatMap((s) => s.rows).some((r) => r.isNew)).toBe(false);
  });

  it('returns no sections for an empty log', () => {
    expect(buildEventHistorySections(createEmptyEventLog(), new Date(localMs(6, 12)))).toEqual([]);
  });

  it('keeps separate headings when the device clock was wound back between events', () => {
    let log = createEmptyEventLog();
    log = appendEvent(log, { category: 'ecology', text: 'Stamped today.' }, localMs(6, 9));
    log = appendEvent(log, { category: 'ecology', text: 'Stamped yesterday.' }, localMs(5, 9));
    log = appendEvent(log, { category: 'ecology', text: 'Today again.' }, localMs(6, 10));

    const sections = buildEventHistorySections(log, new Date(localMs(6, 12)));
    expect(sections.map((s) => s.title)).toEqual(['Today', 'Yesterday', 'Today']);
    expect(new Set(sections.map((s) => s.key)).size).toBe(3);
  });

  it('describes the bell badge and its accessibility label from the unread count', () => {
    let log = createEmptyEventLog();
    expect(buildNotificationBellModel(log)).toEqual({
      unreadCount: 0,
      badgeLabel: null,
      accessibilityLabel: 'Notifications, no unread events',
    });

    log = appendEvent(log, { category: 'meal', text: 'One.' }, localMs(6, 9));
    expect(buildNotificationBellModel(log)).toEqual({
      unreadCount: 1,
      badgeLabel: '1',
      accessibilityLabel: 'Notifications, 1 unread event',
    });

    for (let i = 0; i < 11; i += 1) {
      log = appendEvent(log, { category: 'ecology', text: `Shift ${i}` }, localMs(6, 9, 1, i));
    }
    expect(buildNotificationBellModel(log)).toMatchObject({
      unreadCount: 12,
      badgeLabel: '9+',
      accessibilityLabel: 'Notifications, 12 unread events',
    });
    expect(buildNotificationBellModel(markEventLogRead(log)).badgeLabel).toBeNull();
  });
});
