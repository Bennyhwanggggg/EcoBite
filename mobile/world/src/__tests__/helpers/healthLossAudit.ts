import {
  computePredationBiteDamage,
  evaluatePredationCollision,
  getTileAt,
  SPECIES_DEFS,
  STARVATION_HUNGER_THRESHOLD,
  type AnimalEntity,
  type GameSession,
} from '../../sim';

export type HealthLossCause = 'attack' | 'lava' | 'starvation';

/**
 * Why an animal lost health across one step, judged from the world as it stood before the
 * step, or null when none of the three permitted causes accounts for it:
 *
 * - attack: a predator of this animal was touching it, and the loss is no more than the
 *   bites of the predators touching it;
 * - lava: it stood on lava;
 * - starvation: its hunger had reached the starvation line.
 */
export function explainHealthLoss(
  before: GameSession,
  was: AnimalEntity,
  is: AnimalEntity,
): HealthLossCause | null {
  const terrain = before.state.terrain;
  const lost = was.health - is.health;

  let bites = 0;
  for (const other of before.state.entities) {
    if (other.id === was.id) continue;
    if (!SPECIES_DEFS[other.speciesId].preySpecies.includes(was.speciesId)) continue;
    if (!evaluatePredationCollision(other, was, terrain).colliding) continue;
    bites += computePredationBiteDamage(other.speciesId, was.speciesId);
  }
  if (bites > 0 && lost <= bites + 1e-6) return 'attack';

  if (getTileAt(terrain, was.position.x, was.position.z).biome === 'lava') return 'lava';
  if (
    was.hunger >= STARVATION_HUNGER_THRESHOLD - 0.01 ||
    is.hunger >= STARVATION_HUNGER_THRESHOLD
  ) {
    return 'starvation';
  }
  return null;
}
