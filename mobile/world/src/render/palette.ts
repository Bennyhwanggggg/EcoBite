/** EcoBite 3D material hues — mirrored from visual design tokens (`ecobite-visual-design.md`). */
export const Palette = {
  moss: 0x2f6b4f,
  pineDark: 0x23533c,
  leaf: 0x5fa86b,
  meadow: 0xa8c96b,
  meadowLush: 0x7cb858,
  grassDry: 0xc2b568,
  highland: 0x6f8262,
  earth: 0x8b6a4a,
  sand: 0xc4a882,
  sandWet: 0xab8e68,
  waterShallow: 0x4db5c4,
  water: 0x3a8bb8,
  deep: 0x1e4a5c,
  waterFoam: 0xcfeef2,
  lava: 0xd94e1f,
  lavaCore: 0xffb02e,
  ash: 0x4d4540,
  basalt: 0x2b2725,
  skyTop: 0xb8dcf2,
  skyHorizon: 0xd2ebe2,
  skyFog: 0xcbe5dc,
  trunk: 0x5d4037,
  deadWood: 0x6e5c4f,
  flowerPink: 0xe07a5f,
  flowerYellow: 0xe8c547,
  flowerWhite: 0xf4f7f2,
  reed: 0x568c4c,
  rock: 0x6d645c,
  cliffRock: 0x59534e,
  mountainSlate: 0x787672,
  snow: 0xf3f7fa,
  snowShadow: 0xd6e5ee,
  cloud: 0xf6faf9,
} as const;

/**
 * Spatial scale mapping from simulation's `48 × 48m` (`32 × 32` tile) patch
 * into a spacious `115.2 × 115.2` world-unit 3D spherical landscape.
 */
export const RENDER_HORIZONTAL_SCALE = 2.4;
export const RENDER_ELEVATION_SCALE = 3.8;

export const WORLD = {
  /** Sphere radius (world units). Camera height ≪ radius → near-flat surface with gentle horizon curve. */
  sphereRadius: 264,
  /** Home simulation patch radius for transitional weighting onto the closed 360° globe. */
  worldRadius: 84,
  /** Active simulation patch half-extent in render units (`24 * RENDER_HORIZONTAL_SCALE = 57.6`). */
  simPatchHalfExtent: 24 * RENDER_HORIZONTAL_SCALE,
  /** Sea / lake surface elevation relative to sphereRadius. */
  waterLevel: 0,
  /** Default interactive eye distance/height above look target (`264 / 16 = 16.5:1`). */
  cameraHeight: 16,
  fov: 52,
  /** Zoom clamps — from close-up animal inspection to wide mountain-to-sea orbital vista. */
  minZoom: 4.5,
  maxZoom: 48,
  minPitch: 0.2,
  maxPitch: 1.22,
  /** Legacy reference span; camera now pans 360° continuously with zero edge clamp. */
  maxPan: 66,
} as const;
