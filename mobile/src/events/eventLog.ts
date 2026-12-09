/**
 * The one on-device event log behind the top-bar notification bell.
 * Pure data and reducers: the controller owns when to append and persist.
 */

export type WorldEventCategory =
  | 'meal'
  | 'health'
  | 'ecology'
  | 'wildlife'
  | 'land'
  | 'water'
  | 'time'
  | 'system';

export type WorldEvent = {
  id: string;
  category: WorldEventCategory;
  text: string;
  /** Wall-clock ms of the latest occurrence folded into this entry. */
  at: number;
  /** Wall-clock ms of the first occurrence folded into this entry. */
  firstAt: number;
  /** How many occurrences this entry stands for. */
  count: number;
  /** Log sequence when this entry last asked for attention; unread while above `readSeq`. */
  seq: number;
};

export type EventLog = {
  version: 1;
  /** Ordered by latest occurrence, oldest first. */
  events: WorldEvent[];
  seq: number;
  readSeq: number;
};

export type WorldEventInput = {
  category: WorldEventCategory;
  text: string;
};

export const MAX_EVENT_LOG_ENTRIES = 120;
export const MAX_EVENT_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_EVENT_TEXT_LENGTH = 240;
export const MAX_EVENT_COUNT = 9999;

/** A repeat joins an earlier entry only when it follows the last occurrence this closely. */
export const COALESCE_GAP_MS = 10 * 60 * 1000;

/**
 * Sequence numbers from storage above this are damage, not history: counting up
 * from zero never gets near it, and beyond it `seq + 1` stops moving on.
 */
const MAX_PLAUSIBLE_SEQ = 2 ** 50;

/** How far back a repeat looks for an entry to join. */
const COALESCE_SCAN_DEPTH = 12;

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

/**
 * Standing conditions the world reports again every few seconds while they last.
 * Once read, a repeat updates the entry without lighting the bell again.
 */
const STANDING_CONDITION_CATEGORIES: ReadonlySet<WorldEventCategory> = new Set([
  'wildlife',
  'land',
  'water',
]);

const CALLOUT_CATEGORY_BY_KIND: Record<string, WorldEventCategory> = {
  lava: 'land',
  hypoxia: 'water',
  prey: 'wildlife',
  catchup: 'time',
};

export function createEmptyEventLog(): EventLog {
  return { version: 1, events: [], seq: 0, readSeq: 0 };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isCategory(value: unknown): value is WorldEventCategory {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value);
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function cleanSeq(raw: unknown, fallback: number): number {
  const value = Math.floor(finiteOr(raw, fallback));
  return value >= 0 && value <= MAX_PLAUSIBLE_SEQ ? value : fallback;
}

function cleanText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  return Array.from(collapsed).slice(0, MAX_EVENT_TEXT_LENGTH).join('');
}

function localDayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** Categorise a world or shell callout by the kind encoded at the start of its id. */
export function categorizeCallout(id: unknown): WorldEventCategory {
  if (typeof id !== 'string') return 'ecology';
  const kind = id.replace(/-\d+$/, '');
  return Object.prototype.hasOwnProperty.call(CALLOUT_CATEGORY_BY_KIND, kind)
    ? CALLOUT_CATEGORY_BY_KIND[kind]!
    : 'ecology';
}

function prune(events: WorldEvent[], nowMs: number): WorldEvent[] {
  const cutoff = nowMs - MAX_EVENT_AGE_MS;
  const fresh = events.some((e) => e.at < cutoff)
    ? events.filter((e) => e.at >= cutoff)
    : events;
  return fresh.length > MAX_EVENT_LOG_ENTRIES
    ? fresh.slice(fresh.length - MAX_EVENT_LOG_ENTRIES)
    : fresh;
}

/**
 * Record one occurrence. A repeat of a recent entry (same category and text, same
 * local day, within {@link COALESCE_GAP_MS} of its last occurrence) is folded into
 * that entry instead of adding a row. Returns the same log when nothing changes.
 */
export function appendEvent(
  log: EventLog,
  input: WorldEventInput,
  nowMs: number = Date.now(),
): EventLog {
  const text = cleanText(input?.text);
  if (!text || !isCategory(input.category)) return log;
  const at = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();

  const events = log.events;
  const scanFloor = Math.max(0, events.length - COALESCE_SCAN_DEPTH);
  for (let i = events.length - 1; i >= scanFloor; i -= 1) {
    const prev = events[i]!;
    if (prev.category !== input.category || prev.text !== text) continue;
    const gap = at - prev.at;
    if (gap < 0 || gap > COALESCE_GAP_MS) break;
    if (localDayKey(prev.firstAt) !== localDayKey(at)) break;

    const alreadyRead = prev.seq <= log.readSeq;
    const staysQuiet =
      alreadyRead && STANDING_CONDITION_CATEGORIES.has(input.category);
    const seq = staysQuiet ? log.seq : log.seq + 1;
    const merged: WorldEvent = {
      ...prev,
      at,
      count: Math.min(MAX_EVENT_COUNT, prev.count + 1),
      seq: staysQuiet ? prev.seq : seq,
    };
    const next = [...events.slice(0, i), ...events.slice(i + 1), merged];
    return { ...log, events: prune(next, at), seq };
  }

  const seq = log.seq + 1;
  const entry: WorldEvent = {
    id: `evt-${seq}`,
    category: input.category,
    text,
    at,
    firstAt: at,
    count: 1,
    seq,
  };
  return { ...log, events: prune([...events, entry], at), seq };
}

export function countUnreadEvents(log: EventLog): number {
  let unread = 0;
  for (const e of log.events) {
    if (e.seq > log.readSeq) unread += 1;
  }
  return unread;
}

/** Mark everything read. Returns the same log when there was nothing unread. */
export function markEventLogRead(log: EventLog): EventLog {
  return log.readSeq === log.seq ? log : { ...log, readSeq: log.seq };
}

/** Rebuild a log from untrusted storage: drops malformed rows, clamps clocks, prunes and caps. */
export function sanitizeEventLog(raw: unknown, nowMs: number = Date.now()): EventLog {
  if (!isPlainRecord(raw) || !Array.isArray(raw.events)) return createEmptyEventLog();
  const safeNow = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();

  const events: WorldEvent[] = [];
  const usedIds = new Set<string>();
  let maxSeq = 0;
  const start = Math.max(0, raw.events.length - MAX_EVENT_LOG_ENTRIES * 2);
  for (let i = start; i < raw.events.length; i += 1) {
    const item = raw.events[i];
    if (!isPlainRecord(item) || !isCategory(item.category)) continue;
    const text = cleanText(item.text);
    if (!text) continue;
    const rawAt = finiteOr(item.at, Number.NaN);
    if (!Number.isFinite(rawAt) || rawAt <= 0) continue;
    // A clock that was wound back must not leave entries stamped in the future.
    const at = Math.min(rawAt, safeNow);
    const firstAt = Math.min(Math.max(0, finiteOr(item.firstAt, at)), at);
    const seq = Math.max(1, cleanSeq(item.seq, 1));
    let id =
      typeof item.id === 'string' && item.id.length > 0 ? item.id.slice(0, 40) : `evt-${seq}`;
    if (usedIds.has(id)) id = `${id}-${i}`;
    usedIds.add(id);
    maxSeq = Math.max(maxSeq, seq);
    events.push({
      id,
      category: item.category,
      text,
      at,
      firstAt,
      count: Math.min(MAX_EVENT_COUNT, Math.max(1, Math.floor(finiteOr(item.count, 1)))),
      seq,
    });
  }

  const seq = Math.max(maxSeq, cleanSeq(raw.seq, 0));
  const readSeq = Math.min(seq, Math.max(0, Math.floor(finiteOr(raw.readSeq, 0))));
  return { version: 1, events: prune(events, safeNow), seq, readSeq };
}
