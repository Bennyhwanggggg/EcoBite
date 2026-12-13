/** Messages exchanged between the React Native shell and the Three.js WebView. */

import type { ColorScheme } from '../theme';

export type AttributeVector = {
  landIntensity: number;
  waterDemand: number;
  trophicPressure: number;
  pollution: number;
  recovery: number;
  energy: number;
};

export type PopulationStock = {
  speciesId: string;
  count: number;
  hunger?: number;
};

export type LandCover = {
  forestArea: number;
  treeArea: number;
  waterArea: number;
  dirtArea: number;
  lavaArea: number;
  flowerArea: number;
  /** Optional extended terrain channels when spatial/mountain terrain is active. */
  meadowArea?: number;
  grassArea?: number;
  mountainArea?: number;
  rockArea?: number;
};

export type SimSample = {
  simTime: number;
  populations: Record<string, number>;
  landCover: LandCover;
};

export type TimeSeriesLandSample = {
  treeArea: number;
  waterArea: number;
  lavaArea: number;
  forestArea?: number;
  dirtArea?: number;
  flowerArea?: number;
  meadowArea?: number;
  grassArea?: number;
  mountainArea?: number;
  rockArea?: number;
};

export type TimeSeriesSample = {
  t: number;
  populations: Record<string, number>;
  land: TimeSeriesLandSample;
};

export type InsightCallout = {
  id: string;
  at: number;
  text: string;
};

export type HypoxiaRiskLevel = 'none' | 'moderate' | 'severe';

export type BotanicalBucketId =
  | 'canopy_trees'
  | 'shrubs_climbers'
  | 'meadow_flowers'
  | 'grass_fern_moss'
  | 'wetland_aquatic'
  | 'regional_biomes'
  | 'marine_habitats';

export type BotanicalGroupSummary = {
  id: BotanicalBucketId;
  label: string;
  standCount: number;
  speciesCount: number;
  catalogCount?: number;
};

export type BotanicalTelemetry = {
  totalStands: number;
  activeSpeciesCount: number;
  catalogSpeciesTotal?: number;
  meanHealth?: number;
  floweringCount?: number;
  fruitingCount?: number;
  groups?: BotanicalGroupSummary[];
};

export type PondTelemetry = {
  dissolvedOxygen: number;
  floatingCover: number;
  underwaterLight: number;
  submergedBiomass?: number;
  plantDetritus?: number;
  hypoxiaRisk?: HypoxiaRiskLevel;
};

export type MarineTelemetry = {
  temperatureC: number;
  pH: number;
  dissolvedOxygenMgL: number;
  salinityPsu: number;
  nitrateLoad: number;
  turbidity: number;
  plasticLoad: number;
  carbonateSaturation: number;
  acousticDisturbance: number;
  hypoxiaRisk?: HypoxiaRiskLevel;
  coralBleachingIndex?: number;
};

export type DayCyclePhaseId =
  | 'night'
  | 'dawn'
  | 'morning'
  | 'midday'
  | 'golden_hour'
  | 'twilight';

export type DayCycleTelemetry = {
  localHour: number;
  formattedClock: string;
  phase: DayCyclePhaseId;
  phaseLabel: string;
  isNight: boolean;
};

export type InsightsSnapshot = {
  simTime: number;
  lastSimulatedAtMs?: number;
  dayCycle?: DayCycleTelemetry;
  populations: PopulationStock[];
  landCover: LandCover;
  botanical?: BotanicalTelemetry;
  pond?: PondTelemetry;
  marine?: MarineTelemetry;
  timeSeries: TimeSeriesSample[];
  callouts: InsightCallout[];
};

export type WorldSnapshot = InsightsSnapshot;

export type GameSessionState = {
  populations: PopulationStock[];
  landCover: LandCover;
  entities?: unknown[];
  terrain?: unknown;
  floraStands?: unknown[];
  pondState?: PondTelemetry | unknown;
  marineState?: MarineTelemetry | unknown;
  effectiveAttributes?: AttributeVector;
  pendingImpulse?: Partial<Record<keyof AttributeVector, number>>;
  nextEntitySeq?: number;
  nextFloraSeq?: number;
  rngState?: number;
  migrationTimers?: Record<string, number>;
};

/** Matches world `serializeSession` / `SerializedGameSession`. */
export type GameSessionSnapshot = {
  worldSeed: number;
  simTime: number;
  lastSimulatedAtMs?: number;
  localHour?: number;
  attributes: AttributeVector;
  effectiveAttributes?: AttributeVector;
  state: GameSessionState;
  samples?: SimSample[];
  version: 1;
};

export type WorldMode = 'preview' | 'play';

export type BiomeFocusId =
  | 'forest'
  | 'lake'
  | 'pond'
  | 'ocean'
  | 'mountains'
  | 'volcano';

export type CameraAction =
  | 'default'
  | 'reset'
  | 'pond'
  | 'ocean'
  | 'zoomIn'
  | 'zoomOut'
  | 'focusBiome';

/**
 * `diet` carries the environment target derived from the meal history.
 * `health` carries a short-lived exercise lift. The world also understands
 * `food`, but the shell never sends it: meals only reach the world through
 * the derived `diet` target.
 */
export type AttributeInputSource = 'diet' | 'health';

export type ShellToWorldMessage =
  | { type: 'shell:ready' }
  | { type: 'shell:mode'; mode: WorldMode }
  | {
      type: 'shell:load';
      session: GameSessionSnapshot | null;
      /** The game instance's environment. A missing session is rebuilt on this seed. */
      environment?: { seed: number };
      /** Starting attributes for a world created because `session` is null. */
      attributes?: AttributeVector;
      savedAtMs?: number;
      nowMs?: number;
    }
  | { type: 'shell:pause' }
  | { type: 'shell:resume' }
  | {
      type: 'shell:setAttributes';
      attributes: AttributeVector;
      source?: AttributeInputSource;
      immediate?: boolean;
    }
  | { type: 'shell:requestAutosave' }
  | { type: 'shell:reduceMotion'; reduceMotion: boolean }
  /** Light or dark, for the DOM overlays the world draws. The 3D scene is not affected. */
  | { type: 'shell:theme'; scheme: ColorScheme }
  | { type: 'shell:camera'; action: CameraAction; biome?: BiomeFocusId }
  /** Starts a new game instance on `seed`: the only message that changes the environment. */
  | { type: 'shell:reset'; seed?: number; attributes?: AttributeVector }
  /** The player is choosing a spot for `kind`, or has stopped (`null`). */
  | { type: 'shell:placing'; kind: string | null; allowance?: PlaceAllowance }
  /** Place `kind` on the tile at the middle of the screen. The world checks the spot itself. */
  | { type: 'shell:place'; kind: string; allowance: PlaceAllowance }
  | { type: 'shell:removePlaced'; id: string };

/** What the Journal allows: how many places the rank gives, and which items are unlocked. */
export type PlaceAllowance = {
  places: number;
  kinds: string[];
};

/** Why the world will not take an item on a tile. Mirrors `PlaceRefusal` in the world's sim. */
export const PLACE_REFUSALS = [
  'unknown-kind',
  'not-unlocked',
  'no-places-left',
  'outside-patch',
  'occupied',
  'near-lava',
  'sea',
  'cannot-root',
  'wrong-ground',
  'too-wet',
  'too-dry',
  'wrong-region',
  'needs-water-edge',
  'needs-sea-edge',
] as const;

export type PlaceRefusal = (typeof PLACE_REFUSALS)[number];

/** The world's answer about one tile for one item. */
export type PlacingSpot = {
  kind: string;
  ok: boolean;
  reason?: PlaceRefusal;
  /** Ground and region of the tile, as the world names them. Absent off the home patch. */
  ground?: string;
  region?: string;
  wetland?: string;
};

/** One item the player has placed, as the world reports it. */
export type PlacedItemSnapshot = {
  id: string;
  kind: string;
  gridX: number;
  gridY: number;
  /** Size of a planting, 0 to 1. A structure is always 1. */
  growth: number;
  /** How it is doing, 0 to 1. 0 is dormant. */
  vitality: number;
  flowering: number;
  fruiting: number;
  visitors: number;
};

/** The most items the world holds, and so the most the shell accepts in one report. */
export const MAX_PLACED_ITEMS = 12;

export type WorldPerfSummary = {
  n: number;
  js: { mean: number; p50: number; p95: number };
  render: { mean: number; p50: number; p95: number };
  frame: { mean: number; p50: number; p95: number };
  calls: number;
  triangles: number;
  creatures: number;
  flora: number;
  panning: boolean;
};

export type WorldPerfFrame = {
  frameMs: number;
  jsMs: number;
  renderMs: number;
  panning: boolean;
  calls: number;
  triangles: number;
  creatures: number;
  flora: number;
};

export type WorldToShellMessage =
  | { type: 'world:ready'; simThread?: 'worker' | 'main'; simThreadReason?: string }
  | { type: 'world:simThread'; simThread: 'worker' | 'main'; reason?: string }
  | { type: 'world:autosave'; session: GameSessionSnapshot }
  | { type: 'world:insights'; snapshot: InsightsSnapshot }
  | { type: 'world:error'; message: string }
  | { type: 'world:perf'; summary: WorldPerfSummary }
  | { type: 'world:perf'; frames: WorldPerfFrame[] }
  /** While the player is choosing a spot: what the tile at mid-screen says. */
  | { type: 'world:placing'; spot: PlacingSpot }
  /** The world's answer to `shell:place`. */
  | { type: 'world:placed'; spot: PlacingSpot; item?: PlacedItemSnapshot }
  /** Everything placed in this world. Sent on load and when what it shows changes. */
  | { type: 'world:playerLayer'; items: PlacedItemSnapshot[] }
  /** The player tapped an animal of this species. */
  | { type: 'world:spotted'; speciesId: string };

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function safeJsonParse(raw: string): unknown {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  try {
    return JSON.parse(raw, (key, value) => {
      if (DANGEROUS_OBJECT_KEYS.has(key)) return undefined;
      return value;
    });
  } catch {
    return null;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return true;
}

function clampUnit(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function sanitizeAttributeVector(
  raw: unknown,
  fallback: AttributeVector = {
    landIntensity: 0.35,
    waterDemand: 0.4,
    trophicPressure: 0.3,
    pollution: 0.15,
    recovery: 0.45,
    energy: 0.5,
  },
): AttributeVector {
  const src = isPlainRecord(raw) ? raw : {};
  return {
    landIntensity: clampUnit(src.landIntensity, fallback.landIntensity),
    waterDemand: clampUnit(src.waterDemand, fallback.waterDemand),
    trophicPressure: clampUnit(src.trophicPressure, fallback.trophicPressure),
    pollution: clampUnit(src.pollution, fallback.pollution),
    recovery: clampUnit(src.recovery, fallback.recovery),
    energy: clampUnit(src.energy, fallback.energy),
  };
}

export function sanitizeLandCover(
  raw: unknown,
  options?: { preserveOptionalChannels?: boolean },
): LandCover {
  const src = isPlainRecord(raw) ? raw : {};
  const base: LandCover = {
    forestArea: clampUnit(src.forestArea, 0.28),
    treeArea: clampUnit(src.treeArea, 0.25),
    waterArea: clampUnit(src.waterArea, 0.2),
    dirtArea: clampUnit(src.dirtArea, 0.15),
    lavaArea: clampUnit(src.lavaArea, 0.05),
    flowerArea: clampUnit(src.flowerArea, 0.08),
  };
  if (options?.preserveOptionalChannels !== false) {
    if (typeof src.meadowArea === 'number' && Number.isFinite(src.meadowArea)) {
      base.meadowArea = clampUnit(src.meadowArea, 0);
    }
    if (typeof src.grassArea === 'number' && Number.isFinite(src.grassArea)) {
      base.grassArea = clampUnit(src.grassArea, 0);
    }
    if (typeof src.mountainArea === 'number' && Number.isFinite(src.mountainArea)) {
      base.mountainArea = clampUnit(src.mountainArea, 0);
    }
    if (typeof src.rockArea === 'number' && Number.isFinite(src.rockArea)) {
      base.rockArea = clampUnit(src.rockArea, 0);
    }
  }
  return base;
}

export function sanitizePopulationStocks(raw: unknown): PopulationStock[] {
  if (!Array.isArray(raw)) return [];
  const out: PopulationStock[] = [];
  for (let i = 0; i < Math.min(raw.length, 256); i += 1) {
    const item = raw[i];
    if (!isPlainRecord(item) || typeof item.speciesId !== 'string') continue;
    const speciesId = item.speciesId.trim();
    if (!speciesId || DANGEROUS_OBJECT_KEYS.has(speciesId)) continue;
    const count = Math.max(0, Math.min(100_000, finiteOr(item.count, 0)));
    const entry: PopulationStock = { speciesId, count };
    if (typeof item.hunger === 'number' && Number.isFinite(item.hunger)) {
      entry.hunger = clampUnit(item.hunger, 0);
    }
    out.push(entry);
  }
  return out;
}

export function sanitizeCallouts(raw: unknown): InsightCallout[] {
  if (!Array.isArray(raw)) return [];
  const out: InsightCallout[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i];
    if (!isPlainRecord(c)) continue;
    if (typeof c.id !== 'string' || !c.id || typeof c.text !== 'string' || !c.text) {
      continue;
    }
    out.push({
      id: c.id.slice(0, 120),
      at: Math.max(0, finiteOr(c.at, 0)),
      text: c.text.slice(0, 400),
    });
  }
  return out.slice(-20);
}

export function sanitizeTimeSeriesSamples(raw: unknown): TimeSeriesSample[] {
  if (!Array.isArray(raw)) return [];
  const out: TimeSeriesSample[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const s = raw[i];
    if (!isPlainRecord(s) || typeof s.t !== 'number' || !Number.isFinite(s.t)) {
      continue;
    }
    const rawPops = isPlainRecord(s.populations) ? s.populations : {};
    const populations: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawPops)) {
      if (DANGEROUS_OBJECT_KEYS.has(k)) continue;
      if (typeof v === 'number' && Number.isFinite(v)) {
        populations[k] = Math.max(0, Math.min(100_000, v));
      }
    }
    const rawLand = isPlainRecord(s.land) ? s.land : {};
    const land: TimeSeriesLandSample = {
      treeArea: clampUnit(rawLand.treeArea, 0),
      waterArea: clampUnit(rawLand.waterArea, 0),
      lavaArea: clampUnit(rawLand.lavaArea, 0),
    };
    for (const optKey of [
      'forestArea',
      'dirtArea',
      'flowerArea',
      'meadowArea',
      'grassArea',
      'mountainArea',
      'rockArea',
    ] as const) {
      if (typeof rawLand[optKey] === 'number' && Number.isFinite(rawLand[optKey])) {
        land[optKey] = clampUnit(rawLand[optKey], 0);
      }
    }
    out.push({
      t: Math.max(0, s.t),
      populations,
      land,
    });
  }
  return out.slice(-120);
}

const VALID_DAY_PHASES = new Set<DayCyclePhaseId>([
  'night',
  'dawn',
  'morning',
  'midday',
  'golden_hour',
  'twilight',
]);

export function sanitizeInsightsSnapshot(raw: unknown): InsightsSnapshot | null {
  if (!isPlainRecord(raw)) return null;
  if (typeof raw.simTime !== 'number' || !Number.isFinite(raw.simTime)) {
    return null;
  }

  let dayCycle: DayCycleTelemetry | undefined;
  if (isPlainRecord(raw.dayCycle)) {
    const dc = raw.dayCycle;
    const phase =
      typeof dc.phase === 'string' && VALID_DAY_PHASES.has(dc.phase as DayCyclePhaseId)
        ? (dc.phase as DayCyclePhaseId)
        : 'midday';
    const localHour = ((finiteOr(dc.localHour, 12) % 24) + 24) % 24;
    dayCycle = {
      localHour,
      formattedClock:
        typeof dc.formattedClock === 'string' && dc.formattedClock.trim().length > 0
          ? dc.formattedClock.slice(0, 32)
          : '12:00 PM',
      phase,
      phaseLabel:
        typeof dc.phaseLabel === 'string' && dc.phaseLabel.trim().length > 0
          ? dc.phaseLabel.slice(0, 48)
          : 'Midday Sun',
      isNight: typeof dc.isNight === 'boolean' ? dc.isNight : phase === 'night',
    };
  }

  let botanical: BotanicalTelemetry | undefined;
  if (isPlainRecord(raw.botanical)) {
    const b = raw.botanical;
    botanical = {
      totalStands: Math.max(0, Math.round(finiteOr(b.totalStands, 0))),
      activeSpeciesCount: Math.max(0, Math.round(finiteOr(b.activeSpeciesCount, 0))),
      ...(typeof b.catalogSpeciesTotal === 'number' && Number.isFinite(b.catalogSpeciesTotal)
        ? { catalogSpeciesTotal: Math.max(1, Math.round(b.catalogSpeciesTotal)) }
        : {}),
      ...(typeof b.meanHealth === 'number' && Number.isFinite(b.meanHealth)
        ? { meanHealth: clampUnit(b.meanHealth, 1) }
        : {}),
      ...(typeof b.floweringCount === 'number' && Number.isFinite(b.floweringCount)
        ? { floweringCount: Math.max(0, Math.round(b.floweringCount)) }
        : {}),
      ...(typeof b.fruitingCount === 'number' && Number.isFinite(b.fruitingCount)
        ? { fruitingCount: Math.max(0, Math.round(b.fruitingCount)) }
        : {}),
      ...(Array.isArray(b.groups)
        ? {
            groups: b.groups
              .filter(isPlainRecord)
              .map((g) => ({
                id: (typeof g.id === 'string' ? g.id : 'canopy_trees') as BotanicalBucketId,
                label: typeof g.label === 'string' ? g.label.slice(0, 64) : 'Flora',
                standCount: Math.max(0, Math.round(finiteOr(g.standCount, 0))),
                speciesCount: Math.max(0, Math.round(finiteOr(g.speciesCount, 0))),
                ...(typeof g.catalogCount === 'number' && Number.isFinite(g.catalogCount)
                  ? { catalogCount: Math.max(0, Math.round(g.catalogCount)) }
                  : {}),
              })),
          }
        : {}),
    };
  }

  let pond: PondTelemetry | undefined;
  if (isPlainRecord(raw.pond)) {
    const p = raw.pond;
    const risk =
      p.hypoxiaRisk === 'none' || p.hypoxiaRisk === 'moderate' || p.hypoxiaRisk === 'severe'
        ? p.hypoxiaRisk
        : undefined;
    pond = {
      dissolvedOxygen: clampUnit(p.dissolvedOxygen, 0.8),
      floatingCover: clampUnit(p.floatingCover, 0.15),
      underwaterLight: clampUnit(p.underwaterLight, 0.7),
      ...(typeof p.submergedBiomass === 'number' && Number.isFinite(p.submergedBiomass)
        ? { submergedBiomass: clampUnit(p.submergedBiomass, 0.4) }
        : {}),
      ...(typeof p.plantDetritus === 'number' && Number.isFinite(p.plantDetritus)
        ? { plantDetritus: clampUnit(p.plantDetritus, 0.1) }
        : {}),
      ...(risk ? { hypoxiaRisk: risk } : {}),
    };
  }

  let marine: MarineTelemetry | undefined;
  if (isPlainRecord(raw.marine)) {
    const m = raw.marine;
    const risk =
      m.hypoxiaRisk === 'none' || m.hypoxiaRisk === 'moderate' || m.hypoxiaRisk === 'severe'
        ? m.hypoxiaRisk
        : undefined;
    marine = {
      temperatureC: finiteOr(m.temperatureC, 20.6),
      pH: finiteOr(m.pH, 8.12),
      dissolvedOxygenMgL: Math.max(0, finiteOr(m.dissolvedOxygenMgL, 7.6)),
      salinityPsu: Math.max(0, finiteOr(m.salinityPsu, 34.8)),
      nitrateLoad: clampUnit(m.nitrateLoad, 0.1),
      turbidity: clampUnit(m.turbidity, 0.1),
      plasticLoad: clampUnit(m.plasticLoad, 0.05),
      carbonateSaturation: Math.max(0, finiteOr(m.carbonateSaturation, 3.45)),
      acousticDisturbance: clampUnit(m.acousticDisturbance, 0.05),
      ...(risk ? { hypoxiaRisk: risk } : {}),
      ...(typeof m.coralBleachingIndex === 'number' &&
      Number.isFinite(m.coralBleachingIndex)
        ? { coralBleachingIndex: clampUnit(m.coralBleachingIndex, 0) }
        : {}),
    };
  }

  return {
    simTime: Math.max(0, Math.min(1e10, raw.simTime)),
    ...(typeof raw.lastSimulatedAtMs === 'number' &&
    Number.isFinite(raw.lastSimulatedAtMs) &&
    raw.lastSimulatedAtMs > 0
      ? { lastSimulatedAtMs: raw.lastSimulatedAtMs }
      : {}),
    ...(dayCycle ? { dayCycle } : {}),
    populations: sanitizePopulationStocks(raw.populations),
    landCover: sanitizeLandCover(raw.landCover),
    ...(botanical ? { botanical } : {}),
    ...(pond ? { pond } : {}),
    ...(marine ? { marine } : {}),
    timeSeries: sanitizeTimeSeriesSamples(raw.timeSeries),
    callouts: sanitizeCallouts(raw.callouts),
  };
}

export function sanitizeGameSessionSnapshot(raw: unknown): GameSessionSnapshot | null {
  if (!isPlainRecord(raw)) return null;
  if (
    typeof raw.worldSeed !== 'number' ||
    !Number.isFinite(raw.worldSeed) ||
    typeof raw.simTime !== 'number' ||
    !Number.isFinite(raw.simTime) ||
    !isPlainRecord(raw.attributes)
  ) {
    return null;
  }

  const attributes = sanitizeAttributeVector(raw.attributes);
  const rawState = isPlainRecord(raw.state) ? raw.state : null;

  const state: GameSessionState = rawState
    ? {
        ...rawState,
        populations: sanitizePopulationStocks(rawState.populations),
        landCover: sanitizeLandCover(rawState.landCover),
        ...(isPlainRecord(rawState.effectiveAttributes)
          ? {
              effectiveAttributes: sanitizeAttributeVector(
                rawState.effectiveAttributes,
                attributes,
              ),
            }
          : {}),
      }
    : {
        populations: [],
        landCover: {
          mountainArea: 0.12,
          forestArea: 0.28,
          grassArea: 0.2,
          treeArea: 0.25,
          waterArea: 0.2,
          dirtArea: 0.15,
          lavaArea: 0.05,
          flowerArea: 0.08,
        },
      };

  const samples: SimSample[] | undefined = Array.isArray(raw.samples)
    ? raw.samples
        .filter(
          (s): s is Record<string, unknown> =>
            isPlainRecord(s) &&
            typeof s.simTime === 'number' &&
            Number.isFinite(s.simTime),
        )
        .slice(-120)
        .map((s) => {
          const pops: Record<string, number> = {};
          if (isPlainRecord(s.populations)) {
            for (const [k, v] of Object.entries(s.populations)) {
              if (DANGEROUS_OBJECT_KEYS.has(k)) continue;
              if (typeof v === 'number' && Number.isFinite(v)) {
                pops[k] = Math.max(0, Math.min(100_000, v));
              }
            }
          }
          return {
            simTime: Math.max(0, s.simTime as number),
            populations: pops,
            landCover: sanitizeLandCover(s.landCover),
          };
        })
    : undefined;

  return {
    worldSeed: raw.worldSeed >>> 0 === raw.worldSeed ? raw.worldSeed : raw.worldSeed >>> 0,
    simTime: Math.max(0, Math.min(1e10, raw.simTime)),
    ...(typeof raw.lastSimulatedAtMs === 'number' &&
    Number.isFinite(raw.lastSimulatedAtMs) &&
    raw.lastSimulatedAtMs > 0
      ? { lastSimulatedAtMs: raw.lastSimulatedAtMs }
      : {}),
    ...(typeof raw.localHour === 'number' && Number.isFinite(raw.localHour)
      ? { localHour: ((raw.localHour % 24) + 24) % 24 }
      : {}),
    attributes,
    ...(isPlainRecord(raw.effectiveAttributes)
      ? {
          effectiveAttributes: sanitizeAttributeVector(
            raw.effectiveAttributes,
            attributes,
          ),
        }
      : {}),
    state,
    ...(samples !== undefined ? { samples } : {}),
    version: 1,
  };
}

const PLACE_NAME = /^[a-z][a-z0-9_-]{0,47}$/;

function placeName(value: unknown): string | null {
  return typeof value === 'string' && PLACE_NAME.test(value) ? value : null;
}

export function sanitizePlacingSpot(raw: unknown): PlacingSpot | null {
  if (!isPlainRecord(raw)) return null;
  const kind = placeName(raw.kind);
  if (!kind || typeof raw.ok !== 'boolean') return null;
  const reason = (PLACE_REFUSALS as readonly unknown[]).includes(raw.reason)
    ? (raw.reason as PlaceRefusal)
    : undefined;
  // A refusal the shell cannot name is still a refusal.
  if (!raw.ok && !reason) return { kind, ok: false, reason: 'unknown-kind' };
  const ground = placeName(raw.ground);
  const region = placeName(raw.region);
  const wetland = placeName(raw.wetland);
  return {
    kind,
    ok: raw.ok,
    ...(!raw.ok && reason ? { reason } : {}),
    ...(ground ? { ground } : {}),
    ...(region ? { region } : {}),
    ...(wetland ? { wetland } : {}),
  };
}

export function sanitizePlacedItem(raw: unknown): PlacedItemSnapshot | null {
  if (!isPlainRecord(raw)) return null;
  const kind = placeName(raw.kind);
  if (!kind || typeof raw.id !== 'string' || !/^pl-\d{1,9}$/.test(raw.id)) return null;
  const gridX = finiteNumber(raw.gridX);
  const gridY = finiteNumber(raw.gridY);
  if (gridX === null || gridY === null || gridX < 0 || gridY < 0 || gridX > 255 || gridY > 255) {
    return null;
  }
  return {
    id: raw.id,
    kind,
    gridX: Math.floor(gridX),
    gridY: Math.floor(gridY),
    growth: clampUnit(raw.growth, 0),
    vitality: clampUnit(raw.vitality, 0),
    flowering: clampUnit(raw.flowering, 0),
    fruiting: clampUnit(raw.fruiting, 0),
    visitors: Math.min(3, Math.max(0, Math.floor(finiteNumber(raw.visitors) ?? 0))),
  };
}

export function sanitizePlacedItems(raw: unknown): PlacedItemSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const items: PlacedItemSnapshot[] = [];
  const seen = new Set<string>();
  for (const entry of raw.slice(0, 64)) {
    const item = sanitizePlacedItem(entry);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
    if (items.length >= MAX_PLACED_ITEMS) break;
  }
  return items;
}

export function parseWorldMessage(raw: unknown): WorldToShellMessage | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 8_000_000) {
    return null;
  }
  const parsed = safeJsonParse(raw);
  if (!isPlainRecord(parsed) || typeof parsed.type !== 'string') {
    return null;
  }

  switch (parsed.type) {
    case 'world:ready': {
      const simThread =
        parsed.simThread === 'worker' || parsed.simThread === 'main' ? parsed.simThread : undefined;
      const simThreadReason = typeof parsed.simThreadReason === 'string' ? parsed.simThreadReason : undefined;
      if (!simThread && !simThreadReason) return { type: 'world:ready' };
      return {
        type: 'world:ready',
        ...(simThread ? { simThread } : {}),
        ...(simThreadReason ? { simThreadReason } : {}),
      };
    }
    case 'world:simThread': {
      if (parsed.simThread !== 'worker' && parsed.simThread !== 'main') return null;
      const reason = typeof parsed.reason === 'string' ? parsed.reason : undefined;
      return { type: 'world:simThread', simThread: parsed.simThread, ...(reason ? { reason } : {}) };
    }
    case 'world:error': {
      const msg =
        typeof parsed.message === 'string' && parsed.message.trim().length > 0
          ? parsed.message.slice(0, 500)
          : 'World runtime error';
      return { type: 'world:error', message: msg };
    }
    case 'world:autosave': {
      const session = sanitizeGameSessionSnapshot(parsed.session);
      if (!session) return null;
      return { type: 'world:autosave', session };
    }
    case 'world:insights': {
      const snapshot = sanitizeInsightsSnapshot(parsed.snapshot);
      if (!snapshot) return null;
      return { type: 'world:insights', snapshot };
    }
    case 'world:perf': {
      if (Array.isArray(parsed.frames)) {
        const frames: WorldPerfFrame[] = [];
        for (const raw of parsed.frames.slice(0, 64)) {
          if (!isPlainRecord(raw)) continue;
          const frameMs = finiteNumber(raw.frameMs);
          const jsMs = finiteNumber(raw.jsMs);
          const renderMs = finiteNumber(raw.renderMs);
          const calls = finiteNumber(raw.calls);
          const triangles = finiteNumber(raw.triangles);
          const creatures = finiteNumber(raw.creatures);
          const flora = finiteNumber(raw.flora);
          if (
            frameMs === null ||
            jsMs === null ||
            renderMs === null ||
            calls === null ||
            triangles === null ||
            creatures === null ||
            flora === null
          ) {
            continue;
          }
          frames.push({
            frameMs,
            jsMs,
            renderMs,
            panning: raw.panning === true,
            calls,
            triangles,
            creatures,
            flora,
          });
        }
        if (frames.length === 0) return null;
        return { type: 'world:perf', frames };
      }
      if (!isPlainRecord(parsed.summary)) return null;
      return { type: 'world:perf', summary: parsed.summary as WorldPerfSummary };
    }
    case 'world:placing': {
      const spot = sanitizePlacingSpot(parsed.spot);
      return spot ? { type: 'world:placing', spot } : null;
    }
    case 'world:placed': {
      const spot = sanitizePlacingSpot(parsed.spot);
      if (!spot) return null;
      const item = spot.ok ? sanitizePlacedItem(parsed.item) : null;
      return { type: 'world:placed', spot, ...(item ? { item } : {}) };
    }
    case 'world:playerLayer':
      return { type: 'world:playerLayer', items: sanitizePlacedItems(parsed.items) };
    case 'world:spotted': {
      const speciesId = placeName(parsed.speciesId);
      return speciesId ? { type: 'world:spotted', speciesId } : null;
    }
    default:
      return null;
  }
}
