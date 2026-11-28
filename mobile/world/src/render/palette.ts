/** EcoBite 3D material hues — mirrored from visual design tokens. */
export const Palette = {
  moss: 0x2f6b4f,
  leaf: 0x5fa86b,
  meadow: 0xa8c96b,
  earth: 0x8b6a4a,
  sand: 0xc4a882,
  water: 0x3a8bb8,
  deep: 0x1e4a5c,
  lava: 0xc45a2a,
  ash: 0x5c534c,
  skyTop: 0xd7e8f2,
  skyHorizon: 0xb8d4c8,
  trunk: 0x5d4037,
  flowerPink: 0xe07a5f,
  flowerYellow: 0xe8c547,
  rock: 0x6d645c,
} as const;

export const WORLD = {
  /** Sphere radius (world units). Camera height ≪ radius → near-flat patch. */
  sphereRadius: 320,
  /** Default eye height above surface. */
  cameraHeight: 14,
  fov: 55,
  /** Orbit / zoom clamps — never pull out to full planet. */
  minZoom: 8,
  maxZoom: 28,
  minPitch: 0.18,
  maxPitch: 1.15,
  /** Soft pan radius (tangent meters from patch origin). */
  maxPan: 22,
} as const;
