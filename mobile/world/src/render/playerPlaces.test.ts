import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  MAX_PLACED_ITEMS,
  PLACED_KINDS,
  PLACED_SPECS,
  PLACED_STAND_PREFIX,
  canPlace,
  createSession,
  describeSite,
  placeItem,
  placedStands,
  type GameSession,
  type PlaceAllowance,
  type PlacedItem,
  type PlacedKind,
} from '../sim';
import { createFloraSystem } from './floraSystem';
import {
  MAX_VISITORS,
  createPlayerPlaces,
  drawnGroundAtTile,
  isStructureKind,
  structurePrototype,
  type StructureKind,
} from './playerPlaces';
import { createTerrainField } from './terrain';

const EVERYTHING: PlaceAllowance = { places: MAX_PLACED_ITEMS, kinds: PLACED_KINDS };
const STRUCTURES = PLACED_KINDS.filter((kind) => isStructureKind(kind)) as StructureKind[];

function place(session: GameSession, kind: PlacedKind): GameSession {
  const { width, height } = session.state.terrain;
  for (let gridY = 0; gridY < height; gridY += 1) {
    for (let gridX = 0; gridX < width; gridX += 1) {
      if (canPlace(session, kind, gridX, gridY, EVERYTHING).ok) {
        return placeItem(session, kind, gridX, gridY, EVERYTHING).session;
      }
    }
  }
  throw new Error(`no spot for ${kind}`);
}

function scene(session: GameSession) {
  const terrain = createTerrainField(session.worldSeed, session.state.terrain);
  return { terrain, places: createPlayerPlaces({ terrain }) };
}

function withItems(session: GameSession, change: (item: PlacedItem) => PlacedItem): GameSession {
  return { ...session, playerLayer: { ...session.playerLayer!, items: session.playerLayer!.items.map(change) } };
}

describe('the shapes of placed structures', () => {
  it('builds every structure as one small flat-coloured shape standing on the ground', () => {
    expect(STRUCTURES).toHaveLength(7);
    for (const kind of STRUCTURES) {
      const geometry = structurePrototype(kind);
      const position = geometry.getAttribute('position');
      expect(geometry.getAttribute('color').count, kind).toBe(position.count);
      expect(geometry.getAttribute('uv'), kind).toBeUndefined();
      expect(geometry.index, kind).toBeNull();
      expect(position.count / 3, kind).toBeLessThanOrEqual(260);
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      expect(box.max.y, kind).toBeGreaterThan(0.9);
      expect(box.max.y, kind).toBeLessThan(7.5);
      // Only a jetty's posts go below the ground line, into the water.
      expect(box.min.y, kind).toBeGreaterThanOrEqual(kind === 'jetty' ? -1.2 : -0.1);
      expect(structurePrototype(kind)).toBe(geometry);
    }
  });

  it('keeps twelve of the heaviest structure under five thousand triangles', () => {
    const heaviest = Math.max(...STRUCTURES.map((kind) => structurePrototype(kind).getAttribute('position').count / 3));
    expect(heaviest * MAX_PLACED_ITEMS).toBeLessThan(5000);
  });
});

describe('drawing what was placed', () => {
  it('draws every structure in one mesh, and nothing for plantings', () => {
    let session = createSession(20261128);
    for (const kind of STRUCTURES) session = place(session, kind);
    session = place(session, 'oak-sapling');
    const { places } = scene(session);
    places.sync(session.playerLayer, session.state.terrain);
    expect(places.getStats()).toMatchObject({ structures: 7, rebuilds: 1 });
    const meshes = places.group.children.filter((child) => child.name === 'placedStructures');
    expect(meshes).toHaveLength(1);
    const expected = STRUCTURES.reduce((sum, kind) => sum + structurePrototype(kind).getAttribute('position').count / 3, 0);
    expect(places.getStats().structureTriangles).toBe(expected);
    // Structures, visitors and the marker: three things to draw at most.
    expect(places.group.children.length).toBeLessThanOrEqual(3);
  });

  it('stands each structure on its own tile of the globe', () => {
    const session = place(createSession(20261128), 'stone-cairn');
    const { places, terrain } = scene(session);
    places.sync(session.playerLayer, session.state.terrain);
    const item = session.playerLayer!.items[0]!;
    const tile = session.state.terrain.tiles[item.gridY * session.state.terrain.width + item.gridX]!;
    const dir = terrain.directionFromCoords(tile.x * terrain.horizontalScale, tile.z * terrain.horizontalScale);
    const ground = terrain.pointFromDirection(dir.x, dir.y, dir.z, terrain.heightAtDirection(dir.x, dir.y, dir.z));
    const mesh = places.group.children.find((child) => child.name === 'placedStructures') as THREE.Mesh;
    const sphere = mesh.geometry.boundingSphere!;
    expect(sphere.center.distanceTo(ground)).toBeLessThan(1.6);
    expect(sphere.radius).toBeLessThan(1.6);
  });

  it('rebuilds the mesh only when a structure comes, goes or falls asleep', () => {
    let session = place(place(createSession(20261128), 'stone-cairn'), 'oak-sapling');
    const { places } = scene(session);
    places.sync(session.playerLayer, session.state.terrain);
    places.sync(session.playerLayer, session.state.terrain);
    // A planting growing or wilting is the flora renderer's business.
    places.sync(withItems(session, (item) => ({ ...item, growth: 1, vitality: item.kind === 'oak-sapling' ? 0.1 : 1 })).playerLayer, session.state.terrain);
    expect(places.getStats().rebuilds).toBe(1);

    session = place(session, 'log-pile');
    places.sync(session.playerLayer, session.state.terrain);
    expect(places.getStats()).toMatchObject({ structures: 2, rebuilds: 2 });

    const asleep = withItems(session, (item) => (item.kind === 'log-pile' ? { ...item, vitality: 0 } : item));
    places.sync(asleep.playerLayer, session.state.terrain);
    expect(places.getStats()).toMatchObject({ structures: 1, rebuilds: 3 });

    places.sync(undefined, session.state.terrain);
    expect(places.getStats()).toMatchObject({ structures: 0, structureTriangles: 0, rebuilds: 4 });
    expect(places.group.children.some((child) => child.name === 'placedStructures')).toBe(false);
  });

  it('draws visitors only where the layer says they are, and never more than thirty-six', () => {
    let session = place(place(createSession(20261128), 'beehive'), 'nest-box');
    const { places } = scene(session);
    places.sync(withItems(session, (item) => ({ ...item, visitors: 0 })).playerLayer, session.state.terrain);
    places.update(1, false);
    expect(places.getStats().visitors).toBe(0);

    session = withItems(session, (item) => ({ ...item, visitors: item.kind === 'beehive' ? 3 : 1 }));
    places.sync(session.playerLayer, session.state.terrain);
    places.update(1, false);
    expect(places.getStats().visitors).toBe(4);

    const crowd = {
      ...session.playerLayer!,
      items: Array.from({ length: 20 }, (_, i) => ({ ...session.playerLayer!.items[0]!, id: `pl-${i + 10}`, visitors: 3 })),
    };
    places.sync(crowd, session.state.terrain);
    places.update(2, false);
    expect(places.getStats().visitors).toBe(MAX_VISITORS);

    places.sync(undefined, session.state.terrain);
    places.update(3, false);
    expect(places.getStats().visitors).toBe(0);
  });

  it('moves visitors with time, and holds them still when motion is reduced', () => {
    const session = withItems(place(createSession(20261128), 'beehive'), (item) => ({ ...item, visitors: 3 }));
    const { places } = scene(session);
    places.sync(session.playerLayer, session.state.terrain);
    const mesh = places.group.children.find((child) => child.name === 'placedVisitors') as THREE.InstancedMesh;
    const read = () => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(0, matrix);
      return matrix.elements.slice();
    };
    places.update(1, false);
    const first = read();
    places.update(1.4, false);
    expect(read()).not.toEqual(first);
    places.update(1, true);
    const still = read();
    places.update(9, true);
    expect(read()).toEqual(still);
    expect(places.getStats().visitors).toBe(3);
  });

  it('shows the marker on the tile being considered, green for a good spot', () => {
    const session = createSession(20261128);
    const { places } = scene(session);
    places.setMarker({ gridX: 10, gridY: 12, ok: true });
    // Nothing to stand it on until a picture of the world has arrived.
    expect(places.getStats().markerVisible).toBe(false);
    places.sync(undefined, session.state.terrain);
    const marker = places.group.children.find((child) => child.name === 'placingMarker') as THREE.Mesh;
    const material = marker.material as THREE.MeshBasicMaterial;

    places.setMarker({ gridX: 10, gridY: 12, ok: true });
    expect(places.getStats().markerVisible).toBe(true);
    const good = material.color.getHex();
    const at = marker.position.clone();
    places.setMarker({ gridX: 11, gridY: 12, ok: false });
    expect(material.color.getHex()).not.toBe(good);
    expect(marker.position.distanceTo(at)).toBeGreaterThan(2);
    expect(marker.position.distanceTo(at)).toBeLessThan(6);

    places.setMarker({ gridX: -1, gridY: -1, ok: false });
    expect(places.getStats().markerVisible).toBe(false);
    places.setMarker({ gridX: 10, gridY: 12, ok: true });
    places.setMarker(null);
    expect(places.getStats().markerVisible).toBe(false);
  });
});

describe('the ground as drawn', () => {
  it('is the tile’s own ground nearly everywhere, and scree or snow where a mountain is sculpted over it', () => {
    const session = createSession(20261128);
    const grid = session.state.terrain;
    const terrain = createTerrainField(session.worldSeed, grid);
    let same = 0;
    const sculpted: Record<string, number> = {};
    for (const tile of grid.tiles) {
      const own = describeSite(session, tile.gx, tile.gy)!.ground;
      const drawn = drawnGroundAtTile(terrain, grid, tile.gx, tile.gy)!;
      if (drawn === own) same += 1;
      else sculpted[`${own}->${drawn}`] = (sculpted[`${own}->${drawn}`] ?? 0) + 1;
    }
    expect(same).toBeGreaterThan(grid.tiles.length * 0.95);
    // The cases placing has to refuse: turf and forest floor in the grid, rock in the scene.
    expect(Object.keys(sculpted).sort()).toEqual(['bare_rock->snow', 'forest_litter->scree', 'turf->scree']);
    expect(drawnGroundAtTile(terrain, grid, -1, 0)).toBeNull();
    expect(drawnGroundAtTile(terrain, grid, 0, grid.height)).toBeNull();
  });
});

describe('placed plantings in the flora renderer', () => {
  it('draws each one as a stand of a species already in its batches, adding no species', () => {
    let session = createSession(20261128);
    const plantings = PLACED_KINDS.filter((kind) => PLACED_SPECS[kind].type === 'planting');
    for (const kind of plantings) session = place(session, kind);
    const terrain = createTerrainField(session.worldSeed, session.state.terrain);
    const flora = createFloraSystem({ seed: session.worldSeed, terrain });

    flora.syncStands(session.state.floraStands, { immediate: true });
    const speciesBefore = flora.getActiveSpeciesIds().length;
    const standsBefore = flora.getVisibleStandCount();

    const placed = placedStands(session.playerLayer, session.state.terrain);
    expect(placed).toHaveLength(plantings.length);
    flora.syncStands([...placed, ...session.state.floraStands], { immediate: true });
    flora.update(0.016, 1, true);

    expect(flora.getActiveSpeciesIds().length).toBe(speciesBefore);
    expect(flora.getVisibleStandCount()).toBe(standsBefore + plantings.length);
    for (const stand of placed) {
      expect(stand.id.startsWith(PLACED_STAND_PREFIX)).toBe(true);
      expect(flora.getStandPlacement(stand.id), stand.id).toBeDefined();
    }
  });
});
