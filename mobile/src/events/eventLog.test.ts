import { describe, expect, it } from 'vitest';

import duplicatedSave from '../__tests__/fixtures/event-log-duplicated-13dec.json';
import {
  adoptEvents,
  appendEvent,
  appendRefEvent,
  categorizeCallout,
  COALESCE_GAP_MS,
  countUnreadEvents,
  createEmptyEventLog,
  EVENT_LOG_VERSION,
  markEventLogRead,
  MAX_EVENT_AGE_MS,
  MAX_EVENT_LOG_ENTRIES,
  MAX_EVENT_TEXT_LENGTH,
  removeRefEvent,
  rewriteRefEvent,
  sanitizeEventLog,
  type EventLog,
  type WorldEvent,
} from './eventLog';

/** Local wall-clock ms so day-boundary behaviour holds in any CI time zone. */
function localMs(day: number, hour: number, minute = 0, second = 0): number {
  return new Date(2026, 11, day, hour, minute, second).getTime();
}

const LAVA = 'Lava scars are spreading — pollution and extractive pressure are stressing habitat.';
const POLLUTION_UP = 'Pollution rose — flowers fade and lava scars can expand.';
const AWAY = 'Ecosystem evolved while you were away — plants, water, and wildlife progressed in real time.';

/**
 * What builds up to 13 Dec 2026 did when the save was read while its history was
 * already in memory: every row in memory went onto the end of the saved history.
 */
function appendToItself(saved: EventLog, inMemory: readonly WorldEvent[]): EventLog {
  let seq = saved.seq;
  const copies = inMemory.map((row): WorldEvent => {
    seq += 1;
    return { ...row, id: `evt-${seq}`, seq };
  });
  return { ...saved, events: [...saved.events, ...copies], seq };
}

function throughStorage(log: EventLog, nowMs: number): EventLog {
  return sanitizeEventLog(JSON.parse(JSON.stringify(log)), nowMs);
}

/** Read a log the way one of those builds stored it: as version 1. */
function readOldSave(log: EventLog, nowMs: number): EventLog {
  return sanitizeEventLog({ ...JSON.parse(JSON.stringify(log)), version: 1 }, nowMs);
}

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

  describe('reading the save more than once in a session', () => {
    function savedAndEarly(): { saved: EventLog; early: EventLog } {
      let saved = createEmptyEventLog();
      saved = appendEvent(saved, { category: 'time', text: AWAY }, localMs(5, 20));
      saved = appendEvent(saved, { category: 'land', text: LAVA }, localMs(5, 20, 5));
      saved = markEventLogRead(saved);
      saved = appendEvent(saved, { category: 'time', text: AWAY }, localMs(6, 8));

      let early = createEmptyEventLog();
      early = appendEvent(early, { category: 'system', text: 'Could not read save.' }, localMs(6, 9, 0));
      early = appendEvent(early, { category: 'system', text: 'Could not read save.' }, localMs(6, 9, 1));
      return { saved, early };
    }

    it('adds nothing when a log is offered its own rows', () => {
      const { saved } = savedAndEarly();
      expect(adoptEvents(saved, saved.events)).toBe(saved);
      // The same rows read back from storage are other objects with the same content.
      expect(adoptEvents(saved, throughStorage(saved, localMs(6, 10)).events)).toBe(saved);
    });

    it('adopts rows from before the load once, however often they are offered', () => {
      const { saved, early } = savedAndEarly();
      const once = adoptEvents(saved, early.events);
      expect(once.events).toHaveLength(3 + 1);
      expect(countUnreadEvents(once)).toBe(2);

      // A second and third pass see the saved history and the adopted rows in memory.
      let again = once;
      for (let pass = 0; pass < 3; pass += 1) {
        again = adoptEvents(saved, again.events);
        expect(again).toEqual(once);
      }
      expect(adoptEvents(once, early.events)).toBe(once);
      expect(adoptEvents(once, once.events)).toBe(once);

      expect(again.events.map((e) => e.id)).toEqual(['evt-1', 'evt-2', 'evt-3', 'evt-4']);
      expect(again.events.map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    });

    it('still adopts a new row that reads like a saved one but happened at another time', () => {
      const { saved } = savedAndEarly();
      let early = createEmptyEventLog();
      early = appendEvent(early, { category: 'time', text: AWAY }, localMs(6, 9));
      const merged = adoptEvents(saved, early.events);
      expect(merged.events.map((e) => [e.text, e.at])).toEqual([
        [AWAY, localMs(5, 20)],
        [LAVA, localMs(5, 20, 5)],
        [AWAY, localMs(6, 8)],
        [AWAY, localMs(6, 9)],
      ]);
      expect(new Set(merged.events.map((e) => e.id)).size).toBe(4);
    });
  });

  describe('repairing a history that was appended to itself', () => {
    const affected = duplicatedSave.eventLog;
    const readAt = duplicatedSave.savedAt + 60_000;

    it('brings the save from 13 Dec 2026 back from 26 rows to the 13 that happened', () => {
      expect(affected.events).toHaveLength(26);
      expect(affected.version).toBe(1);
      expect(countUnreadEvents(affected as unknown as EventLog)).toBe(24);

      const repaired = sanitizeEventLog(affected, readAt);
      expect(repaired.version).toBe(EVENT_LOG_VERSION);

      // The rows as they were before the defect, ids and all.
      expect(repaired.events).toEqual(affected.events.slice(0, 13));
      expect(repaired.events.map((e) => e.id)).toEqual([
        'evt-1', 'evt-2', 'evt-6', 'evt-7', 'evt-8', 'evt-9', 'evt-10',
        'evt-11', 'evt-12', 'evt-13', 'evt-14', 'evt-15', 'evt-16',
      ]);
      // Twelve separate "while you were away" rows are twelve returns, not repeats.
      expect(repaired.events.filter((e) => e.text === AWAY)).toHaveLength(12);
      expect(repaired.events.find((e) => e.category === 'water')?.count).toBe(433);

      // Unread as it was before: the two rows read on 9 Dec stay read.
      expect(repaired.readSeq).toBe(5);
      expect(countUnreadEvents(repaired)).toBe(11);
      expect(repaired.events.filter((e) => e.seq <= repaired.readSeq).map((e) => e.id)).toEqual([
        'evt-1',
        'evt-2',
      ]);
    });

    it('never hands out an id again after the repair', () => {
      const repaired = sanitizeEventLog(affected, readAt);
      expect(repaired.seq).toBe(29);
      const next = appendEvent(repaired, { category: 'land', text: LAVA }, readAt + 1_000);
      expect(next.events.at(-1)).toMatchObject({ id: 'evt-30', seq: 30 });
      expect(new Set(next.events.map((e) => e.id)).size).toBe(14);
      expect(next.events.map((e) => e.seq)).toEqual([...next.events.map((e) => e.seq)].sort((a, b) => a - b));
      expect(countUnreadEvents(next)).toBe(12);
    });

    it('is settled after one pass', () => {
      const repaired = sanitizeEventLog(affected, readAt);
      expect(throughStorage(repaired, readAt)).toEqual(repaired);
    });

    it('removes every copy when the history was appended to itself several times', () => {
      const original: EventLog = {
        version: EVENT_LOG_VERSION,
        events: affected.events.slice(0, 13) as WorldEvent[],
        seq: 16,
        readSeq: 5,
      };
      // One pass gives exactly the save that was found on the simulator.
      const twice = appendToItself(original, original.events);
      expect({ ...twice, version: 1 }).toEqual(affected);
      // Two more passes without a save in between left 78 rows in memory.
      const fourTimes = appendToItself(twice, appendToItself(twice, twice.events).events);
      expect(fourTimes.events).toHaveLength(78);
      expect(fourTimes.seq).toBe(81);

      const repaired = readOldSave(fourTimes, readAt);
      expect(repaired.events).toEqual(original.events);
      expect(countUnreadEvents(repaired)).toBe(11);
    });

    it('leaves nothing unread when the history had been read before it was copied', () => {
      let log = createEmptyEventLog();
      log = appendEvent(log, { category: 'time', text: AWAY }, localMs(5, 20));
      log = appendEvent(log, { category: 'land', text: LAVA }, localMs(5, 21));
      log = markEventLogRead(log);
      const copied = appendToItself(log, log.events);
      expect(countUnreadEvents(copied)).toBe(2);

      const repaired = readOldSave(copied, localMs(6, 9));
      expect(repaired.events).toEqual(log.events);
      expect(countUnreadEvents(repaired)).toBe(0);
    });

    it('keeps events that really did happen again', () => {
      let log = createEmptyEventLog();
      // The same return notice on three occasions, two of them a minute apart on one day.
      log = appendEvent(log, { category: 'time', text: AWAY }, localMs(4, 8));
      log = appendEvent(log, { category: 'time', text: AWAY }, localMs(5, 8));
      log = appendEvent(log, { category: 'land', text: LAVA }, localMs(5, 8, 0, 30));
      log = appendEvent(log, { category: 'time', text: AWAY }, localMs(5, 8) + COALESCE_GAP_MS + 1);
      // A standing condition that came back after a quiet spell, with the same count.
      log = appendEvent(log, { category: 'land', text: LAVA }, localMs(5, 12));
      // The same wording under another category.
      log = appendEvent(log, { category: 'ecology', text: LAVA }, localMs(5, 12));
      // Two identical meals logged in the same instant, and a plain row worded like them.
      const meal = 'Beef (manual entry): Land Use +4.';
      log = appendRefEvent(log, { category: 'meal', text: meal, ref: 'meal:a' }, localMs(5, 13));
      log = appendRefEvent(log, { category: 'meal', text: meal, ref: 'meal:b' }, localMs(5, 13));
      log = appendEvent(log, { category: 'meal', text: meal }, localMs(5, 13, 0, 1));
      expect(log.events).toHaveLength(9);

      expect(readOldSave(log, localMs(6, 9))).toEqual(log);
    });

    it('drops the copy of a meal row and leaves the meal its own row', () => {
      let log = createEmptyEventLog();
      log = appendRefEvent(log, { category: 'meal', text: 'Beef (manual entry): Land Use +4.', ref: 'meal:a' }, localMs(5, 13));
      log = appendEvent(log, { category: 'time', text: AWAY }, localMs(5, 20));
      const copied = appendToItself(log, log.events);
      expect(copied.events.map((e) => e.ref)).toEqual(['meal:a', undefined, 'meal:a', undefined]);

      // Storage never let two rows share a ref, so the copy reached the save without one.
      const { ref: _ref, ...copyWithoutRef } = copied.events[2]!;
      const asStored = { ...copied, events: [copied.events[0]!, copied.events[1]!, copyWithoutRef, copied.events[3]!] };
      for (const stored of [copied, asStored]) {
        const repaired = readOldSave(stored, localMs(6, 9));
        expect(repaired.events).toEqual(log.events);
        expect(removeRefEvent(repaired, 'meal:a').events.map((e) => e.text)).toEqual([AWAY]);
      }
    });

    it('keeps the row that carried on when a copy took later occurrences', () => {
      let log = createEmptyEventLog();
      log = appendEvent(log, { category: 'time', text: AWAY }, localMs(6, 8));
      for (let i = 0; i < 5; i += 1) {
        log = appendEvent(log, { category: 'water', text: 'Pond oxygen dropped.' }, localMs(6, 9, 0, i * 12));
      }
      log = markEventLogRead(log);

      // Copied, then the pond condition was reported twice more. The newest row with
      // that wording was the copy, so the copy took them and the original went stale.
      let copied = appendToItself(log, log.events);
      copied = appendEvent(copied, { category: 'water', text: 'Pond oxygen dropped.' }, localMs(6, 9, 1, 0));
      copied = appendEvent(copied, { category: 'water', text: 'Pond oxygen dropped.' }, localMs(6, 9, 1, 12));
      expect(copied.events.map((e) => [e.category, e.count])).toEqual([
        ['time', 1],
        ['water', 5],
        ['time', 1],
        ['water', 7],
      ]);

      // What the history would have been without the defect.
      let expected = appendEvent(log, { category: 'water', text: 'Pond oxygen dropped.' }, localMs(6, 9, 1, 0));
      expected = appendEvent(expected, { category: 'water', text: 'Pond oxygen dropped.' }, localMs(6, 9, 1, 12));

      const repaired = readOldSave(copied, localMs(6, 10));
      expect(repaired.events.map((e) => [e.category, e.count, e.firstAt, e.at])).toEqual(
        expected.events.map((e) => [e.category, e.count, e.firstAt, e.at]),
      );
      expect(new Set(repaired.events.map((e) => e.id)).size).toBe(2);
      // And the same again when that history was copied a second time before it was saved.
      const copiedAgain = appendToItself(copied, copied.events);
      expect(readOldSave(copiedAgain, localMs(6, 10)).events).toEqual(repaired.events);
    });

    it('does not take rows clamped to the same time for copies, then or later', () => {
      // Three returns logged while the clock was set ahead, read after it was put back.
      const future = localMs(9, 8);
      let log = createEmptyEventLog();
      log = appendEvent(log, { category: 'time', text: AWAY }, future);
      log = appendEvent(log, { category: 'time', text: AWAY }, future + 3_600_000);
      log = appendEvent(log, { category: 'time', text: AWAY }, future + 7_200_000);

      const now = localMs(6, 9);
      const read = readOldSave(log, now);
      expect(read.events.map((e) => [e.at, e.firstAt])).toEqual([
        [now, now],
        [now, now],
        [now, now],
      ]);
      // Saved and read again by this build, they are still three rows.
      expect(throughStorage(read, now + 60_000)).toEqual(read);
    });

    it('puts what the size cap left of a doubled history back in order', () => {
      let log = createEmptyEventLog();
      for (let i = 0; i < 100; i += 1) {
        log = appendEvent(log, { category: 'ecology', text: `Shift ${i}` }, localMs(5, 8) + i * 1_000);
      }
      // 200 rows were cut to the newest 120: the last 20 originals, then all 100 copies.
      const copied = appendToItself(log, log.events);
      const capped = { ...copied, events: copied.events.slice(-MAX_EVENT_LOG_ENTRIES) };
      expect(capped.events.map((e) => e.text).slice(0, 21)).toEqual([
        ...log.events.slice(80).map((e) => e.text),
        'Shift 0',
      ]);

      const repaired = readOldSave(capped, localMs(6, 9));
      expect(repaired.events.map((e) => [e.text, e.at])).toEqual(log.events.map((e) => [e.text, e.at]));
      expect(new Set(repaired.events.map((e) => e.id)).size).toBe(100);
    });
  });
});
