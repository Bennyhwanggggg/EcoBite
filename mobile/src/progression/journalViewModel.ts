import {
  HABITAT_DOMAINS,
  WILDLIFE_ROSTER,
  type HabitatDomainId,
} from '../insights/insightsModel';
import type { MealRecord } from '../meals/types';
import { dayKey, weekDays, type DayKey } from './calendar';
import {
  ESTABLISHED_DAYS,
  findMilestone,
  GOAL_RINGS,
  GOALS,
  MILESTONE_GROUP_LABELS,
  MILESTONE_GROUPS,
  MILESTONES,
  placesFor,
  RANKS,
  SETTLED_DAYS,
  UNLOCKS,
  unlocksAtRank,
  type MilestoneGroup,
} from './catalog';
import {
  goalProgress,
  goalsForWeek,
  rankIndex,
  totalRings,
  weekMealStats,
} from './progressionModel';
import type { GoalId, ProgressionState } from './types';

/** Everything the Journal sheets show, worked out from the journal and the meal history. */

function plural(n: number, one: string, many: string = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** "6 Dec", with the year when it is not this one. */
export function formatEarnedDate(atMs: number, nowMs: number): string {
  const at = new Date(atMs);
  if (!Number.isFinite(at.getTime())) return '';
  const day = `${at.getDate()} ${MONTHS[at.getMonth()]}`;
  return at.getFullYear() === new Date(nowMs).getFullYear() ? day : `${day} ${at.getFullYear()}`;
}

export type RankModel = {
  index: number;
  name: string;
  rings: number;
  ringsLabel: string;
  /** Null at the last rank. */
  next: {
    name: string;
    ringsToGo: number;
    /** 0 to 100, how far from this rank to the next. */
    percent: number;
    /** Rings between this rank and the next. */
    span: number;
    /** "3 more rings to Pond Warden: Reed bed, Jetty and 1 more place". */
    label: string;
  } | null;
  places: number;
  accessibilityLabel: string;
};

export function buildRankModel(state: ProgressionState): RankModel {
  const rings = totalRings(state);
  const index = rankIndex(state);
  const rank = RANKS[index]!;
  const nextRank = RANKS[index + 1] ?? null;
  const places = placesFor(rings);
  const ringsLabel = plural(rings, 'ring');

  let next: RankModel['next'] = null;
  if (nextRank) {
    const ringsToGo = nextRank.rings - rings;
    const span = Math.max(1, nextRank.rings - rank.rings);
    const gains = unlocksAtRank(index + 1).map((unlock) => unlock.name);
    const morePlaces = nextRank.places - rank.places;
    if (morePlaces > 0) gains.push(plural(morePlaces, 'more place'));
    next = {
      name: nextRank.name,
      ringsToGo,
      percent: Math.round(((rings - rank.rings) / span) * 100),
      span,
      label:
        `${plural(ringsToGo, 'more ring')} to ${nextRank.name}` +
        (gains.length > 0 ? `: ${listNames(gains)}` : ''),
    };
  }

  return {
    index,
    name: rank.name,
    rings,
    ringsLabel,
    next,
    places,
    accessibilityLabel: next
      ? `Steward rank ${rank.name}, ${ringsLabel}. ${next.label}.`
      : `Steward rank ${rank.name}, ${ringsLabel}. This is the highest rank.`,
  };
}

export type WeekDayModel = {
  key: DayKey;
  initial: string;
  /** `logged`: a meal was logged. `open`: a day with none. `ahead`: not here yet. */
  state: 'logged' | 'open' | 'ahead';
  isToday: boolean;
  accessibilityLabel: string;
};

export type GoalModel = {
  id: GoalId;
  title: string;
  detail: string;
  value: number;
  target: number;
  percent: number;
  done: boolean;
  /** "2 of 4 days", or "Done". */
  progressLabel: string;
  accessibilityLabel: string;
};

export type JournalModel = {
  rank: RankModel;
  weekDays: WeekDayModel[];
  goals: GoalModel[];
  goalsDone: number;
  milestonesEarned: number;
  milestonesTotal: number;
  speciesRecorded: number;
  speciesSettled: number;
  unlocksEarned: number;
  unlocksTotal: number;
  record: { label: string; value: number }[];
  /** True until the player has logged a meal or visited: nothing to show but how to start. */
  isEmpty: boolean;
};

export function buildJournalModel(
  state: ProgressionState,
  meals: readonly MealRecord[],
  nowMs: number,
): JournalModel {
  const today = dayKey(nowMs);
  const stats = weekMealStats(meals, state.week.key);
  const rank = buildRankModel(state);

  const weekDayModels: WeekDayModel[] = weekDays(state.week.key).map((key, index) => {
    const logged = stats.logDays.includes(key);
    const dayState: WeekDayModel['state'] = logged ? 'logged' : key > today ? 'ahead' : 'open';
    const isToday = key === today;
    return {
      key,
      initial: WEEKDAY_INITIALS[index]!,
      state: dayState,
      isToday,
      accessibilityLabel: `${WEEKDAY_NAMES[index]}${isToday ? ', today' : ''}: ${
        logged ? 'meal logged' : dayState === 'ahead' ? 'still to come' : 'no meal logged'
      }`,
    };
  });

  const goals: GoalModel[] = goalsForWeek(state).map((id) => {
    const def = GOALS[id];
    const progress = goalProgress(state, id, stats);
    const progressLabel = progress.done
      ? 'Done'
      : `${progress.value} of ${progress.target} ${def.unit}`;
    return {
      id,
      title: def.title,
      detail: def.detail,
      value: progress.value,
      target: progress.target,
      percent: Math.round((progress.value / Math.max(1, progress.target)) * 100),
      done: progress.done,
      progressLabel,
      accessibilityLabel: `${def.title}: ${
        progress.done ? 'done, 1 ring earned' : `${progressLabel}. ${def.detail}`
      }`,
    };
  });

  const milestoneDefs = MILESTONES;
  const species = Object.values(state.worldRecord.species);
  const rankIdx = rank.index;

  return {
    rank,
    weekDays: weekDayModels,
    goals,
    goalsDone: goals.filter((goal) => goal.done).length,
    milestonesEarned: milestoneDefs.filter((def) => state.milestones[def.id]).length,
    milestonesTotal: milestoneDefs.length,
    speciesRecorded: species.length,
    speciesSettled: species.filter((record) => record.days >= SETTLED_DAYS).length,
    unlocksEarned: UNLOCKS.filter((unlock) => unlock.rank <= rankIdx).length,
    unlocksTotal: UNLOCKS.length,
    record: [
      { label: 'meals logged', value: state.lifetime.meals },
      { label: 'days with a meal', value: state.lifetime.logDays },
      { label: 'steady weeks', value: state.lifetime.steadyWeeks },
      { label: 'days visited', value: state.lifetime.visitDays },
      { label: 'goals finished', value: state.lifetime.goalsDone },
      { label: 'lighter days', value: state.lifetime.lighterDays },
    ],
    isEmpty: state.lifetime.meals === 0 && totalRings(state) === 0,
  };
}

export type MilestoneRow = {
  id: string;
  title: string;
  detail: string;
  rings: number;
  ringsLabel: string;
  earned: boolean;
  /** "Earned 6 Dec", or "From your history" for a credited one. */
  earnedLabel: string | null;
  /** "41 of 50" for a counted milestone still open. */
  progressLabel: string | null;
  percent: number;
  isNew: boolean;
  accessibilityLabel: string;
};

export type MilestoneSection = {
  group: MilestoneGroup;
  title: string;
  earned: number;
  rows: MilestoneRow[];
};

/** Milestones by group, earned ones first in the order they were earned. */
export function buildMilestoneSections(
  state: ProgressionState,
  nowMs: number,
  newIds: readonly string[] = [],
): MilestoneSection[] {
  const sections: MilestoneSection[] = [];
  for (const group of MILESTONE_GROUPS) {
    const rows: MilestoneRow[] = [];
    for (const def of MILESTONES) {
      if (def.group !== group) continue;
      const earned = state.milestones[def.id];
      const progress = def.progress(state);
      const ringsLabel = plural(def.rings, 'ring');
      const counted = progress.target > 1;
      const shown = Math.min(progress.value, progress.target);
      const earnedLabel = earned
        ? earned.credited
          ? 'From your history'
          : `Earned ${formatEarnedDate(earned.at, nowMs)}`
        : null;
      const progressLabel = !earned && counted ? `${shown} of ${progress.target}` : null;
      rows.push({
        id: def.id,
        title: def.title,
        detail: def.detail,
        rings: def.rings,
        ringsLabel,
        earned: Boolean(earned),
        earnedLabel,
        progressLabel,
        percent: earned ? 100 : Math.round((shown / Math.max(1, progress.target)) * 100),
        isNew: Boolean(earned) && newIds.includes(def.id),
        accessibilityLabel: earned
          ? `${def.title}, ${earnedLabel}, ${ringsLabel}`
          : `${def.title}, not yet earned${progressLabel ? `, ${progressLabel}` : ''}. ${def.detail} Worth ${ringsLabel}.`,
      });
    }
    if (rows.length === 0) continue;
    const earnedRows = rows
      .filter((row) => row.earned)
      .sort((a, b) => state.milestones[a.id]!.at - state.milestones[b.id]!.at);
    sections.push({
      group,
      title: MILESTONE_GROUP_LABELS[group],
      earned: earnedRows.length,
      rows: [...earnedRows, ...rows.filter((row) => !row.earned)],
    });
  }
  return sections;
}

export type FieldGuideStamp = 'Recorded' | 'Settled' | 'Established' | 'Spotted';

export type FieldGuideEntry = {
  id: string;
  label: string;
  role: string;
  stamps: FieldGuideStamp[];
  /** What comes next for this page, e.g. "3 of 7 days to settle". */
  note: string | null;
  accessibilityLabel: string;
};

export type FieldGuideSection = {
  id: HabitatDomainId;
  title: string;
  entries: FieldGuideEntry[];
};

export type FieldGuideModel = {
  recorded: number;
  settled: number;
  established: number;
  spotted: number;
  sections: FieldGuideSection[];
};

function speciesLabel(id: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1).replace(/[-_]/g, ' ');
}

/**
 * The field guide: a page for every species recorded in this world, grouped by
 * where it lives. Species the app has no roster entry for still get a page, so a
 * world that gains species needs no change here.
 */
export function buildFieldGuideModel(state: ProgressionState): FieldGuideModel {
  const records = state.worldRecord.species;
  const rosterIds = new Set<string>(WILDLIFE_ROSTER.map((species) => species.id));
  const pages: { id: string; label: string; role: string; domain: HabitatDomainId }[] = [
    ...WILDLIFE_ROSTER.filter((species) => records[species.id]).map((species) => ({
      id: species.id as string,
      label: species.label,
      role: species.role,
      domain: species.domain,
    })),
    ...Object.keys(records)
      .filter((id) => !rosterIds.has(id))
      .sort()
      .map((id) => ({ id, label: speciesLabel(id), role: 'Wildlife', domain: 'land' as const })),
  ];

  let settled = 0;
  let established = 0;
  let spotted = 0;
  const sections: FieldGuideSection[] = [];
  for (const domain of HABITAT_DOMAINS) {
    const entries: FieldGuideEntry[] = [];
    for (const page of pages) {
      if (page.domain !== domain.id) continue;
      const record = records[page.id]!;
      const stamps: FieldGuideStamp[] = ['Recorded'];
      if (record.days >= SETTLED_DAYS) {
        stamps.push('Settled');
        settled += 1;
      }
      if (record.days >= ESTABLISHED_DAYS) {
        stamps.push('Established');
        established += 1;
      }
      if (record.spottedAt !== undefined) {
        stamps.push('Spotted');
        spotted += 1;
      }
      const note =
        record.days < SETTLED_DAYS
          ? `${record.days} of ${SETTLED_DAYS} days to settle`
          : record.days < ESTABLISHED_DAYS
            ? `${record.days} of ${ESTABLISHED_DAYS} days to establish`
            : null;
      entries.push({
        id: page.id,
        label: page.label,
        role: page.role,
        stamps,
        note,
        accessibilityLabel: `${page.label}, ${page.role}: ${listNames(stamps)}${note ? `. ${note}` : ''}`,
      });
    }
    if (entries.length > 0) sections.push({ id: domain.id, title: domain.label, entries });
  }

  return { recorded: pages.length, settled, established, spotted, sections };
}

export type NewSinceModel = {
  /** "You are now a Pond Warden", or "3 new rings" when no rank was reached. */
  title: string;
  /** What was earned, a line each: the rank's unlocks, milestones, weekly goals. */
  lines: string[];
  /** Rings earned since the Journal was last opened. */
  rings: number;
  /** The rank reached since then, as an index into the ranks, or null. */
  rankReached: number | null;
  accessibilityLabel: string;
};

/**
 * What the player has earned since they last opened the Journal, from the ids that
 * were unseen when it opened. Null when nothing is new.
 */
export function buildNewSinceModel(newIds: readonly string[]): NewSinceModel | null {
  const milestones: string[] = [];
  const goals: string[] = [];
  let rings = 0;
  let rankReached: number | null = null;
  for (const id of newIds) {
    if (id.startsWith('rank:')) {
      const index = Number(id.slice(5));
      if (Number.isInteger(index) && RANKS[index] && (rankReached === null || index > rankReached)) {
        rankReached = index;
      }
      continue;
    }
    if (id.startsWith('goal:')) {
      const goal = GOALS[id.slice(id.lastIndexOf(':') + 1) as GoalId];
      if (!goal) continue;
      goals.push(goal.title);
      rings += GOAL_RINGS;
      continue;
    }
    const milestone = findMilestone(id);
    if (!milestone) continue;
    milestones.push(milestone.title);
    rings += milestone.rings;
  }
  if (rankReached === null && milestones.length === 0 && goals.length === 0) return null;

  const lines: string[] = [];
  if (rankReached !== null) {
    const unlocked = unlocksAtRank(rankReached).map((unlock) => unlock.name);
    if (unlocked.length > 0) lines.push(`New to place: ${listNames(unlocked)}.`);
  }
  if (milestones.length > 0) {
    lines.push(`${milestones.length === 1 ? 'Milestone' : 'Milestones'}: ${listNames(milestones)}.`);
  }
  if (goals.length > 0) {
    lines.push(`${goals.length === 1 ? 'Weekly goal done' : 'Weekly goals done'}: ${listNames(goals)}.`);
  }
  const rankName = rankReached !== null ? RANKS[rankReached]!.name : null;
  const title = rankName
    ? `You are now ${/^[aeiou]/i.test(rankName) ? 'an' : 'a'} ${rankName}`
    : `${plural(rings, 'new ring')}`;
  return {
    title,
    lines,
    rings,
    rankReached,
    accessibilityLabel: `Since you last looked: ${title}. ${lines.join(' ')}${rings > 0 ? ` ${plural(rings, 'ring')} earned.` : ''}`,
  };
}
