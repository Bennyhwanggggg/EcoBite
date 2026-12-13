import type { PlaceAllowance, PlacedItemSnapshot, PlacingSpot } from '../bridge/messages';
import { MAX_PLACES, placesFor, RANKS, UNLOCKS, type Unlock } from './catalog';
import { rankIndex, totalRings } from './progressionModel';
import type { ProgressionState } from './types';

/**
 * Placing what was earned, as the app shell sees it: what the Journal allows, how a
 * spot and a placed item are worded, and what the Places sheet lists. The rules for
 * where an item can go are the world's. This only words its answers.
 */

/** An item the player can hold and put in the world. Its id is the world's name for it. */
export type Placeable = Unlock & { effect: { type: 'place'; kind: 'planting' | 'structure' } };

export function isPlaceable(unlock: Unlock): unlock is Placeable {
  return unlock.effect.type === 'place';
}

export function findPlaceable(kind: string): Placeable | null {
  const unlock = UNLOCKS.find((u) => u.id === kind);
  return unlock && isPlaceable(unlock) ? unlock : null;
}

/** What the journal lets the player place right now. Sent with every request to the world. */
export function placeAllowance(state: ProgressionState): PlaceAllowance {
  const index = rankIndex(state);
  return {
    places: placesFor(totalRings(state)),
    kinds: UNLOCKS.filter((unlock) => isPlaceable(unlock) && unlock.rank <= index).map((unlock) => unlock.id),
  };
}

const GROUND_NAMES: Record<string, string> = {
  molten_lava: 'open lava',
  basalt: 'fresh basalt',
  ash_scree: 'volcanic ash',
  pioneer_scrub: 'young scrub',
  dry_earth: 'dry earth',
  sand: 'sand',
  mud: 'mud',
  shingle: 'shingle',
  turf: 'turf',
  meadow_loam: 'meadow soil',
  forest_litter: 'forest floor',
  alpine_turf: 'alpine turf',
  scree: 'scree',
  bare_rock: 'bare rock',
  snow: 'snow',
  lake_silt: 'a lake bed',
  shelf_sand: 'the sea floor',
  reef_limestone: 'the sea floor',
  kelp_rock: 'the sea floor',
  abyssal_ooze: 'the sea floor',
};

const REGION_NAMES: Record<string, string> = {
  temperate: 'temperate',
  japanese_temperate: 'Japanese',
  australian: 'Australian',
  tropical: 'tropical',
  desert: 'desert',
};

function groundName(ground: string | undefined): string {
  return (ground && GROUND_NAMES[ground]) || 'this ground';
}

/** "An oak sapling", "A jetty". */
function withArticle(name: string): string {
  const rest = name.charAt(0).toLowerCase() + name.slice(1);
  return `${/^[aeiou]/i.test(name) ? 'An' : 'A'} ${rest}`;
}

export type SpotLine = {
  ok: boolean;
  text: string;
};

/**
 * What the placing bar says about the spot under the marker. `spot` is null until
 * the world has answered.
 */
export function describeSpot(spot: PlacingSpot | null): SpotLine {
  if (!spot) return { ok: false, text: 'Finding the spot under the marker.' };
  const name = findPlaceable(spot.kind)?.name ?? 'This item';
  const a = withArticle(name);
  const lower = a.charAt(0).toLowerCase() + a.slice(1);
  if (spot.ok) return { ok: true, text: `Good spot: ${groundName(spot.ground)}.` };
  switch (spot.reason) {
    case 'outside-patch':
      return { ok: false, text: 'This is outside your home patch. Pan back toward home.' };
    case 'occupied':
      return { ok: false, text: 'Something is already placed here.' };
    case 'near-lava':
      return { ok: false, text: 'Too close to open lava.' };
    case 'sea':
      return { ok: false, text: 'This is the sea.' };
    case 'cannot-root':
      return { ok: false, text: `${a} cannot root in ${groundName(spot.ground)}.` };
    case 'wrong-ground':
      return { ok: false, text: `${a} does not go on ${groundName(spot.ground)}.` };
    case 'too-wet':
      return { ok: false, text: `Too wet here for ${lower}.` };
    case 'too-dry':
      return { ok: false, text: `Too dry here for ${lower}. It needs wet ground by fresh water.` };
    case 'wrong-region': {
      const region = spot.region ? REGION_NAMES[spot.region] : undefined;
      return {
        ok: false,
        text: region
          ? `${a} does not grow in the ${region} part of your world.`
          : `${a} does not grow in this part of your world.`,
      };
    }
    case 'needs-water-edge':
      return { ok: false, text: `${a} needs water beside it.` };
    case 'needs-sea-edge':
      return { ok: false, text: `${a} needs the sea beside it.` };
    case 'no-places-left':
      return { ok: false, text: 'All your places are in use. Remove something first.' };
    default:
      return { ok: false, text: `${name} is not unlocked yet.` };
  }
}

/** At or above this a planting is thriving. At or below {@link WILTING} it has stopped growing. */
const THRIVING = 0.6;
const WILTING = 0.3;

const TREES = new Set(['birch-sapling', 'oak-sapling', 'pine-sapling', 'willow']);

const VISITOR_LINES: Record<string, { here: string; away: string }> = {
  'wildflower-patch': { here: 'Butterflies are visiting', away: 'No butterflies yet' },
  'reed-bed': { here: 'Dragonflies are hunting here', away: 'No dragonflies yet' },
  'nest-box': { here: 'A songbird has moved in', away: 'Empty for now' },
  beehive: { here: 'Bees are working', away: 'Quiet for now' },
};

/** How a placed item is doing, in a few words: its size, its state, and any visitors. */
export function describePlaced(item: PlacedItemSnapshot): string {
  const placeable = findPlaceable(item.kind);
  const parts: string[] = [];
  if (placeable?.effect.kind === 'planting') {
    const tree = TREES.has(item.kind);
    parts.push(
      item.growth >= 1
        ? 'Full grown'
        : item.growth >= 0.45
          ? tree
            ? 'Young tree'
            : 'Growing'
          : tree
            ? 'Sapling'
            : 'Newly planted',
    );
    parts.push(
      item.vitality <= 0
        ? 'Dormant'
        : item.vitality >= THRIVING
          ? 'Thriving'
          : item.vitality > WILTING
            ? 'Holding on'
            : 'Wilting',
    );
  } else if (item.vitality <= 0) {
    parts.push('Out of sight for now');
  } else if (!VISITOR_LINES[item.kind]) {
    parts.push('Standing');
  }
  const visitors = VISITOR_LINES[item.kind];
  if (visitors && item.vitality > 0) parts.push(item.visitors > 0 ? visitors.here : visitors.away);
  return parts.join(' · ');
}

export type PlacedRow = {
  id: string;
  kind: string;
  name: string;
  status: string;
  /** A planting that has stopped growing or gone dormant, so the row can say why. */
  struggling: boolean;
  accessibilityLabel: string;
};

export type PlaceableRow = {
  kind: string;
  name: string;
  blurb: string;
  kindLabel: string;
  /** "Seed Sower, 2 rings". */
  rankLabel: string;
  /** The rank that unlocks it, as an index into the ranks. */
  rank: number;
  accessibilityLabel: string;
};

export type PlacesModel = {
  rankName: string;
  used: number;
  places: number;
  maxPlaces: number;
  /** A place is free, so an unlocked item can be placed. */
  canPlace: boolean;
  /** One line under the title: how many places are in use, or how the first is earned. */
  summary: string;
  inWorld: PlacedRow[];
  ready: PlaceableRow[];
  locked: PlaceableRow[];
  unlocked: number;
  total: number;
};

function kindLabel(unlock: Unlock): string {
  if (unlock.effect.type === 'species') return 'Species';
  return unlock.effect.kind === 'planting' ? 'Planting' : 'Structure';
}

function rings(n: number): string {
  return `${n} ${n === 1 ? 'ring' : 'rings'}`;
}

/** The Places sheet: what is in the world, what is ready to place, and what is still locked. */
export function buildPlacesModel(
  state: ProgressionState,
  placed: readonly PlacedItemSnapshot[],
): PlacesModel {
  const index = rankIndex(state);
  const places = placesFor(totalRings(state));
  const rows = UNLOCKS.map((unlock) => {
    const rank = RANKS[unlock.rank]!;
    const label = kindLabel(unlock);
    const rankLabel = `${rank.name}, ${rings(rank.rings)}`;
    const earned = unlock.rank <= index;
    return {
      earned,
      row: {
        kind: unlock.id,
        name: unlock.name,
        blurb: unlock.blurb,
        kindLabel: label,
        rankLabel,
        rank: unlock.rank,
        accessibilityLabel: earned
          ? `${unlock.name}, ${label}, unlocked. ${unlock.blurb}`
          : `${unlock.name}, ${label}, locked until ${rankLabel}. ${unlock.blurb}`,
      } satisfies PlaceableRow,
    };
  });
  const inWorld = placed.map((item): PlacedRow => {
    const name = findPlaceable(item.kind)?.name ?? 'Placed item';
    const status = describePlaced(item);
    const planting = findPlaceable(item.kind)?.effect.kind === 'planting';
    return {
      id: item.id,
      kind: item.kind,
      name,
      status,
      struggling: planting && item.vitality <= WILTING,
      accessibilityLabel: `${name}: ${status.replace(/ · /g, ', ')}`,
    };
  });
  const used = inWorld.length;
  const summary =
    places === 0
      ? 'Your first rank gives you a place in your world to fill.'
      : `${used} of ${places} ${places === 1 ? 'place' : 'places'} in use.`;
  return {
    rankName: RANKS[index]!.name,
    used,
    places,
    maxPlaces: MAX_PLACES,
    canPlace: used < places,
    summary,
    inWorld,
    ready: rows.filter((entry) => entry.earned).map((entry) => entry.row),
    locked: rows.filter((entry) => !entry.earned).map((entry) => entry.row),
    unlocked: rows.filter((entry) => entry.earned).length,
    total: rows.length,
  };
}
