import { MAX_EVENT_TEXT_LENGTH } from '../events/eventLog';
import { dayKey } from './calendar';
import { findMilestone, GOALS, RANKS, unlocksAtRank } from './catalog';
import type { CreditSummary } from './credit';
import type { Earned, ProgressionState } from './types';

/**
 * Words for the event history behind the bell. Whatever one action earns is told
 * in one row, so a meal that finishes a goal, earns a milestone and lifts a rank
 * lights the bell once.
 */

export type JournalEvent = {
  /** Names the row, so the same reward can never be logged twice. */
  ref: string;
  text: string;
};

function plural(n: number, one: string, many: string = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function ringsLabel(rings: number): string {
  return `+${plural(rings, 'ring')}`;
}

/** "You are now a Seed Sower. New in your Journal: Wildflower patch and Stone cairn." */
export function describeRank(rankIndex: number): string {
  const rank = RANKS[rankIndex];
  if (!rank) return '';
  const article = /^[AEIOU]/.test(rank.name) ? 'an' : 'a';
  const unlocked = unlocksAtRank(rankIndex).map((unlock) => unlock.name);
  return unlocked.length > 0
    ? `You are now ${article} ${rank.name}. New in your Journal: ${listNames(unlocked)}.`
    : `You are now ${article} ${rank.name}.`;
}

/**
 * One event-history row for what a reducer call earned, or null when there is
 * nothing worth a row. A week that closes with no goal finished closes silently.
 */
export function describeEarned(
  earned: readonly Earned[],
  state: ProgressionState,
  nowMs: number,
): JournalEvent | null {
  const milestones = earned.filter((e) => e.kind === 'milestone');
  const goals = earned.filter((e) => e.kind === 'goal');
  const rank = earned.filter((e) => e.kind === 'rank').pop();
  const closed = earned.filter((e) => e.kind === 'week-closed').pop();
  const back = earned.find((e) => e.kind === 'welcome-back');

  const parts: string[] = [];
  const short: string[] = [];
  let ref: string | null = null;

  if (back) {
    parts.push('Welcome back. Your journal kept everything while you were away.');
    short.push('Welcome back.');
    ref = `journal:back:${dayKey(nowMs)}`;
  }
  if (closed && closed.done > 0) {
    const line = `Last week you finished ${closed.done} of ${closed.offered} goals.`;
    parts.push(line);
    short.push(line);
    ref ??= `journal:week:${closed.week}`;
  }
  if ((back || (closed && closed.done > 0)) && goals.length === 0 && milestones.length === 0) {
    parts.push('This week’s goals are in your Journal.');
  }
  if (goals.length > 0) {
    const names = goals.map((g) => GOALS[g.id].title);
    const rings = goals.reduce((sum, g) => sum + g.rings, 0);
    parts.push(
      goals.length === 1
        ? `Weekly goal done: ${names[0]}. ${ringsLabel(rings)}.`
        : `${goals.length} weekly goals done: ${listNames(names)}. ${ringsLabel(rings)}.`,
    );
    short.push(`${plural(goals.length, 'weekly goal')} done. ${ringsLabel(rings)}.`);
    ref ??= `journal:goal:${state.week.key}:${goals[0]!.id}`;
  }
  if (milestones.length > 0) {
    const names = milestones.map((m) => findMilestone(m.id)?.title ?? m.id);
    const rings = milestones.reduce((sum, m) => sum + m.rings, 0);
    parts.push(
      milestones.length === 1
        ? `Milestone: ${names[0]}. ${ringsLabel(rings)}.`
        : `${milestones.length} milestones: ${listNames(names)}. ${ringsLabel(rings)}.`,
    );
    short.push(`${plural(milestones.length, 'milestone')}. ${ringsLabel(rings)}.`);
    ref ??= `journal:milestone:${milestones[0]!.id}`;
  }
  if (rank) {
    parts.push(describeRank(rank.rank));
    const name = RANKS[rank.rank]?.name ?? '';
    short.push(`You are now ${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name}.`);
    ref ??= `journal:rank:${rank.rank}`;
  }

  if (!ref || parts.length === 0) return null;
  const full = parts.join(' ');
  return {
    ref,
    text: Array.from(full).length <= MAX_EVENT_TEXT_LENGTH ? full : short.join(' '),
  };
}

/** The one row an existing player gets when their history is credited. */
export function describeCredit(summary: CreditSummary): JournalEvent {
  const done: string[] = [];
  if (summary.meals > 0) done.push(plural(summary.meals, 'meal'));
  if (summary.steadyWeeks > 0) done.push(plural(summary.steadyWeeks, 'steady week'));
  if (summary.worldDay > 0) done.push(`a ${summary.worldDay}-day-old world`);
  const history = done.length > 0 ? `: ${listNames(done)}` : '';
  const article = /^[AEIOU]/.test(summary.rankName) ? 'an' : 'a';
  return {
    ref: 'journal:credit',
    text:
      `Your journal starts with what you have already done${history}. ` +
      `That is ${plural(summary.milestones, 'milestone')} and ${plural(summary.rings, 'ring')}, ` +
      `so you begin as ${article} ${summary.rankName}.`,
  };
}

/** The row logged when a stored journal could not be read and was rebuilt. */
export const JOURNAL_REBUILT_EVENT: JournalEvent = {
  ref: 'journal:rebuilt',
  text: 'Your journal could not be read, so it was rebuilt from your meals and your world.',
};

/**
 * What the Meals sheet says right after a meal earned something, in the sheet
 * the player is already looking at. Shorter than the history row.
 */
export function describeEarnedNotice(earned: readonly Earned[]): { title: string; body: string } | null {
  const milestones = earned.filter((e) => e.kind === 'milestone');
  const goals = earned.filter((e) => e.kind === 'goal');
  const rank = earned.filter((e) => e.kind === 'rank').pop();
  if (milestones.length === 0 && goals.length === 0 && !rank) return null;

  const names = [
    ...goals.map((g) => GOALS[g.id].title),
    ...milestones.map((m) => findMilestone(m.id)?.title ?? m.id),
  ];
  const rings =
    goals.reduce((sum, g) => sum + g.rings, 0) + milestones.reduce((sum, m) => sum + m.rings, 0);
  const single = names.length === 1 && !rank;
  const kind = goals.length === 1 && milestones.length === 0 ? 'Weekly goal done' : 'Milestone';
  const title =
    rank && RANKS[rank.rank]
      ? `You are now ${/^[AEIOU]/.test(RANKS[rank.rank]!.name) ? 'an' : 'a'} ${RANKS[rank.rank]!.name}`
      : single
        ? `${kind}: ${names[0]}`
        : `${names.length} earned in your Journal`;
  const lines: string[] = [];
  if (single) lines.push(`${ringsLabel(rings)}. It is in your Journal.`);
  else if (names.length === 1) lines.push(`${kind}: ${names[0]}. ${ringsLabel(rings)}.`);
  else if (names.length > 0) lines.push(`${listNames(names)}. ${ringsLabel(rings)}.`);
  if (rank) {
    const unlocked = unlocksAtRank(rank.rank).map((unlock) => unlock.name);
    if (unlocked.length > 0) lines.push(`New in your Journal: ${listNames(unlocked)}.`);
  }
  return { title, body: lines.join(' ') };
}
