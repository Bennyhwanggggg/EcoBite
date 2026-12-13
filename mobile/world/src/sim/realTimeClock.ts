/**
 * Real-world wall-clock simulation time (`Date.now()`), multi-horizon `<50 ms`
 * offline elapsed-time ecological catch-up, and local solar/lunar time-of-day
 * atmosphere & species chronotype rhythms.
 *
 * Reference specification: `docs/ecobite-animal-locomotion-and-time.md`.
 */

import {
  ATTRIBUTE_KEYS,
  clampAttributeVector,
  type AttributeVector,
} from '../attributes/types';
import { breedingIntervalSec, digestSec } from './behaviour';
import {
  buildPopulationStocks,
  computeEntityScale,
  createAnimalEntity,
  deriveAnimState,
  populationCounts,
  preyRefugeCount,
  sanitizeEcologicalImpulse,
  spawnSpeciesCohortOnTerrain,
  speciesCarryingCapacity,
  catchUpHeadCount,
  tick,
} from './engine';
import {
  computeFishHypoxiaStress,
  DEFAULT_POND_WATER_STATE,
  stepFloraState,
} from './flora';
import {
  computeIndividualLifeExpectancyDays,
  computeSeededInitialAgeDays,
  computeStarvationHealthLossPerSec,
  SECONDS_PER_SIM_DAY,
  STARVATION_HUNGER_THRESHOLD,
} from './lifeHistory';
import {
  getSpeciesLocomotionProfile,
  type LocomotionDayPhaseId,
} from './locomotion';
import {
  DEFAULT_MARINE_WATER_STATE,
  stepMarineWaterState,
} from './marineWater';
import {
  ALL_SPECIES,
  ANIMAL_SPECIES,
  LAND_FAUNA_SPECIES,
  SPECIES_DEFS,
  type AnimalSpeciesId,
} from './species';
import {
  BIOME_SUCCESSION_INTERVAL_SEC,
  computeLandCoverFromTerrain,
  getTileAt,
  isSafeForSpecies,
  isWaterBiome,
  makePatchPosition,
  stepTerrainGrid,
  wrapSimCoord,
} from './terrain';
import type {
  AnimalEntity,
  EcologicalImpulse,
  GameSession,
  LandCover,
  PopulationStock,
  SimSample,
  TerrainGrid,
  TerrainTile,
} from './types';

/** Real-time ecological driver smoothing time constant (seconds). */
export const REALTIME_ECOLOGICAL_INERTIA_TAU_SEC = 15;

/** Real-time meal/health transient impulse relaxation time constant (seconds). */
export const REALTIME_IMPULSE_DECAY_TAU_SEC = 42;

/** Maximum live RAF frame delta (seconds) before routing through offline catch-up. */
export const MAX_LIVE_FRAME_DT_SEC = 0.25;

/** Minimum elapsed gap (seconds) that triggers multi-step catch-up on resume/reopen. */
export const MIN_OFFLINE_CATCHUP_SEC = 0.5;

/** Hard cap on coarse ecological integration substeps during offline catch-up. */
export const MAX_CATCHUP_SUBSTEPS = 12;

/** Strict main-thread CPU budget (milliseconds) for offline catch-up (`< 50 ms` contract). */
export const DEFAULT_CATCHUP_BUDGET_MS = 28;

/** Active biogeochemical/succession window integrated across multi-day absences (`24 h`). */
export const MAX_ECOLOGICAL_CATCHUP_WINDOW_SEC = 86_400;

/** Bright morning local hour (`10:15 AM`) used for Homescreen `preview` showcase legibility. */
export const PREVIEW_SHOWCASE_LOCAL_HOUR = 10.25;

/** Guaranteed minimum directional moonlight intensity at deep night (never pitch-black!). */
export const MIN_MOONLIGHT_KEY_INTENSITY = 0.62;

/** Guaranteed minimum hemisphere sky/ground fill intensity at deep night. */
export const MIN_MOONLIGHT_HEMI_INTENSITY = 0.74;

const MAX_SAMPLES_HISTORY = 120;
const MAX_ENTITIES_CAP = 240;

export const DAY_CYCLE_PHASES = [
  'night',
  'dawn',
  'morning',
  'midday',
  'golden_hour',
  'twilight',
] as const;

export type DayCyclePhaseId = (typeof DAY_CYCLE_PHASES)[number];

export type DayCycleLightingTargets = {
  /** Primary directional light (sun by day, luminous silver-blue moon at night). */
  keyHex: number;
  keyIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  rimHex: number;
  rimIntensity: number;
  skyTopHex: number;
  skyHorizonHex: number;
  fogHex: number;
  fogNearScale: number;
  fogFarScale: number;
  /** Unit-like directional light position offset `(x, y, z)` in patch scene space. */
  keyPosition: [number, number, number];
};

export type DayCycleState = {
  /** Local fractional hour in `[0, 24)`. */
  localHour: number;
  /** Human-readable 12-hour clock label (e.g. `'12:05 PM'`). */
  formattedClock: string;
  phase: DayCyclePhaseId;
  /** Non-color accessible label for HUD / Insights chrome. */
  phaseLabel: string;
  isNight: boolean;
  isCrepuscular: boolean;
  /** Solar elevation angle above/below horizon in degrees (`[-48, +68]`). */
  solarElevationDeg: number;
  /** Lunar elevation angle in degrees when moonlit (`[0, +52]`). */
  lunarElevationDeg: number;
  /** Normalized solar daylight `[0, 1]` (`0` at night, `1` at midday). */
  daylightFactor: number;
  /** Photosynthetically active underwater light multiplier (`>= 0.18` visual floor). */
  underwaterLightFactor: number;
  lighting: DayCycleLightingTargets;
};

type PaletteKeyframe = {
  hour: number;
  keyHex: number;
  keyIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  rimHex: number;
  rimIntensity: number;
  skyTopHex: number;
  skyHorizonHex: number;
  fogHex: number;
  fogNearScale: number;
  fogFarScale: number;
};

/**
 * 24-hour stylized EcoBite lighting keyframes:
 * - Warm, readable low-poly daylight & golden-hour facets (`ecobite-visual-design.md`).
 * - Serene, crisp silver-teal moonlit night (`keyIntensity >= 0.64`, `hemiIntensity >= 0.76`)
 *   that NEVER drops to pitch-black or purple-neon clichés.
 */
const LIGHTING_KEYFRAMES: readonly PaletteKeyframe[] = [
  {
    // 00:00 — Deep crisp moonlit night
    hour: 0.0,
    keyHex: 0xc6e0f5,
    keyIntensity: 0.64,
    hemiSkyHex: 0x8fb8d4,
    hemiGroundHex: 0x343e46,
    hemiIntensity: 0.76,
    rimHex: 0x9ecae3,
    rimIntensity: 0.44,
    skyTopHex: 0x1d3b4f,
    skyHorizonHex: 0x34596e,
    fogHex: 0x325569,
    fogNearScale: 0.92,
    fogFarScale: 0.94,
  },
  {
    // 04:45 — Pre-dawn moonlight
    hour: 4.75,
    keyHex: 0xc8e1f5,
    keyIntensity: 0.65,
    hemiSkyHex: 0x93bcd7,
    hemiGroundHex: 0x364048,
    hemiIntensity: 0.77,
    rimHex: 0xa4cee6,
    rimIntensity: 0.43,
    skyTopHex: 0x214156,
    skyHorizonHex: 0x3b6278,
    fogHex: 0x395e72,
    fogNearScale: 0.92,
    fogFarScale: 0.95,
  },
  {
    // 05:45 — Rose-apricot civil dawn
    hour: 5.75,
    keyHex: 0xffd6b0,
    keyIntensity: 0.88,
    hemiSkyHex: 0xdceaf5,
    hemiGroundHex: 0x54463a,
    hemiIntensity: 0.9,
    rimHex: 0xf2d4be,
    rimIntensity: 0.4,
    skyTopHex: 0x7faed4,
    skyHorizonHex: 0xe8d5c4,
    fogHex: 0xdfd2c6,
    fogNearScale: 0.94,
    fogFarScale: 0.96,
  },
  {
    // 07:30 — Crisp terrarium morning
    hour: 7.5,
    keyHex: 0xfff2da,
    keyIntensity: 1.18,
    hemiSkyHex: 0xe6f3f8,
    hemiGroundHex: 0x5a4938,
    hemiIntensity: 1.02,
    rimHex: 0xcbe5ef,
    rimIntensity: 0.37,
    skyTopHex: 0xb4daf2,
    skyHorizonHex: 0xd2ebe2,
    fogHex: 0xcbe5dc,
    fogNearScale: 1.0,
    fogFarScale: 1.0,
  },
  {
    // 12:30 — High sunlit midday
    hour: 12.5,
    keyHex: 0xfff6e6,
    keyIntensity: 1.32,
    hemiSkyHex: 0xeaf4f8,
    hemiGroundHex: 0x5c4a38,
    hemiIntensity: 1.08,
    rimHex: 0xcbe5ef,
    rimIntensity: 0.36,
    skyTopHex: 0xb8dcf2,
    skyHorizonHex: 0xd2ebe2,
    fogHex: 0xcbe5dc,
    fogNearScale: 1.02,
    fogFarScale: 1.03,
  },
  {
    // 16:00 — Late sunlit afternoon
    hour: 16.0,
    keyHex: 0xfff0d6,
    keyIntensity: 1.24,
    hemiSkyHex: 0xe6f1f6,
    hemiGroundHex: 0x5b4938,
    hemiIntensity: 1.03,
    rimHex: 0xd2e4ec,
    rimIntensity: 0.37,
    skyTopHex: 0xaed5ee,
    skyHorizonHex: 0xd6eae0,
    fogHex: 0xcde3d9,
    fogNearScale: 1.0,
    fogFarScale: 1.0,
  },
  {
    // 17:30 — Warm honey-amber golden hour
    hour: 17.5,
    keyHex: 0xffc98b,
    keyIntensity: 0.98,
    hemiSkyHex: 0xdfdfec,
    hemiGroundHex: 0x574435,
    hemiIntensity: 0.92,
    rimHex: 0xf4cfa4,
    rimIntensity: 0.42,
    skyTopHex: 0x8ab6d6,
    skyHorizonHex: 0xe6c7a8,
    fogHex: 0xdec5ad,
    fogNearScale: 0.96,
    fogFarScale: 0.98,
  },
  {
    // 19:30 — Calm sea-glass dusk / civil twilight
    hour: 19.5,
    keyHex: 0xb8d4ea,
    keyIntensity: 0.72,
    hemiSkyHex: 0x9bc0d9,
    hemiGroundHex: 0x3c4248,
    hemiIntensity: 0.8,
    rimHex: 0xa6cde4,
    rimIntensity: 0.44,
    skyTopHex: 0x355c7d,
    skyHorizonHex: 0x6c8fa6,
    fogHex: 0x5f8299,
    fogNearScale: 0.93,
    fogFarScale: 0.95,
  },
  {
    // 21:15 — Settled moonlit night
    hour: 21.25,
    keyHex: 0xc6e0f5,
    keyIntensity: 0.64,
    hemiSkyHex: 0x8fb8d4,
    hemiGroundHex: 0x343e46,
    hemiIntensity: 0.76,
    rimHex: 0x9ecae3,
    rimIntensity: 0.44,
    skyTopHex: 0x1d3b4f,
    skyHorizonHex: 0x34596e,
    fogHex: 0x325569,
    fogNearScale: 0.92,
    fogFarScale: 0.94,
  },
  {
    // 24:00 — Wrap back to 00:00
    hour: 24.0,
    keyHex: 0xc6e0f5,
    keyIntensity: 0.64,
    hemiSkyHex: 0x8fb8d4,
    hemiGroundHex: 0x343e46,
    hemiIntensity: 0.76,
    rimHex: 0x9ecae3,
    rimIntensity: 0.44,
    skyTopHex: 0x1d3b4f,
    skyHorizonHex: 0x34596e,
    fogHex: 0x325569,
    fogNearScale: 0.92,
    fogFarScale: 0.94,
  },
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * A fixed share from 0 to 1 for an animal, from its id, so a reopened world is the same on
 * every device. The last step mixes every bit into the high ones. Without it ids that
 * differ in their last digits, the animals of one species, drew shares within a few
 * hundredths of each other, so a species' hunters all came back hungry together.
 */
export function awayDigestShare(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/** Shortest and longest a hunter looks about before it hunts when a world is opened, in seconds. */
export const OPENING_LOOK_MIN_SEC = 6;
export const OPENING_LOOK_SPREAD_SEC = 24;

/**
 * A gap shorter than this is a pause, not time away: animals are found where they were
 * left. It is the same ten minutes from which a gap is reported to the player as time away
 * (`AWAY_NOTICE_MIN_SEC`). Beyond it they have wandered.
 */
export const PAUSE_MAX_SEC = 600;

/**
 * What time away leaves that the step-by-step catch-up does not work out.
 *
 * A pause, a gap under `PAUSE_MAX_SEC`: the world waited. Every animal is where it was,
 * doing what it was doing, as hungry and as far through its meal as it was. Nothing falls
 * into step and no hunter is handed a meal.
 *
 * Time away, a longer gap. Animals have wandered and whatever they were doing is over. A
 * hunter has eaten since, at a time of its own, so it comes back part way through a meal by
 * a fixed share, and each looks about for a moment of its own before it hunts. Hunters
 * therefore do not all return hungry at once.
 *
 * Herds. Time away refills a herd without the wait a birth has in play. The animals it
 * added are sheltered above the refuge and released one per breeding interval, as they
 * would have been bred, so hunters open onto no more prey than play ever offers.
 */
function settleAfterAway(before: GameSession, after: GameSession, elapsedSec: number): GameSession {
  const had = new Map(before.state.entities.map((e) => [e.id, e]));
  const { terrain } = after.state;
  const entities = after.state.entities.map((caughtUp) => {
    const prior = had.get(caughtUp.id);
    const whole = digestSec(caughtUp.speciesId);

    if (elapsedSec < PAUSE_MAX_SEC && prior) {
      // A pause: the world waited. The animal stands where it stood and goes on with what
      // it was doing, as hungry, as rested and as far through its meal as it was, a little
      // older. A chase is still a chase and its prey is still running. Ending every chase,
      // moving every animal and running every hunter's clocks down on each resume was a
      // visible jump, let a hunter that had lost its prey start again from beside it, and
      // had every resting hunter ready at the same moment.
      const onGround = isSafeForSpecies(
        prior.speciesId,
        prior.domain,
        getTileAt(terrain, prior.position.x, prior.position.z),
        terrain,
      );
      if (!onGround) return caughtUp;
      const older = {
        age: caughtUp.age,
        ageDays: caughtUp.ageDays,
        lifeExpectancyDays: caughtUp.lifeExpectancyDays,
        juvenile: caughtUp.juvenile,
        scale: caughtUp.scale,
      };
      // Only one eating a kill is different: the carcass is gone, so the catch-up has
      // finished that meal for it, and it keeps what the meal was worth.
      if ((prior.mealRemaining ?? 0) > 0) {
        const fedTo = clamp01(prior.hunger - (prior.mealRemaining ?? 0));
        return {
          ...caughtUp,
          position: prior.position,
          heading: prior.heading,
          velocity: prior.velocity,
          hunger: fedTo,
          satiety: clamp01(1 - fedTo),
          digestTimer: prior.digestTimer ?? 0,
        };
      }
      return { ...prior, ...older };
    }

    // Time away. Whatever it was doing is over, so it is not shown hunting, fleeing, eating
    // or courting with nothing to hunt, flee, eat or court.
    const midAct =
      caughtUp.state === 'hunt' ||
      caughtUp.state === 'flee' ||
      caughtUp.state === 'eat' ||
      caughtUp.state === 'mate';
    const wandering: AnimalEntity = midAct
      ? {
          ...caughtUp,
          state: 'wander',
          animState: deriveAnimState(
            caughtUp.domain,
            'wander',
            Math.hypot(caughtUp.velocity.vx, caughtUp.velocity.vz),
            isWaterBiome(getTileAt(terrain, caughtUp.position.x, caughtUp.position.z).biome),
          ),
        }
      : caughtUp;
    if (whole <= 0) return wandering;
    // Animals have wandered with none of them watching the others, so a hunter can open
    // its eyes beside prey that never saw it come. Each hunter takes a moment of its own
    // to look about before it hunts, in which prey that is too close moves off.
    const lookAbout =
      OPENING_LOOK_MIN_SEC + OPENING_LOOK_SPREAD_SEC * awayDigestShare(`${caughtUp.id}:look`);
    // It has eaten since, at a time of its own: no meal lasts as long as time away.
    return { ...wandering, digestTimer: whole * awayDigestShare(caughtUp.id), huntRestTimer: lookAbout };
  });

  const countsBefore = new Map<AnimalSpeciesId, number>();
  for (const e of before.state.entities) countsBefore.set(e.speciesId, (countsBefore.get(e.speciesId) ?? 0) + 1);
  const countsAfter = new Map<AnimalSpeciesId, number>();
  for (const e of entities) countsAfter.set(e.speciesId, (countsAfter.get(e.speciesId) ?? 0) + 1);
  const sheltered: Partial<Record<AnimalSpeciesId, number>> = {};
  const sinceKill: Partial<Record<AnimalSpeciesId, number>> = {};
  for (const speciesId of ANIMAL_SPECIES) {
    const interval = breedingIntervalSec(speciesId);
    const now = countsAfter.get(speciesId) ?? 0;
    const added = Math.max(0, now - (countsBefore.get(speciesId) ?? 0));
    // Those sheltered before go on being released through time away, and wait through a pause.
    const passed = elapsedSec < PAUSE_MAX_SEC ? 0 : elapsedSec;
    const carried = Math.max(
      0,
      (before.state.sheltered?.[speciesId] ?? 0) - (interval > 0 ? passed / interval : Infinity),
    );
    const { state } = after;
    const refuge = preyRefugeCount(
      speciesCarryingCapacity(
        speciesId,
        state.landCover,
        after.effectiveAttributes,
        state.pondState,
        state.marineState,
        state.floraStands,
        state.terrain,
      ),
    );
    // Never more than the herd has above its refuge. A herd newly sheltered makes its first
    // release part way through an interval, by a share of the species' own, so the herds
    // are not all released in the same few seconds.
    const whole = Math.min(carried + added, now - refuge);
    const held = added > 0 && carried <= 0 ? whole - awayDigestShare(speciesId) : whole;
    if (held > 1e-9) sheltered[speciesId] = held;
    const since = before.state.sinceKill?.[speciesId];
    if (since !== undefined && since + passed < interval) sinceKill[speciesId] = since + passed;
  }
  return { ...after, state: { ...after.state, entities, sheltered, sinceKill } };
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpRgbHex(hexA: number, hexB: number, t: number): number {
  const u = clamp01(t);
  const rA = (hexA >> 16) & 0xff;
  const gA = (hexA >> 8) & 0xff;
  const bA = hexA & 0xff;
  const rB = (hexB >> 16) & 0xff;
  const gB = (hexB >> 8) & 0xff;
  const bB = hexB & 0xff;
  const r = Math.round(lerp(rA, rB, u));
  const g = Math.round(lerp(gA, gB, u));
  const b = Math.round(lerp(bA, bB, u));
  return (r << 16) | (g << 8) | b;
}

function nextRng(state: { value: number }): number {
  let a = (state.value + 0x6d2b79f5) | 0;
  state.value = a >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function normalizeLocalHour(hour: number): number {
  if (!Number.isFinite(hour)) return 12;
  return ((hour % 24) + 24) % 24;
}

export function extractLocalHourFromTimestamp(nowMs = Date.now()): number {
  const d = new Date(Number.isFinite(nowMs) ? nowMs : Date.now());
  return normalizeLocalHour(
    d.getHours() +
      d.getMinutes() / 60 +
      d.getSeconds() / 3600 +
      d.getMilliseconds() / 3_600_000,
  );
}

export function formatLocalClockHour(localHour: number): string {
  const norm = normalizeLocalHour(localHour);
  const totalMinutes = Math.floor(norm * 60) % (24 * 60);
  const h24 = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const mm = mins < 10 ? `0${mins}` : `${mins}`;
  return `${h12}:${mm} ${period}`;
}

export function classifyDayCyclePhase(localHour: number): {
  phase: DayCyclePhaseId;
  phaseLabel: string;
} {
  const h = normalizeLocalHour(localHour);
  if (h >= 5.0 && h < 6.75) {
    return { phase: 'dawn', phaseLabel: 'Dawn' };
  }
  if (h >= 6.75 && h < 11.0) {
    return { phase: 'morning', phaseLabel: 'Morning' };
  }
  if (h >= 11.0 && h < 16.0) {
    return { phase: 'midday', phaseLabel: 'Midday' };
  }
  if (h >= 16.0 && h < 18.5) {
    return { phase: 'golden_hour', phaseLabel: 'Golden Hour' };
  }
  if (h >= 18.5 && h < 21.0) {
    return { phase: 'twilight', phaseLabel: 'Twilight' };
  }
  return { phase: 'night', phaseLabel: 'Moonlit Night' };
}

/**
 * Compute real-world local solar/lunar geometry and stylized lighting targets.
 * - Uses device-local hours/minutes (`new Date(nowMs)`) by default.
 * - Supports `overrideHour` for deterministic tests and `previewShowcase: true`
 *   so the Title screen always greets players with bright morning clarity.
 * - Guarantees a crisp, legible moonlit-night illumination floor (`keyIntensity >= 0.62`,
 *   `hemiIntensity >= 0.74`) — never pitch-black!
 */
export function computeRealWorldDayCycle(options?: {
  nowMs?: number;
  overrideHour?: number | null;
  previewShowcase?: boolean;
  stressMix?: number;
}): DayCycleState {
  const localHour =
    options?.previewShowcase
      ? PREVIEW_SHOWCASE_LOCAL_HOUR
      : typeof options?.overrideHour === 'number' && Number.isFinite(options.overrideHour)
        ? normalizeLocalHour(options.overrideHour)
        : extractLocalHourFromTimestamp(options?.nowMs ?? Date.now());

  const { phase, phaseLabel } = classifyDayCyclePhase(localHour);
  const stress = clamp01(options?.stressMix ?? 0);

  // Mid-latitude solar elevation curve peaking at +68° around 12:30 solar noon.
  const hourAngleRad = ((localHour - 12.5) / 24) * Math.PI * 2;
  const solarElevationDeg = clamp(10 + 58 * Math.cos(hourAngleRad), -48, 68);
  const lunarElevationDeg = clamp(24 - 28 * Math.cos(hourAngleRad), 6, 52);

  const daylightFactor = smoothstep01((solarElevationDeg + 6) / 48);
  const underwaterLightFactor = clamp(0.18 + 0.82 * daylightFactor, 0.18, 1.0);

  let k0 = LIGHTING_KEYFRAMES[0]!;
  let k1 = LIGHTING_KEYFRAMES[LIGHTING_KEYFRAMES.length - 1]!;
  for (let i = 0; i < LIGHTING_KEYFRAMES.length - 1; i += 1) {
    const curr = LIGHTING_KEYFRAMES[i]!;
    const next = LIGHTING_KEYFRAMES[i + 1]!;
    if (localHour >= curr.hour && localHour <= next.hour) {
      k0 = curr;
      k1 = next;
      break;
    }
  }
  const span = Math.max(1e-4, k1.hour - k0.hour);
  const u = smoothstep01((localHour - k0.hour) / span);

  const rawKeyIntensity = lerp(k0.keyIntensity, k1.keyIntensity, u);
  const rawHemiIntensity = lerp(k0.hemiIntensity, k1.hemiIntensity, u);

  // Environmental stress subtly hazes daylight while preserving moonlit night floor!
  const keyIntensity = Math.max(
    MIN_MOONLIGHT_KEY_INTENSITY,
    rawKeyIntensity * lerp(1, 0.84, stress * daylightFactor),
  );
  const hemiIntensity = Math.max(
    MIN_MOONLIGHT_HEMI_INTENSITY,
    rawHemiIntensity * lerp(1, 0.86, stress * daylightFactor),
  );

  const keyHex = lerpRgbHex(
    lerpRgbHex(k0.keyHex, k1.keyHex, u),
    0xf5dfc4,
    stress * 0.45 * daylightFactor,
  );
  const hemiSkyHex = lerpRgbHex(k0.hemiSkyHex, k1.hemiSkyHex, u);
  const hemiGroundHex = lerpRgbHex(
    lerpRgbHex(k0.hemiGroundHex, k1.hemiGroundHex, u),
    0x56463b,
    stress * 0.4,
  );
  const rimHex = lerpRgbHex(k0.rimHex, k1.rimHex, u);
  const rimIntensity = lerp(k0.rimIntensity, k1.rimIntensity, u);
  const skyTopHex = lerpRgbHex(
    lerpRgbHex(k0.skyTopHex, k1.skyTopHex, u),
    0xb5afa4,
    stress * 0.35 * daylightFactor,
  );
  const skyHorizonHex = lerpRgbHex(
    lerpRgbHex(k0.skyHorizonHex, k1.skyHorizonHex, u),
    0xcfc5b6,
    stress * 0.55 * daylightFactor,
  );
  const fogHex = lerpRgbHex(
    lerpRgbHex(k0.fogHex, k1.fogHex, u),
    0xc8beae,
    stress * 0.55 * daylightFactor,
  );

  // Smooth east-to-west sun arc by day, calm upper-NW silver moon arc at night.
  const isNight = phase === 'night';
  const isCrepuscular =
    phase === 'dawn' || phase === 'golden_hour' || phase === 'twilight';

  let keyX: number;
  let keyY: number;
  let keyZ: number;
  if (solarElevationDeg > -4) {
    const dayProgress = clamp01((localHour - 5.25) / 14.0);
    const azimuth = lerp(-1.05, 1.05, dayProgress);
    const elevRad = (Math.max(14, solarElevationDeg) * Math.PI) / 180;
    keyX = Math.sin(azimuth) * 84;
    keyY = Math.sin(elevRad) * 78;
    keyZ = 62 + Math.cos(elevRad) * 42;
  } else {
    const nightProgress = normalizeLocalHour(localHour - 20) / 9.5;
    const moonAz = lerp(-0.55, 0.55, clamp01(nightProgress));
    const moonElevRad = (lunarElevationDeg * Math.PI) / 180;
    keyX = Math.sin(moonAz) * 68;
    keyY = Math.sin(moonElevRad) * 74;
    keyZ = 78;
  }

  return {
    localHour,
    formattedClock: formatLocalClockHour(localHour),
    phase,
    phaseLabel,
    isNight,
    isCrepuscular,
    solarElevationDeg,
    lunarElevationDeg,
    daylightFactor,
    underwaterLightFactor,
    lighting: {
      keyHex,
      keyIntensity,
      hemiSkyHex,
      hemiGroundHex,
      hemiIntensity,
      rimHex,
      rimIntensity,
      skyTopHex,
      skyHorizonHex,
      fogHex,
      fogNearScale: lerp(k0.fogNearScale, k1.fogNearScale, u) * lerp(1, 0.84, stress),
      fogFarScale: lerp(k0.fogFarScale, k1.fogFarScale, u) * lerp(1, 0.84, stress),
      keyPosition: [keyX, keyY, keyZ],
    },
  };
}

const PHASE_ANCHOR_HOURS: readonly { hour: number; phase: LocomotionDayPhaseId }[] = [
  { hour: 0.0, phase: 'night' },
  { hour: 4.5, phase: 'night' },
  { hour: 5.85, phase: 'dawn' },
  { hour: 8.75, phase: 'morning' },
  { hour: 13.5, phase: 'midday' },
  { hour: 17.25, phase: 'golden_hour' },
  { hour: 19.65, phase: 'twilight' },
  { hour: 21.5, phase: 'night' },
  { hour: 24.0, phase: 'night' },
];

/**
 * Smoothly interpolated diel activity multiplier for any of the 23/24 EcoBite species
 * so diurnal, crepuscular, nocturnal, and cathemeral rhythms shift organically across hours.
 */
export function computeSpeciesDielActivityMultiplier(
  speciesId: string,
  dayCycle: Pick<DayCycleState, 'localHour' | 'phase'>,
): number {
  const profile = getSpeciesLocomotionProfile(speciesId);
  const h = normalizeLocalHour(dayCycle.localHour);

  for (let i = 0; i < PHASE_ANCHOR_HOURS.length - 1; i += 1) {
    const a0 = PHASE_ANCHOR_HOURS[i]!;
    const a1 = PHASE_ANCHOR_HOURS[i + 1]!;
    if (h >= a0.hour && h <= a1.hour) {
      const m0 = profile.dielMultipliers[a0.phase];
      const m1 = profile.dielMultipliers[a1.phase];
      const t = smoothstep01((h - a0.hour) / Math.max(1e-4, a1.hour - a0.hour));
      return lerp(m0, m1, t);
    }
  }
  return profile.dielMultipliers[dayCycle.phase];
}

export function sanitizeElapsedWallSeconds(
  lastSimulatedAtMs: number | null | undefined,
  nowMs: number,
): number {
  if (
    typeof lastSimulatedAtMs !== 'number' ||
    !Number.isFinite(lastSimulatedAtMs) ||
    lastSimulatedAtMs <= 0 ||
    !Number.isFinite(nowMs)
  ) {
    return 0;
  }
  // Guard negative clock skew gently to 0.
  return Math.max(0, (nowMs - lastSimulatedAtMs) / 1000);
}

export type OfflineCatchUpPlan = {
  mode: 'none' | 'fine' | 'coarse';
  elapsedWallSec: number;
  integratedEcologySec: number;
  substeps: number[];
};

/**
 * Build a bounded multi-horizon integration plan for `elapsedWallSec`:
 * - `0 s` -> `'none'`
 * - `<= 12 s` -> `'fine'` (`0.25 s` increments, up to 48 steps)
 * - `> 12 s` -> `'coarse'` (`<= 64` ecological substeps across up to `24 h` active window)
 */
export function computeOfflineCatchUpPlan(
  elapsedWallSec: number,
  maxSubsteps = MAX_CATCHUP_SUBSTEPS,
): OfflineCatchUpPlan {
  const safeElapsed = Number.isFinite(elapsedWallSec) ? Math.max(0, elapsedWallSec) : 0;
  if (safeElapsed < 0.02) {
    return {
      mode: 'none',
      elapsedWallSec: safeElapsed,
      integratedEcologySec: 0,
      substeps: [],
    };
  }

  const cappedSubsteps = Math.max(4, Math.min(MAX_CATCHUP_SUBSTEPS, Math.floor(maxSubsteps)));

  if (safeElapsed <= 1.5) {
    const stepSize = 0.25;
    const count = Math.min(cappedSubsteps, Math.max(1, Math.ceil(safeElapsed / stepSize)));
    const dt = safeElapsed / count;
    return {
      mode: 'fine',
      elapsedWallSec: safeElapsed,
      integratedEcologySec: safeElapsed,
      substeps: new Array<number>(count).fill(dt),
    };
  }

  const integratedEcologySec = Math.min(safeElapsed, MAX_ECOLOGICAL_CATCHUP_WINDOW_SEC);
  let targetSubstepCount: number;
  if (integratedEcologySec <= 30) {
    targetSubstepCount = Math.max(4, Math.ceil(integratedEcologySec / 6));
  } else if (integratedEcologySec <= 600) {
    targetSubstepCount = 6 + Math.ceil((integratedEcologySec - 30) / 150);
  } else {
    targetSubstepCount = cappedSubsteps;
  }

  const count = clamp(targetSubstepCount, 4, cappedSubsteps);
  const dt = integratedEcologySec / count;
  return {
    mode: 'coarse',
    elapsedWallSec: safeElapsed,
    integratedEcologySec,
    substeps: new Array<number>(count).fill(dt),
  };
}

export function stepRealtimeEcologicalReservoir(
  targetAttributes: AttributeVector,
  prevEffective: AttributeVector,
  prevImpulse: EcologicalImpulse,
  dt: number,
  inertiaTauSec = REALTIME_ECOLOGICAL_INERTIA_TAU_SEC,
  impulseTauSec = REALTIME_IMPULSE_DECAY_TAU_SEC,
): {
  effectiveAttributes: AttributeVector;
  pendingImpulse: EcologicalImpulse;
} {
  const safeDt = Math.max(0, dt);
  const tauE = Math.max(0.5, inertiaTauSec);
  const tauI = Math.max(1, impulseTauSec);
  const expE = Math.exp(-safeDt / tauE);
  const expI = Math.exp(-safeDt / tauI);
  // Exact Duhamel convolution integral of dE/dt = (A + I0*exp(-t/tauI) - E) / tauE
  const impulseCoupling =
    Math.abs(tauI - tauE) > 1e-3
      ? (tauI / (tauI - tauE)) * (expI - expE)
      : (safeDt / tauE) * expE;

  const nextEffective = { ...prevEffective };
  const nextImpulse = { ...prevImpulse };

  for (const key of ATTRIBUTE_KEYS) {
    const target = clamp01(targetAttributes[key]);
    const e0 = prevEffective[key];
    const i0 = prevImpulse[key];
    nextEffective[key] = clamp01(
      target + (e0 - target) * expE + i0 * impulseCoupling,
    );
    const decayed = i0 * expI;
    nextImpulse[key] = Math.abs(decayed) < 1e-5 ? 0 : clamp(decayed, -1, 1);
  }

  return {
    effectiveAttributes: nextEffective,
    pendingImpulse: nextImpulse,
  };
}

const LAND_FAUNA_SET = new Set<string>(LAND_FAUNA_SPECIES);

function findSafeReplacementTile(
  terrain: TerrainGrid,
  entity: AnimalEntity,
  rng: { value: number },
): TerrainTile | null {
  const current = getTileAt(terrain, entity.position.x, entity.position.z);
  if (isSafeForSpecies(entity.speciesId, entity.domain, current, terrain)) {
    return current;
  }
  const safeTiles = terrain.tiles.filter((t) =>
    isSafeForSpecies(entity.speciesId, entity.domain, t, terrain),
  );
  if (safeTiles.length === 0) return null;
  return safeTiles[Math.floor(nextRng(rng) * safeTiles.length)]!;
}

/**
 * Coarse ecological substep for `dt > 1s`:
 * - Integrates reservoir, multi-pulse frontier biome succession, botanical flora stands,
 *   and pond biogeochemistry with unconditionally stable exponential relaxation.
 * - Integrates wildlife cohorts via equilibrium-coupled carrying capacity & generational
 *   replacement (avoiding false single-step Euler starvation while preserving real births,
 *   senescence, habitat loss mortality, and safe-tile bounds).
 */
function stepCoarseEcologicalSubstep(
  session: GameSession,
  substepDt: number,
  simTimeAfter: number,
  inertiaTauSec: number,
  impulseTauSec: number,
  floraStepDt: number,
  onCoarseSubstep?: (session: GameSession, dt: number) => GameSession,
  wallDaysStep?: number,
  /** Planned substeps this one stands in for, when the CPU budget folds the rest into one. */
  foldedSubsteps = 1,
): GameSession {
  const prevEffective = clampAttributeVector(
    session.effectiveAttributes ??
      session.state.effectiveAttributes ??
      session.attributes,
  );
  const prevImpulse = sanitizeEcologicalImpulse(session.state.pendingImpulse);
  const reservoir = stepRealtimeEcologicalReservoir(
    session.attributes,
    prevEffective,
    prevImpulse,
    substepDt,
    inertiaTauSec,
    impulseTauSec,
  );
  const attrs = reservoir.effectiveAttributes;
  const rng = { value: session.state.rngState >>> 0 };

  // Advance terrain with a bounded pioneer succession pulse per coarse substep.
  const terrain = stepTerrainGrid(
    { ...session.state.terrain, successionAccum: BIOME_SUCCESSION_INTERVAL_SEC },
    session.worldSeed,
    attrs,
    substepDt,
  );

  const prevPond = session.state.pondState ?? DEFAULT_POND_WATER_STATE;
  const prevMarine = session.state.marineState ?? DEFAULT_MARINE_WATER_STATE;
  const fishBefore = session.state.entities.filter((e) => e.speciesId === 'fish').length;
  const ottersBefore = session.state.entities.filter((e) => e.speciesId === 'sea_otter').length;
  const steppedFlora =
    floraStepDt > 0
      ? stepFloraState({
          terrain,
          floraStands: session.state.floraStands ?? [],
          pondState: prevPond,
          marineState: prevMarine,
          attrs,
          simTime: simTimeAfter,
          dt: floraStepDt,
          fishCount: fishBefore,
          seaOtterCount: ottersBefore,
          nextFloraSeq:
            session.state.nextFloraSeq ?? (session.state.floraStands?.length ?? 0) + 1,
          rng,
          foodPlantTopUp: session.state.foodPlantTopUp,
          topUpFoodPlants: false,
        })
      : {
          floraStands: session.state.floraStands ?? [],
          pondState: prevPond,
          marineState: stepMarineWaterState(
            prevMarine,
            attrs,
            substepDt,
            session.state.floraStands ?? [],
            terrain,
          ),
          tileMicroclimates: session.state.tileMicroclimates ?? [],
          nextFloraSeq:
            session.state.nextFloraSeq ?? (session.state.floraStands?.length ?? 0) + 1,
          foodPlantTopUp: session.state.foodPlantTopUp,
        };

  const landCover = computeLandCoverFromTerrain(terrain);
  const pondState = steppedFlora.pondState;
  const marineState = steppedFlora.marineState;
  const fishHypoxia = computeFishHypoxiaStress(pondState);

  let nextSeq = session.state.nextEntitySeq;
  const entitiesBySpecies = new Map<AnimalSpeciesId, AnimalEntity[]>();
  for (const id of ANIMAL_SPECIES) {
    entitiesBySpecies.set(id, []);
  }
  for (const entity of session.state.entities) {
    const bucket = entitiesBySpecies.get(entity.speciesId);
    if (bucket) bucket.push(entity);
  }

  const nextEntities: AnimalEntity[] = [];

  for (const speciesId of ANIMAL_SPECIES) {
    const def = SPECIES_DEFS[speciesId];
    const currentCohort = entitiesBySpecies.get(speciesId) ?? [];
    const cap = speciesCarryingCapacity(
      speciesId,
      landCover,
      attrs,
      pondState,
      marineState,
      steppedFlora.floraStands,
      terrain,
    );
    // Time away never founds a population of the newer land animals. A world that has
    // not held one yet meets it in play, as a migrant, and from then on it is settled here
    // like any other species.
    const desiredCount =
      currentCohort.length === 0 && LAND_FAUNA_SET.has(speciesId)
        ? 0
        : catchUpHeadCount(currentCohort.length, cap);

    // Logistic relaxation rate bounded to +2 / -3 individuals per planned substep. A folded
    // step keeps the bound of the substeps it replaces, so a slow device and a fast one
    // reopen the same world with the same number of animals.
    const countDiff = desiredCount - currentCohort.length;
    const relaxAlpha = 1 - Math.exp(-substepDt * Math.max(0.012, def.birthRate * 0.18));
    const maxDelta = (countDiff >= 0 ? 2 : 3) * Math.max(1, Math.floor(foldedSubsteps));
    const rawStepDelta = Math.round(countDiff * relaxAlpha);
    const targetCohortLen = clamp(
      currentCohort.length + clamp(rawStepDelta, -maxDelta, maxDelta),
      0,
      MAX_ENTITIES_CAP - nextEntities.length,
    );

    const kept: AnimalEntity[] = [];
    const equilibriumHunger = clamp(
      0.18 +
        (cap > 0.25 ? Math.max(0, currentCohort.length / cap - 0.85) * 0.35 : 0.65) +
        attrs.pollution * 0.14 -
        attrs.recovery * 0.08 +
        (speciesId === 'fish' ? fishHypoxia.hungerPenaltyPerSec * 12 : 0),
      0.1,
      0.92,
    );
    const homeoBlend = 1 - Math.exp(-substepDt * 0.08);
    const deltaDays =
      typeof wallDaysStep === 'number' && Number.isFinite(wallDaysStep)
        ? Math.max(0, wallDaysStep)
        : substepDt / SECONDS_PER_SIM_DAY;

    for (let i = 0; i < Math.min(currentCohort.length, targetCohortLen); i += 1) {
      const prev = currentCohort[i]!;
      const safeTile = findSafeReplacementTile(terrain, prev, rng);
      if (!safeTile) continue;

      const aged = prev.age + substepDt;
      const lifeExpectancyDays =
        typeof prev.lifeExpectancyDays === 'number' &&
        Number.isFinite(prev.lifeExpectancyDays) &&
        prev.lifeExpectancyDays > 0
          ? prev.lifeExpectancyDays
          : computeIndividualLifeExpectancyDays(speciesId, prev.id);
      const prevAgeDays =
        typeof prev.ageDays === 'number' && Number.isFinite(prev.ageDays)
          ? prev.ageDays
          : computeSeededInitialAgeDays(speciesId, lifeExpectancyDays, prev.juvenile, prev.id);
      const nextAgeDays = prevAgeDays + deltaDays;

      if (nextAgeDays >= lifeExpectancyDays && desiredCount >= 1) {
        // Generational turnover: senescent elder gives way to a young successor in viable habitat.
        const jitterX = (nextRng(rng) - 0.5) * terrain.tileSize * 0.6;
        const jitterZ = (nextRng(rng) - 0.5) * terrain.tileSize * 0.6;
        const sx = wrapSimCoord(safeTile.x + jitterX, terrain.patchSize);
        const sz = wrapSimCoord(safeTile.z + jitterZ, terrain.patchSize);
        const successorLifeDays = computeIndividualLifeExpectancyDays(
          speciesId,
          nextRng(rng),
        );
        const successorAge = def.maturityAge * (0.35 + nextRng(rng) * 0.85);
        const successorJuv = successorAge < def.maturityAge;
        kept.push(
          createAnimalEntity({
            id: `${speciesId}-${nextSeq}`,
            speciesId,
            x: sx,
            z: sz,
            terrain,
            heading: nextRng(rng) * Math.PI * 2,
            age: successorAge,
            ageDays: computeSeededInitialAgeDays(
              speciesId,
              successorLifeDays,
              successorJuv,
              nextRng(rng),
            ),
            lifeExpectancyDays: successorLifeDays,
            hunger: equilibriumHunger,
            thirst: 0.12,
            energy: 0.86,
            sex: i % 2 === 0 ? 'female' : 'male',
          }),
        );
        nextSeq += 1;
        continue;
      }

      if (nextAgeDays >= lifeExpectancyDays) {
        continue;
      }

      // Gently drift position within safe habitat so creatures have moved naturally while away.
      const driftHeading = prev.heading + (nextRng(rng) - 0.5) * 1.4;
      const driftStep = Math.min(terrain.tileSize * 1.4, substepDt * 0.18);
      // From where it stood, if that ground still suits it. Starting every animal of a tile
      // from the tile's centre put hunter and prey on the same spot after any pause.
      const stayed =
        getTileAt(terrain, prev.position.x, prev.position.z) === safeTile;
      const fromX = stayed ? prev.position.x : safeTile.x;
      const fromZ = stayed ? prev.position.z : safeTile.z;
      const candX = wrapSimCoord(fromX + Math.sin(driftHeading) * driftStep, terrain.patchSize);
      const candZ = wrapSimCoord(fromZ + Math.cos(driftHeading) * driftStep, terrain.patchSize);
      const candTile = getTileAt(terrain, candX, candZ);
      const finalTile = isSafeForSpecies(prev.speciesId, prev.domain, candTile, terrain)
        ? candTile
        : safeTile;
      const finalX = finalTile === candTile ? candX : fromX;
      const finalZ = finalTile === candTile ? candZ : fromZ;
      const finalY =
        prev.domain === 'aerial'
          ? Math.max(0, finalTile.elevation) + 1.8
          : prev.domain === 'aquatic'
            ? Math.min(-0.08, finalTile.elevation * 0.45)
            : prev.domain === 'amphibious' && isWaterBiome(finalTile.biome)
              ? -0.04
              : Math.max(0, finalTile.elevation);

      // A kill it was eating when the app closed has been eaten: it keeps the rest of the meal.
      const hungerNow = clamp01(prev.hunger - Math.max(0, prev.mealRemaining ?? 0));
      const nextHunger = clamp01(hungerNow + (equilibriumHunger - hungerNow) * homeoBlend);
      // Strict health invariant: never subtract ambient pollution from health;
      // only starvation (`nextHunger >= STARVATION_HUNGER_THRESHOLD`) reduces health!
      const nextHealth =
        nextHunger >= STARVATION_HUNGER_THRESHOLD
          ? clamp(
              prev.health -
                computeStarvationHealthLossPerSec(speciesId, nextHunger) *
                  Math.min(substepDt, 12),
              0.15,
              prev.health,
            )
          : clamp01(prev.health + (1 - prev.health) * homeoBlend);
      const juvenile = aged < def.maturityAge;
      const locoProfile = getSpeciesLocomotionProfile(speciesId);
      const cruiseSimSpeed = Math.max(0.02, locoProfile.speedsMps.cruise / 8.4);
      const vx = Math.sin(driftHeading) * cruiseSimSpeed * 0.5;
      const vz = Math.cos(driftHeading) * cruiseSimSpeed * 0.5;

      kept.push({
        ...prev,
        position: makePatchPosition(finalX, finalY, finalZ, terrain.sphereRadius),
        velocity: { vx, vz },
        heading: driftHeading,
        age: aged,
        ageDays: nextAgeDays,
        lifeExpectancyDays,
        juvenile,
        scale: computeEntityScale(aged, def.maturityAge),
        hunger: nextHunger,
        satiety: clamp01(1 - nextHunger),
        thirst: prev.domain === 'terrestrial' ? 0.16 : 0,
        energy: clamp01(prev.energy + (0.85 - prev.energy) * homeoBlend),
        health: nextHealth,
        mateCooldownTimer: Math.max(0, prev.mateCooldownTimer - substepDt),
        actionTimer: 0,
        attackCooldownTimer: 0,
        lastAttackedTimer: 0,
        // Whatever it was chasing, running from or eating when the app closed is long over.
        activity: undefined,
        targetEntityId: null,
        threatId: null,
        fleeTimer: 0,
        chaseTimer: 0,
        chaseLastDist: undefined,
        huntRestTimer: 0,
        // Settled once the whole time away is known: see `settleAfterAway`.
        digestTimer: prev.digestTimer ?? 0,
        mealRemaining: 0,
        forageStandId: null,
        forageTileIdx: -1,
        forageTimer: 0,
        animState: deriveAnimState(
          prev.domain,
          prev.state,
          Math.hypot(vx, vz),
          isWaterBiome(finalTile.biome),
        ),
      });
    }

    const needed = targetCohortLen - kept.length;
    if (needed > 0 && landCover.lavaArea < 0.42 && attrs.pollution < 0.82) {
      const spawned = spawnSpeciesCohortOnTerrain(
        terrain,
        speciesId,
        needed,
        nextSeq,
        rng,
      );
      kept.push(...spawned.entities);
      nextSeq = spawned.nextEntitySeq;
    }

    nextEntities.push(...kept);
  }

  const populations = buildPopulationStocks(
    nextEntities,
    terrain,
    steppedFlora.floraStands,
  );
  const samples = maybeAppendCatchUpSample(
    session.samples,
    simTimeAfter,
    nextEntities,
    populations,
    landCover,
  );

  let updated: GameSession = {
    ...session,
    simTime: simTimeAfter,
    effectiveAttributes: attrs,
    timeAccumulator: 0,
    state: {
      ...session.state,
      entities: nextEntities,
      terrain,
      floraStands: steppedFlora.floraStands,
      carcasses: [],
      pondState,
      marineState,
      tileMicroclimates: steppedFlora.tileMicroclimates,
      populations,
      landCover,
      effectiveAttributes: attrs,
      pendingImpulse: reservoir.pendingImpulse,
      nextEntitySeq: nextSeq,
      nextFloraSeq: steppedFlora.nextFloraSeq,
      foodPlantTopUp: steppedFlora.foodPlantTopUp,
      rngState: rng.value,
    },
    samples,
  };

  if (onCoarseSubstep) {
    updated = onCoarseSubstep(updated, substepDt);
  }

  return updated;
}

function maybeAppendCatchUpSample(
  prev: SimSample[],
  simTime: number,
  entities: readonly AnimalEntity[],
  populations: readonly PopulationStock[],
  landCover: LandCover,
): SimSample[] {
  const last = prev[prev.length - 1];
  if (last && simTime - last.simTime < 1) return prev;

  const counts = populationCounts({
    entities: [...entities],
    populations: [...populations],
  } as GameSession['state']);

  for (const id of ALL_SPECIES) {
    if (!Number.isFinite(counts[id])) counts[id] = 0;
  }

  const next = [
    ...prev,
    {
      simTime,
      populations: counts,
      landCover: { ...landCover },
    },
  ];
  return next.length > MAX_SAMPLES_HISTORY
    ? next.slice(next.length - MAX_SAMPLES_HISTORY)
    : next;
}

export type WallClockCatchUpResult = {
  session: GameSession;
  lastSimulatedAtMs: number;
  elapsedWallSec: number;
  integratedSubsteps: number;
  cpuDurationMs: number;
  mode: OfflineCatchUpPlan['mode'];
};

/**
 * Advance `session` cleanly from `lastSimulatedAtMs` to `nowMs`:
 * - Guarantees `<50 ms` CPU wall-time budget via adaptive coarse substeps + budget guard.
 * - Preserves 100% finite numbers, domain/lava safety, gradual ecological inertia,
 *   frontier succession, botanical growth, pond chemistry, and wildlife generations.
 */
export function advanceSessionToWallClock(
  session: GameSession,
  options: {
    lastSimulatedAtMs: number | null | undefined;
    nowMs?: number;
    maxBudgetMs?: number;
    maxSubsteps?: number;
    inertiaTauSec?: number;
    impulseTauSec?: number;
    onCoarseSubstep?: (session: GameSession, dt: number) => GameSession;
  },
): WallClockCatchUpResult {
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs! : Date.now();
  const budgetMs = clamp(options.maxBudgetMs ?? DEFAULT_CATCHUP_BUDGET_MS, 5, 48);
  const elapsedWallSec = sanitizeElapsedWallSeconds(options.lastSimulatedAtMs, nowMs);
  const plan = computeOfflineCatchUpPlan(elapsedWallSec, options.maxSubsteps);

  if (plan.mode === 'none') {
    return {
      session,
      lastSimulatedAtMs: nowMs,
      elapsedWallSec,
      integratedSubsteps: 0,
      cpuDurationMs: 0,
      mode: 'none',
    };
  }

  const startCpuMs = performance.now();
  let current = session;
  let completedSubsteps = 0;
  const targetFinalSimTime = session.simTime + elapsedWallSec;

  const foldThresholdMs = budgetMs * 0.22;

  if (plan.mode === 'fine') {
    for (let i = 0; i < plan.substeps.length; i += 1) {
      if (i > 0 && performance.now() - startCpuMs >= foldThresholdMs) {
        // Fold any remaining fraction cleanly if device CPU is heavily throttled.
        const remainingSec = Math.max(0, targetFinalSimTime - current.simTime);
        if (remainingSec > 0.05) {
          current = stepCoarseEcologicalSubstep(
            current,
            remainingSec,
            targetFinalSimTime,
            options.inertiaTauSec ?? REALTIME_ECOLOGICAL_INERTIA_TAU_SEC,
            options.impulseTauSec ?? REALTIME_IMPULSE_DECAY_TAU_SEC,
            remainingSec,
            options.onCoarseSubstep,
          );
          completedSubsteps += 1;
        }
        break;
      }
      current = tick(current, plan.substeps[i]!);
      completedSubsteps += 1;
    }
  } else {
    const unintegratedLeadSec = Math.max(0, elapsedWallSec - plan.integratedEcologySec);
    const totalWallDays = elapsedWallSec / SECONDS_PER_SIM_DAY;
    const perSubstepWallDays = totalWallDays / Math.max(1, plan.substeps.length);
    let integratedWallDaysSoFar = 0;
    let runningSimTime = session.simTime + unintegratedLeadSec;
    let pendingFloraDt = 0;
    const floraStride = Math.max(1, Math.ceil(plan.substeps.length / 3));

    for (let i = 0; i < plan.substeps.length; i += 1) {
      const elapsedCpu = performance.now() - startCpuMs;
      if (i >= 1 && elapsedCpu >= foldThresholdMs) {
        const remainingEcoSec = plan.substeps
          .slice(i)
          .reduce((acc, v) => acc + v, 0);
        const remainingWallDays = Math.max(0, totalWallDays - integratedWallDaysSoFar);
        const foldFloraDt = elapsedCpu < budgetMs * 0.48 ? pendingFloraDt + remainingEcoSec : 0;
        current = stepCoarseEcologicalSubstep(
          current,
          remainingEcoSec,
          targetFinalSimTime,
          options.inertiaTauSec ?? REALTIME_ECOLOGICAL_INERTIA_TAU_SEC,
          options.impulseTauSec ?? REALTIME_IMPULSE_DECAY_TAU_SEC,
          foldFloraDt,
          options.onCoarseSubstep,
          remainingWallDays,
          plan.substeps.length - i,
        );
        completedSubsteps += 1;
        break;
      }

      const dt = plan.substeps[i]!;
      pendingFloraDt += dt;
      const isLast = i === plan.substeps.length - 1;
      const shouldStepFlora = i === 0 || isLast || (i + 1) % floraStride === 0;
      const floraDt = shouldStepFlora ? pendingFloraDt : 0;
      if (shouldStepFlora) pendingFloraDt = 0;

      runningSimTime = isLast ? targetFinalSimTime : runningSimTime + dt;
      const stepWallDays = isLast
        ? Math.max(0, totalWallDays - integratedWallDaysSoFar)
        : perSubstepWallDays;
      integratedWallDaysSoFar += stepWallDays;
      current = stepCoarseEcologicalSubstep(
        current,
        dt,
        runningSimTime,
        options.inertiaTauSec ?? REALTIME_ECOLOGICAL_INERTIA_TAU_SEC,
        options.impulseTauSec ?? REALTIME_IMPULSE_DECAY_TAU_SEC,
        floraDt,
        options.onCoarseSubstep,
        stepWallDays,
      );
      completedSubsteps += 1;
    }
  }

  // A gap worked through step by step has already run each hunter's digestion down.
  if (plan.mode === 'coarse') current = settleAfterAway(session, current, elapsedWallSec);

  return {
    session: current,
    lastSimulatedAtMs: nowMs,
    elapsedWallSec,
    integratedSubsteps: completedSubsteps,
    cpuDurationMs: performance.now() - startCpuMs,
    mode: plan.mode,
  };
}

/**
 * Stateful wall-clock simulation pacer for the live WebView loop:
 * - Drives exact 1:1 real-world seconds regardless of 30/60/90/120 Hz display refresh rate.
 * - Distinguishes intentional in-session UI pauses from real-world background/reopen elapsed time.
 */
export class RealTimeSimClock {
  private lastWallMs: number;
  private pausedAtMs: number | null = null;
  private overrideLocalHour: number | null = null;

  constructor(initialNowMs = Date.now()) {
    this.lastWallMs = initialNowMs;
  }

  getLastSimulatedAtMs(): number {
    return this.lastWallMs;
  }

  syncAnchor(nowMs = Date.now()): void {
    this.lastWallMs = nowMs;
    if (this.pausedAtMs !== null) {
      this.pausedAtMs = nowMs;
    }
  }

  setOverrideLocalHour(hour: number | null): void {
    this.overrideLocalHour =
      typeof hour === 'number' && Number.isFinite(hour)
        ? normalizeLocalHour(hour)
        : null;
  }

  getOverrideLocalHour(): number | null {
    return this.overrideLocalHour;
  }

  pause(nowMs = Date.now()): void {
    if (this.pausedAtMs === null) {
      this.pausedAtMs = nowMs;
    }
  }

  /**
   * Resume after background/sleep. When `catchUpBackgroundTime` is true (default for
   * real-world time tracking), returns the elapsed wall-clock seconds since `lastWallMs`
   * so the caller can run `advanceSessionToWallClock`.
   */
  resume(
    nowMs = Date.now(),
    options?: { catchUpBackgroundTime?: boolean },
  ): { elapsedOfflineSec: number } {
    const catchUp = options?.catchUpBackgroundTime ?? true;
    this.pausedAtMs = null;
    if (!catchUp) {
      this.lastWallMs = nowMs;
      return { elapsedOfflineSec: 0 };
    }
    const elapsedOfflineSec = sanitizeElapsedWallSeconds(this.lastWallMs, nowMs);
    return { elapsedOfflineSec };
  }

  /**
   * Compute live frame `dt` in real-world seconds for `requestAnimationFrame`.
   * If a background hiatus (`> MAX_LIVE_FRAME_DT_SEC * 2`) occurred without explicit pause,
   * reports `needsCatchUp: true` so `advanceSessionToWallClock` handles the gap smoothly.
   */
  consumeFrameDelta(nowMs = Date.now()): {
    liveDtSec: number;
    needsCatchUp: boolean;
    previousSimulatedAtMs: number;
  } {
    if (this.pausedAtMs !== null) {
      return {
        liveDtSec: 0,
        needsCatchUp: false,
        previousSimulatedAtMs: this.lastWallMs,
      };
    }

    const prevMs = this.lastWallMs;
    const rawSec = sanitizeElapsedWallSeconds(prevMs, nowMs);
    if (rawSec > MIN_OFFLINE_CATCHUP_SEC) {
      return {
        liveDtSec: 0,
        needsCatchUp: true,
        previousSimulatedAtMs: prevMs,
      };
    }

    this.lastWallMs = nowMs;
    return {
      liveDtSec: clamp(rawSec, 0, MAX_LIVE_FRAME_DT_SEC),
      needsCatchUp: false,
      previousSimulatedAtMs: prevMs,
    };
  }

  getDayCycle(options?: {
    nowMs?: number;
    previewShowcase?: boolean;
    stressMix?: number;
  }): DayCycleState {
    return computeRealWorldDayCycle({
      nowMs: options?.nowMs ?? this.lastWallMs,
      overrideHour: this.overrideLocalHour,
      previewShowcase: options?.previewShowcase,
      stressMix: options?.stressMix,
    });
  }
}
