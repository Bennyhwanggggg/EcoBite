import { SECONDS_PER_SIM_DAY } from '../lifeHistory';
import { DEFAULT_METERS_PER_SIM_UNIT, metersPerSecToSimSpeed } from '../locomotion';
import type { SpeciesDef } from '../species';
import { LAND_FAUNA_HEAD_COUNT, type LandFaunaId } from './ids';
import { LAND_FAUNA_LIFE_HISTORY } from './lifeHistory';
import { LAND_FAUNA_LOCOMOTION } from './locomotion';

/**
 * Capacity that makes one animal of a species. Head-counts in `ids.ts` are multiplied by it,
 * so the habitat still decides the number: a diet that degrades the land feeds fewer, and a
 * recovering one more.
 *
 * It is set so that a pair stays a pair where it is hardest for it on an ordinary diet: a
 * world that has spent a fortnight on the balanced plate, which leaves less forest than a
 * new world has. Over twelve seeds the least any species is fed there is 1.7 animals, and a
 * pair is lost below 1.5. A new world is richer than that, so on its lushest seeds it feeds
 * a third squirrel, lynx or wolverine.
 */
const CAPACITY_PER_ANIMAL: Record<LandFaunaId, number> = {
  mouse: 2.25,
  squirrel: 2.39,
  marmot: 7.48,
  hedgehog: 1.82,
  stoat: 1.82,
  badger: 1.77,
  wolverine: 2.78,
  lynx: 2.33,
  boar: 1.85,
  ibex: 5.79,
  bison: 2.1,
  tortoise: 3.33,
  adder: 2.39,
};

function landDef(
  id: LandFaunaId,
  fields: Omit<
    SpeciesDef,
    'id' | 'domain' | 'baseCapacity' | 'initialCount' | 'speed' | 'sensoryRadius' | 'hungerRate' | 'maxAge'
  > & { sensingRangeM: number },
): SpeciesDef {
  const { sensingRangeM, ...rest } = fields;
  const headCount = LAND_FAUNA_HEAD_COUNT[id];
  return {
    id,
    domain: 'terrestrial',
    baseCapacity: headCount * CAPACITY_PER_ANIMAL[id],
    initialCount: headCount,
    speed: metersPerSecToSimSpeed(LAND_FAUNA_LOCOMOTION[id].speedsMps.cruise),
    sensoryRadius: sensingRangeM / DEFAULT_METERS_PER_SIM_UNIT,
    hungerRate: LAND_FAUNA_LIFE_HISTORY[id].basalHungerRatePerSec,
    maxAge: LAND_FAUNA_LIFE_HISTORY[id].typicalLifespanDays * SECONDS_PER_SIM_DAY,
    ...rest,
  };
}

/**
 * Place in the food web and in the habitat for the newer land animals. `preySpecies` are
 * the animals each hunts, `diet` adds the plant stocks it eats, `homeBiomes` is the land
 * cover it is placed on, and `habitat` weighs how much of each cover feeds it.
 */
export const LAND_FAUNA_DEFS: Record<LandFaunaId, SpeciesDef> = {
  mouse: landDef('mouse', {
    role: 'herbivore',
    birthRate: 0.26,
    deathRate: 0.05,
    eatRate: 0.4,
    sensingRangeM: 40,
    maturityAge: 12,
    mateCooldown: 14,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass', 'shrubs', 'trees'],
    homeBiomes: ['forest', 'grass', 'flower_meadow'],
    habitat: { forest: 0.4, water: 0, flower: 0.45, dirt: 0.15, mountain: 0.05 },
  }),
  squirrel: landDef('squirrel', {
    role: 'herbivore',
    birthRate: 0.2,
    deathRate: 0.045,
    eatRate: 0.4,
    sensingRangeM: 60,
    maturityAge: 14,
    mateCooldown: 16,
    eatFlora: true,
    preySpecies: [],
    diet: ['trees', 'shrubs'],
    homeBiomes: ['forest'],
    habitat: { forest: 0.8, water: 0, flower: 0.2, dirt: 0, mountain: 0.05 },
  }),
  marmot: landDef('marmot', {
    role: 'herbivore',
    birthRate: 0.12,
    deathRate: 0.035,
    eatRate: 0.42,
    sensingRangeM: 80,
    maturityAge: 20,
    mateCooldown: 23,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass', 'flowers'],
    homeBiomes: ['mountain'],
    habitat: { forest: 0, water: 0, flower: 0.1, dirt: 0.1, mountain: 0.9 },
  }),
  hedgehog: landDef('hedgehog', {
    role: 'omnivore',
    birthRate: 0.16,
    deathRate: 0.045,
    eatRate: 0.38,
    sensingRangeM: 30,
    maturityAge: 16,
    mateCooldown: 18,
    eatFlora: true,
    preySpecies: [],
    diet: ['flowers', 'shrubs'],
    homeBiomes: ['grass', 'flower_meadow'],
    habitat: { forest: 0.25, water: 0, flower: 0.6, dirt: 0.1, mountain: 0 },
  }),
  stoat: landDef('stoat', {
    role: 'predator',
    birthRate: 0.18,
    deathRate: 0.05,
    eatRate: 0.45,
    sensingRangeM: 60,
    maturityAge: 16,
    mateCooldown: 18,
    eatFlora: false,
    preySpecies: ['mouse', 'rabbit', 'frog', 'bird'],
    diet: ['mouse', 'rabbit', 'frog', 'bird'],
    homeBiomes: ['grass', 'flower_meadow', 'shore'],
    habitat: { forest: 0.3, water: 0.05, flower: 0.5, dirt: 0.2, mountain: 0.1 },
  }),
  badger: landDef('badger', {
    role: 'omnivore',
    birthRate: 0.12,
    deathRate: 0.04,
    eatRate: 0.46,
    sensingRangeM: 60,
    maturityAge: 22,
    mateCooldown: 25,
    eatFlora: true,
    preySpecies: ['mouse', 'hedgehog', 'rabbit', 'frog', 'adder'],
    diet: ['mouse', 'hedgehog', 'rabbit', 'frog', 'adder', 'flowers', 'shrubs', 'grass'],
    homeBiomes: ['forest', 'grass', 'flower_meadow'],
    habitat: { forest: 0.5, water: 0, flower: 0.4, dirt: 0.1, mountain: 0.05 },
  }),
  wolverine: landDef('wolverine', {
    role: 'predator',
    birthRate: 0.08,
    deathRate: 0.035,
    eatRate: 0.5,
    sensingRangeM: 110,
    maturityAge: 26,
    mateCooldown: 30,
    eatFlora: true,
    preySpecies: ['marmot', 'rabbit', 'mouse', 'deer'],
    diet: ['marmot', 'rabbit', 'mouse', 'deer', 'shrubs'],
    homeBiomes: ['mountain', 'forest'],
    habitat: { forest: 0.4, water: 0, flower: 0.12, dirt: 0.1, mountain: 0.65 },
  }),
  lynx: landDef('lynx', {
    role: 'predator',
    birthRate: 0.09,
    deathRate: 0.035,
    eatRate: 0.5,
    sensingRangeM: 100,
    maturityAge: 26,
    mateCooldown: 30,
    eatFlora: false,
    preySpecies: ['rabbit', 'marmot', 'squirrel', 'mouse', 'bird', 'deer', 'fox'],
    diet: ['rabbit', 'marmot', 'squirrel', 'mouse', 'bird', 'deer', 'fox'],
    homeBiomes: ['forest', 'mountain'],
    habitat: { forest: 0.55, water: 0, flower: 0.15, dirt: 0.1, mountain: 0.45 },
  }),
  boar: landDef('boar', {
    role: 'omnivore',
    birthRate: 0.18,
    deathRate: 0.04,
    eatRate: 0.5,
    sensingRangeM: 70,
    maturityAge: 20,
    mateCooldown: 23,
    eatFlora: true,
    preySpecies: ['mouse', 'frog', 'adder'],
    diet: ['mouse', 'frog', 'adder', 'grass', 'shrubs', 'trees'],
    homeBiomes: ['forest', 'flower_meadow'],
    habitat: { forest: 0.6, water: 0.1, flower: 0.3, dirt: 0.1, mountain: 0.05 },
  }),
  ibex: landDef('ibex', {
    role: 'herbivore',
    birthRate: 0.12,
    deathRate: 0.035,
    eatRate: 0.46,
    sensingRangeM: 90,
    maturityAge: 22,
    mateCooldown: 25,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass', 'shrubs', 'flowers'],
    homeBiomes: ['mountain'],
    habitat: { forest: 0.05, water: 0, flower: 0.1, dirt: 0.15, mountain: 0.95 },
  }),
  bison: landDef('bison', {
    role: 'herbivore',
    birthRate: 0.08,
    deathRate: 0.03,
    eatRate: 0.52,
    sensingRangeM: 75,
    maturityAge: 28,
    mateCooldown: 32,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass', 'shrubs'],
    homeBiomes: ['grass', 'flower_meadow'],
    habitat: { forest: 0.25, water: 0, flower: 0.7, dirt: 0.05, mountain: 0 },
  }),
  tortoise: landDef('tortoise', {
    role: 'herbivore',
    birthRate: 0.07,
    deathRate: 0.025,
    eatRate: 0.34,
    sensingRangeM: 15,
    maturityAge: 30,
    mateCooldown: 34,
    eatFlora: true,
    preySpecies: [],
    diet: ['grass', 'flowers'],
    homeBiomes: ['dirt', 'grass', 'flower_meadow'],
    habitat: { forest: 0.05, water: 0, flower: 0.45, dirt: 0.6, mountain: 0 },
  }),
  adder: landDef('adder', {
    role: 'predator',
    birthRate: 0.1,
    deathRate: 0.03,
    eatRate: 0.42,
    sensingRangeM: 15,
    maturityAge: 24,
    mateCooldown: 28,
    eatFlora: false,
    preySpecies: ['mouse', 'frog'],
    diet: ['mouse', 'frog'],
    homeBiomes: ['dirt', 'grass'],
    habitat: { forest: 0.2, water: 0, flower: 0.35, dirt: 0.55, mountain: 0.05 },
  }),
};
