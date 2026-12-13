import type { GoalId, ProgressionState } from './types';

/**
 * What the Journal offers: ranks, what each rank unlocks, the weekly goals and the
 * one-off milestones. Data and small pure readers only. The rules that move a
 * journal forward are in `progressionModel.ts`.
 */

/** Placing earned items and spotting animals need the world's player layer, which arrives after the Journal. */
export const WORLD_LAYER_AVAILABLE = true;

export type Rank = {
  name: string;
  /** Rings needed to hold this rank. */
  rings: number;
  /** Places the player may fill in their world at this rank. */
  places: number;
};

export const RANKS: readonly Rank[] = [
  { name: 'Visitor', rings: 0, places: 0 },
  { name: 'Seed Sower', rings: 2, places: 1 },
  { name: 'Path Finder', rings: 6, places: 2 },
  { name: 'Grove Keeper', rings: 12, places: 3 },
  { name: 'Pond Warden', rings: 20, places: 4 },
  { name: 'Meadow Ranger', rings: 30, places: 5 },
  { name: 'Forest Guardian', rings: 44, places: 6 },
  { name: 'Biosphere Steward', rings: 62, places: 8 },
  { name: 'Planet Elder', rings: 84, places: 10 },
];

/** Past the last rank, this many more rings add one place. */
export const RINGS_PER_EXTRA_PLACE = 20;
export const MAX_PLACES = 12;

/**
 * What an unlock does once earned.
 * - `place`: the player may place it on their home patch.
 * - `species`: the species may migrate into the world, if its habitat feeds it.
 *   Nothing in the catalogue uses this yet. It is here so a rank can one day
 *   welcome a species without the Journal's saved shape changing.
 */
export type UnlockEffect =
  | { type: 'place'; kind: 'planting' | 'structure' }
  | { type: 'species'; speciesId: string };

export type Unlock = {
  id: string;
  name: string;
  /** Index into {@link RANKS} of the rank that earns it. */
  rank: number;
  effect: UnlockEffect;
  /** One line on what it is and where it can go. */
  blurb: string;
};

export const UNLOCKS: readonly Unlock[] = [
  {
    id: 'wildflower-patch',
    name: 'Wildflower patch',
    rank: 1,
    effect: { type: 'place', kind: 'planting' },
    blurb: 'Roots in turf, meadow soil and young scrub. Blooms when your world is doing well.',
  },
  {
    id: 'stone-cairn',
    name: 'Stone cairn',
    rank: 1,
    effect: { type: 'place', kind: 'structure' },
    blurb: 'A marker for a spot you like. Stands on any dry land but open lava and snow.',
  },
  {
    id: 'birch-sapling',
    name: 'Birch sapling',
    rank: 2,
    effect: { type: 'place', kind: 'planting' },
    blurb: 'A quick pioneer tree for turf, meadow soil and forest floor.',
  },
  {
    id: 'log-pile',
    name: 'Log pile',
    rank: 2,
    effect: { type: 'place', kind: 'structure' },
    blurb: 'Old wood left to rot down, on turf, meadow or forest floor.',
  },
  {
    id: 'oak-sapling',
    name: 'Oak sapling',
    rank: 3,
    effect: { type: 'place', kind: 'planting' },
    blurb: 'Slow to grow and long to stand. Needs developed soil.',
  },
  {
    id: 'nest-box',
    name: 'Nest box',
    rank: 3,
    effect: { type: 'place', kind: 'structure' },
    blurb: 'A songbird may move in when your world has songbirds to spare.',
  },
  {
    id: 'reed-bed',
    name: 'Reed bed',
    rank: 4,
    effect: { type: 'place', kind: 'planting' },
    blurb: 'For a muddy bank or the shallows of fresh water.',
  },
  {
    id: 'jetty',
    name: 'Jetty',
    rank: 4,
    effect: { type: 'place', kind: 'structure' },
    blurb: 'A few planks out over shallow water, from a sand, mud or shingle bank.',
  },
  {
    id: 'berry-bush',
    name: 'Berry bush',
    rank: 5,
    effect: { type: 'place', kind: 'planting' },
    blurb: 'A bilberry for turf, meadow, forest floor and young scrub. Fruits when it thrives.',
  },
  {
    id: 'beehive',
    name: 'Beehive',
    rank: 5,
    effect: { type: 'place', kind: 'structure' },
    blurb: 'Bees come and go while plants in your world are in flower.',
  },
  {
    id: 'pine-sapling',
    name: 'Pine sapling',
    rank: 6,
    effect: { type: 'place', kind: 'planting' },
    blurb: 'An evergreen for turf and forest floor.',
  },
  {
    id: 'lookout-hide',
    name: 'Lookout hide',
    rank: 6,
    effect: { type: 'place', kind: 'structure' },
    blurb: 'A small shelter for watching wildlife without disturbing it.',
  },
  {
    id: 'willow',
    name: 'Willow',
    rank: 7,
    effect: { type: 'place', kind: 'planting' },
    blurb: 'A waterside tree for mud or turf beside fresh water.',
  },
  {
    id: 'lighthouse',
    name: 'Lighthouse',
    rank: 7,
    effect: { type: 'place', kind: 'structure' },
    blurb: 'For a headland or shore at the edge of the sea.',
  },
];

/**
 * What the world has to show to count. Balance stays "Thriving" for every diet a
 * player can log (74% to 95% after two weeks of anything from all plants to red
 * meat at every meal), so the status word cannot carry a goal.
 *
 * Animals alive do move with the diet, within a day, and to the same number on a
 * fast phone and a slow one:
 *
 * | Diet                | Animals    |
 * | ------------------- | ---------- |
 * | Plant-forward       | 141 to 145 |
 * | Mediterranean       | 133 to 140 |
 * | Balanced reference  | 127 to 132 |
 * | Red meat every meal | 98 to 105  |
 *
 * Forest moves too, slowly. Every world starts near 24% and a balanced plate
 * settles it at about 20%. Red meat at every meal takes it under 18% within a
 * fortnight on a fast phone. A slow phone works through less of the time the app
 * was closed and takes longer. So forest carries one weekly goal and no milestone.
 *
 * `worldCalibrationFuzz.test.ts` plays those diets and fails if the lines below
 * stop separating them, which they will when the world gains species.
 */
/** A world on a balanced plate feeds more than this. One on red meat does not. */
export const LIVELY_ANIMALS = 115;
/** Seen only when meals lean lighter than the balanced plate. */
export const TEEMING_ANIMALS = 136;
/** Forest holds this share of the home patch on a balanced plate, and falls under it after weeks on a heavy one. */
export const GREEN_FOREST_PCT = 18;
export const TURN_THE_TIDE_POINTS = 3;

export type GoalSlot = 'rhythm' | 'plate' | 'world';

export type GoalDef = {
  id: GoalId;
  slot: GoalSlot;
  title: string;
  /** What finishes it, as the Journal words it. */
  detail: string;
  target: number;
  /** What the count is of, e.g. "days". */
  unit: string;
};

export const GOALS: Record<GoalId, GoalDef> = {
  'steady-week': {
    id: 'steady-week',
    slot: 'rhythm',
    title: 'Steady week',
    detail: 'Log a meal on 4 different days this week.',
    target: 4,
    unit: 'days',
  },
  'friendly-plates': {
    id: 'friendly-plates',
    slot: 'plate',
    title: 'World-friendly plates',
    detail: 'Log 5 world-friendly meals this week.',
    target: 5,
    unit: 'meals',
  },
  'wide-menu': {
    id: 'wide-menu',
    slot: 'plate',
    title: 'Wide menu',
    detail: 'Log 6 different foods this week.',
    target: 6,
    unit: 'foods',
  },
  'full-days': {
    id: 'full-days',
    slot: 'plate',
    title: 'Full days',
    detail: 'Log 2 or more meals on 3 days this week.',
    target: 3,
    unit: 'days',
  },
  'lively-days': {
    id: 'lively-days',
    slot: 'world',
    title: 'Lively days',
    detail: `See ${LIVELY_ANIMALS} or more animals alive in your world on 3 days this week.`,
    target: 3,
    unit: 'days',
  },
  'green-days': {
    id: 'green-days',
    slot: 'world',
    title: 'Green days',
    detail: `See forest covering ${GREEN_FOREST_PCT}% or more of your patch on 3 days this week.`,
    target: 3,
    unit: 'days',
  },
  'field-visits': {
    id: 'field-visits',
    slot: 'world',
    title: 'Field visits',
    detail: 'Open your world on 4 days this week.',
    target: 4,
    unit: 'days',
  },
  'turn-the-tide': {
    id: 'turn-the-tide',
    slot: 'world',
    title: 'Turn the tide',
    detail: `Lift your world’s balance ${TURN_THE_TIDE_POINTS} points above where this week began.`,
    target: TURN_THE_TIDE_POINTS,
    unit: 'points',
  },
};

export const GOAL_IDS = Object.keys(GOALS) as GoalId[];

/** Each finished weekly goal adds this many rings. */
export const GOAL_RINGS = 1;
export const GOALS_PER_WEEK = 3;

const PLATE_ROTATION: readonly GoalId[] = ['friendly-plates', 'wide-menu', 'full-days'];
const WORLD_ROTATION: readonly GoalId[] = ['lively-days', 'green-days', 'field-visits'];

/** The plate goal for a week, fixed by the week's running number. */
export function plateGoalFor(weekNumber: number): GoalId {
  return PLATE_ROTATION[((weekNumber % 3) + 3) % 3]!;
}

/** The world goal a week starts with. A week that opens on a thinned-out world swaps it for Turn the tide. */
export function worldGoalFor(weekNumber: number): GoalId {
  return WORLD_ROTATION[(((weekNumber + 1) % 3) + 3) % 3]!;
}

export type MilestoneGroup = 'logging' | 'variety' | 'diet' | 'rhythm' | 'world' | 'guide' | 'places';

export const MILESTONE_GROUP_LABELS: Record<MilestoneGroup, string> = {
  logging: 'Logging',
  variety: 'Variety',
  diet: 'Diet over time',
  rhythm: 'Rhythm',
  world: 'Your world',
  guide: 'Field guide',
  places: 'Places',
};

export const MILESTONE_GROUPS = Object.keys(MILESTONE_GROUP_LABELS) as MilestoneGroup[];

/** A species has settled once it was present on this many days the player visited. */
export const SETTLED_DAYS = 7;
export const ESTABLISHED_DAYS = 30;

export type MilestoneProgress = {
  value: number;
  target: number;
};

export type MilestoneDef = {
  id: string;
  group: MilestoneGroup;
  title: string;
  /** How it is earned, as the Journal words it. */
  detail: string;
  rings: number;
  /** Where the journal stands against it. Earned once `value` reaches `target`. */
  progress: (state: ProgressionState) => MilestoneProgress;
  /** Can only be earned once the world has its player layer. */
  needsWorldLayer?: true;
};

function count(target: number, value: (state: ProgressionState) => number) {
  return (state: ProgressionState): MilestoneProgress => ({ value: value(state), target });
}

function flag(value: (state: ProgressionState) => boolean) {
  return (state: ProgressionState): MilestoneProgress => ({ value: value(state) ? 1 : 0, target: 1 });
}

function speciesWithDays(state: ProgressionState, days: number): number {
  let n = 0;
  for (const id of Object.keys(state.worldRecord.species)) {
    if (state.worldRecord.species[id]!.days >= days) n += 1;
  }
  return n;
}

function speciesRecorded(state: ProgressionState): number {
  return Object.keys(state.worldRecord.species).length;
}

function speciesSpotted(state: ProgressionState): number {
  let n = 0;
  for (const id of Object.keys(state.worldRecord.species)) {
    if (state.worldRecord.species[id]!.spottedAt !== undefined) n += 1;
  }
  return n;
}

/** A guide with nothing recorded yet has nothing to finish. */
function everySpecies(days: number) {
  return (state: ProgressionState): MilestoneProgress => ({
    value: speciesWithDays(state, days),
    target: Math.max(1, speciesRecorded(state)),
  });
}

export const MILESTONES: readonly MilestoneDef[] = [
  // Logging
  {
    id: 'first-meal',
    group: 'logging',
    title: 'First meal',
    detail: 'Log your first meal.',
    rings: 2,
    progress: count(1, (s) => s.lifetime.meals),
  },
  {
    id: 'meals-10',
    group: 'logging',
    title: '10 meals',
    detail: 'Log 10 meals.',
    rings: 1,
    progress: count(10, (s) => s.lifetime.meals),
  },
  {
    id: 'meals-25',
    group: 'logging',
    title: '25 meals',
    detail: 'Log 25 meals.',
    rings: 1,
    progress: count(25, (s) => s.lifetime.meals),
  },
  {
    id: 'meals-50',
    group: 'logging',
    title: '50 meals',
    detail: 'Log 50 meals.',
    rings: 2,
    progress: count(50, (s) => s.lifetime.meals),
  },
  {
    id: 'meals-100',
    group: 'logging',
    title: '100 meals',
    detail: 'Log 100 meals.',
    rings: 2,
    progress: count(100, (s) => s.lifetime.meals),
  },
  {
    id: 'meals-250',
    group: 'logging',
    title: '250 meals',
    detail: 'Log 250 meals.',
    rings: 3,
    progress: count(250, (s) => s.lifetime.meals),
  },
  // Variety
  {
    id: 'foods-10',
    group: 'variety',
    title: '10 foods',
    detail: 'Log 10 different foods.',
    rings: 1,
    progress: count(10, (s) => s.lifetime.foods.length),
  },
  {
    id: 'foods-25',
    group: 'variety',
    title: '25 foods',
    detail: 'Log 25 different foods.',
    rings: 1,
    progress: count(25, (s) => s.lifetime.foods.length),
  },
  {
    id: 'foods-50',
    group: 'variety',
    title: '50 foods',
    detail: 'Log 50 different foods.',
    rings: 2,
    progress: count(50, (s) => s.lifetime.foods.length),
  },
  {
    id: 'both-ways',
    group: 'variety',
    title: 'Both ways',
    detail: 'Log one meal with a photo and one by hand.',
    rings: 1,
    progress: count(2, (s) => Math.min(1, s.lifetime.photoMeals) + Math.min(1, s.lifetime.manualMeals)),
  },
  // Diet over time
  {
    id: 'friendly-10',
    group: 'diet',
    title: '10 world-friendly meals',
    detail: 'Log 10 world-friendly meals.',
    rings: 1,
    progress: count(10, (s) => s.lifetime.friendlyMeals),
  },
  {
    id: 'friendly-50',
    group: 'diet',
    title: '50 world-friendly meals',
    detail: 'Log 50 world-friendly meals.',
    rings: 2,
    progress: count(50, (s) => s.lifetime.friendlyMeals),
  },
  {
    id: 'friendly-150',
    group: 'diet',
    title: '150 world-friendly meals',
    detail: 'Log 150 world-friendly meals.',
    rings: 3,
    progress: count(150, (s) => s.lifetime.friendlyMeals),
  },
  {
    id: 'lighter-week',
    group: 'diet',
    title: 'Lighter week',
    detail: 'On 7 days, have your recent meals as a whole sit lighter on your world than a balanced plate.',
    rings: 2,
    progress: count(7, (s) => s.lifetime.lighterDays),
  },
  {
    id: 'lighter-month',
    group: 'diet',
    title: 'Lighter month',
    detail: 'The same on 30 days. They need not be in a row.',
    rings: 3,
    progress: count(30, (s) => s.lifetime.lighterDays),
  },
  // Rhythm
  {
    id: 'steady-1',
    group: 'rhythm',
    title: 'First steady week',
    detail: 'Log meals on 4 days in one week.',
    rings: 1,
    progress: count(1, (s) => s.lifetime.steadyWeeks),
  },
  {
    id: 'steady-4',
    group: 'rhythm',
    title: '4 steady weeks',
    detail: 'Have 4 steady weeks. They need not be in a row.',
    rings: 2,
    progress: count(4, (s) => s.lifetime.steadyWeeks),
  },
  {
    id: 'steady-12',
    group: 'rhythm',
    title: '12 steady weeks',
    detail: 'Have 12 steady weeks.',
    rings: 3,
    progress: count(12, (s) => s.lifetime.steadyWeeks),
  },
  {
    id: 'steady-26',
    group: 'rhythm',
    title: '26 steady weeks',
    detail: 'Have 26 steady weeks.',
    rings: 3,
    progress: count(26, (s) => s.lifetime.steadyWeeks),
  },
  {
    id: 'days-30',
    group: 'rhythm',
    title: '30 logging days',
    detail: 'Log at least one meal on 30 days.',
    rings: 1,
    progress: count(30, (s) => s.lifetime.logDays),
  },
  {
    id: 'days-100',
    group: 'rhythm',
    title: '100 logging days',
    detail: 'Log at least one meal on 100 days.',
    rings: 2,
    progress: count(100, (s) => s.lifetime.logDays),
  },
  {
    id: 'welcome-back',
    group: 'rhythm',
    title: 'Welcome back',
    detail: 'Log a meal after a week or more away. Your journal keeps your place.',
    rings: 1,
    // Marked by the reducer that sees the gap: there is no running count to read.
    progress: flag((s) => Boolean(s.milestones['welcome-back'])),
  },
  // Your world
  {
    id: 'world-7',
    group: 'world',
    title: 'A week old',
    detail: 'Keep your world for 7 days.',
    rings: 1,
    progress: count(7, (s) => s.worldRecord.worldDay),
  },
  {
    id: 'world-30',
    group: 'world',
    title: 'A month old',
    detail: 'Keep your world for 30 days.',
    rings: 2,
    progress: count(30, (s) => s.worldRecord.worldDay),
  },
  {
    id: 'world-100',
    group: 'world',
    title: '100 days',
    detail: 'Keep your world for 100 days.',
    rings: 3,
    progress: count(100, (s) => s.worldRecord.worldDay),
  },
  {
    id: 'lively',
    group: 'world',
    title: 'Lively world',
    detail: `See ${LIVELY_ANIMALS} animals alive at once, once you have logged a meal.`,
    rings: 1,
    progress: count(LIVELY_ANIMALS, (s) => s.worldRecord.peakWildlife),
  },
  {
    id: 'teeming',
    group: 'world',
    title: 'Teeming world',
    detail: `See ${TEEMING_ANIMALS} animals alive at once.`,
    rings: 2,
    progress: count(TEEMING_ANIMALS, (s) => s.worldRecord.peakWildlife),
  },
  {
    id: 'lively-7',
    group: 'world',
    title: '7 lively days',
    detail: `See ${LIVELY_ANIMALS} or more animals alive on 7 days.`,
    rings: 1,
    progress: count(7, (s) => s.worldRecord.livelyDays),
  },
  {
    id: 'lively-30',
    group: 'world',
    title: '30 lively days',
    detail: `See ${LIVELY_ANIMALS} or more animals alive on 30 days.`,
    rings: 3,
    progress: count(30, (s) => s.worldRecord.livelyDays),
  },
  {
    id: 'teeming-7',
    group: 'world',
    title: '7 teeming days',
    detail: `See ${TEEMING_ANIMALS} or more animals alive on 7 days.`,
    rings: 2,
    progress: count(7, (s) => s.worldRecord.teemingDays),
  },
  {
    id: 'recovery',
    group: 'world',
    title: 'Recovery',
    detail: `Bring a thinned-out world back to ${LIVELY_ANIMALS} animals.`,
    rings: 2,
    progress: flag((s) => s.worldRecord.recovered),
  },
  {
    id: 'clear-pond',
    group: 'world',
    title: 'Clear pond',
    detail: 'Bring a pond that was low on oxygen back to Oxygenated.',
    rings: 1,
    progress: flag((s) => s.worldRecord.pondCleared),
  },
  // Field guide
  {
    id: 'settled-10',
    group: 'guide',
    title: '10 settled',
    detail: `Have 10 species present on ${SETTLED_DAYS} days you visit.`,
    rings: 1,
    progress: count(10, (s) => speciesWithDays(s, SETTLED_DAYS)),
  },
  {
    id: 'settled-all',
    group: 'guide',
    title: 'All settled',
    detail: 'Have every species in your field guide settled.',
    rings: 2,
    progress: everySpecies(SETTLED_DAYS),
  },
  {
    id: 'established-all',
    group: 'guide',
    title: 'All established',
    detail: `Have every species in your field guide present on ${ESTABLISHED_DAYS} days you visit.`,
    rings: 3,
    progress: everySpecies(ESTABLISHED_DAYS),
  },
  {
    id: 'spotted-5',
    group: 'guide',
    title: '5 spotted',
    detail: 'Find 5 species in your world and tap them.',
    rings: 1,
    progress: count(5, speciesSpotted),
    needsWorldLayer: true,
  },
  {
    id: 'spotted-15',
    group: 'guide',
    title: '15 spotted',
    detail: 'Find 15 species in your world and tap them.',
    rings: 2,
    progress: count(15, speciesSpotted),
    needsWorldLayer: true,
  },
  {
    id: 'spotted-all',
    group: 'guide',
    title: 'All spotted',
    detail: 'Find every species in your field guide and tap it.',
    rings: 3,
    progress: (s) => ({ value: speciesSpotted(s), target: Math.max(1, speciesRecorded(s)) }),
    needsWorldLayer: true,
  },
  // Places
  {
    id: 'first-place',
    group: 'places',
    title: 'First place',
    detail: 'Place something you have earned in your world.',
    rings: 1,
    progress: count(1, (s) => s.lifetime.placed),
    needsWorldLayer: true,
  },
  {
    id: 'full-grown',
    group: 'places',
    title: 'Full grown',
    detail: 'See a planting of yours reach its full size.',
    rings: 1,
    progress: flag((s) => s.lifetime.fullGrown),
    needsWorldLayer: true,
  },
  {
    id: 'visitors',
    group: 'places',
    title: 'Visitors',
    detail: 'See visitors arrive at one of your places.',
    rings: 1,
    progress: flag((s) => s.lifetime.visitorsSeen),
    needsWorldLayer: true,
  },
];

const MILESTONE_BY_ID = new Map(MILESTONES.map((m) => [m.id, m]));

export function findMilestone(id: string): MilestoneDef | null {
  return MILESTONE_BY_ID.get(id) ?? null;
}

/** Milestones the player can earn in this build. */
export function availableMilestones(): MilestoneDef[] {
  return MILESTONES.filter((m) => WORLD_LAYER_AVAILABLE || !m.needsWorldLayer);
}

/** The highest rank `rings` reaches, as an index into {@link RANKS}. */
export function rankIndexFor(rings: number): number {
  const safe = Number.isFinite(rings) ? rings : 0;
  let index = 0;
  for (let i = 0; i < RANKS.length; i += 1) {
    if (safe >= RANKS[i]!.rings) index = i;
  }
  return index;
}

/** Places the player may fill with `rings`, extra places past the last rank included. */
export function placesFor(rings: number): number {
  const rank = RANKS[rankIndexFor(rings)]!;
  const top = RANKS[RANKS.length - 1]!;
  if (rings < top.rings) return rank.places;
  const extra = Math.floor((rings - top.rings) / RINGS_PER_EXTRA_PLACE);
  return Math.min(MAX_PLACES, top.places + Math.max(0, extra));
}

/** Everything earned at or below a rank. */
export function unlocksUpTo(rankIndex: number): Unlock[] {
  return UNLOCKS.filter((unlock) => unlock.rank <= rankIndex);
}

/** What a rank adds on reaching it. */
export function unlocksAtRank(rankIndex: number): Unlock[] {
  return UNLOCKS.filter((unlock) => unlock.rank === rankIndex);
}
