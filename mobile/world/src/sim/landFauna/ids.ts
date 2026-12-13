/**
 * The land animals added after the first five. Research and sources for every figure in
 * this folder: `docs/land-animal-species.md`.
 */
export const LAND_FAUNA_SPECIES = [
  'mouse',
  'squirrel',
  'marmot',
  'hedgehog',
  'stoat',
  'badger',
  'wolverine',
  'lynx',
  'boar',
  'ibex',
  'bison',
  'tortoise',
  'adder',
] as const;

export type LandFaunaId = (typeof LAND_FAUNA_SPECIES)[number];

/**
 * Species a player has to earn before they reach a world. Empty: every species arrives for
 * everyone. A species named here is placed in no new world and sent no first migrant until
 * the session's `allowedSpecies` lists it. One already living in a world stays, breeds and
 * is sent a mate like any other, whatever the list says.
 */
export const RANK_REWARD_LAND_FAUNA: LandFaunaId[] = [];

/** Whether the first animal of a species may come to a world with this allowed list. */
export function speciesMayArrive(speciesId: string, allowed: readonly string[] | undefined): boolean {
  if (!(RANK_REWARD_LAND_FAUNA as readonly string[]).includes(speciesId)) return true;
  return allowed !== undefined && allowed.includes(speciesId);
}

/**
 * How many of each species a balanced new world settles on. Two is a breeding pair. Zero
 * switches a species off: none is placed in a new world and none migrates into an old one.
 */
export const LAND_FAUNA_HEAD_COUNT: Record<LandFaunaId, number> = {
  mouse: 2,
  squirrel: 2,
  marmot: 2,
  hedgehog: 2,
  stoat: 2,
  badger: 2,
  wolverine: 2,
  lynx: 2,
  boar: 2,
  ibex: 2,
  bison: 2,
  tortoise: 2,
  adder: 2,
};
