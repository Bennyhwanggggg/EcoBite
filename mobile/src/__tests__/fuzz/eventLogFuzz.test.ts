import { describe, expect, it } from 'vitest';

import { createRng } from '../../attributes/random';
import {
  buildEventHistorySections,
  buildNotificationBellModel,
} from '../../events/eventHistoryModel';
import {
  appendEvent,
  appendRefEvent,
  categorizeCallout,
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
  type WorldEvent,
  type WorldEventCategory,
} from '../../events/eventLog';

const CATEGORIES: readonly WorldEventCategory[] = [
  'meal',
  'health',
  'ecology',
  'wildlife',
  'land',
  'water',
  'time',
  'system',
];

const TEXTS: readonly unknown[] = [
  'Lava scars are spreading.',
  'Pond dissolved oxygen dropped.',
  'Herbivores are booming while predators stay low.',
  'Pollution rose — flowers fade and lava scars can expand.',
  'Recovery bias rose.',
  '',
  '   \n\t ',
  '🦊'.repeat(600),
  'x'.repeat(20_000),
  'Null\u0000Byte\u0007Bell',
  '{"__proto__":{"polluted":true}}',
  null,
  undefined,
  42,
  { text: 'object' },
];

const HOSTILE_CATEGORIES: readonly unknown[] = ['__proto__', 'constructor', '', null, 7, 'MEAL'];

/** Collects every broken invariant so one assertion per operation stays cheap. */
function findProblems(log: EventLog, nowMs: number): string[] {
  const problems: string[] = [];
  const check = (ok: boolean, what: string) => {
    if (!ok) problems.push(what);
  };

  check(log.version === 1, 'version');
  check(log.events.length <= MAX_EVENT_LOG_ENTRIES, 'over cap');
  check(Number.isInteger(log.seq) && log.seq >= 0, 'seq');
  check(log.readSeq >= 0 && log.readSeq <= log.seq, 'readSeq');
  check(new Set(log.events.map((e) => e.id)).size === log.events.length, 'duplicate ids');
  const refs = log.events.flatMap((e) => ('ref' in e ? [e.ref] : []));
  check(new Set(refs).size === refs.length, 'duplicate refs');
  check(refs.every((ref) => typeof ref === 'string' && ref.length > 0 && ref.length <= 80), 'ref shape');
  check(log.events.every((e) => !e.ref || e.count === 1), 'folded ref row');
  for (const event of log.events) {
    check(CATEGORIES.includes(event.category), `category ${String(event.category)}`);
    check(event.text.trim().length > 0, 'empty text');
    check(Array.from(event.text).length <= MAX_EVENT_TEXT_LENGTH, 'long text');
    check(Number.isFinite(event.at) && Number.isFinite(event.firstAt), 'time');
    check(event.firstAt <= event.at, 'firstAt after at');
    check(Number.isInteger(event.count) && event.count >= 1, 'count');
    check(event.seq >= 1 && event.seq <= log.seq, 'event seq');
  }

  const unread = countUnreadEvents(log);
  check(unread >= 0 && unread <= log.events.length, 'unread range');
  const bell = buildNotificationBellModel(log);
  check(bell.unreadCount === unread, 'bell count');
  check((bell.badgeLabel === null) === (unread === 0), 'bell badge');

  const sections = buildEventHistorySections(log, new Date(nowMs));
  const rows = sections.flatMap((s) => s.rows);
  check(new Set(sections.map((s) => s.key)).size === sections.length, 'section keys');
  check(sections.every((s) => s.title.length > 0 && s.rows.length > 0), 'section shape');
  check(
    rows.map((r) => r.id).join('|') === [...log.events].reverse().map((e) => e.id).join('|'),
    'not newest first',
  );
  check(
    rows.every(
      (r) =>
        r.timeLabel.length > 0 &&
        r.categoryLabel.length > 0 &&
        r.accessibilityLabel.includes(r.text),
    ),
    'row shape',
  );
  return problems;
}

describe('Fuzz Suite 4: Event Log (append, coalesce, read, prune, restore)', () => {
  it('stays bounded and well-formed across 12,000 randomized operations over 6 seeds', () => {
    const seeds = [0x5eed1, 0xbe11, 0xfee1600d, 0x0dd5, 0xabcdef, 0x2026];
    let operations = 0;

    for (const seed of seeds) {
      const rng = createRng(seed);
      const pick = <T,>(items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;
      let log = createEmptyEventLog();
      let now = new Date(2026, 11, 1, 8, 0, 0).getTime();
      let accepted = 0;
      let lastSeq = 0;

      for (let i = 0; i < 2_000; i += 1) {
        operations += 1;
        const roll = rng();

        // Time moves in bursts, long gaps, across midnights, and sometimes backwards.
        const step = rng();
        if (step < 0.7) now += Math.floor(rng() * 20_000);
        else if (step < 0.85) now += Math.floor(rng() * 3 * 3_600_000);
        else if (step < 0.93) now += Math.floor(rng() * 40 * 86_400_000);
        else now -= Math.floor(rng() * 2 * 86_400_000);

        if (roll < 0.12) {
          // Rows tied to one thing (a meal): added once, reworded in place, removed.
          const ref = pick(['meal:a', 'meal:b', 'meal:c', 'meal:d', '', '   ', 'x'.repeat(500)]);
          const way = rng();
          const before = log;
          if (way < 0.5) {
            log = appendRefEvent(
              log,
              { category: 'meal', text: pick(TEXTS) as string, ref },
              now,
            );
            if (log !== before) accepted += 1;
          } else if (way < 0.8) {
            log = rewriteRefEvent(log, ref, pick(TEXTS) as string);
            if (log !== before) {
              // Rewording never adds a row, reorders, or lights the bell.
              expect(log.events.map((e) => e.id)).toEqual(before.events.map((e) => e.id));
              expect(countUnreadEvents(log)).toBe(countUnreadEvents(before));
            }
          } else {
            log = removeRefEvent(log, ref);
            expect(log.events.some((e) => e.ref === ref.trim().slice(0, 80) && ref.trim())).toBe(false);
          }
        } else if (roll < 0.72) {
          const hostile = rng() < 0.1;
          const before = log;
          log = appendEvent(
            log,
            {
              category: (hostile ? pick(HOSTILE_CATEGORIES) : pick(CATEGORIES)) as WorldEventCategory,
              text: pick(TEXTS) as string,
            },
            rng() < 0.03 ? Number.NaN : now,
          );
          if (log !== before) {
            accepted += 1;
            // Every accepted occurrence either adds a row or raises a count.
            expect(log.seq).toBeGreaterThanOrEqual(before.seq);
          }
        } else if (roll < 0.84) {
          log = markEventLogRead(log);
          expect(countUnreadEvents(log)).toBe(0);
        } else if (roll < 0.94) {
          // Restart: what was persisted comes back as the same log. (A wound-back
          // clock can leave entries more than the retention window apart; the
          // restore then prunes, so only compare when nothing is due for pruning.)
          const stamps = log.events.map((e) => e.at);
          const newest = stamps.length > 0 ? Math.max(...stamps) : now;
          const oldest = stamps.length > 0 ? Math.min(...stamps) : now;
          const restored = sanitizeEventLog(JSON.parse(JSON.stringify(log)), newest);
          // Two rows for one entry (same category, wording and first occurrence) need a
          // clock that revisits a millisecond, which the real-clock stamps above can do.
          // The restore keeps one of them, so there is nothing to compare then either.
          const entries = new Set(log.events.map((e) => `${e.category}|${e.firstAt}|${e.text}`));
          if (newest - oldest <= MAX_EVENT_AGE_MS && entries.size === log.events.length) {
            expect(restored).toEqual(log);
          }
          log = restored;
        } else {
          // Corrupted storage must still yield a usable log.
          const damaged = JSON.parse(JSON.stringify(log)) as Record<string, unknown>;
          const events = damaged.events as Record<string, unknown>[];
          if (events.length > 0) {
            const victim = events[Math.floor(rng() * events.length)]!;
            const field = pick(['id', 'category', 'text', 'at', 'firstAt', 'count', 'seq', 'ref']);
            victim[field] = pick([null, -1, Number.MAX_VALUE, '', 'garbage', {}, []]);
          }
          damaged.readSeq = pick([damaged.readSeq, -5, 1e12, 'x', null]);
          log = sanitizeEventLog(damaged, now);
        }

        expect(findProblems(log, now)).toEqual([]);
        lastSeq = log.seq;
      }

      expect(accepted).toBeGreaterThan(500);
      expect(lastSeq).toBeGreaterThan(0);
    }

    expect(operations).toBe(12_000);
  });

  it('keeps storage and render cost flat under a flood of 20,000 events', () => {
    const rng = createRng(0x7f100d);
    let log = createEmptyEventLog();
    let now = new Date(2026, 11, 1, 8, 0, 0).getTime();
    let peakBytes = 0;

    for (let i = 0; i < 20_000; i += 1) {
      now += 1 + Math.floor(rng() * 2_000);
      log = appendEvent(
        log,
        {
          category: CATEGORIES[i % CATEGORIES.length]!,
          text: rng() < 0.5 ? `Distinct shift ${i} ${'y'.repeat(400)}` : 'Lava scars are spreading.',
        },
        now,
      );
      if (i % 500 === 0) {
        peakBytes = Math.max(peakBytes, JSON.stringify(log).length);
        expect(log.events.length).toBeLessThanOrEqual(MAX_EVENT_LOG_ENTRIES);
      }
    }

    expect(log.events).toHaveLength(MAX_EVENT_LOG_ENTRIES);
    // 120 rows of at most 240 characters plus bookkeeping: well under 64 KB on disk.
    expect(peakBytes).toBeLessThan(64 * 1024);
    const rows = buildEventHistorySections(log, new Date(now)).reduce(
      (n, s) => n + s.rows.length,
      0,
    );
    expect(rows).toBe(MAX_EVENT_LOG_ENTRIES);
  });

  it('undoes a history that was appended to itself, across 900 random histories', () => {
    // What builds up to 13 Dec 2026 did when the save was read with its history
    // already in memory: every row in memory went onto the end of the saved history.
    const appendToItself = (saved: EventLog, inMemory: readonly WorldEvent[]): EventLog => {
      let seq = saved.seq;
      const copies = inMemory.map((row): WorldEvent => {
        seq += 1;
        return { ...row, id: `evt-${seq}`, seq };
      });
      return { ...saved, events: [...saved.events, ...copies], seq };
    };
    // Those builds never stored two rows under one ref: the later row lost its ref.
    const asStoredThen = (log: EventLog): EventLog => {
      const refs = new Set<string>();
      const events = log.events.map((row): WorldEvent => {
        if (!row.ref) return row;
        if (!refs.has(row.ref)) {
          refs.add(row.ref);
          return row;
        }
        const { ref: _ref, ...rest } = row;
        return rest;
      });
      return { ...log, events };
    };
    const content = (log: EventLog) =>
      log.events.map((e) => [e.category, e.text, e.firstAt, e.at, e.count, e.ref ?? null]);
    const texts = ['Lava scars are spreading.', 'Pond dissolved oxygen dropped.', 'Recovery bias rose.'];
    const rng = createRng(0xd0b1e);
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;
    let carriedOn = 0;

    for (let round = 0; round < 900; round += 1) {
      let now = new Date(2026, 11, 1, 8, 0, 0).getTime() + Math.floor(rng() * 86_400_000);
      // Time only moves forward, in bursts and in gaps long enough to start new rows.
      const tick = () => {
        now += 1 + Math.floor(rng() < 0.75 ? rng() * 90_000 : rng() * 6 * 3_600_000);
        return now;
      };
      const occur = (log: EventLog): EventLog => {
        const roll = rng();
        if (roll < 0.15) {
          // As in the app, a meal row names its meal: no other event is worded like it.
          const meal = Math.floor(rng() * 6);
          return appendRefEvent(
            log,
            { category: 'meal', text: `Meal ${meal % 3} (manual entry): Land Use +4.`, ref: `meal:${meal}` },
            tick(),
          );
        }
        if (roll < 0.3) return markEventLogRead(log);
        return appendEvent(log, { category: pick(CATEGORIES), text: pick(texts) }, tick());
      };

      let healthy = appendEvent(
        createEmptyEventLog(),
        { category: pick(CATEGORIES), text: pick(texts) },
        tick(),
      );
      const length = Math.floor(rng() * 10);
      for (let i = 0; i < length; i += 1) healthy = occur(healthy);

      // One to three reads with the history already in memory. In between, the copy
      // in memory may or may not reach the save, and play may carry on: the same
      // things then happen to the healthy history and to the copied one.
      let onDisk = healthy;
      let copied = healthy;
      let laterEvents = 0;
      const passes = 1 + Math.floor(rng() * 3);
      for (let pass = 0; pass < passes; pass += 1) {
        copied = appendToItself(onDisk, copied.events);
        if (rng() < 0.5) onDisk = asStoredThen(copied);
        if (rng() < 0.5) {
          const count = 1 + Math.floor(rng() * 4);
          for (let i = 0; i < count; i += 1) {
            const input = { category: pick(CATEGORIES), text: pick(texts) };
            const at = tick();
            healthy = appendEvent(healthy, input, at);
            copied = appendEvent(copied, input, at);
          }
          laterEvents += count;
          if (rng() < 0.5) onDisk = asStoredThen(copied);
        }
      }
      expect(copied.events.length).toBeGreaterThan(healthy.events.length);
      expect(copied.events.length).toBeLessThan(MAX_EVENT_LOG_ENTRIES);
      if (laterEvents > 0) carriedOn += 1;

      // As it was in memory, and as those builds wrote it to the save.
      for (const stored of [copied, asStoredThen(copied)]) {
        const repaired = sanitizeEventLog(JSON.parse(JSON.stringify(stored)), now);
        expect(content(repaired)).toEqual(content(healthy));
        expect(findProblems(repaired, now)).toEqual([]);
        if (laterEvents === 0) {
          // Nothing happened since, so every row is the original, read state included.
          expect(repaired.events).toEqual(healthy.events);
          expect(repaired.readSeq).toBe(healthy.readSeq);
          expect(countUnreadEvents(repaired)).toBe(countUnreadEvents(healthy));
        }
        expect(sanitizeEventLog(JSON.parse(JSON.stringify(repaired)), now)).toEqual(repaired);
      }
    }
    expect(carriedOn).toBeGreaterThan(300);
  });

  it('never throws on arbitrary callout ids', () => {
    const rng = createRng(0xca110);
    const fragments = ['lava', 'hypoxia', 'prey', 'catchup', '__proto__', 'constructor', '', '-', '🌋', '12', 'toString'];
    for (let i = 0; i < 2_000; i += 1) {
      const id = Array.from({ length: Math.floor(rng() * 4) }, () => fragments[Math.floor(rng() * fragments.length)]).join('-');
      expect(CATEGORIES).toContain(categorizeCallout(rng() < 0.05 ? (i as unknown) : id));
    }
  });
});
