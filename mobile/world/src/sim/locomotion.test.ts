import { describe, expect, it } from 'vitest';

import {
  computeMediumSpeedMultiplier,
  computeTargetSpeedMps,
  evaluateBoutDutyState,
  getSpeciesLocomotionProfile,
  INLAND_LOCOMOTION_SPECIES,
  isLocomotionSpeciesId,
  LOCOMOTION_MEDIA,
  LOCOMOTION_SPECIES_IDS,
  MARINE_LOCOMOTION_SPECIES,
  METERS_PER_RENDER_UNIT,
  metersPerSecToBodyLengthsPerSec,
  metersPerSecToRenderSpeed,
  metersPerSecToSimSpeed,
  renderSpeedToMetersPerSec,
  simSpeedToMetersPerSec,
  SPECIES_LOCOMOTION_PROFILES,
  speciesSpeedCeilingMps,
  speciesStrideAverageSpeedCeilingMps,
  stepHeadingAndBank,
  stepSprintStamina,
  stepStrideAnimationPhase,
} from './locomotion';
import { ANIMAL_SPECIES } from './species';
import { BIOME_TYPES } from './types';

describe('species locomotion profiles & physical scale calibration', () => {
  it('covers the 23 founding inland and marine species, the 13 newer land animals, and every ANIMAL_SPECIES entry', () => {
    expect(INLAND_LOCOMOTION_SPECIES).toHaveLength(11);
    expect(MARINE_LOCOMOTION_SPECIES).toHaveLength(12);
    expect(LOCOMOTION_SPECIES_IDS).toHaveLength(36);
    expect(new Set(LOCOMOTION_SPECIES_IDS).size).toBe(36);

    for (const id of ANIMAL_SPECIES) {
      expect(isLocomotionSpeciesId(id)).toBe(true);
    }

    for (const id of LOCOMOTION_SPECIES_IDS) {
      const p = SPECIES_LOCOMOTION_PROFILES[id];
      expect(p.id).toBe(id);
      expect(p.bodyLengthMeters).toBeGreaterThan(0);
      expect(p.renderScale).toBeGreaterThan(0);
      expect(p.speedsMps.forage).toBeGreaterThan(0);
      expect(p.speedsMps.cruise).toBeGreaterThan(p.speedsMps.forage);
      expect(p.speedsMps.burst).toBeGreaterThan(p.speedsMps.cruise);
      expect(p.stamina.burstDurationSec).toBeGreaterThan(1);
      expect(p.stamina.recoveryDurationSec).toBeGreaterThan(p.stamina.burstDurationSec);
      expect(p.turning.maxTurnRateRadPerSec).toBeGreaterThan(0);
      expect(p.turning.turnAccelRadPerSec2).toBeGreaterThan(0);
      expect(p.animation.walkStrideRu).toBeGreaterThan(0);
      expect(p.animation.swimStrokeRu).toBeGreaterThan(0);
    }

    // Graceful fallback for unknown species strings
    expect(getSpeciesLocomotionProfile('unknown_critter').id).toBe('deer');
  });

  it('round-trips m/s, render world-units/s, sim-units/s, and body-lengths/s accurately', () => {
    expect(METERS_PER_RENDER_UNIT).toBe(3.5);
    const wolfCruiseMps = SPECIES_LOCOMOTION_PROFILES.wolf.speedsMps.cruise;
    const ru = metersPerSecToRenderSpeed(wolfCruiseMps);
    const sim = metersPerSecToSimSpeed(wolfCruiseMps, 2.4);

    expect(renderSpeedToMetersPerSec(ru)).toBeCloseTo(wolfCruiseMps, 6);
    expect(simSpeedToMetersPerSec(sim, 2.4)).toBeCloseTo(wolfCruiseMps, 6);

    // Humpback whale cruises at low body-lengths/s (< 0.20 BL/s) for pelagic majesty,
    // whereas schooling sardines and songbirds move at multi-BL/s.
    const whaleBls = metersPerSecToBodyLengthsPerSec(
      'humpback_whale',
      SPECIES_LOCOMOTION_PROFILES.humpback_whale.speedsMps.cruise,
    );
    const sardineBls = metersPerSecToBodyLengthsPerSec(
      'sardine',
      SPECIES_LOCOMOTION_PROFILES.sardine.speedsMps.cruise,
    );
    const birdBls = metersPerSecToBodyLengthsPerSec(
      'bird',
      SPECIES_LOCOMOTION_PROFILES.bird.speedsMps.cruise,
    );

    expect(whaleBls).toBeLessThan(0.2);
    expect(sardineBls).toBeGreaterThan(5);
    expect(birdBls).toBeGreaterThan(25);
  });

  it('preserves realistic inter-species speed hierarchy across crawl, drift, trot, swim, and stoop', () => {
    const jellyCruise = computeTargetSpeedMps('moon_jellyfish', {
      behaviorState: 'swim',
      biome: 'ocean_coastal',
      simTime: 1.0,
    }).speedMps;

    const pondTurtleLand = computeTargetSpeedMps('turtle', {
      behaviorState: 'wander',
      biome: 'shore',
      simTime: 0.5,
    }).speedMps;

    const pondTurtleSwim = computeTargetSpeedMps('turtle', {
      behaviorState: 'swim',
      biome: 'water_shallow',
      simTime: 0.5,
    }).speedMps;

    const seaTurtleSand = computeTargetSpeedMps('sea_turtle', {
      behaviorState: 'wander',
      biome: 'coastal_shore',
      simTime: 0.5,
    }).speedMps;

    const seaTurtleSwim = computeTargetSpeedMps('sea_turtle', {
      behaviorState: 'swim',
      biome: 'coral_reef',
      simTime: 0.5,
    }).speedMps;

    const wolfTrot = computeTargetSpeedMps('wolf', {
      behaviorState: 'wander',
      biome: 'grass',
      simTime: 1.0,
    }).speedMps;

    const falconStoop = computeTargetSpeedMps('falcon', {
      behaviorState: 'hunt',
      biome: 'mountain',
      airborne: true,
      stamina: 1,
    }).speedMps;

    // Moon jellyfish bell drift (~0.06–0.14 m/s) & turtle land crawls (~0.14–0.16 m/s)
    expect(jellyCruise).toBeGreaterThan(0.05);
    expect(jellyCruise).toBeLessThan(0.22);
    expect(pondTurtleLand).toBeGreaterThan(0.08);
    expect(pondTurtleLand).toBeLessThan(0.2);
    expect(seaTurtleSand).toBeGreaterThan(0.08);
    expect(seaTurtleSand).toBeLessThan(0.2);

    // Dramatic water-vs-land contrast for freshwater & marine turtles
    expect(pondTurtleSwim / pondTurtleLand).toBeGreaterThan(3.4);
    expect(seaTurtleSwim / seaTurtleSand).toBeGreaterThan(10.0);

    // Wolf endurance trot > turtle swim, and falcon stoop tops all species
    expect(wolfTrot).toBeGreaterThan(2.0);
    expect(falconStoop).toBeGreaterThan(15.0);
  });

  it('models crocodile slow bank stalk vs explosive aquatic/shoreline ambush lunge and octopus siphon-jet', () => {
    const crocBankStalk = computeTargetSpeedMps('crocodile', {
      behaviorState: 'wander',
      biome: 'shore',
      simTime: 0.5,
    }).speedMps;

    const crocAquaticLunge = computeTargetSpeedMps('crocodile', {
      behaviorState: 'hunt',
      biome: 'water_shallow',
      stamina: 1,
    }).speedMps;

    const octoCreep = computeTargetSpeedMps('common_octopus', {
      behaviorState: 'forage',
      biome: 'coral_reef',
      simTime: 0.5,
    }).speedMps;

    const octoJet = computeTargetSpeedMps('common_octopus', {
      behaviorState: 'flee',
      biome: 'coral_reef',
      stamina: 1,
    }).speedMps;

    expect(crocBankStalk).toBeLessThan(0.35);
    expect(crocAquaticLunge).toBeGreaterThan(4.8);
    expect(crocAquaticLunge / crocBankStalk).toBeGreaterThan(14);

    expect(octoCreep).toBeLessThan(0.22);
    expect(octoJet).toBeGreaterThan(2.5);
    expect(octoJet / octoCreep).toBeGreaterThan(12);

    // Steep mountain slopes slow terrestrial animals while airborne birds are unaffected
    const deerFlat = computeMediumSpeedMultiplier('deer', { biome: 'grass', slope: 0 });
    const deerSteep = computeMediumSpeedMultiplier('deer', { biome: 'mountain', slope: 0.85 });
    const falconAirSteep = computeMediumSpeedMultiplier('falcon', {
      biome: 'mountain',
      slope: 0.95,
      airborne: true,
    });
    expect(deerSteep).toBeLessThan(deerFlat * 0.45);
    expect(falconAirSteep).toBe(1.0);
  });
});

describe('intermittent duty cycles, sprint stamina, turn inertia, and stride phase', () => {
  it('alternates moving and pause bouts for intermittent species while keeping obligate swimmers continuous', () => {
    let rabbitMoveSamples = 0;
    let frogMoveSamples = 0;
    let crabMoveSamples = 0;
    const totalSamples = 100;

    for (let i = 0; i < totalSamples; i += 1) {
      const t = i * 0.25;
      if (
        evaluateBoutDutyState('rabbit', {
          simTime: t,
          entityPhaseSeed: 1.2,
          behaviorState: 'wander',
          inWater: false,
          airborne: false,
        }).moving
      ) {
        rabbitMoveSamples += 1;
      }
      if (
        evaluateBoutDutyState('frog', {
          simTime: t,
          entityPhaseSeed: 0.7,
          behaviorState: 'wander',
          inWater: false,
          airborne: false,
        }).moving
      ) {
        frogMoveSamples += 1;
      }
      if (
        evaluateBoutDutyState('shore_crab', {
          simTime: t,
          entityPhaseSeed: 2.1,
          behaviorState: 'forage',
          inWater: false,
          airborne: false,
        }).moving
      ) {
        crabMoveSamples += 1;
      }

      // Shark, manta ray, and moon jellyfish never pause to zero velocity in water
      const sharkSpeed = computeTargetSpeedMps('shark', {
        behaviorState: 'swim',
        biome: 'ocean_deep',
        simTime: t,
      });
      const mantaSpeed = computeTargetSpeedMps('manta_ray', {
        behaviorState: 'swim',
        biome: 'coral_reef',
        simTime: t,
      });
      expect(sharkSpeed.moving).toBe(true);
      expect(sharkSpeed.speedMps).toBeGreaterThan(1.0);
      expect(mantaSpeed.moving).toBe(true);
      expect(mantaSpeed.speedMps).toBeGreaterThan(0.8);
    }

    expect(rabbitMoveSamples).toBeGreaterThan(20);
    expect(rabbitMoveSamples).toBeLessThan(55);
    expect(frogMoveSamples).toBeGreaterThan(12);
    expect(frogMoveSamples).toBeLessThan(40);
    expect(crabMoveSamples).toBeGreaterThan(25);
    expect(crabMoveSamples).toBeLessThan(65);

    // Predator threat (`flee`) immediately overrides pause bouts
    const fleeingRabbit = evaluateBoutDutyState('rabbit', {
      simTime: 3.9,
      entityPhaseSeed: 1.2,
      behaviorState: 'flee',
      inWater: false,
      airborne: false,
    });
    expect(fleeingRabbit.moving).toBe(true);
  });

  it('bounds anaerobic sprint duration and recovers via hysteresis without frame-to-frame stutter', () => {
    let stamina = 1.0;
    let exhausted = false;
    let burstSeconds = 0;
    const dt = 0.1;

    for (let step = 0; step < 120; step += 1) {
      const next = stepSprintStamina('rabbit', stamina, exhausted, true, 1.0, dt);
      stamina = next.stamina;
      exhausted = next.exhausted;
      if (next.burstActive) {
        burstSeconds += dt;
      } else {
        break;
      }
    }

    // Rabbit burst duration is ~5.5s (drains from 1.0 down to exhaustionThreshold 0.12 in ~4.84s)
    expect(burstSeconds).toBeGreaterThan(4.3);
    expect(burstSeconds).toBeLessThan(5.6);
    expect(exhausted).toBe(true);

    // Exhausted rabbit drops cleanly to sustainable aerobic cruise rather than 8.8 m/s sprint
    const postSprint = computeTargetSpeedMps('rabbit', {
      behaviorState: 'flee',
      biome: 'grass',
      stamina,
      exhausted,
      locoPhase: Math.PI * 0.5,
    });
    expect(postSprint.burstActive).toBe(false);
    expect(postSprint.speedMps).toBeLessThan(3.0);
    expect(postSprint.speedMps).toBeGreaterThan(1.5);

    // Brief 0.5s recovery does NOT prematurely re-trigger burst (hysteresis guard)
    const briefRest = stepSprintStamina('rabbit', stamina, exhausted, false, 1.0, 0.5);
    expect(briefRest.exhausted).toBe(true);

    // Full recovery re-enables burst
    const fullRest = stepSprintStamina('rabbit', stamina, exhausted, false, 1.0, 6.0);
    expect(fullRest.exhausted).toBe(false);
    expect(fullRest.stamina).toBeGreaterThan(0.4);
  });

  it('enforces body-mass angular turn inertia and banking roll (whale wide arc vs agile clownfish/rabbit)', () => {
    const dt = 0.05;
    let whaleHeading = 0;
    let whaleTurnRate = 0;
    let whaleBank = 0;

    let clownHeading = 0;
    let clownTurnRate = 0;
    let clownBank = 0;

    // Both try to turn 90 degrees (+PI/2) over 0.5s (10 steps)
    for (let i = 0; i < 10; i += 1) {
      const w = stepHeadingAndBank('humpback_whale', {
        currentHeading: whaleHeading,
        desiredHeading: Math.PI / 2,
        prevTurnRate: whaleTurnRate,
        prevBankRad: whaleBank,
        speedMps: 1.95,
        inWater: true,
        airborne: false,
        dt,
      });
      whaleHeading = w.heading;
      whaleTurnRate = w.turnRate;
      whaleBank = w.bankRad;

      const c = stepHeadingAndBank('clownfish', {
        currentHeading: clownHeading,
        desiredHeading: Math.PI / 2,
        prevTurnRate: clownTurnRate,
        prevBankRad: clownBank,
        speedMps: 0.38,
        inWater: true,
        airborne: false,
        dt,
      });
      clownHeading = c.heading;
      clownTurnRate = c.turnRate;
      clownBank = c.bankRad;
    }

    // Clownfish completes nearly the entire 90° turn in 0.5s; humpback whale turns < 15°!
    expect(clownHeading).toBeGreaterThan(1.2);
    expect(whaleHeading).toBeGreaterThan(0.05);
    expect(whaleHeading).toBeLessThan(0.28);

    // Airborne falcon banking into a right turn rolls smoothly within maxBankRad
    let falconBank = 0;
    let falconTurnRate = 0;
    let falconHeading = 0;
    for (let i = 0; i < 8; i += 1) {
      const f = stepHeadingAndBank('falcon', {
        currentHeading: falconHeading,
        desiredHeading: 1.2,
        prevTurnRate: falconTurnRate,
        prevBankRad: falconBank,
        speedMps: 8.8,
        inWater: false,
        airborne: true,
        dt: 0.05,
      });
      falconHeading = f.heading;
      falconTurnRate = f.turnRate;
      falconBank = f.bankRad;
    }
    expect(Math.abs(falconBank)).toBeGreaterThan(0.15);
    expect(Math.abs(falconBank)).toBeLessThanOrEqual(
      SPECIES_LOCOMOTION_PROFILES.falcon.turning.maxBankRad + 1e-6,
    );
  });

  it('locks animation phase to ground/water displacement with zero foot-slide at rest and zero high-t jump', () => {
    const stationaryDeer = stepStrideAnimationPhase('deer', {
      prevLocoPhase: 1.25,
      prevIdlePhase: 0.4,
      renderSpeedRu: 0,
      actionState: 'idle',
      inWater: false,
      airborne: false,
      dt: 0.05,
    });
    expect(stationaryDeer.strideRateRadPerSec).toBe(0);
    expect(stationaryDeer.locoPhase).toBeCloseTo(1.25, 6);
    expect(stationaryDeer.idlePhase).toBeGreaterThan(0.4);
    expect(stationaryDeer.walkBlendWeight).toBe(0);

    // Simulate 1000 frames with fluctuating speeds — phase delta per frame must always stay bounded
    let locoPhase = 0;
    let idlePhase = 0;
    for (let i = 0; i < 1000; i += 1) {
      const speedRu = 0.4 + Math.sin(i * 0.37) * 0.35;
      const next = stepStrideAnimationPhase('dolphin', {
        prevLocoPhase: locoPhase,
        prevIdlePhase: idlePhase,
        renderSpeedRu: speedRu,
        actionState: 'swim',
        inWater: true,
        airborne: false,
        dt: 1 / 60,
      });
      const rawStep = (next.locoPhase - locoPhase + Math.PI * 2) % (Math.PI * 2);
      expect(rawStep).toBeLessThan(0.8);
      expect(next.locoPhase).toBeGreaterThanOrEqual(0);
      expect(next.locoPhase).toBeLessThan(Math.PI * 2);
      locoPhase = next.locoPhase;
      idlePhase = next.idlePhase;
    }
  });
});

describe('the fastest a species can move', () => {
  const STATES = ['idle', 'wander', 'forage', 'eat', 'flee', 'hunt', 'mate', 'fly', 'swim', 'dying'];
  // The fastest individual at its most active hour, values far outside any range, an ordinary animal, the slowest.
  const INDIVIDUALS = [
    { individualSpeedScale: 1.2, juvenileScale: 1.1, dielActivityMultiplier: 1.35 },
    { individualSpeedScale: 5, juvenileScale: 5, dielActivityMultiplier: 5 },
    { individualSpeedScale: 1, juvenileScale: 1, dielActivityMultiplier: 1 },
    { individualSpeedScale: 0.82, juvenileScale: 0.5, dielActivityMultiplier: 0.35 },
  ];
  // The top of a hop, and the top of a bell pulse (0.55 pulses a second), among other moments.
  const STRIDE_PHASES = [Math.PI / 2, 0, 1, 4];
  const TIMES = [0.25 / 0.55, 0, 0.9, 2.3, 5.1, 11.7];

  it('knows every biome of the simulation', () => {
    for (const biome of BIOME_TYPES) expect(LOCOMOTION_MEDIA).toContain(biome);
  });

  it('is never passed, and is reached, in any state, on any ground or water, at any point of a stride', () => {
    for (const speciesId of LOCOMOTION_SPECIES_IDS) {
      const ceiling = speciesSpeedCeilingMps(speciesId);
      let fastest = 0;
      let where = '';
      for (const behaviorState of STATES) {
        for (const biome of LOCOMOTION_MEDIA) {
          for (const flags of [0, 1, 2, 3, 4, 5, 6, 7]) {
            const airborne = (flags & 1) !== 0;
            const nearHazard = (flags & 2) !== 0;
            const exhausted = (flags & 4) !== 0;
            for (const individual of INDIVIDUALS) {
              for (const locoPhase of STRIDE_PHASES) {
                for (const simTime of TIMES) {
                  const { speedMps } = computeTargetSpeedMps(speciesId, {
                    behaviorState,
                    biome,
                    airborne,
                    nearHazard,
                    exhausted,
                    locoPhase,
                    simTime,
                    entityPhaseSeed: 0,
                    slope: 0,
                    ...individual,
                  });
                  if (speedMps > fastest) {
                    fastest = speedMps;
                    where = `${behaviorState} on ${biome}${airborne ? ', airborne' : ''}`;
                  }
                }
              }
            }
          }
        }
      }
      expect(fastest, `${speciesId}, ${where}`).toBeLessThanOrEqual(ceiling * (1 + 1e-9));
      // The ceiling is the true top, not a loose guess above it.
      expect(fastest, `${speciesId}, ${where}`).toBeGreaterThan(ceiling * (1 - 1e-6));
    }
  });

  it('holds a whole stride to the speed tier figures: a hop or bell pulse surges above them and coasts below', () => {
    const SAMPLES = 64;
    for (const speciesId of LOCOMOTION_SPECIES_IDS) {
      const ceiling = speciesStrideAverageSpeedCeilingMps(speciesId);
      for (const behaviorState of ['flee', 'hunt', 'mate', 'wander', 'forage']) {
        for (const biome of LOCOMOTION_MEDIA) {
          for (const exhausted of [false, true]) {
            for (const nearHazard of [false, true]) {
              let sum = 0;
              for (let k = 0; k < SAMPLES; k += 1) {
                sum += computeTargetSpeedMps(speciesId, {
                  behaviorState,
                  biome,
                  exhausted,
                  nearHazard,
                  airborne: SPECIES_LOCOMOTION_PROFILES[speciesId].gaitStyle === 'avian_flap_soar',
                  // One whole hop, and one whole bell pulse.
                  locoPhase: (k / SAMPLES) * Math.PI * 2,
                  simTime: k / SAMPLES / 0.55,
                  entityPhaseSeed: 0,
                  ...INDIVIDUALS[1],
                }).speedMps;
              }
              expect(sum / SAMPLES, `${speciesId} ${behaviorState} on ${biome}`).toBeLessThanOrEqual(
                ceiling * (1 + 1e-9),
              );
            }
          }
        }
      }
      const surges =
        SPECIES_LOCOMOTION_PROFILES[speciesId].saltatoryHopper || speciesId === 'moon_jellyfish';
      if (surges) expect(speciesSpeedCeilingMps(speciesId), speciesId).toBeGreaterThan(ceiling * 1.1);
      else expect(speciesSpeedCeilingMps(speciesId), speciesId).toBeCloseTo(ceiling, 9);
    }
  });

  it('covers a moon jellyfish fleeing in deep water at the top of a bell pulse', () => {
    const { burst } = SPECIES_LOCOMOTION_PROFILES.moon_jellyfish.speedsMps;
    const { speedMps } = computeTargetSpeedMps('moon_jellyfish', {
      behaviorState: 'flee',
      biome: 'water_deep',
      individualSpeedScale: 1.2,
      simTime: 0.25 / 0.55,
      entityPhaseSeed: 0,
    });
    // Its sprint, for the fastest individual, in the water it is quickest in, at the pulse's peak.
    expect(speedMps).toBeCloseTo(burst * 1.2 * 1.03 * 1.2, 9);
    expect(speedMps).toBeLessThanOrEqual(speciesSpeedCeilingMps('moon_jellyfish'));
  });
});
