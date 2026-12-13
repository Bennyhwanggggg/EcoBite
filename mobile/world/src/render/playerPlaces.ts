/**
 * What the player has placed, drawn.
 *
 * Plantings are not drawn here: they are stands of species the world already grows, so
 * they ride in the flora batches. This file draws the rest in three draw calls at most:
 * every structure merged into one mesh, every visitor in one instanced mesh, and the
 * marker that shows the spot while the player is choosing one.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { isFreshwaterBiome, isMarineBiome } from '../sim/marineWater';
import {
  PLACED_SPECS,
  type PlacedItem,
  type PlacedKind,
  type PlacedVisitor,
  type PlayerLayer,
} from '../sim/playerLayer';
import type { TerrainGrid } from '../sim/types';
import type { GroundType } from '../environment/rules';
import { Palette, RENDER_HORIZONTAL_SCALE } from './palette';
import { computeSphereTangentBasis, orientOnSphereDirection } from './sphereMath';
import type { TerrainField } from './terrain';

export type StructureKind = Exclude<
  PlacedKind,
  | 'wildflower-patch'
  | 'birch-sapling'
  | 'oak-sapling'
  | 'pine-sapling'
  | 'berry-bush'
  | 'reed-bed'
  | 'willow'
>;

const Wood = {
  plank: 0xa98258,
  dark: Palette.trunk,
  pale: 0xd9c39a,
  thatch: 0xb9a56a,
  paint: 0xf1ece0,
  band: 0xc8452e,
  lamp: 0xffd77a,
  roof: 0x3d4b57,
} as const;

/** One flat-coloured part, without the attributes a merged vertex-colour mesh has no use for. */
function part(
  geometry: THREE.BufferGeometry,
  hex: number,
  place?: (geo: THREE.BufferGeometry) => void,
): THREE.BufferGeometry {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  if (geo !== geometry) geometry.dispose();
  place?.(geo);
  geo.deleteAttribute('uv');
  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color(hex);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = mergeGeometries(parts, false);
  for (const geo of parts) geo.dispose();
  if (!out) throw new Error('structure parts did not merge');
  return out;
}

const BUILDERS: Record<StructureKind, () => THREE.BufferGeometry> = {
  'stone-cairn': () =>
    merged([
      part(new THREE.DodecahedronGeometry(0.62, 0), Palette.rock, (g) => g.scale(1, 0.62, 1).translate(0, 0.3, 0)),
      part(new THREE.DodecahedronGeometry(0.46, 0), Palette.mountainSlate, (g) =>
        g.scale(1, 0.66, 1).rotateY(0.9).translate(0.04, 0.78, -0.03),
      ),
      part(new THREE.DodecahedronGeometry(0.32, 0), Palette.cliffRock, (g) =>
        g.scale(1, 0.7, 1).rotateY(2.1).translate(-0.03, 1.14, 0.02),
      ),
      part(new THREE.DodecahedronGeometry(0.2, 0), Palette.rock, (g) => g.translate(0.02, 1.42, 0)),
    ]),
  'log-pile': () => {
    const log = (x: number, y: number, hex: number, turn: number) =>
      part(new THREE.CylinderGeometry(0.24, 0.26, 1.9, 6), hex, (g) =>
        g.rotateX(Math.PI / 2).rotateY(turn).translate(x, y, 0),
      );
    return merged([
      log(-0.5, 0.25, Palette.trunk, 0.05),
      log(0, 0.25, Palette.deadWood, -0.04),
      log(0.5, 0.25, Palette.trunk, 0.02),
      log(-0.25, 0.68, Palette.deadWood, 0.06),
      log(0.25, 0.68, Palette.trunk, -0.05),
      log(0, 1.1, Palette.deadWood, 0.03),
    ]);
  },
  'nest-box': () =>
    merged([
      part(new THREE.CylinderGeometry(0.07, 0.09, 2.5, 5), Palette.trunk, (g) => g.translate(0, 1.25, 0)),
      part(new THREE.BoxGeometry(0.52, 0.6, 0.46), Wood.plank, (g) => g.translate(0, 2.55, 0.12)),
      part(new THREE.BoxGeometry(0.66, 0.08, 0.62), Wood.roof, (g) => g.rotateX(-0.28).translate(0, 2.9, 0.12)),
      part(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 6), Palette.basalt, (g) =>
        g.rotateX(Math.PI / 2).translate(0, 2.6, 0.36),
      ),
    ]),
  beehive: () =>
    merged([
      part(new THREE.BoxGeometry(0.9, 0.16, 0.9), Palette.trunk, (g) => g.translate(0, 0.28, 0)),
      part(new THREE.CylinderGeometry(0.44, 0.48, 0.34, 8), Wood.thatch, (g) => g.translate(0, 0.53, 0)),
      part(new THREE.CylinderGeometry(0.4, 0.44, 0.3, 8), Wood.pale, (g) => g.translate(0, 0.85, 0)),
      part(new THREE.CylinderGeometry(0.3, 0.4, 0.28, 8), Wood.thatch, (g) => g.translate(0, 1.14, 0)),
      part(new THREE.ConeGeometry(0.3, 0.26, 8), Wood.pale, (g) => g.translate(0, 1.41, 0)),
      part(new THREE.BoxGeometry(0.2, 0.08, 0.06), Palette.basalt, (g) => g.translate(0, 0.46, 0.47)),
    ]),
  jetty: () => {
    // Each post stands 1.1 into the water. The last pair rise above the deck as mooring posts.
    const post = (x: number, z: number, top = 0.6) =>
      part(new THREE.CylinderGeometry(0.09, 0.09, top + 1.1, 5), Palette.trunk, (g) =>
        g.translate(x, (top - 1.1) / 2, z),
      );
    return merged([
      // Runs out along +z, which the layout turns toward the water.
      part(new THREE.BoxGeometry(1.1, 0.1, 4.4), Wood.plank, (g) => g.translate(0, 0.42, 2.0)),
      part(new THREE.BoxGeometry(1.1, 0.03, 0.08), Palette.trunk, (g) => g.translate(0, 0.48, 1.0)),
      part(new THREE.BoxGeometry(1.1, 0.03, 0.08), Palette.trunk, (g) => g.translate(0, 0.48, 2.4)),
      part(new THREE.BoxGeometry(1.1, 0.03, 0.08), Palette.trunk, (g) => g.translate(0, 0.48, 3.6)),
      post(-0.5, 1.0),
      post(0.5, 1.0),
      post(-0.5, 2.6),
      post(0.5, 2.6),
      post(-0.5, 4.1, 1.15),
      post(0.5, 4.1, 1.15),
    ]);
  },
  'lookout-hide': () => {
    const leg = (x: number, z: number) =>
      part(new THREE.CylinderGeometry(0.08, 0.1, 1.5, 5), Palette.trunk, (g) => g.translate(x, 0.75, z));
    return merged([
      leg(-0.8, -0.6),
      leg(0.8, -0.6),
      leg(-0.8, 0.6),
      leg(0.8, 0.6),
      part(new THREE.BoxGeometry(1.9, 0.1, 1.5), Wood.plank, (g) => g.translate(0, 1.5, 0)),
      part(new THREE.BoxGeometry(1.9, 1.0, 0.08), Wood.plank, (g) => g.translate(0, 2.05, -0.7)),
      part(new THREE.BoxGeometry(0.08, 1.0, 1.4), Wood.plank, (g) => g.translate(-0.91, 2.05, 0)),
      part(new THREE.BoxGeometry(0.08, 1.0, 1.4), Wood.plank, (g) => g.translate(0.91, 2.05, 0)),
      part(new THREE.BoxGeometry(1.9, 0.38, 0.08), Wood.plank, (g) => g.translate(0, 1.74, 0.7)),
      part(new THREE.BoxGeometry(2.3, 0.1, 1.9), Wood.thatch, (g) => g.rotateX(0.16).translate(0, 2.72, 0)),
      part(new THREE.BoxGeometry(0.1, 1.5, 0.5), Palette.deadWood, (g) => g.rotateX(0.5).translate(0.5, 0.72, 1.1)),
    ]);
  },
  lighthouse: () =>
    merged([
      part(new THREE.CylinderGeometry(1.2, 1.35, 0.5, 8), Palette.rock, (g) => g.translate(0, 0.25, 0)),
      part(new THREE.CylinderGeometry(0.82, 1.05, 2.0, 8), Wood.paint, (g) => g.translate(0, 1.5, 0)),
      part(new THREE.CylinderGeometry(0.68, 0.82, 1.5, 8), Wood.band, (g) => g.translate(0, 3.25, 0)),
      part(new THREE.CylinderGeometry(0.56, 0.68, 1.5, 8), Wood.paint, (g) => g.translate(0, 4.75, 0)),
      part(new THREE.CylinderGeometry(0.86, 0.86, 0.12, 8), Wood.roof, (g) => g.translate(0, 5.56, 0)),
      part(new THREE.CylinderGeometry(0.42, 0.42, 0.7, 6), Wood.lamp, (g) => g.translate(0, 5.97, 0)),
      part(new THREE.ConeGeometry(0.62, 0.6, 8), Wood.roof, (g) => g.translate(0, 6.62, 0)),
    ]),
};

const prototypes = new Map<StructureKind, THREE.BufferGeometry>();

/** The merged shape of one structure, at the origin with +y up. Built once. */
export function structurePrototype(kind: StructureKind): THREE.BufferGeometry {
  const hit = prototypes.get(kind);
  if (hit) return hit;
  const built = BUILDERS[kind]();
  prototypes.set(kind, built);
  return built;
}

export function isStructureKind(kind: PlacedKind): kind is StructureKind {
  return PLACED_SPECS[kind].type === 'structure';
}

/** Where on a structure its visitor comes to rest, in the structure's own units. */
const PERCH: Partial<Record<PlacedKind, { height: number; radius: number }>> = {
  'nest-box': { height: 2.98, radius: 0 },
  beehive: { height: 1.0, radius: 0.85 },
  'wildflower-patch': { height: 0.7, radius: 0.9 },
  'reed-bed': { height: 1.5, radius: 1.1 },
};

const VISITOR_STYLE: Record<PlacedVisitor, { size: number; colors: readonly number[]; flap: number; speed: number }> = {
  butterfly: { size: 0.3, colors: [0xf2a23c, 0xf4f1e6, 0x7fb4e8], flap: 9, speed: 0.7 },
  dragonfly: { size: 0.34, colors: [0x2fa7a0, 0x3f7fd0], flap: 26, speed: 1.6 },
  bee: { size: 0.14, colors: [0xf1c232], flap: 34, speed: 2.4 },
  songbird: { size: 0.42, colors: [0x8a5a3c], flap: 0, speed: 0 },
};

/** The most visitors drawn at once: twelve items with three each. */
export const MAX_VISITORS = 36;

export type PlacingMarker = {
  gridX: number;
  gridY: number;
  ok: boolean;
};

export type PlayerPlacesStats = {
  structures: number;
  structureTriangles: number;
  visitors: number;
  markerVisible: boolean;
  /** How many times the structure mesh has been rebuilt. */
  rebuilds: number;
};

export type PlayerPlaces = {
  group: THREE.Group;
  /** Take the layer from a picture of the world. Rebuilds only when what is drawn changes. */
  sync: (layer: PlayerLayer | undefined, grid: TerrainGrid) => void;
  update: (elapsedTime: number, reduceMotion: boolean) => void;
  setMarker: (marker: PlacingMarker | null) => void;
  getStats: () => PlayerPlacesStats;
  dispose: () => void;
};

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/** A jetty runs toward the nearest water. Everything else takes a turn of its own from its id. */
function headingFor(item: PlacedItem, grid: TerrainGrid): number {
  if (item.kind === 'jetty') {
    for (const [dx, dy] of [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const) {
      const nx = (item.gridX + dx + grid.width) % grid.width;
      const ny = (item.gridY + dy + grid.height) % grid.height;
      const tile = grid.tiles[ny * grid.width + nx];
      if (tile && (isFreshwaterBiome(tile.biome) || isMarineBiome(tile.biome))) return Math.atan2(dx, dy);
    }
  }
  return hashId(item.id) * Math.PI * 2;
}

type Anchor = {
  item: PlacedItem;
  position: THREE.Vector3;
  east: THREE.Vector3;
  up: THREE.Vector3;
  south: THREE.Vector3;
  phase: number;
};

/**
 * The ground drawn at the centre of a home-patch tile. It is the tile's own ground almost
 * everywhere. On a sculpted mountain flank it is the scree or snow the player sees.
 */
export function drawnGroundAtTile(
  terrain: TerrainField,
  grid: TerrainGrid,
  gridX: number,
  gridY: number,
): GroundType | null {
  const tile = grid.tiles[gridY * grid.width + gridX];
  if (!tile || gridX < 0 || gridY < 0 || gridX >= grid.width || gridY >= grid.height) return null;
  const dir = terrain.directionFromCoords(tile.x * RENDER_HORIZONTAL_SCALE, tile.z * RENDER_HORIZONTAL_SCALE);
  return terrain.sampleAtDirection(dir.x, dir.y, dir.z).ground;
}

export function createPlayerPlaces(options: { terrain: TerrainField }): PlayerPlaces {
  const { terrain } = options;
  const group = new THREE.Group();
  group.name = 'playerPlaces';

  const structureMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.92,
    metalness: 0,
  });
  let structureMesh: THREE.Mesh | null = null;
  let structureSignature = '';
  let structureCount = 0;
  let structureTriangles = 0;
  let rebuilds = 0;

  const wing = new THREE.BufferGeometry();
  wing.setAttribute(
    'position',
    new THREE.BufferAttribute(
      // Two wings meeting along the body, which lies on z.
      new Float32Array([0, 0, -0.5, 1, 0.12, 0.1, 0, 0, 0.5, 0, 0, 0.5, -1, 0.12, 0.1, 0, 0, -0.5]),
      3,
    ),
  );
  wing.computeVertexNormals();
  const visitorMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const visitorMesh = new THREE.InstancedMesh(wing, visitorMaterial, MAX_VISITORS);
  visitorMesh.name = 'placedVisitors';
  visitorMesh.count = 0;
  // Instances sit far from the mesh's own origin, so its bounds say nothing about them.
  visitorMesh.frustumCulled = false;
  group.add(visitorMesh);

  const markerGeometry = merged([
    part(new THREE.RingGeometry(1.35, 1.7, 24), 0xffffff, (g) => g.rotateX(-Math.PI / 2)),
    part(new THREE.CircleGeometry(0.22, 12), 0xffffff, (g) => g.rotateX(-Math.PI / 2)),
  ]);
  const markerMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
    depthTest: false,
    depthWrite: false,
    fog: false,
  });
  const markerMesh = new THREE.Mesh(markerGeometry, markerMaterial);
  markerMesh.name = 'placingMarker';
  markerMesh.renderOrder = 20;
  markerMesh.visible = false;
  group.add(markerMesh);
  const MARKER_GOOD = new THREE.Color(0x8fe06a);
  const MARKER_BAD = new THREE.Color(0xff7a5c);

  let anchors: Anchor[] = [];
  let lastGrid: TerrainGrid | null = null;
  let visitorTotal = 0;

  const dir = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const color = new THREE.Color();

  /** Local position of a tile's centre on the ground or the water, whichever is higher. */
  const tileAnchor = (gridX: number, gridY: number, grid: TerrainGrid, lift: number, out: THREE.Vector3): boolean => {
    const tile = grid.tiles[gridY * grid.width + gridX];
    if (!tile) return false;
    terrain.directionFromCoords(tile.x * RENDER_HORIZONTAL_SCALE, tile.z * RENDER_HORIZONTAL_SCALE, dir);
    const height = Math.max(terrain.heightAtDirection(dir.x, dir.y, dir.z), terrain.waterLevel);
    terrain.pointFromDirection(dir.x, dir.y, dir.z, height + lift, out);
    return true;
  };

  const rebuildStructures = (items: readonly PlacedItem[], grid: TerrainGrid) => {
    if (structureMesh) {
      group.remove(structureMesh);
      structureMesh.geometry.dispose();
      structureMesh = null;
    }
    rebuilds += 1;
    structureCount = items.length;
    structureTriangles = 0;
    if (items.length === 0) return;
    const pieces: THREE.BufferGeometry[] = [];
    for (const item of items) {
      if (!isStructureKind(item.kind) || !tileAnchor(item.gridX, item.gridY, grid, 0, position)) continue;
      orientOnSphereDirection(dir.x, dir.y, dir.z, headingFor(item, grid), quat);
      matrix.compose(position, quat, scale.set(1, 1, 1));
      pieces.push(structurePrototype(item.kind).clone().applyMatrix4(matrix));
    }
    if (pieces.length === 0) return;
    const geometry = mergeGeometries(pieces, false);
    for (const piece of pieces) piece.dispose();
    if (!geometry) return;
    geometry.computeBoundingSphere();
    structureTriangles = geometry.getAttribute('position').count / 3;
    structureMesh = new THREE.Mesh(geometry, structureMaterial);
    structureMesh.name = 'placedStructures';
    group.add(structureMesh);
  };

  const sync = (layer: PlayerLayer | undefined, grid: TerrainGrid) => {
    lastGrid = grid;
    const items = layer?.items ?? [];
    // A structure under lava or sea is asleep and is not drawn until the ground comes back.
    const standing = items.filter((item) => isStructureKind(item.kind) && item.vitality > 0);
    const signature = standing.map((item) => `${item.id}:${item.kind}:${item.gridX}:${item.gridY}`).join('|');
    if (signature !== structureSignature) {
      structureSignature = signature;
      rebuildStructures(standing, grid);
    }

    anchors = [];
    visitorTotal = 0;
    for (const item of items) {
      if (item.visitors <= 0 || !PLACED_SPECS[item.kind].visitor) continue;
      const anchor: Anchor = {
        item,
        position: new THREE.Vector3(),
        east: new THREE.Vector3(),
        up: new THREE.Vector3(),
        south: new THREE.Vector3(),
        phase: hashId(item.id) * 40,
      };
      if (!tileAnchor(item.gridX, item.gridY, grid, 0, anchor.position)) continue;
      computeSphereTangentBasis(dir.x, dir.y, dir.z, anchor.east, anchor.up, anchor.south);
      anchors.push(anchor);
      visitorTotal += Math.min(3, item.visitors);
    }
    visitorTotal = Math.min(MAX_VISITORS, visitorTotal);
    if (visitorTotal === 0) visitorMesh.count = 0;
  };

  const update = (elapsedTime: number, reduceMotion: boolean) => {
    if (visitorTotal === 0) return;
    let index = 0;
    const t = reduceMotion ? 0 : elapsedTime;
    for (const anchor of anchors) {
      const kind = PLACED_SPECS[anchor.item.kind].visitor!;
      const style = VISITOR_STYLE[kind];
      const perch = PERCH[anchor.item.kind] ?? { height: 1, radius: 0.8 };
      const count = Math.min(3, anchor.item.visitors);
      for (let n = 0; n < count && index < MAX_VISITORS; n += 1) {
        const offset = anchor.phase + n * 2.1;
        const angle = offset + t * style.speed;
        const radius = perch.radius * (0.75 + 0.25 * Math.sin(offset * 1.7 + t * 0.6));
        const bob = style.speed > 0 ? 0.18 * Math.sin(offset * 2.3 + t * 2.2) : 0;
        position
          .copy(anchor.position)
          .addScaledVector(anchor.east, Math.cos(angle) * radius)
          .addScaledVector(anchor.south, Math.sin(angle) * radius)
          .addScaledVector(anchor.up, perch.height + bob + n * 0.12);
        orientOnSphereDirection(anchor.up.x, anchor.up.y, anchor.up.z, angle + Math.PI / 2, quat);
        // Wings fold toward the body and open again. A perched bird keeps them in.
        const spread = style.flap > 0 && !reduceMotion ? 0.35 + 0.65 * Math.abs(Math.sin(offset + t * style.flap)) : 0.55;
        matrix.compose(position, quat, scale.set(style.size * spread, style.size, style.size));
        visitorMesh.setMatrixAt(index, matrix);
        visitorMesh.setColorAt(index, color.setHex(style.colors[n % style.colors.length]!));
        index += 1;
      }
    }
    visitorMesh.count = index;
    visitorMesh.instanceMatrix.needsUpdate = true;
    if (visitorMesh.instanceColor) visitorMesh.instanceColor.needsUpdate = true;
  };

  const setMarker = (marker: PlacingMarker | null) => {
    if (!marker || !lastGrid || !tileAnchor(marker.gridX, marker.gridY, lastGrid, 0.25, position)) {
      markerMesh.visible = false;
      return;
    }
    markerMesh.position.copy(position);
    orientOnSphereDirection(dir.x, dir.y, dir.z, 0, markerMesh.quaternion);
    markerMaterial.color.copy(marker.ok ? MARKER_GOOD : MARKER_BAD);
    markerMesh.visible = true;
  };

  return {
    group,
    sync,
    update,
    setMarker,
    getStats: () => ({
      structures: structureCount,
      structureTriangles,
      visitors: visitorMesh.count,
      markerVisible: markerMesh.visible,
      rebuilds,
    }),
    dispose: () => {
      if (structureMesh) structureMesh.geometry.dispose();
      structureMaterial.dispose();
      wing.dispose();
      visitorMaterial.dispose();
      visitorMesh.dispose();
      markerGeometry.dispose();
      markerMaterial.dispose();
    },
  };
}
