import { afterEach, describe, expect, it } from 'vitest';

import { createSession, LAND_FAUNA_HEAD_COUNT, LAND_FAUNA_SPECIES, type LandFaunaId } from '../sim';
import { createAnimalSystem, type AnimalSystem, type GlobalFaunaPlace } from './animals';
import { createTerrainField } from './terrain';

const SEED = 20261128;
const DRAWN_CAP = 145;
/** The five places the camera looks from: home, 40° east, 80° north, the far side, 120° west. */
const VIEWS: readonly (readonly [string, number, number, number])[] = [
  ['home', 0, 1, 0],
  ['east 40°', 0.643, 0.766, 0],
  ['north 80°', 0, 0.174, 0.985],
  ['far side', 0, -1, 0],
  ['west 120°', -0.866, -0.5, 0],
];
const NEWER = new Set<string>(LAND_FAUNA_SPECIES);
const HEAD_COUNT_AS_SHIPPED = { ...LAND_FAUNA_HEAD_COUNT };

function withHeadCounts(count: (id: LandFaunaId) => number): void {
  for (const id of LAND_FAUNA_SPECIES) LAND_FAUNA_HEAD_COUNT[id] = count(id);
}

function globeFor(withNewcomersAtHome: boolean): AnimalSystem {
  const session = createSession(SEED);
  const entities = withNewcomersAtHome
    ? session.state.entities
    : session.state.entities.filter((e) => !NEWER.has(e.speciesId));
  const system = createAnimalSystem({
    seed: session.worldSeed,
    terrain: createTerrainField(session.worldSeed, session.state.terrain),
    enableGlobalBiosphere: true,
    maxAgents: 512,
  });
  system.syncEntities(entities, { immediate: true });
  return Object.assign(system, {
    settleAt(x: number, y: number, z: number) {
      system.setViewAnchorNormal(x, y, z);
      for (let i = 0; i < 40; i += 1) {
        system.update(0.05, false);
        system.syncEntities(entities);
      }
    },
  });
}

type Globe = AnimalSystem & { settleAt: (x: number, y: number, z: number) => void };

const founding = (places: GlobalFaunaPlace[]) => places.filter((p) => !p.newcomer);
const placeKey = (p: GlobalFaunaPlace) => `${p.id}@${p.home.map((v) => v.toFixed(6)).join(',')}`;
const nearness = (p: GlobalFaunaPlace, view: readonly [string, number, number, number]) => {
  const len = Math.hypot(view[1], view[2], view[3]);
  return (p.at[0] * view[1] + p.at[1] * view[2] + p.at[2] * view[3]) / len;
};

describe('far-off places of the newer land animals', () => {
  afterEach(() => withHeadCounts((id) => HEAD_COUNT_AS_SHIPPED[id]));
  // A turn for the test runner after each test, so a slow machine still reports in.
  afterEach(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

  it('leaves every founding place where it was, with the newcomers switched on or off', () => {
    const switchedOn = globeFor(true).globalFaunaPlaces();
    withHeadCounts(() => 0);
    const switchedOff = globeFor(false).globalFaunaPlaces();

    expect(switchedOff.filter((p) => p.newcomer)).toEqual([]);
    expect(founding(switchedOn).length).toBeGreaterThan(2000);
    expect(founding(switchedOn).map(placeKey)).toEqual(founding(switchedOff).map(placeKey));
    expect(founding(switchedOn).map((p) => p.speciesId)).toEqual(founding(switchedOff).map((p) => p.speciesId));
  });

  it('gives a newer animal places on dry land, at most nine to a cell, and none to one that is switched off', () => {
    withHeadCounts((id) => (id === 'boar' || id === 'tortoise' ? 0 : HEAD_COUNT_AS_SHIPPED[id]));
    const globe = globeFor(true);
    const places = globe.globalFaunaPlaces().filter((p) => p.newcomer);
    const perCell = new Map<string, number>();
    for (const p of places) {
      const cell = p.id.split(':')[1]!;
      perCell.set(cell, (perCell.get(cell) ?? 0) + 1);
      const ground = globe.terrain.sampleAtDirection(p.home[0], p.home[1], p.home[2]);
      expect(ground.height, p.id).toBeGreaterThan(globe.terrain.waterLevel);
    }
    expect(Math.max(...perCell.values())).toBeLessThanOrEqual(9);
    const species = new Set(places.map((p) => p.speciesId));

    expect(places.length).toBeGreaterThan(100);
    expect(species.has('boar')).toBe(false);
    expect(species.has('tortoise')).toBe(false);
    expect(species.size).toBe(LAND_FAUNA_SPECIES.length - 2);
    for (const p of places) expect(NEWER.has(p.speciesId)).toBe(true);
  });

  it('draws a world from before the newcomers exactly as it was, at every view', () => {
    const older = globeFor(false) as Globe;
    withHeadCounts(() => 0);
    const before = globeFor(false) as Globe;
    for (const view of VIEWS) {
      older.settleAt(view[1], view[2], view[3]);
      before.settleAt(view[1], view[2], view[3]);
      const shown = (g: Globe) => g.globalFaunaPlaces().filter((p) => p.onShow).map(placeKey).sort();
      expect(shown(older), view[0]).toEqual(shown(before));
      expect(older.globalFaunaPlaces().some((p) => p.newcomer && (p.enabled || p.onShow)), view[0]).toBe(false);
    }
  });

  it('only ever drops the farthest animals at the cap on far-off animals', () => {
    const globe = globeFor(true) as Globe;
    const older = globeFor(false) as Globe;
    let newcomersSeen = 0;
    for (const view of VIEWS) {
      globe.settleAt(view[1], view[2], view[3]);
      older.settleAt(view[1], view[2], view[3]);
      const places = globe.globalFaunaPlaces().filter((p) => p.enabled);
      const shown = places.filter((p) => p.onShow);
      const newcomersShown = shown.filter((p) => p.newcomer);
      newcomersSeen += newcomersShown.length;
      // What the cap left out: founding animals standing by, and newer ones near enough to show.
      const leftOut = places.filter(
        (p) => !p.onShow && (p.standingBy || (p.newcomer && nearness(p, view) >= 0.86)),
      );

      expect(shown.length, view[0]).toBe(DRAWN_CAP);
      expect(leftOut.length, view[0]).toBeGreaterThan(0);
      const farthestShown = Math.min(...shown.map((p) => nearness(p, view)));
      const nearestLeftOut = Math.max(...leftOut.map((p) => nearness(p, view)));
      // An animal left out is never nearer than one that is drawn, give or take the
      // margin that stops two at the same distance trading places.
      expect(nearestLeftOut, view[0]).toBeLessThanOrEqual(farthestShown + 0.006);

      // The founding animals on show are ones the older world shows too: a newcomer costs
      // one founding animal its turn and moves none.
      const shownBefore = new Set(older.globalFaunaPlaces().filter((p) => p.onShow).map((p) => p.id));
      const foundersShown = shown.filter((p) => !p.newcomer);
      expect(shownBefore.size, view[0]).toBe(DRAWN_CAP);
      for (const p of foundersShown) expect(shownBefore.has(p.id), `${view[0]} ${p.id}`).toBe(true);
      expect(shownBefore.size - foundersShown.length, view[0]).toBe(newcomersShown.length);
    }
    expect(newcomersSeen).toBeGreaterThan(20);
  });
});
