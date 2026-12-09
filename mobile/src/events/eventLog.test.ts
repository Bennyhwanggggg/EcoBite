import { describe, expect, it } from 'vitest';

import {
  adoptEvents,
  appendEvent,
  appendRefEvent,
  categorizeCallout,
  COALESCE_GAP_MS,
  countUnreadEvents,
  createEmptyEventLog,
  markEventLogRead,
  MAX_EVENT_AGE_MS,
  MAX_EVENT_LOG_ENTRIES,
  MAX_EVENT_TEXT_LENGTH,
  removeRefEvent,
  rewriteRefEvent,
  sanitizeEventLog,
  type EventLog,
} from './eventLog';

/** Local wall-clock ms so day-boundary behaviour holds in any CI time zone. */
function localMs(day: number, hour: number, minute = 0, second = 0): number {
  return new Date(2026, 11, day, hour, minute, second).getTime();
}

const LAVA = 'Lava scars are spreading — pollution and extractive pressure are stressing habitat.';
const POLLUTION_UP = 'Pollution rose — flowers fade and lava scars can expand.';

describe('event log', () => {
  it('appends events oldest first with wall-clock times and counts them unread', () => {
    let log = createEmptyEventLog();
    log = appendEvent(log, { category: 'meal', text: POLLUTION_UP }, localMs(6, 9));
    log = appendEvent(log, { category: 'land', text: LAVA }, localMs(6, 9, 30));

    expect(log.events.map((e) => e.category)).toEqual(['meal', 'land']);
    expect(log.events[0]).toMatchObject({
      text: POLLUTION_UP,
      at: localMs(6, 9),
      firstAt: localMs(6, 9),
      count: 1,
    });
    expect(new Set(log.events.map((e) => e.id)).size).toBe(2);
    expect(countUnreadEvents(log)).toBe(2);
  });

  it('folds many repeats in a minute into one entry that keeps the first and latest time', () => {
    let log = createEmptyEventLog();
    for (let i = 0; i < 30; i += 1) {
      log = appendEvent(log, { category: 'ecology', text: 'Canopy shifting.' }, localMs(6, 9, 0, i * 2));
    }
    expect(log.events).toHaveLength(1);
    expect(log.events[0]).toMatchObject({
      count: 30,
      firstAt: localMs(6, 9, 0, 0),
      at: localMs(6, 9, 0, 58),
    });
    expect(countUnreadEvents(log)).toBe(1);
  });

  it('keeps a repeat that interleaves with other events in its own single entry, moved to newest', () => {
    let log = createEmptyEventLog();
    log = appendEvent(log, { category: 'land', text: LAVA }, localMs(6, 9, 0));
    log = appendEvent(log, { category: 'water', text: 'Pond oxygen dropped.' }, localMs(6, 9, 1));
    log = appendEvent(log, { category: 'land', text: LAVA }, localMs(6, 9, 2));

    expect(log.events.map((e) => [e.category, e.count])).toEqual([
      ['water', 1],
      ['land', 2],
    ]);
  });

  it('starts a new entry after a quiet gap, on a new local day, or in a different category', () => {
    let log = createEmptyEventLog();
    log = appendEvent(log, { category: 'meal', text: POLLUTION_UP }, localMs(6, 9));
    log = appendEvent(
      log,
      { category: 'meal', text: POLLUTION_UP },
      localMs(6, 9) + COALESCE_GAP_MS + 1,
    );
    expect(log.events.map((e) => e.count)).toEqual([1, 1]);

    log = appendEvent(log, { category: 'health', text: POLLUTION_UP }, localMs(6, 9, 11));
    expect(log.events).toHaveLength(3);

    let overnight = createEmptyEventLog();
    overnight = appendEvent(overnight, { category: 'land', text: LAVA }, localMs(6, 23, 58));
    overnight = appendEvent(overnight, { category: 'land', text: LAVA }, localMs(7, 0, 2));
    expect(overnight.events.map((e) => e.count)).toEqual([1, 1]);
  });

  it('does not light the bell again for a standing condition that was already read', () => {
    let log = createEmptyEventLog();
    log = appendEvent(log, { category: 'land', text: LAVA }, localMs(6, 9, 0));
    log = markEventLogRead(log);
    expect(countUnreadEvents(log)).toBe(0);

    log = appendEvent(log, { category: 'land', text: LAVA }, localMs(6, 9, 0, 12));
    expect(log.events[0]).toMatchObject({ count: 2, at: localMs(6, 9, 0, 12) });
    expect(countUnreadEvents(log)).toBe(0);

    // Something the player caused is news every time, even when folded in.
    log = appendEvent(log, { category: 'meal', text: POLLUTION_UP }, localMs(6, 9, 1));
    log = markEventLogRead(log);
    log = appendEvent(log, { category: 'meal', text: POLLUTION_UP }, localMs(6, 9, 3));
    expect(log.events.find((e) => e.category === 'meal')?.count).toBe(2);
    expect(countUnreadEvents(log)).toBe(1);
  });

  it('marks everything read once and returns the same log when there is nothing to do', () => {
    let log = createEmptyEventLog();
    expect(markEventLogRead(log)).toBe(log);
    log = appendEvent(log, { category: 'time', text: 'Ecosystem evolved while you were away.' }, localMs(6, 9));
    const read = markEventLogRead(log);
    expect(countUnreadEvents(read)).toBe(0);
    expect(markEventLogRead(read)).toBe(read);
  });

  it('caps the log at the newest entries and prunes entries past the retention window', () => {
    let log = createEmptyEventLog();
    const start = localMs(1, 0);
    for (let i = 0; i < MAX_EVENT_LOG_ENTRIES + 40; i += 1) {
      log = appendEvent(log, { category: 'ecology', text: `Shift ${i}` }, start + i * 1000);
    }
    expect(log.events).toHaveLength(MAX_EVENT_LOG_ENTRIES);
    expect(log.events[0]!.text).toBe('Shift 40');
    expect(log.events.at(-1)!.text).toBe(`Shift ${MAX_EVENT_LOG_ENTRIES + 39}`);

    const later = appendEvent(
      log,
      { category: 'ecology', text: 'A month on' },
      start + MAX_EVENT_AGE_MS + 600_000,
    );
    expect(later.events.map((e) => e.text)).toEqual(['A month on']);
  });

  it('ignores empty or unknown input and trims long or messy text', () => {
    const log = createEmptyEventLog();
    expect(appendEvent(log, { category: 'meal', text: '   \n\t ' }, localMs(6, 9))).toBe(log);
    expect(
      appendEvent(log, { category: 'nope' as never, text: 'x' }, localMs(6, 9)),
    ).toBe(log);
    expect(appendEvent(log, { category: 'meal', text: 42 as never }, localMs(6, 9))).toBe(log);

    const long = appendEvent(
      log,
      { category: 'meal', text: `  Two\n lines   ${'🌿'.repeat(400)}` },
      localMs(6, 9),
    );
    const text = long.events[0]!.text;
    expect(text.startsWith('Two lines 🌿')).toBe(true);
    expect(Array.from(text)).toHaveLength(MAX_EVENT_TEXT_LENGTH);
  });

  it('categorises callouts by the kind at the start of their id', () => {
    expect(categorizeCallout('lava-88')).toBe('land');
    expect(categorizeCallout('hypoxia-120')).toBe('water');
    expect(categorizeCallout('prey-14')).toBe('wildlife');
    expect(categorizeCallout('catchup-86400')).toBe('time');
    expect(categorizeCallout('pollution-3600')).toBe('ecology');
    expect(categorizeCallout('__proto__-1')).toBe('ecology');
    expect(categorizeCallout('constructor-1')).toBe('ecology');
    expect(categorizeCallout(null)).toBe('ecology');
  });

  it('rebuilds a valid log from damaged storage', () => {
    const now = localMs(6, 12);
    expect(sanitizeEventLog(null, now)).toEqual(createEmptyEventLog());
    expect(sanitizeEventLog({ events: 'nope' }, now)).toEqual(createEmptyEventLog());

    const repaired = sanitizeEventLog(
      {
        version: 9,
        seq: 'many',
        readSeq: 999,
        events: [
          null,
          42,
          { id: 'evt-1', category: 'meal', text: 'Kept', at: localMs(6, 9), firstAt: localMs(6, 8), count: 3, seq: 1 },
          { id: 'evt-1', category: 'land', text: 'Same id', at: localMs(6, 10), count: -4, seq: 2 },
          { id: 'evt-3', category: 'hacked', text: 'Bad category', at: localMs(6, 10), seq: 3 },
          { id: 'evt-4', category: 'meal', text: '', at: localMs(6, 10), seq: 4 },
          { id: 'evt-5', category: 'meal', text: 'No time', at: Number.NaN, seq: 5 },
          { id: 'evt-6', category: 'time', text: 'From the future', at: now + 86_400_000, firstAt: now + 86_400_000, seq: 6 },
          { id: 'evt-7', category: 'meal', text: 'Too old', at: now - MAX_EVENT_AGE_MS - 1, seq: 7 },
        ],
      },
      now,
    );

    expect(repaired.events.map((e) => e.text)).toEqual(['Kept', 'Same id', 'From the future']);
    expect(new Set(repaired.events.map((e) => e.id)).size).toBe(3);
    expect(repaired.events[0]).toMatchObject({ count: 3, firstAt: localMs(6, 8) });
    expect(repaired.events[1]!.count).toBe(1);
    expect(repaired.events[2]).toMatchObject({ at: now, firstAt: now });
    expect(repaired.seq).toBe(7);
    expect(repaired.readSeq).toBe(7);
    expect(countUnreadEvents(repaired)).toBe(0);
  });

  it('keeps handing out unique ids after storage claimed an absurd sequence number', () => {
    const now = localMs(6, 12);
    let log = sanitizeEventLog(
      {
        seq: Number.MAX_VALUE,
        readSeq: 0,
        events: [
          { id: 'evt-1', category: 'meal', text: 'Kept', at: localMs(6, 9), count: 1, seq: Number.MAX_VALUE },
        ],
      },
      now,
    );
    log = appendEvent(log, { category: 'ecology', text: 'One' }, now + 1);
    log = appendEvent(log, { category: 'ecology', text: 'Two' }, now + 2);

    expect(new Set(log.events.map((e) => e.id)).size).toBe(3);
    expect(log.events.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(countUnreadEvents(log)).toBe(3);
  });

  it('gives every referenced thing its own row, never folded into another', () => {
    let log = createEmptyEventLog();
    const text = 'Beef (manual entry): Land Use +4.';
    log = appendRefEvent(log, { category: 'meal', text, ref: 'meal:a' }, localMs(6, 9, 0));
    log = appendRefEvent(log, { category: 'meal', text, ref: 'meal:b' }, localMs(6, 9, 0, 5));
    // An unreferenced event with the same wording does not join a referenced row either.
    log = appendEvent(log, { category: 'meal', text }, localMs(6, 9, 0, 10));

    expect(log.events.map((e) => [e.ref, e.count])).toEqual([
      ['meal:a', 1],
      ['meal:b', 1],
      [undefined, 1],
    ]);
    expect(countUnreadEvents(log)).toBe(3);

    // The same thing cannot be added twice, and a row needs a reference and wording.
    expect(appendRefEvent(log, { category: 'meal', text: 'Again', ref: 'meal:a' }, localMs(6, 10))).toBe(log);
    expect(appendRefEvent(log, { category: 'meal', text, ref: '  ' }, localMs(6, 10))).toBe(log);
    expect(appendRefEvent(log, { category: 'meal', text: ' ', ref: 'meal:c' }, localMs(6, 10))).toBe(log);
  });

  it('rewords a referenced row in place without lighting the bell, and can drop it', () => {
    let log = createEmptyEventLog();
    log = appendRefEvent(log, { category: 'meal', text: 'Stew: no change.', ref: 'meal:a' }, localMs(6, 9));
    log = appendEvent(log, { category: 'land', text: LAVA }, localMs(6, 9, 5));
    log = markEventLogRead(log);
    const before = log.events[0]!;

    const reworded = rewriteRefEvent(log, 'meal:a', '  Beef:  Land Use +4. ');
    expect(reworded.events.map((e) => e.category)).toEqual(['meal', 'land']);
    expect(reworded.events[0]).toEqual({ ...before, text: 'Beef: Land Use +4.' });
    expect(countUnreadEvents(reworded)).toBe(0);
    expect(reworded.seq).toBe(log.seq);

    expect(rewriteRefEvent(reworded, 'meal:a', 'Beef: Land Use +4.')).toBe(reworded);
    expect(rewriteRefEvent(reworded, 'meal:zzz', 'Nothing to reword')).toBe(reworded);
    expect(rewriteRefEvent(reworded, 'meal:a', '   ')).toBe(reworded);

    const dropped = removeRefEvent(reworded, 'meal:a');
    expect(dropped.events.map((e) => e.category)).toEqual(['land']);
    expect(removeRefEvent(dropped, 'meal:a')).toBe(dropped);
    expect(removeRefEvent(dropped, '')).toBe(dropped);
  });

  it('keeps references through storage and never lets two rows share one', () => {
    const now = localMs(6, 12);
    let log = createEmptyEventLog();
    log = appendRefEvent(log, { category: 'meal', text: 'Beef.', ref: 'meal:a' }, localMs(6, 9));
    expect(sanitizeEventLog(JSON.parse(JSON.stringify(log)), now)).toEqual(log);

    const repaired = sanitizeEventLog(
      {
        seq: 3,
        readSeq: 0,
        events: [
          { id: 'evt-1', category: 'meal', text: 'First', at: localMs(6, 9), seq: 1, ref: 'meal:a' },
          { id: 'evt-2', category: 'meal', text: 'Twin', at: localMs(6, 10), seq: 2, ref: 'meal:a' },
          { id: 'evt-3', category: 'meal', text: 'Odd ref', at: localMs(6, 11), seq: 3, ref: { id: 1 } },
        ],
      },
      now,
    );
    expect(repaired.events.map((e) => e.ref)).toEqual(['meal:a', undefined, undefined]);
    expect(repaired.events.every((e) => !('ref' in e) || typeof e.ref === 'string')).toBe(true);
  });

  it('adopts rows recorded before the saved log loaded, keeping their counts and times', () => {
    let saved = createEmptyEventLog();
    saved = appendEvent(saved, { category: 'meal', text: POLLUTION_UP }, localMs(5, 20));
    saved = markEventLogRead(saved);

    let early = createEmptyEventLog();
    early = appendEvent(early, { category: 'system', text: 'Could not read save.' }, localMs(6, 9, 0));
    early = appendEvent(early, { category: 'system', text: 'Could not read save.' }, localMs(6, 9, 1));

    const merged = adoptEvents(saved, early.events);
    expect(merged.events.map((e) => [e.category, e.count])).toEqual([
      ['meal', 1],
      ['system', 2],
    ]);
    expect(merged.events[1]).toMatchObject({ firstAt: localMs(6, 9, 0), at: localMs(6, 9, 1) });
    expect(new Set(merged.events.map((e) => e.id)).size).toBe(2);
    expect(countUnreadEvents(merged)).toBe(1);
    expect(adoptEvents(saved, [])).toBe(saved);
  });

  it('survives a JSON round trip unchanged', () => {
    let log: EventLog = createEmptyEventLog();
    log = appendEvent(log, { category: 'meal', text: POLLUTION_UP }, localMs(6, 9));
    log = appendEvent(log, { category: 'land', text: LAVA }, localMs(6, 9, 5));
    log = markEventLogRead(log);
    log = appendEvent(log, { category: 'water', text: 'Pond oxygen dropped.' }, localMs(6, 9, 6));

    const restored = sanitizeEventLog(JSON.parse(JSON.stringify(log)), localMs(6, 10));
    expect(restored).toEqual(log);
    expect(countUnreadEvents(restored)).toBe(1);
  });
});
