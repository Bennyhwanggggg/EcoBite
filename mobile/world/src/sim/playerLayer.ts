/**
 * The player's own layer: plantings and small structures placed on the home patch.
 *
 * The generated world never reads this. Terrain, flora, animals, land cover, forage and
 * the insights snapshot are the same with or without it, and nothing here draws a random
 * number, so a world with placements steps exactly like the same world without them.
 * The layer only reads the world: the ground under each item and the diet's live drivers
 * decide how a planting does.
 *
 * It lives on the session, beside `state`, because the step rebuilds `state` field by field.
 */
import type { AttributeVector } from '../attributes/types';
import { groundSupportsFlora } from '../environment/ground';
import { GROUND_TYPES, type GroundType } from '../environment/rules';
import { populationCounts } from './engine';
import { createFloraStand, evaluateFloraPerformance, seasonPhaseFromSimTime } from './flora';
import { FLORA_SPECIES_SPECS } from './floraProfiles';
import { isFreshwaterBiome, isMarineBiome } from './marineWater';
import { describeTerrainEnvironment, wrapGridIndex } from './terrain';
import type {
  BiomeType,
  FloraSpeciesId,
  FloraStand,
  GameSession,
  RegionalPackId,
  TerrainGrid,
  WetlandZone,
} from './types';

export const PLACED_KINDS = [
  'wildflower-patch',
  'birch-sapling',
  'oak-sapling',
  'pine-sapling',
  'berry-bush',
  'reed-bed',
  'willow',
  'stone-cairn',
  'log-pile',
  'nest-box',
  'beehive',
  'jetty',
  'lookout-hide',
  'lighthouse',
] as const;

export type PlacedKind = (typeof PLACED_KINDS)[number];

export type PlacedVisitor = 'butterfly' | 'dragonfly' | 'songbird' | 'bee';

export type PlacedItem = {
  id: string;
  kind: PlacedKind;
  gridX: number;
  gridY: number;
  placedAtSimTime: number;
  /** Size of a planting, 0 to 1. It never goes down. A structure is always 1. */
  growth: number;
  /** How the item is doing, 0 to 1. 0 is dormant: bare, not growing, and not dead. */
  vitality: number;
  flowering: number;
  fruiting: number;
  /** How many visitors the renderer may draw here, 0 to 3. They are not animals in the simulation. */
  visitors: number;
};

export type PlayerLayer = {
  items: PlacedItem[];
  nextSeq: number;
  /** `simTime` the items were last brought up to date. */
  settledAt: number;
};

/** What the Journal allows right now: how many places, and which kinds are unlocked. */
export type PlaceAllowance = {
  places: number;
  kinds: readonly string[];
};

export type PlaceRefusal =
  | 'unknown-kind'
  | 'not-unlocked'
  | 'no-places-left'
  | 'outside-patch'
  | 'occupied'
  | 'near-lava'
  | 'sea'
  | 'cannot-root'
  | 'wrong-ground'
  | 'too-wet'
  | 'too-dry'
  | 'wrong-region'
  | 'needs-water-edge'
  | 'needs-sea-edge';

/** One tile as placement sees it. */
export type PlaceSite = {
  gridX: number;
  gridY: number;
  cover: BiomeType;
  ground: GroundType;
  lavaRing: number;
  wetland: WetlandZone;
  region: RegionalPackId;
  /** The tile borders sea water. */
  seaEdge: boolean;
  /** The tile borders a lake or pond. */
  freshEdge: boolean;
  occupied: boolean;
};

export type PlaceVerdict =
  | { ok: true; site: PlaceSite }
  | { ok: false; reason: PlaceRefusal; site: PlaceSite | null };

export type PlacedSpec = {
  type: 'planting' | 'structure';
  /** The world's own species a planting is. It is drawn and flowers as that species does. */
  speciesId?: FloraSpeciesId;
  grounds: readonly GroundType[];
  /** Wetland zones it accepts. */
  wetland: readonly WetlandZone[];
  /** Regions the simulation grows it in. Absent means any land region. */
  regions?: readonly RegionalPackId[];
  edge?: 'water' | 'sea';
  /** Size when placed, and days of good conditions to full size. */
  startGrowth: number;
  daysToMature: number;
  visitor?: PlacedVisitor;
};

/** The player may hold at most this many items, whatever the allowance says. */
export const MAX_PLACED_ITEMS = 12;
/** A tile this close to open lava takes nothing: 0 is lava, 1 touches it. */
export const MIN_LAVA_RING = 2;
/** At or above this a planting flowers, fruits and has visitors. */
export const THRIVING_VITALITY = 0.6;
/** At or below this a planting stops growing. */
export const WILTING_VITALITY = 0.3;

const DRY: readonly WetlandZone[] = ['upland', 'damp_bank'];
const ANY_DRY_LAND: readonly WetlandZone[] = ['upland', 'damp_bank', 'saturated_soil'];
const TEMPERATE: readonly RegionalPackId[] = ['temperate'];

export const PLACED_SPECS: Record<PlacedKind, PlacedSpec> = {
  'wildflower-patch': {
    type: 'planting',
    speciesId: 'oxeye_daisy',
    grounds: ['turf', 'meadow_loam', 'pioneer_scrub'],
    wetland: DRY,
    regions: ['temperate', 'japanese_temperate'],
    startGrowth: 0.35,
    daysToMature: 1,
    visitor: 'butterfly',
  },
  'birch-sapling': {
    type: 'planting',
    speciesId: 'silver_birch',
    grounds: ['turf', 'meadow_loam', 'forest_litter'],
    wetland: DRY,
    regions: TEMPERATE,
    startGrowth: 0.12,
    daysToMature: 3,
  },
  'oak-sapling': {
    type: 'planting',
    speciesId: 'english_oak',
    grounds: ['turf', 'meadow_loam', 'forest_litter'],
    wetland: DRY,
    regions: TEMPERATE,
    startGrowth: 0.12,
    daysToMature: 6,
  },
  'pine-sapling': {
    type: 'planting',
    speciesId: 'scots_pine',
    grounds: ['turf', 'forest_litter'],
    wetland: DRY,
    regions: TEMPERATE,
    startGrowth: 0.12,
    daysToMature: 5,
  },
  'berry-bush': {
    type: 'planting',
    speciesId: 'bilberry',
    grounds: ['turf', 'meadow_loam', 'forest_litter', 'pioneer_scrub', 'scree'],
    wetland: DRY,
    regions: TEMPERATE,
    startGrowth: 0.2,
    daysToMature: 2,
  },
  'reed-bed': {
    type: 'planting',
    speciesId: 'common_reed',
    grounds: ['mud', 'lake_silt', 'turf', 'shingle'],
    wetland: ['shallow_water', 'saturated_soil'],
    startGrowth: 0.3,
    daysToMature: 1,
    visitor: 'dragonfly',
  },
  willow: {
    type: 'planting',
    speciesId: 'white_willow',
    grounds: ['mud', 'turf', 'meadow_loam', 'forest_litter', 'shingle'],
    wetland: ['saturated_soil', 'damp_bank'],
    startGrowth: 0.12,
    daysToMature: 4,
  },
  'stone-cairn': {
    type: 'structure',
    grounds: [
      'ash_scree',
      'pioneer_scrub',
      'dry_earth',
      'sand',
      'mud',
      'shingle',
      'turf',
      'meadow_loam',
      'forest_litter',
      'alpine_turf',
      'scree',
      'bare_rock',
    ],
    wetland: ANY_DRY_LAND,
    startGrowth: 1,
    daysToMature: 0,
  },
  'log-pile': {
    type: 'structure',
    grounds: ['turf', 'forest_litter', 'meadow_loam', 'pioneer_scrub'],
    wetland: ANY_DRY_LAND,
    startGrowth: 1,
    daysToMature: 0,
  },
  'nest-box': {
    type: 'structure',
    grounds: ['turf', 'meadow_loam', 'forest_litter', 'pioneer_scrub'],
    wetland: ANY_DRY_LAND,
    startGrowth: 1,
    daysToMature: 0,
    visitor: 'songbird',
  },
  beehive: {
    type: 'structure',
    grounds: ['turf', 'meadow_loam'],
    wetland: ANY_DRY_LAND,
    startGrowth: 1,
    daysToMature: 0,
    visitor: 'bee',
  },
  jetty: {
    type: 'structure',
    grounds: ['sand', 'mud', 'shingle'],
    wetland: ANY_DRY_LAND,
    edge: 'water',
    startGrowth: 1,
    daysToMature: 0,
  },
  'lookout-hide': {
    type: 'structure',
    grounds: ['turf', 'forest_litter', 'pioneer_scrub', 'dry_earth', 'alpine_turf'],
    wetland: ANY_DRY_LAND,
    startGrowth: 1,
    daysToMature: 0,
  },
  lighthouse: {
    type: 'structure',
    // The home patch has no beach: its sea meets turf, forest floor and dry earth.
    grounds: ['sand', 'shingle', 'bare_rock', 'turf', 'dry_earth', 'scree', 'alpine_turf'],
    wetland: ANY_DRY_LAND,
    edge: 'sea',
    startGrowth: 1,
    daysToMature: 0,
  },
};

export function isPlacedKind(value: unknown): value is PlacedKind {
  return typeof value === 'string' && (PLACED_KINDS as readonly string[]).includes(value);
}

export function emptyPlayerLayer(simTime = 0): PlayerLayer {
  return { items: [], nextSeq: 1, settledAt: simTime };
}

type LayerHost = Pick<GameSession, 'state' | 'playerLayer'>;

function tileIndex(terrain: TerrainGrid, gridX: number, gridY: number): number {
  if (!Number.isInteger(gridX) || !Number.isInteger(gridY)) return -1;
  if (gridX < 0 || gridY < 0 || gridX >= terrain.width || gridY >= terrain.height) return -1;
  return gridY * terrain.width + gridX;
}

const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** What placement needs to know about one tile, or null off the home patch. */
export function describeSite(session: LayerHost, gridX: number, gridY: number): PlaceSite | null {
  const terrain = session.state.terrain;
  const idx = tileIndex(terrain, gridX, gridY);
  if (idx < 0) return null;
  const tile = terrain.tiles[idx];
  if (!tile) return null;
  const environment = describeTerrainEnvironment(terrain);
  const climate = session.state.tileMicroclimates[idx];
  let freshEdge = false;
  for (const [dx, dy] of NEIGHBOURS) {
    const nx = wrapGridIndex(gridX + dx, terrain.width);
    const ny = wrapGridIndex(gridY + dy, terrain.height);
    const neighbour = terrain.tiles[ny * terrain.width + nx];
    if (neighbour && isFreshwaterBiome(neighbour.biome)) {
      freshEdge = true;
      break;
    }
  }
  return {
    gridX,
    gridY,
    cover: tile.biome,
    ground: GROUND_TYPES[environment.ground[idx]!]!,
    lavaRing: environment.lavaRing[idx]!,
    wetland: climate?.wetlandZone ?? 'upland',
    region: climate?.regionalZone ?? (isMarineBiome(tile.biome) ? 'marine' : 'temperate'),
    seaEdge: environment.marineEdge[idx] === 1,
    freshEdge,
    occupied: (session.playerLayer?.items ?? []).some(
      (item) => item.gridX === gridX && item.gridY === gridY,
    ),
  };
}

const WETNESS: Record<WetlandZone, number> = {
  upland: 0,
  damp_bank: 1,
  saturated_soil: 2,
  shallow_water: 3,
  deep_water: 4,
};

/**
 * Whether the ground itself can hold this kind, leaving out who is asking and what is
 * already there.
 */
export function siteRefusal(kind: PlacedKind, site: PlaceSite): PlaceRefusal | null {
  const spec = PLACED_SPECS[kind];
  if (site.lavaRing < MIN_LAVA_RING) return 'near-lava';
  if (isMarineBiome(site.cover)) return 'sea';
  if (spec.type === 'planting' && spec.speciesId) {
    const layer = FLORA_SPECIES_SPECS[spec.speciesId].layer;
    if (!groundSupportsFlora(site.ground, layer)) return 'cannot-root';
  }
  if (!spec.wetland.includes(site.wetland)) {
    const driest = Math.min(...spec.wetland.map((zone) => WETNESS[zone]));
    return WETNESS[site.wetland] < driest ? 'too-dry' : 'too-wet';
  }
  if (!spec.grounds.includes(site.ground)) return 'wrong-ground';
  if (spec.regions && !spec.regions.includes(site.region)) return 'wrong-region';
  if (spec.edge === 'sea' && !site.seaEdge) return 'needs-sea-edge';
  if (spec.edge === 'water' && !site.seaEdge && !site.freshEdge) return 'needs-water-edge';
  return null;
}

/**
 * Whether a ground can hold this kind, by the ground alone. The renderer sculpts a few
 * landforms the tile grid does not have (a mountain flank over turf), so placing asks this
 * of the ground as drawn too.
 */
export function groundRefusal(kind: PlacedKind, ground: GroundType): PlaceRefusal | null {
  const spec = PLACED_SPECS[kind];
  if (spec.speciesId && !groundSupportsFlora(ground, FLORA_SPECIES_SPECS[spec.speciesId].layer)) {
    return 'cannot-root';
  }
  return spec.grounds.includes(ground) ? null : 'wrong-ground';
}

/** Whether `kind` may go on this tile now. The first check that fails is the reason. */
export function canPlace(
  session: LayerHost,
  kind: unknown,
  gridX: number,
  gridY: number,
  allowance: PlaceAllowance,
): PlaceVerdict {
  const site = describeSite(session, gridX, gridY);
  if (!isPlacedKind(kind)) return { ok: false, reason: 'unknown-kind', site };
  if (!allowance.kinds.includes(kind)) return { ok: false, reason: 'not-unlocked', site };
  const held = session.playerLayer?.items.length ?? 0;
  const places = Math.min(MAX_PLACED_ITEMS, Math.max(0, Math.floor(allowance.places)));
  if (held >= places) return { ok: false, reason: 'no-places-left', site };
  if (!site) return { ok: false, reason: 'outside-patch', site: null };
  if (site.occupied) return { ok: false, reason: 'occupied', site };
  const refusal = siteRefusal(kind, site);
  if (refusal) return { ok: false, reason: refusal, site };
  return { ok: true, site };
}

/**
 * How well plantings do under the diet's live drivers, 0 to 1. Heavy land use, pollution
 * and a slow recovery press it down. A plant-forward plate sits near 0.9, a balanced one
 * near 0.6, and red meat every meal near 0.2.
 */
export function dietVitality(attrs: AttributeVector): number {
  const pressure = 0.45 * attrs.landIntensity + 0.25 * attrs.pollution + 0.3 * (1 - attrs.recovery);
  return clamp01((0.66 - pressure) / 0.36);
}

const SECONDS_PER_DAY = 86_400;
/** Vitality closes most of the gap to where the diet puts it in about this long. */
const VITALITY_TAU_SEC = 2 * 3600;
const BLOOM_TAU_SEC = 4;
/** A long gap is worked through in pieces this long, so growth follows vitality as it moves. */
const SETTLE_CHUNK_SEC = 3600;
/** Live play brings the layer up to date this often. */
export const SETTLE_INTERVAL_SEC = 1;

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function ease(from: number, to: number, dt: number, tau: number): number {
  return to + (from - to) * Math.exp(-dt / tau);
}

type WorldReadings = {
  birds: number;
  /** Share of the world's own plants in flower. */
  flowering: number;
  pondOxygen: number;
};

function readWorld(session: GameSession): WorldReadings {
  const stands = session.state.floraStands;
  let inFlower = 0;
  for (const stand of stands) if (stand.flowering > 0.3) inFlower += 1;
  return {
    birds: populationCounts(session).bird ?? 0,
    flowering: stands.length > 0 ? inFlower / stands.length : 0,
    pondOxygen: session.state.pondState?.dissolvedOxygen ?? 0,
  };
}

/** A songbird takes a nest box when this many are alive in the world. */
export const SONGBIRDS_TO_SPARE = 6;
/** Bees work a hive while this share of the world's plants is in flower. */
export const FLOWERING_SHARE_FOR_BEES = 0.08;
/** Dragonflies hunt over reeds while the pond holds this much oxygen. */
export const POND_OXYGEN_FOR_DRAGONFLIES = 0.5;

function visitorsFor(item: PlacedItem, spec: PlacedSpec, world: WorldReadings): number {
  if (!spec.visitor || item.vitality <= 0) return 0;
  switch (spec.visitor) {
    case 'butterfly':
      if (item.vitality < THRIVING_VITALITY || item.flowering < 0.35) return 0;
      return item.vitality >= 0.85 ? 3 : 2;
    case 'dragonfly':
      if (item.vitality < WILTING_VITALITY || world.pondOxygen < POND_OXYGEN_FOR_DRAGONFLIES) return 0;
      return 2;
    case 'songbird':
      return world.birds >= SONGBIRDS_TO_SPARE ? 1 : 0;
    case 'bee':
      return world.flowering >= FLOWERING_SHARE_FOR_BEES ? 3 : 0;
    default:
      return 0;
  }
}

function settleItem(
  session: GameSession,
  item: PlacedItem,
  dt: number,
  dietTarget: number,
  world: WorldReadings,
): PlacedItem {
  const spec = PLACED_SPECS[item.kind];
  const site = describeSite(session, item.gridX, item.gridY);
  const awake = site !== null && siteAwake(item.kind, site);

  if (spec.type === 'structure') {
    const next = { ...item, vitality: awake ? 1 : 0, growth: 1, flowering: 0, fruiting: 0 };
    next.visitors = visitorsFor(next, spec, world);
    return next;
  }

  // Ground that can no longer hold it stops the plant at once. It does not wait to wilt.
  const target = awake ? dietTarget : 0;
  let vitality = awake ? item.vitality : 0;
  let growth = item.growth;
  let left = awake ? dt : 0;
  while (left > 0) {
    const chunk = Math.min(left, SETTLE_CHUNK_SEC);
    const before = vitality;
    vitality = ease(vitality, target, chunk, VITALITY_TAU_SEC);
    const gate = clamp01(((before + vitality) / 2 - WILTING_VITALITY) / 0.5);
    if (spec.daysToMature > 0 && growth < 1) {
      growth = Math.min(
        1,
        growth + ((1 - spec.startGrowth) * gate * chunk) / (spec.daysToMature * SECONDS_PER_DAY),
      );
    }
    left -= chunk;
  }
  let floweringTarget = 0;
  let fruitingTarget = 0;
  const climate = session.state.tileMicroclimates[item.gridY * session.state.terrain.width + item.gridX];
  if (awake && spec.speciesId && climate && vitality >= THRIVING_VITALITY) {
    // Blossom and fruit keep the species' own calendar, so a placed daisy blooms with the rest.
    const performance = evaluateFloraPerformance(
      FLORA_SPECIES_SPECS[spec.speciesId],
      climate,
      growth,
      { seasonPhase: seasonPhaseFromSimTime(session.simTime) },
    );
    floweringTarget = performance.floweringTarget;
    fruitingTarget = performance.fruitingTarget;
  }
  const next: PlacedItem = {
    ...item,
    vitality: clamp01(vitality),
    growth: clamp01(growth),
    flowering: clamp01(ease(item.flowering, floweringTarget, dt, BLOOM_TAU_SEC)),
    fruiting: clamp01(ease(item.fruiting, fruitingTarget, dt, BLOOM_TAU_SEC)),
  };
  next.visitors = visitorsFor(next, spec, world);
  return next;
}

/**
 * Whether the ground still holds an item that is already there. Lava, sea, snow or rock
 * arriving under it puts it to sleep. A shift in how wet the bank is does not.
 */
function siteAwake(kind: PlacedKind, site: PlaceSite): boolean {
  const spec = PLACED_SPECS[kind];
  if (site.lavaRing < MIN_LAVA_RING || isMarineBiome(site.cover)) return false;
  if (spec.type === 'structure') return site.ground !== 'molten_lava' && site.ground !== 'snow';
  if (spec.speciesId && !groundSupportsFlora(site.ground, FLORA_SPECIES_SPECS[spec.speciesId].layer)) {
    return false;
  }
  return spec.grounds.includes(site.ground);
}

/**
 * Bring the layer up to `session.simTime`. Live play calls it about once a second. A long
 * time away is one call with the whole gap, and gives the plant the same growth as many
 * short ones would.
 */
export function settlePlayerLayer(session: GameSession, options?: { force?: boolean }): GameSession {
  const layer = session.playerLayer;
  if (!layer) return session;
  const dt = session.simTime - layer.settledAt;
  if (layer.items.length === 0) {
    // An empty layer is left alone on a live step. The clock is set when something is placed.
    return options?.force && dt !== 0
      ? { ...session, playerLayer: { ...layer, settledAt: session.simTime } }
      : session;
  }
  if (!options?.force && dt < SETTLE_INTERVAL_SEC && dt >= 0) return session;
  const elapsed = Math.max(0, dt);
  const dietTarget = dietVitality(session.effectiveAttributes ?? session.attributes);
  const world = readWorld(session);
  return {
    ...session,
    playerLayer: {
      ...layer,
      items: layer.items.map((item) => settleItem(session, item, elapsed, dietTarget, world)),
      settledAt: session.simTime,
    },
  };
}

/** Place an item if the worker's own check allows it. The session is returned unchanged when it does not. */
export function placeItem(
  session: GameSession,
  kind: unknown,
  gridX: number,
  gridY: number,
  allowance: PlaceAllowance,
): { session: GameSession; verdict: PlaceVerdict; item: PlacedItem | null } {
  const verdict = canPlace(session, kind, gridX, gridY, allowance);
  if (!verdict.ok || !isPlacedKind(kind)) return { session, verdict, item: null };
  const settled = settlePlayerLayer(session, { force: true });
  const layer = settled.playerLayer ?? emptyPlayerLayer(session.simTime);
  const spec = PLACED_SPECS[kind];
  const fresh: PlacedItem = {
    id: `pl-${layer.nextSeq}`,
    kind,
    gridX,
    gridY,
    placedAtSimTime: session.simTime,
    growth: spec.startGrowth,
    vitality:
      spec.type === 'structure' ? 1 : dietVitality(session.effectiveAttributes ?? session.attributes),
    flowering: 0,
    fruiting: 0,
    visitors: 0,
  };
  const withItem: GameSession = {
    ...settled,
    playerLayer: {
      items: [...layer.items, fresh],
      nextSeq: layer.nextSeq + 1,
      settledAt: session.simTime,
    },
  };
  const next = settlePlayerLayer(withItem, { force: true });
  return { session: next, verdict, item: next.playerLayer?.items.find((i) => i.id === fresh.id) ?? fresh };
}

export function removePlaced(session: GameSession, id: string): GameSession {
  const layer = session.playerLayer;
  if (!layer || !layer.items.some((item) => item.id === id)) return session;
  return { ...session, playerLayer: { ...layer, items: layer.items.filter((item) => item.id !== id) } };
}

/** Prefix of the stand ids the renderer is handed for placed plantings. */
export const PLACED_STAND_PREFIX = 'placed:';

/**
 * Placed plantings as stands, so the flora renderer draws them in the batches it already
 * has for those species. These are for drawing only and are never added to the world's stands.
 */
export function placedStands(layer: PlayerLayer | undefined, terrain: TerrainGrid): FloraStand[] {
  if (!layer) return [];
  const stands: FloraStand[] = [];
  for (const item of layer.items) {
    const spec = PLACED_SPECS[item.kind];
    if (spec.type !== 'planting' || !spec.speciesId) continue;
    const idx = tileIndex(terrain, item.gridX, item.gridY);
    const tile = idx >= 0 ? terrain.tiles[idx] : undefined;
    if (!tile) continue;
    stands.push(
      createFloraStand({
        id: `${PLACED_STAND_PREFIX}${item.id}`,
        speciesId: spec.speciesId,
        tile,
        growth: item.growth,
        // A dormant plant is still drawn, bare and dull. The renderer drops a stand at zero health.
        health: 0.12 + 0.88 * item.vitality,
        flowering: item.flowering,
        fruiting: item.fruiting,
        age: 0,
      }),
    );
  }
  return stands;
}

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A saved layer made safe to run: known kinds, tiles on the patch, one item a tile. */
export function sanitizePlayerLayer(
  raw: unknown,
  terrain: TerrainGrid,
  simTime: number,
): PlayerLayer | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const blob = raw as { items?: unknown; nextSeq?: unknown; settledAt?: unknown };
  if (!Array.isArray(blob.items)) return undefined;
  const items: PlacedItem[] = [];
  const takenTiles = new Set<number>();
  const takenIds = new Set<string>();
  let highestSeq = 0;
  for (const entry of blob.items) {
    if (items.length >= MAX_PLACED_ITEMS) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const item = entry as Partial<Record<keyof PlacedItem, unknown>>;
    if (!isPlacedKind(item.kind) || typeof item.id !== 'string') continue;
    const match = /^pl-(\d{1,9})$/.exec(item.id);
    if (!match || takenIds.has(item.id)) continue;
    const idx = tileIndex(terrain, item.gridX as number, item.gridY as number);
    if (idx < 0 || takenTiles.has(idx)) continue;
    takenTiles.add(idx);
    takenIds.add(item.id);
    highestSeq = Math.max(highestSeq, Number(match[1]));
    const spec = PLACED_SPECS[item.kind];
    items.push({
      id: item.id,
      kind: item.kind,
      gridX: item.gridX as number,
      gridY: item.gridY as number,
      placedAtSimTime: Math.max(0, finite(item.placedAtSimTime, simTime)),
      growth: spec.type === 'structure' ? 1 : Math.max(spec.startGrowth, clamp01(finite(item.growth, 0))),
      vitality: clamp01(finite(item.vitality, 0)),
      flowering: clamp01(finite(item.flowering, 0)),
      fruiting: clamp01(finite(item.fruiting, 0)),
      visitors: Math.min(3, Math.max(0, Math.floor(finite(item.visitors, 0)))),
    });
  }
  return {
    items,
    nextSeq: Math.max(highestSeq + 1, Math.floor(finite(blob.nextSeq, 1))),
    settledAt: Math.min(simTime, Math.max(0, finite(blob.settledAt, simTime))),
  };
}

/** A copy that shares nothing with the session, for the picture and the save. */
export function copyPlayerLayer(layer: PlayerLayer): PlayerLayer {
  return {
    items: layer.items.map((item) => ({
      id: item.id,
      kind: item.kind,
      gridX: item.gridX,
      gridY: item.gridY,
      placedAtSimTime: item.placedAtSimTime,
      growth: item.growth,
      vitality: item.vitality,
      flowering: item.flowering,
      fruiting: item.fruiting,
      visitors: item.visitors,
    })),
    nextSeq: layer.nextSeq,
    settledAt: layer.settledAt,
  };
}
