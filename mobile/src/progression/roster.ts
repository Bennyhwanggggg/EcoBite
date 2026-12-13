/**
 * The animal species every world held when the Journal was introduced. A world can gain
 * species later: new ones are added to the game, and some may arrive as rank rewards.
 * The Journal needs to tell that apart from a world that the player's meals brought back.
 */
export const FOUNDING_SPECIES: readonly string[] = [
  'rabbit',
  'deer',
  'fox',
  'wolf',
  'bear',
  'fish',
  'clownfish',
  'sardine',
  'moon_jellyfish',
  'common_octopus',
  'manta_ray',
  'dolphin',
  'shark',
  'humpback_whale',
  'turtle',
  'crocodile',
  'frog',
  'shore_crab',
  'sea_turtle',
  'sea_otter',
  'bird',
  'falcon',
  'seagull',
];

const FOUNDING = new Set(FOUNDING_SPECIES);

/** A species that was not in the world when the Journal began. */
export function isNewcomerSpecies(speciesId: string): boolean {
  return !FOUNDING.has(speciesId);
}
