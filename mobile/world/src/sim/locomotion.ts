/**
 * Biologically grounded multi-tier locomotion, intermittent bout-and-pause duty cycles,
 * stamina-bounded sprint bursts, body-mass angular turn inertia, banking roll, and
 * stride-locked Three.js animation phase integration across EcoBite's complete fauna cast.
 *
 * Reference specification: `docs/ecobite-animal-locomotion-and-time.md`.
 */

import { LAND_FAUNA_SPECIES } from './landFauna/ids';
import { LAND_FAUNA_LOCOMOTION } from './landFauna/locomotion';

export const METERS_PER_RENDER_UNIT = 3.5;
export const RENDER_UNITS_PER_METER = 1 / METERS_PER_RENDER_UNIT;
export const DEFAULT_HORIZONTAL_SCALE = 2.4;
export const DEFAULT_METERS_PER_SIM_UNIT =
  METERS_PER_RENDER_UNIT * DEFAULT_HORIZONTAL_SCALE;

export const INLAND_LOCOMOTION_SPECIES = [
  'rabbit',
  'deer',
  'fox',
  'wolf',
  'bear',
  'fish',
  'frog',
  'turtle',
  'crocodile',
  'bird',
  'falcon',
] as const;

export const MARINE_LOCOMOTION_SPECIES = [
  'clownfish',
  'sardine',
  'shore_crab',
  'moon_jellyfish',
  'common_octopus',
  'sea_turtle',
  'manta_ray',
  'sea_otter',
  'dolphin',
  'shark',
  'humpback_whale',
  'seagull',
] as const;

export const LOCOMOTION_SPECIES_IDS = [
  ...INLAND_LOCOMOTION_SPECIES,
  ...MARINE_LOCOMOTION_SPECIES,
  ...LAND_FAUNA_SPECIES,
] as const;

export type InlandLocomotionSpeciesId = (typeof INLAND_LOCOMOTION_SPECIES)[number];
export type MarineLocomotionSpeciesId = (typeof MARINE_LOCOMOTION_SPECIES)[number];
export type LocomotionSpeciesId = (typeof LOCOMOTION_SPECIES_IDS)[number];

export type SalinityRealm = 'inland' | 'marine';

export type SpeedTier = 'rest' | 'forage' | 'cruise' | 'burst';

export type LocomotorGaitStyle =
  | 'quadruped_trot'
  | 'quadruped_amble'
  | 'quadruped_bound'
  | 'chelonian_walk'
  | 'limbless_undulation'
  | 'saltatory_hop'
  | 'chelonia_crawl_swim'
  | 'crocodilian_stalk_lunge'
  | 'carangiform_swim'
  | 'cetacean_fluke'
  | 'mobuliform_glide'
  | 'cnidarian_bell_pulse'
  | 'cephalopod_crawl_jet'
  | 'decapod_sideways_scuttle'
  | 'lutrine_float_dive'
  | 'avian_flap_soar';

export type SpeciesChronotype =
  | 'diurnal'
  | 'crepuscular'
  | 'nocturnal'
  | 'cathemeral';

export type LocomotionDayPhaseId =
  | 'night'
  | 'dawn'
  | 'morning'
  | 'midday'
  | 'golden_hour'
  | 'twilight';

export type SpeciesLocomotionProfile = {
  id: LocomotionSpeciesId;
  salinityRealm: SalinityRealm;
  gaitStyle: LocomotorGaitStyle;
  chronotype: SpeciesChronotype;
  /** Typical adult snout-vent / total / bell / disc reference length in meters. */
  bodyLengthMeters: number;
  /** Canonical Three.js model scale multiplier on the sphere. */
  renderScale: number;
  /** Three biologically grounded horizontal speed tiers in meters/sec in primary medium. */
  speedsMps: {
    forage: number;
    cruise: number;
    burst: number;
  };
  /** Intermittent movement vs scan/graze/float/perch pause bout durations (seconds). */
  dutyCycle: {
    moveBoutSec: number;
    pauseBoutSec: number;
    /** Optional distinct duty fraction in [0, 1] when swimming vs on land. */
    waterDutyOverride?: number;
    landDutyOverride?: number;
  };
  /** Anaerobic burst stamina envelope. */
  stamina: {
    burstDurationSec: number;
    recoveryDurationSec: number;
    exhaustionThreshold: number;
    readyThreshold: number;
  };
  /** Body-mass & hull-rigidity angular turn kinematics + roll bank limits. */
  turning: {
    maxTurnRateRadPerSec: number;
    landMaxTurnRateRadPerSec?: number;
    turnAccelRadPerSec2: number;
    minTurnRadiusMeters: number;
    maxBankRad: number;
    bankGain: number;
  };
  /** Stride/stroke cycle lengths in render units at `scale = 1` for zero-slip rig posing. */
  animation: {
    walkStrideRu: number;
    runStrideRu: number;
    swimStrokeRu: number;
    wingbeatRu: number;
    /** Gentle fin/bell station-keeping frequency (Hz) when hovering in water (`0` on land). */
    hoverPulseHz: number;
    /** Calm breathing / head-scan oscillation frequency (Hz) during idle/pause. */
    idleBreathHz: number;
  };
  /** Slope speed-reduction factor `1 / (1 + slopeDragCoeff * slope)` on land. */
  slopeDragCoeff: number;
  /** True for obligate ram-ventilators / pelagic drifters that never stop to zero velocity. */
  obligateContinuousMover: boolean;
  /** True for saltatory hoppers (`rabbit`, `frog`) whose ground velocity pulses per hop. */
  saltatoryHopper: boolean;
  /** Activity vigor multiplier by local time-of-day phase. */
  dielMultipliers: Record<LocomotionDayPhaseId, number>;
};

const TWO_PI = Math.PI * 2;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

export function wrapAngleSigned(angleRad: number): number {
  if (!Number.isFinite(angleRad)) return 0;
  let a = ((angleRad + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
  if (a === -Math.PI) a = Math.PI;
  return a;
}

export function wrapPhaseTwoPi(phaseRad: number): number {
  if (!Number.isFinite(phaseRad)) return 0;
  return ((phaseRad % TWO_PI) + TWO_PI) % TWO_PI;
}

export function metersPerSecToRenderSpeed(
  mps: number,
  metersPerRenderUnit = METERS_PER_RENDER_UNIT,
): number {
  if (!Number.isFinite(mps) || mps <= 0) return 0;
  return mps / Math.max(0.1, metersPerRenderUnit);
}

export function renderSpeedToMetersPerSec(
  renderSpeedRu: number,
  metersPerRenderUnit = METERS_PER_RENDER_UNIT,
): number {
  if (!Number.isFinite(renderSpeedRu) || renderSpeedRu <= 0) return 0;
  return renderSpeedRu * Math.max(0.1, metersPerRenderUnit);
}

export function metersPerSecToSimSpeed(
  mps: number,
  horizontalScale = DEFAULT_HORIZONTAL_SCALE,
  metersPerRenderUnit = METERS_PER_RENDER_UNIT,
): number {
  if (!Number.isFinite(mps) || mps <= 0) return 0;
  const metersPerSimUnit = Math.max(0.1, metersPerRenderUnit * Math.max(0.1, horizontalScale));
  return mps / metersPerSimUnit;
}

export function simSpeedToMetersPerSec(
  simSpeed: number,
  horizontalScale = DEFAULT_HORIZONTAL_SCALE,
  metersPerRenderUnit = METERS_PER_RENDER_UNIT,
): number {
  if (!Number.isFinite(simSpeed) || simSpeed <= 0) return 0;
  return simSpeed * Math.max(0.1, metersPerRenderUnit * Math.max(0.1, horizontalScale));
}

export const SPECIES_LOCOMOTION_PROFILES: Record<
  LocomotionSpeciesId,
  SpeciesLocomotionProfile
> = {
  // =========================================================================
  // 11 INLAND TERRESTRIAL, FRESHWATER & AERIAL SPECIES
  // =========================================================================
  rabbit: {
    id: 'rabbit',
    salinityRealm: 'inland',
    gaitStyle: 'saltatory_hop',
    chronotype: 'crepuscular',
    bodyLengthMeters: 0.42,
    renderScale: 1.08,
    speedsMps: { forage: 0.45, cruise: 1.85, burst: 8.8 },
    dutyCycle: { moveBoutSec: 1.6, pauseBoutSec: 3.0 },
    stamina: {
      burstDurationSec: 5.5,
      recoveryDurationSec: 11.0,
      exhaustionThreshold: 0.12,
      readyThreshold: 0.38,
    },
    turning: {
      maxTurnRateRadPerSec: 6.2,
      turnAccelRadPerSec2: 24.0,
      minTurnRadiusMeters: 0.35,
      maxBankRad: 0.22,
      bankGain: 0.16,
    },
    animation: {
      walkStrideRu: 0.42,
      runStrideRu: 0.72,
      swimStrokeRu: 0.32,
      wingbeatRu: 0.5,
      hoverPulseHz: 0,
      idleBreathHz: 0.55,
    },
    slopeDragCoeff: 2.1,
    obligateContinuousMover: false,
    saltatoryHopper: true,
    dielMultipliers: {
      dawn: 1.18,
      morning: 0.92,
      midday: 0.85,
      golden_hour: 1.16,
      twilight: 1.18,
      night: 0.95,
    },
  },

  deer: {
    id: 'deer',
    salinityRealm: 'inland',
    gaitStyle: 'quadruped_trot',
    chronotype: 'crepuscular',
    bodyLengthMeters: 1.75,
    renderScale: 1.92,
    speedsMps: { forage: 0.65, cruise: 1.95, burst: 10.5 },
    dutyCycle: { moveBoutSec: 3.8, pauseBoutSec: 4.1 },
    stamina: {
      burstDurationSec: 7.0,
      recoveryDurationSec: 14.0,
      exhaustionThreshold: 0.12,
      readyThreshold: 0.38,
    },
    turning: {
      maxTurnRateRadPerSec: 3.2,
      turnAccelRadPerSec2: 11.0,
      minTurnRadiusMeters: 1.4,
      maxBankRad: 0.2,
      bankGain: 0.18,
    },
    animation: {
      walkStrideRu: 0.92,
      runStrideRu: 1.55,
      swimStrokeRu: 0.75,
      wingbeatRu: 0.8,
      hoverPulseHz: 0,
      idleBreathHz: 0.36,
    },
    slopeDragCoeff: 2.2,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.16,
      morning: 0.94,
      midday: 0.86,
      golden_hour: 1.15,
      twilight: 1.16,
      night: 0.88,
    },
  },

  fox: {
    id: 'fox',
    salinityRealm: 'inland',
    gaitStyle: 'quadruped_trot',
    chronotype: 'crepuscular',
    bodyLengthMeters: 0.72,
    renderScale: 1.36,
    speedsMps: { forage: 0.85, cruise: 2.25, burst: 9.2 },
    dutyCycle: { moveBoutSec: 4.6, pauseBoutSec: 2.6 },
    stamina: {
      burstDurationSec: 6.0,
      recoveryDurationSec: 12.0,
      exhaustionThreshold: 0.12,
      readyThreshold: 0.38,
    },
    turning: {
      maxTurnRateRadPerSec: 4.4,
      turnAccelRadPerSec2: 16.0,
      minTurnRadiusMeters: 0.65,
      maxBankRad: 0.24,
      bankGain: 0.18,
    },
    animation: {
      walkStrideRu: 0.62,
      runStrideRu: 1.05,
      swimStrokeRu: 0.5,
      wingbeatRu: 0.6,
      hoverPulseHz: 0,
      idleBreathHz: 0.45,
    },
    slopeDragCoeff: 1.9,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.15,
      morning: 0.85,
      midday: 0.78,
      golden_hour: 1.12,
      twilight: 1.15,
      night: 1.08,
    },
  },

  wolf: {
    id: 'wolf',
    salinityRealm: 'inland',
    gaitStyle: 'quadruped_trot',
    chronotype: 'crepuscular',
    bodyLengthMeters: 1.5,
    renderScale: 1.66,
    speedsMps: { forage: 1.15, cruise: 2.55, burst: 10.2 },
    dutyCycle: { moveBoutSec: 9.5, pauseBoutSec: 2.7 },
    stamina: {
      burstDurationSec: 9.5,
      recoveryDurationSec: 13.0,
      exhaustionThreshold: 0.1,
      readyThreshold: 0.35,
    },
    turning: {
      maxTurnRateRadPerSec: 3.4,
      turnAccelRadPerSec2: 12.0,
      minTurnRadiusMeters: 1.15,
      maxBankRad: 0.24,
      bankGain: 0.2,
    },
    animation: {
      walkStrideRu: 0.82,
      runStrideRu: 1.42,
      swimStrokeRu: 0.68,
      wingbeatRu: 0.7,
      hoverPulseHz: 0,
      idleBreathHz: 0.38,
    },
    slopeDragCoeff: 1.8,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.16,
      morning: 0.9,
      midday: 0.84,
      golden_hour: 1.14,
      twilight: 1.16,
      night: 1.05,
    },
  },

  bear: {
    id: 'bear',
    salinityRealm: 'inland',
    gaitStyle: 'quadruped_amble',
    chronotype: 'cathemeral',
    bodyLengthMeters: 2.35,
    renderScale: 2.22,
    speedsMps: { forage: 0.75, cruise: 1.55, burst: 7.8 },
    dutyCycle: { moveBoutSec: 4.8, pauseBoutSec: 4.4 },
    stamina: {
      burstDurationSec: 5.0,
      recoveryDurationSec: 16.0,
      exhaustionThreshold: 0.14,
      readyThreshold: 0.42,
    },
    turning: {
      maxTurnRateRadPerSec: 2.1,
      turnAccelRadPerSec2: 6.8,
      minTurnRadiusMeters: 1.85,
      maxBankRad: 0.14,
      bankGain: 0.14,
    },
    animation: {
      walkStrideRu: 1.02,
      runStrideRu: 1.62,
      swimStrokeRu: 0.88,
      wingbeatRu: 0.9,
      hoverPulseHz: 0,
      idleBreathHz: 0.3,
    },
    slopeDragCoeff: 2.1,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.08,
      morning: 1.0,
      midday: 0.96,
      golden_hour: 1.08,
      twilight: 1.04,
      night: 0.86,
    },
  },

  fish: {
    id: 'fish',
    salinityRealm: 'inland',
    gaitStyle: 'carangiform_swim',
    chronotype: 'cathemeral',
    bodyLengthMeters: 0.28,
    renderScale: 1.02,
    speedsMps: { forage: 0.35, cruise: 0.78, burst: 2.4 },
    dutyCycle: { moveBoutSec: 4.4, pauseBoutSec: 1.1 },
    stamina: {
      burstDurationSec: 2.2,
      recoveryDurationSec: 7.5,
      exhaustionThreshold: 0.14,
      readyThreshold: 0.38,
    },
    turning: {
      maxTurnRateRadPerSec: 4.8,
      turnAccelRadPerSec2: 18.0,
      minTurnRadiusMeters: 0.25,
      maxBankRad: 0.25,
      bankGain: 0.2,
    },
    animation: {
      walkStrideRu: 0.28,
      runStrideRu: 0.44,
      swimStrokeRu: 0.36,
      wingbeatRu: 0.4,
      hoverPulseHz: 0.85,
      idleBreathHz: 0.7,
    },
    slopeDragCoeff: 0,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.06,
      morning: 1.02,
      midday: 1.0,
      golden_hour: 1.06,
      twilight: 0.96,
      night: 0.84,
    },
  },

  frog: {
    id: 'frog',
    salinityRealm: 'inland',
    gaitStyle: 'saltatory_hop',
    chronotype: 'nocturnal',
    bodyLengthMeters: 0.09,
    renderScale: 0.92,
    speedsMps: { forage: 0.32, cruise: 0.85, burst: 2.6 },
    dutyCycle: {
      moveBoutSec: 1.1,
      pauseBoutSec: 3.5,
      landDutyOverride: 0.24,
      waterDutyOverride: 0.68,
    },
    stamina: {
      burstDurationSec: 1.8,
      recoveryDurationSec: 8.0,
      exhaustionThreshold: 0.15,
      readyThreshold: 0.4,
    },
    turning: {
      maxTurnRateRadPerSec: 5.0,
      turnAccelRadPerSec2: 20.0,
      minTurnRadiusMeters: 0.15,
      maxBankRad: 0.12,
      bankGain: 0.1,
    },
    animation: {
      walkStrideRu: 0.38,
      runStrideRu: 0.64,
      swimStrokeRu: 0.34,
      wingbeatRu: 0.4,
      hoverPulseHz: 0.28,
      idleBreathHz: 0.65,
    },
    slopeDragCoeff: 1.8,
    obligateContinuousMover: false,
    saltatoryHopper: true,
    dielMultipliers: {
      dawn: 1.04,
      morning: 0.8,
      midday: 0.72,
      golden_hour: 0.96,
      twilight: 1.18,
      night: 1.18,
    },
  },

  turtle: {
    id: 'turtle',
    salinityRealm: 'inland',
    gaitStyle: 'chelonia_crawl_swim',
    chronotype: 'diurnal',
    bodyLengthMeters: 0.26,
    renderScale: 1.26,
    speedsMps: { forage: 0.28, cruise: 0.58, burst: 1.18 },
    dutyCycle: {
      moveBoutSec: 3.2,
      pauseBoutSec: 6.2,
      landDutyOverride: 0.34,
      waterDutyOverride: 0.74,
    },
    stamina: {
      burstDurationSec: 2.8,
      recoveryDurationSec: 12.0,
      exhaustionThreshold: 0.15,
      readyThreshold: 0.42,
    },
    turning: {
      maxTurnRateRadPerSec: 2.1,
      landMaxTurnRateRadPerSec: 0.95,
      turnAccelRadPerSec2: 6.0,
      minTurnRadiusMeters: 0.45,
      maxBankRad: 0.14,
      bankGain: 0.14,
    },
    animation: {
      walkStrideRu: 0.24,
      runStrideRu: 0.34,
      swimStrokeRu: 0.44,
      wingbeatRu: 0.44,
      hoverPulseHz: 0.26,
      idleBreathHz: 0.25,
    },
    slopeDragCoeff: 2.4,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 0.9,
      morning: 1.06,
      midday: 1.08,
      golden_hour: 0.96,
      twilight: 0.76,
      night: 0.58,
    },
  },

  crocodile: {
    id: 'crocodile',
    salinityRealm: 'inland',
    gaitStyle: 'crocodilian_stalk_lunge',
    chronotype: 'nocturnal',
    bodyLengthMeters: 3.4,
    renderScale: 1.98,
    speedsMps: { forage: 0.35, cruise: 0.78, burst: 5.2 },
    dutyCycle: {
      moveBoutSec: 2.8,
      pauseBoutSec: 12.5,
      landDutyOverride: 0.18,
      waterDutyOverride: 0.46,
    },
    stamina: {
      burstDurationSec: 2.2,
      recoveryDurationSec: 18.0,
      exhaustionThreshold: 0.16,
      readyThreshold: 0.45,
    },
    turning: {
      maxTurnRateRadPerSec: 2.2,
      landMaxTurnRateRadPerSec: 1.05,
      turnAccelRadPerSec2: 7.5,
      minTurnRadiusMeters: 1.6,
      maxBankRad: 0.15,
      bankGain: 0.15,
    },
    animation: {
      walkStrideRu: 0.56,
      runStrideRu: 0.88,
      swimStrokeRu: 0.92,
      wingbeatRu: 0.8,
      hoverPulseHz: 0.18,
      idleBreathHz: 0.22,
    },
    slopeDragCoeff: 2.4,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 0.96,
      morning: 0.78,
      midday: 0.72,
      golden_hour: 0.98,
      twilight: 1.16,
      night: 1.16,
    },
  },

  bird: {
    id: 'bird',
    salinityRealm: 'inland',
    gaitStyle: 'avian_flap_soar',
    chronotype: 'diurnal',
    bodyLengthMeters: 0.16,
    renderScale: 1.08,
    speedsMps: { forage: 3.4, cruise: 5.4, burst: 9.2 },
    dutyCycle: { moveBoutSec: 4.5, pauseBoutSec: 3.5 },
    stamina: {
      burstDurationSec: 3.4,
      recoveryDurationSec: 8.5,
      exhaustionThreshold: 0.14,
      readyThreshold: 0.38,
    },
    turning: {
      maxTurnRateRadPerSec: 5.5,
      turnAccelRadPerSec2: 22.0,
      minTurnRadiusMeters: 0.85,
      maxBankRad: 0.52,
      bankGain: 0.38,
    },
    animation: {
      walkStrideRu: 0.18,
      runStrideRu: 0.28,
      swimStrokeRu: 0.3,
      wingbeatRu: 0.62,
      hoverPulseHz: 0,
      idleBreathHz: 0.65,
    },
    slopeDragCoeff: 0.8,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.18,
      morning: 1.12,
      midday: 1.08,
      golden_hour: 1.08,
      twilight: 0.75,
      night: 0.45,
    },
  },

  falcon: {
    id: 'falcon',
    salinityRealm: 'inland',
    gaitStyle: 'avian_flap_soar',
    chronotype: 'diurnal',
    bodyLengthMeters: 0.46,
    renderScale: 1.52,
    speedsMps: { forage: 6.2, cruise: 8.8, burst: 17.5 },
    dutyCycle: { moveBoutSec: 9.0, pauseBoutSec: 3.5 },
    stamina: {
      burstDurationSec: 3.5,
      recoveryDurationSec: 11.0,
      exhaustionThreshold: 0.14,
      readyThreshold: 0.4,
    },
    turning: {
      maxTurnRateRadPerSec: 2.8,
      turnAccelRadPerSec2: 10.5,
      minTurnRadiusMeters: 3.2,
      maxBankRad: 0.68,
      bankGain: 0.52,
    },
    animation: {
      walkStrideRu: 0.24,
      runStrideRu: 0.36,
      swimStrokeRu: 0.4,
      wingbeatRu: 1.25,
      hoverPulseHz: 0,
      idleBreathHz: 0.42,
    },
    slopeDragCoeff: 0.6,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.12,
      morning: 1.12,
      midday: 1.1,
      golden_hour: 1.1,
      twilight: 0.78,
      night: 0.48,
    },
  },

  // =========================================================================
  // 12 STRICTLY MARINE & COASTAL SPECIES
  // =========================================================================
  clownfish: {
    id: 'clownfish',
    salinityRealm: 'marine',
    gaitStyle: 'carangiform_swim',
    chronotype: 'diurnal',
    bodyLengthMeters: 0.095,
    renderScale: 0.78,
    speedsMps: { forage: 0.18, cruise: 0.38, burst: 1.25 },
    dutyCycle: { moveBoutSec: 2.6, pauseBoutSec: 0.8 },
    stamina: {
      burstDurationSec: 1.6,
      recoveryDurationSec: 5.5,
      exhaustionThreshold: 0.15,
      readyThreshold: 0.38,
    },
    turning: {
      maxTurnRateRadPerSec: 5.6,
      turnAccelRadPerSec2: 24.0,
      minTurnRadiusMeters: 0.12,
      maxBankRad: 0.22,
      bankGain: 0.16,
    },
    animation: {
      walkStrideRu: 0.18,
      runStrideRu: 0.26,
      swimStrokeRu: 0.22,
      wingbeatRu: 0.25,
      hoverPulseHz: 1.35,
      idleBreathHz: 0.85,
    },
    slopeDragCoeff: 0,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 0.96,
      morning: 1.1,
      midday: 1.1,
      golden_hour: 1.02,
      twilight: 0.76,
      night: 0.55,
    },
  },

  sardine: {
    id: 'sardine',
    salinityRealm: 'marine',
    gaitStyle: 'carangiform_swim',
    chronotype: 'diurnal',
    bodyLengthMeters: 0.22,
    renderScale: 0.86,
    speedsMps: { forage: 0.65, cruise: 1.35, burst: 3.6 },
    dutyCycle: { moveBoutSec: 14.0, pauseBoutSec: 0.7 },
    stamina: {
      burstDurationSec: 3.0,
      recoveryDurationSec: 8.5,
      exhaustionThreshold: 0.12,
      readyThreshold: 0.36,
    },
    turning: {
      maxTurnRateRadPerSec: 4.6,
      turnAccelRadPerSec2: 19.0,
      minTurnRadiusMeters: 0.35,
      maxBankRad: 0.38,
      bankGain: 0.28,
    },
    animation: {
      walkStrideRu: 0.24,
      runStrideRu: 0.38,
      swimStrokeRu: 0.34,
      wingbeatRu: 0.36,
      hoverPulseHz: 1.1,
      idleBreathHz: 0.75,
    },
    slopeDragCoeff: 0,
    obligateContinuousMover: true,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.06,
      morning: 1.06,
      midday: 1.04,
      golden_hour: 1.06,
      twilight: 0.94,
      night: 0.82,
    },
  },

  shore_crab: {
    id: 'shore_crab',
    salinityRealm: 'marine',
    gaitStyle: 'decapod_sideways_scuttle',
    chronotype: 'nocturnal',
    bodyLengthMeters: 0.1,
    renderScale: 0.76,
    speedsMps: { forage: 0.09, cruise: 0.28, burst: 0.95 },
    dutyCycle: { moveBoutSec: 1.8, pauseBoutSec: 2.3 },
    stamina: {
      burstDurationSec: 2.0,
      recoveryDurationSec: 7.0,
      exhaustionThreshold: 0.15,
      readyThreshold: 0.4,
    },
    turning: {
      maxTurnRateRadPerSec: 4.8,
      turnAccelRadPerSec2: 20.0,
      minTurnRadiusMeters: 0.08,
      maxBankRad: 0.08,
      bankGain: 0.08,
    },
    animation: {
      walkStrideRu: 0.16,
      runStrideRu: 0.24,
      swimStrokeRu: 0.22,
      wingbeatRu: 0.22,
      hoverPulseHz: 0.22,
      idleBreathHz: 0.5,
    },
    slopeDragCoeff: 0.9,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.02,
      morning: 0.84,
      midday: 0.8,
      golden_hour: 0.96,
      twilight: 1.14,
      night: 1.14,
    },
  },

  moon_jellyfish: {
    id: 'moon_jellyfish',
    salinityRealm: 'marine',
    gaitStyle: 'cnidarian_bell_pulse',
    chronotype: 'cathemeral',
    bodyLengthMeters: 0.3,
    renderScale: 1.04,
    speedsMps: { forage: 0.07, cruise: 0.11, burst: 0.2 },
    dutyCycle: { moveBoutSec: 20.0, pauseBoutSec: 0 },
    stamina: {
      burstDurationSec: 4.0,
      recoveryDurationSec: 6.0,
      exhaustionThreshold: 0.1,
      readyThreshold: 0.3,
    },
    turning: {
      maxTurnRateRadPerSec: 0.85,
      turnAccelRadPerSec2: 2.2,
      minTurnRadiusMeters: 0.3,
      maxBankRad: 0.16,
      bankGain: 0.18,
    },
    animation: {
      walkStrideRu: 0.14,
      runStrideRu: 0.18,
      swimStrokeRu: 0.14,
      wingbeatRu: 0.16,
      hoverPulseHz: 0.55,
      idleBreathHz: 0.55,
    },
    slopeDragCoeff: 0,
    obligateContinuousMover: true,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.0,
      morning: 1.0,
      midday: 0.98,
      golden_hour: 1.0,
      twilight: 1.02,
      night: 1.02,
    },
  },

  common_octopus: {
    id: 'common_octopus',
    salinityRealm: 'marine',
    gaitStyle: 'cephalopod_crawl_jet',
    chronotype: 'nocturnal',
    bodyLengthMeters: 0.65,
    renderScale: 1.18,
    speedsMps: { forage: 0.16, cruise: 0.48, burst: 2.8 },
    dutyCycle: { moveBoutSec: 2.6, pauseBoutSec: 3.6 },
    stamina: {
      burstDurationSec: 2.5,
      recoveryDurationSec: 14.0,
      exhaustionThreshold: 0.16,
      readyThreshold: 0.44,
    },
    turning: {
      maxTurnRateRadPerSec: 3.8,
      turnAccelRadPerSec2: 15.0,
      minTurnRadiusMeters: 0.22,
      maxBankRad: 0.2,
      bankGain: 0.16,
    },
    animation: {
      walkStrideRu: 0.28,
      runStrideRu: 0.46,
      swimStrokeRu: 0.58,
      wingbeatRu: 0.5,
      hoverPulseHz: 0.45,
      idleBreathHz: 0.4,
    },
    slopeDragCoeff: 0.8,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.02,
      morning: 0.74,
      midday: 0.68,
      golden_hour: 0.92,
      twilight: 1.18,
      night: 1.18,
    },
  },

  sea_turtle: {
    id: 'sea_turtle',
    salinityRealm: 'marine',
    gaitStyle: 'chelonia_crawl_swim',
    chronotype: 'diurnal',
    bodyLengthMeters: 1.1,
    renderScale: 1.56,
    speedsMps: { forage: 0.75, cruise: 1.65, burst: 3.6 },
    dutyCycle: {
      moveBoutSec: 7.5,
      pauseBoutSec: 1.4,
      waterDutyOverride: 0.84,
      landDutyOverride: 0.32,
    },
    stamina: {
      burstDurationSec: 4.8,
      recoveryDurationSec: 13.0,
      exhaustionThreshold: 0.14,
      readyThreshold: 0.4,
    },
    turning: {
      maxTurnRateRadPerSec: 1.65,
      landMaxTurnRateRadPerSec: 0.7,
      turnAccelRadPerSec2: 4.8,
      minTurnRadiusMeters: 1.35,
      maxBankRad: 0.28,
      bankGain: 0.28,
    },
    animation: {
      walkStrideRu: 0.26,
      runStrideRu: 0.38,
      swimStrokeRu: 0.78,
      wingbeatRu: 0.78,
      hoverPulseHz: 0.28,
      idleBreathHz: 0.22,
    },
    slopeDragCoeff: 2.6,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 0.98,
      morning: 1.08,
      midday: 1.08,
      golden_hour: 1.02,
      twilight: 0.86,
      night: 0.74,
    },
  },

  manta_ray: {
    id: 'manta_ray',
    salinityRealm: 'marine',
    gaitStyle: 'mobuliform_glide',
    chronotype: 'diurnal',
    bodyLengthMeters: 1.85,
    renderScale: 2.15,
    speedsMps: { forage: 1.1, cruise: 2.1, burst: 4.8 },
    dutyCycle: { moveBoutSec: 30.0, pauseBoutSec: 0 },
    stamina: {
      burstDurationSec: 4.2,
      recoveryDurationSec: 13.5,
      exhaustionThreshold: 0.14,
      readyThreshold: 0.4,
    },
    turning: {
      maxTurnRateRadPerSec: 1.35,
      turnAccelRadPerSec2: 3.6,
      minTurnRadiusMeters: 2.4,
      maxBankRad: 0.42,
      bankGain: 0.42,
    },
    animation: {
      walkStrideRu: 0.9,
      runStrideRu: 1.25,
      swimStrokeRu: 1.15,
      wingbeatRu: 1.15,
      hoverPulseHz: 0.42,
      idleBreathHz: 0.35,
    },
    slopeDragCoeff: 0,
    obligateContinuousMover: true,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.02,
      morning: 1.05,
      midday: 1.05,
      golden_hour: 1.04,
      twilight: 0.96,
      night: 0.92,
    },
  },

  sea_otter: {
    id: 'sea_otter',
    salinityRealm: 'marine',
    gaitStyle: 'lutrine_float_dive',
    chronotype: 'crepuscular',
    bodyLengthMeters: 1.22,
    renderScale: 1.28,
    speedsMps: { forage: 0.34, cruise: 1.25, burst: 2.5 },
    dutyCycle: {
      moveBoutSec: 3.6,
      pauseBoutSec: 4.2,
      waterDutyOverride: 0.46,
      landDutyOverride: 0.36,
    },
    stamina: {
      burstDurationSec: 4.0,
      recoveryDurationSec: 11.0,
      exhaustionThreshold: 0.14,
      readyThreshold: 0.38,
    },
    turning: {
      maxTurnRateRadPerSec: 3.1,
      landMaxTurnRateRadPerSec: 1.9,
      turnAccelRadPerSec2: 10.0,
      minTurnRadiusMeters: 0.65,
      maxBankRad: 0.26,
      bankGain: 0.22,
    },
    animation: {
      walkStrideRu: 0.36,
      runStrideRu: 0.56,
      swimStrokeRu: 0.56,
      wingbeatRu: 0.56,
      hoverPulseHz: 0.35,
      idleBreathHz: 0.38,
    },
    slopeDragCoeff: 1.9,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.14,
      morning: 1.0,
      midday: 0.96,
      golden_hour: 1.14,
      twilight: 1.08,
      night: 0.72,
    },
  },

  dolphin: {
    id: 'dolphin',
    salinityRealm: 'marine',
    gaitStyle: 'cetacean_fluke',
    chronotype: 'cathemeral',
    bodyLengthMeters: 2.85,
    renderScale: 1.88,
    speedsMps: { forage: 1.5, cruise: 2.85, burst: 8.6 },
    dutyCycle: { moveBoutSec: 16.0, pauseBoutSec: 0.8 },
    stamina: {
      burstDurationSec: 6.5,
      recoveryDurationSec: 12.0,
      exhaustionThreshold: 0.12,
      readyThreshold: 0.36,
    },
    turning: {
      maxTurnRateRadPerSec: 2.9,
      turnAccelRadPerSec2: 9.5,
      minTurnRadiusMeters: 1.65,
      maxBankRad: 0.38,
      bankGain: 0.3,
    },
    animation: {
      walkStrideRu: 0.8,
      runStrideRu: 1.2,
      swimStrokeRu: 0.98,
      wingbeatRu: 0.98,
      hoverPulseHz: 0.55,
      idleBreathHz: 0.4,
    },
    slopeDragCoeff: 0,
    obligateContinuousMover: true,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.05,
      morning: 1.02,
      midday: 1.0,
      golden_hour: 1.05,
      twilight: 1.0,
      night: 0.94,
    },
  },

  shark: {
    id: 'shark',
    salinityRealm: 'marine',
    gaitStyle: 'carangiform_swim',
    chronotype: 'cathemeral',
    bodyLengthMeters: 2.3,
    renderScale: 2.2,
    speedsMps: { forage: 1.25, cruise: 2.2, burst: 7.2 },
    dutyCycle: { moveBoutSec: 30.0, pauseBoutSec: 0 },
    stamina: {
      burstDurationSec: 3.8,
      recoveryDurationSec: 14.0,
      exhaustionThreshold: 0.14,
      readyThreshold: 0.4,
    },
    turning: {
      maxTurnRateRadPerSec: 1.95,
      turnAccelRadPerSec2: 6.2,
      minTurnRadiusMeters: 1.9,
      maxBankRad: 0.32,
      bankGain: 0.3,
    },
    animation: {
      walkStrideRu: 0.85,
      runStrideRu: 1.25,
      swimStrokeRu: 1.06,
      wingbeatRu: 1.06,
      hoverPulseHz: 0.52,
      idleBreathHz: 0.42,
    },
    slopeDragCoeff: 0,
    obligateContinuousMover: true,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.1,
      morning: 0.96,
      midday: 0.95,
      golden_hour: 1.08,
      twilight: 1.12,
      night: 1.12,
    },
  },

  humpback_whale: {
    id: 'humpback_whale',
    salinityRealm: 'marine',
    gaitStyle: 'cetacean_fluke',
    chronotype: 'cathemeral',
    bodyLengthMeters: 13.8,
    renderScale: 3.35,
    speedsMps: { forage: 1.05, cruise: 1.95, burst: 4.6 },
    dutyCycle: { moveBoutSec: 22.0, pauseBoutSec: 1.4 },
    stamina: {
      burstDurationSec: 3.5,
      recoveryDurationSec: 18.0,
      exhaustionThreshold: 0.16,
      readyThreshold: 0.45,
    },
    turning: {
      maxTurnRateRadPerSec: 0.58,
      turnAccelRadPerSec2: 1.25,
      minTurnRadiusMeters: 8.5,
      maxBankRad: 0.28,
      bankGain: 0.55,
    },
    animation: {
      walkStrideRu: 1.8,
      runStrideRu: 2.5,
      swimStrokeRu: 2.15,
      wingbeatRu: 2.15,
      hoverPulseHz: 0.18,
      idleBreathHz: 0.16,
    },
    slopeDragCoeff: 0,
    obligateContinuousMover: true,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.04,
      morning: 1.02,
      midday: 1.0,
      golden_hour: 1.04,
      twilight: 1.0,
      night: 0.96,
    },
  },

  seagull: {
    id: 'seagull',
    salinityRealm: 'marine',
    gaitStyle: 'avian_flap_soar',
    chronotype: 'diurnal',
    bodyLengthMeters: 0.46,
    renderScale: 1.28,
    speedsMps: { forage: 4.6, cruise: 6.8, burst: 11.5 },
    dutyCycle: { moveBoutSec: 7.2, pauseBoutSec: 3.4 },
    stamina: {
      burstDurationSec: 4.0,
      recoveryDurationSec: 10.0,
      exhaustionThreshold: 0.14,
      readyThreshold: 0.38,
    },
    turning: {
      maxTurnRateRadPerSec: 2.8,
      turnAccelRadPerSec2: 10.0,
      minTurnRadiusMeters: 1.8,
      maxBankRad: 0.54,
      bankGain: 0.44,
    },
    animation: {
      walkStrideRu: 0.22,
      runStrideRu: 0.34,
      swimStrokeRu: 0.36,
      wingbeatRu: 0.96,
      hoverPulseHz: 0,
      idleBreathHz: 0.46,
    },
    slopeDragCoeff: 0.7,
    obligateContinuousMover: false,
    saltatoryHopper: false,
    dielMultipliers: {
      dawn: 1.04,
      morning: 1.1,
      midday: 1.1,
      golden_hour: 1.06,
      twilight: 0.8,
      night: 0.5,
    },
  },
  ...LAND_FAUNA_LOCOMOTION,
};

const LOCOMOTION_SPECIES_SET = new Set<string>(LOCOMOTION_SPECIES_IDS);

export function isLocomotionSpeciesId(id: string): id is LocomotionSpeciesId {
  return LOCOMOTION_SPECIES_SET.has(id);
}

export function getSpeciesLocomotionProfile(
  speciesId: string,
): SpeciesLocomotionProfile {
  if (isLocomotionSpeciesId(speciesId)) {
    return SPECIES_LOCOMOTION_PROFILES[speciesId];
  }
  return SPECIES_LOCOMOTION_PROFILES.deer;
}

export function metersPerSecToBodyLengthsPerSec(
  speciesId: string,
  mps: number,
): number {
  const profile = getSpeciesLocomotionProfile(speciesId);
  return Math.max(0, mps) / Math.max(0.05, profile.bodyLengthMeters);
}

export function isAquaticOrMarineWaterBiome(biome: string): boolean {
  return (
    biome === 'water_deep' ||
    biome === 'water_shallow' ||
    biome === 'coastal_shelf' ||
    biome === 'open_ocean' ||
    biome === 'ocean_coastal' ||
    biome === 'coral_reef' ||
    biome === 'kelp_forest' ||
    biome === 'ocean_deep' ||
    biome === 'seagrass'
  );
}

export function isShoreOrBeachBiome(biome: string): boolean {
  return biome === 'shore' || biome === 'coastal_shore';
}

export function resolveSpeedTier(
  behaviorState: string,
  burstAvailable = true,
): SpeedTier {
  if (behaviorState === 'idle' || behaviorState === 'eat') {
    return 'rest';
  }
  if (behaviorState === 'dying') {
    return 'forage';
  }
  if (behaviorState === 'flee' || behaviorState === 'hunt') {
    return burstAvailable ? 'burst' : 'cruise';
  }
  if (behaviorState === 'forage') {
    return 'forage';
  }
  return 'cruise';
}

/**
 * Biologically grounded medium & substrate speed multiplier.
 * Captures chelonia crawl-vs-swim ratios (`turtle` `0.26x` on land, `sea_turtle` `0.085x` on sand),
 * crocodilian slow bank stalk (`0.36x`) vs shoreline/aquatic ambush lunge, avian flight vs ground hop,
 * and mountain slope drag.
 */
export function computeMediumSpeedMultiplier(
  speciesId: string,
  options: {
    biome: string;
    slope?: number;
    airborne?: boolean;
    tier?: SpeedTier;
  },
): number {
  const profile = getSpeciesLocomotionProfile(speciesId);
  const { biome, airborne = false, tier = 'cruise' } = options;
  const slope = clamp01(options.slope ?? 0);
  const inWater = isAquaticOrMarineWaterBiome(biome);
  const onShore = isShoreOrBeachBiome(biome);
  const slopeFactor = 1 / (1 + profile.slopeDragCoeff * slope);

  if (profile.gaitStyle === 'avian_flap_soar') {
    if (airborne) return 1.0;
    const groundRatio =
      profile.id === 'falcon'
        ? 0.04
        : profile.id === 'seagull'
          ? 0.07
          : 0.08;
    return groundRatio * slopeFactor;
  }

  if (profile.id === 'sea_turtle') {
    if (inWater) {
      if (biome === 'coral_reef' || biome === 'seagrass') return 1.02;
      return 1.0;
    }
    // Labored fore-flipper beach haul-out crawl (~0.14 m/s vs ~1.65 m/s swim).
    return 0.085 * slopeFactor;
  }

  if (profile.id === 'turtle') {
    if (inWater) return 1.0;
    // Deliberate freshwater pond-slider crawl (~0.15 m/s on land vs ~0.58 m/s swim).
    return 0.26 * slopeFactor;
  }

  if (profile.id === 'crocodile') {
    if (inWater) return 1.0;
    if (tier === 'burst') {
      // Shoreline high-walk / belly-slide ambush lunge onto bank.
      return (onShore ? 0.68 : 0.52) * slopeFactor;
    }
    // Slow cryptic bank stalk (~0.28 m/s).
    return (onShore ? 0.36 : 0.32) * slopeFactor;
  }

  if (profile.id === 'frog') {
    if (onShore) return 1.0;
    if (biome === 'water_shallow') return 0.82;
    if (biome === 'water_deep') return 0.68;
    if (inWater) return 0.72;
    return 0.88 * slopeFactor;
  }

  if (profile.id === 'sea_otter') {
    if (biome === 'kelp_forest') return 1.05;
    if (inWater) return 1.0;
    return 0.4 * slopeFactor;
  }

  if (profile.id === 'shore_crab') {
    if (biome === 'coastal_shore' || biome === 'shore') return 1.0 * slopeFactor;
    if (
      biome === 'ocean_coastal' ||
      biome === 'coastal_shelf' ||
      biome === 'coral_reef' ||
      biome === 'kelp_forest'
    ) {
      return 0.78;
    }
    if (inWater) return 0.45;
    return 0.85 * slopeFactor;
  }

  if (profile.id === 'common_octopus') {
    if (biome === 'coral_reef' || biome === 'kelp_forest') return 1.05;
    if (inWater) return 0.96;
    if (onShore) return 0.38;
    return 0.15;
  }

  if (
    profile.gaitStyle === 'carangiform_swim' ||
    profile.gaitStyle === 'cetacean_fluke' ||
    profile.gaitStyle === 'mobuliform_glide' ||
    profile.gaitStyle === 'cnidarian_bell_pulse'
  ) {
    if (!inWater) return 0.08;
    if (profile.id === 'clownfish') {
      return biome === 'coral_reef'
        ? 1.05
        : biome === 'ocean_coastal' || biome === 'coastal_shelf'
          ? 0.92
          : 0.75;
    }
    if (profile.id === 'humpback_whale') {
      return biome === 'ocean_deep' || biome === 'open_ocean' ? 1.0 : 0.9;
    }
    if (profile.id === 'manta_ray' && biome === 'kelp_forest') {
      return 0.9;
    }
    if (biome === 'water_deep' || biome === 'ocean_deep' || biome === 'open_ocean') {
      return 1.03;
    }
    return 1.0;
  }

  // Terrestrial quadrupeds & saltatory rabbits.
  if (inWater) {
    if (profile.id === 'bear' && biome === 'water_shallow') return 0.68;
    return 0.28;
  }
  const understoryFactor =
    biome === 'forest'
      ? profile.id === 'fox'
        ? 0.96
        : 0.93
      : onShore
        ? 0.9
        : 1.0;
  return slopeFactor * understoryFactor;
}

/**
 * How speed swings within one stride, as `floor + swing * max(0, sin(phase))`. A hop or a
 * bell pulse surges above the figure for its speed tier and coasts below it, and averages
 * under it over the stride. `speciesSpeedCeilingMps` reads the peaks from here.
 */
const BELL_PULSE_ENVELOPE = { floor: 0.52, swing: 0.68 } as const;
/** A hopper at full flight keeps more ground speed between footfalls than one ambling. */
const SPRINT_HOP_ENVELOPE = { floor: 0.62, swing: 0.52 } as const;
const BOUT_HOP_ENVELOPE = { floor: 0.22, swing: 1.28 } as const;

/** What a tired animal still fleeing or chasing makes of its walk figure. */
const TIRED_ESCAPE_CRUISE_FACTOR = 1.14;
const INDIVIDUAL_SPEED_SCALE_RANGE = { min: 0.82, max: 1.2 } as const;
const JUVENILE_SPEED_SCALE_RANGE = { min: 0.5, max: 1.1 } as const;
const DIEL_SPEED_MOD_RANGE = { min: 0.78, max: 1.08 } as const;

function juvenileSpeedFactor(juvenileScale: number): number {
  return clamp(
    0.76 + 0.24 * clamp(juvenileScale, JUVENILE_SPEED_SCALE_RANGE.min, JUVENILE_SPEED_SCALE_RANGE.max),
    0.82,
    1.03,
  );
}

/**
 * Evaluate deterministic per-entity intermittent bout-and-pause duty cycle +
 * optional saltatory hop or cnidarian bell-pulse velocity envelope.
 */
export function evaluateBoutDutyState(
  speciesId: string,
  options: {
    simTime: number;
    entityPhaseSeed: number;
    behaviorState: string;
    inWater: boolean;
    airborne: boolean;
    locoPhase?: number;
    nearHazard?: boolean;
    dielActivityMultiplier?: number;
  },
): {
  moving: boolean;
  boutProgress: number;
  pulseEnvelope: number;
} {
  const profile = getSpeciesLocomotionProfile(speciesId);
  const {
    simTime,
    entityPhaseSeed,
    behaviorState,
    inWater,
    airborne,
    locoPhase = 0,
    nearHazard = false,
  } = options;
  const diel = clamp(options.dielActivityMultiplier ?? 1, 0.35, 1.35);

  if (behaviorState === 'idle' || behaviorState === 'eat') {
    return { moving: false, boutProgress: 0, pulseEnvelope: 0 };
  }

  // Emergency escape, active predation chase, mate approach, or airborne flight stay moving.
  if (
    nearHazard ||
    behaviorState === 'flee' ||
    behaviorState === 'hunt' ||
    behaviorState === 'mate' ||
    airborne ||
    profile.obligateContinuousMover
  ) {
    let pulseEnvelope = 1;
    if (profile.id === 'moon_jellyfish') {
      const bellPhase = wrapPhaseTwoPi(simTime * TWO_PI * 0.55 + entityPhaseSeed);
      pulseEnvelope =
        BELL_PULSE_ENVELOPE.floor + BELL_PULSE_ENVELOPE.swing * Math.max(0, Math.sin(bellPhase));
    } else if (profile.saltatoryHopper && !inWater) {
      // Sprint bounds maintain higher ground momentum between footfalls.
      pulseEnvelope =
        SPRINT_HOP_ENVELOPE.floor + SPRINT_HOP_ENVELOPE.swing * Math.max(0, Math.sin(locoPhase));
    }
    return { moving: true, boutProgress: 0.5, pulseEnvelope };
  }

  const baseMove = Math.max(0.4, profile.dutyCycle.moveBoutSec);
  const basePause = Math.max(0, profile.dutyCycle.pauseBoutSec);
  if (basePause <= 0.01) {
    return { moving: true, boutProgress: 0.5, pulseEnvelope: 1 };
  }

  const basePeriod = baseMove + basePause;
  let targetDuty = baseMove / basePeriod;
  if (inWater && typeof profile.dutyCycle.waterDutyOverride === 'number') {
    targetDuty = profile.dutyCycle.waterDutyOverride;
  } else if (!inWater && typeof profile.dutyCycle.landDutyOverride === 'number') {
    targetDuty = profile.dutyCycle.landDutyOverride;
  }
  // Diel activity rhythm gently widens/narrows active bout share without freezing wildlife at night.
  const effectiveDuty = clamp(targetDuty * (0.65 + 0.35 * diel), 0.12, 0.98);
  const seedJitter = 0.88 + (((Math.abs(Math.sin(entityPhaseSeed * 12.9898)) * 1000) % 1) * 0.24);
  const period = basePeriod * seedJitter;
  const offsetSec = (wrapPhaseTwoPi(entityPhaseSeed) / TWO_PI) * period;
  const cyclePos = (((simTime + offsetSec) % period) + period) % period;
  const moveWindow = period * effectiveDuty;
  const moving = cyclePos < moveWindow;
  const boutProgress = moving
    ? cyclePos / Math.max(0.01, moveWindow)
    : (cyclePos - moveWindow) / Math.max(0.01, period - moveWindow);

  if (!moving) {
    return { moving: false, boutProgress, pulseEnvelope: 0 };
  }

  let pulseEnvelope = 1;
  if (profile.saltatoryHopper && !inWater) {
    // Ballistic hop envelope: forward surges coincide with hind-limb push-off!
    pulseEnvelope =
      BOUT_HOP_ENVELOPE.floor + BOUT_HOP_ENVELOPE.swing * Math.max(0, Math.sin(locoPhase));
  }
  return { moving: true, boutProgress, pulseEnvelope };
}

/**
 * Advance anaerobic burst stamina with hysteresis so exhausted animals smoothly
 * fall back to sustainable aerobic cruise speed rather than stuttering on/off.
 */
export function stepSprintStamina(
  speciesId: string,
  prevStamina: number,
  prevExhausted: boolean,
  wantsBurst: boolean,
  health: number,
  dt: number,
): {
  stamina: number;
  exhausted: boolean;
  burstActive: boolean;
} {
  const profile = getSpeciesLocomotionProfile(speciesId);
  const safeDt = Math.max(0, dt);
  const clampedPrev = clamp01(Number.isFinite(prevStamina) ? prevStamina : 1);
  const clampedHealth = clamp01(Number.isFinite(health) ? health : 1);

  let exhausted = prevExhausted || clampedPrev <= profile.stamina.exhaustionThreshold;
  if (exhausted && clampedPrev >= profile.stamina.readyThreshold) {
    exhausted = false;
  }

  const burstActive = wantsBurst && !exhausted && clampedHealth > 0.3;
  let nextStamina: number;
  if (burstActive) {
    const drainRate = 1 / Math.max(0.5, profile.stamina.burstDurationSec);
    nextStamina = clamp01(clampedPrev - drainRate * safeDt);
    if (nextStamina <= profile.stamina.exhaustionThreshold) {
      exhausted = true;
    }
  } else {
    const recovRate =
      (1 / Math.max(1, profile.stamina.recoveryDurationSec)) *
      (0.65 + 0.35 * clampedHealth);
    nextStamina = clamp01(clampedPrev + recovRate * safeDt);
    if (exhausted && nextStamina >= profile.stamina.readyThreshold) {
      exhausted = false;
    }
  }

  return {
    stamina: nextStamina,
    exhausted,
    burstActive: burstActive && !exhausted,
  };
}

export type TargetSpeedResult = {
  speedMps: number;
  renderSpeedRu: number;
  simSpeed: number;
  tier: SpeedTier;
  moving: boolean;
  burstActive: boolean;
};

/**
 * Compute instantaneous physically calibrated speed (`m/s`, `renderUnits/s`, and `simUnits/s`)
 * from species biology, behavior state, medium/substrate, stamina, duty cycle, and diel phase.
 */
export function computeTargetSpeedMps(
  speciesId: string,
  options: {
    behaviorState: string;
    biome: string;
    slope?: number;
    airborne?: boolean;
    stamina?: number;
    exhausted?: boolean;
    simTime?: number;
    entityPhaseSeed?: number;
    locoPhase?: number;
    nearHazard?: boolean;
    individualSpeedScale?: number;
    juvenileScale?: number;
    /**
     * What the animal's age, health and satiety make of its species' speed, 0 to 1
     * (`conditionSpeedFactor` in `behaviour.ts`). It can only slow an animal.
     */
    conditionFactor?: number;
    dielActivityMultiplier?: number;
    horizontalScale?: number;
    metersPerRenderUnit?: number;
  },
): TargetSpeedResult {
  const profile = getSpeciesLocomotionProfile(speciesId);
  const stamina = clamp01(options.stamina ?? 1);
  const exhausted =
    Boolean(options.exhausted) || stamina <= profile.stamina.exhaustionThreshold;
  const wantsBurst =
    options.behaviorState === 'flee' || options.behaviorState === 'hunt';
  const burstActive = wantsBurst && !exhausted;
  const tier = resolveSpeedTier(options.behaviorState, burstActive);

  const inWater = isAquaticOrMarineWaterBiome(options.biome);
  const airborne = Boolean(options.airborne);

  const bout = evaluateBoutDutyState(speciesId, {
    simTime: options.simTime ?? 0,
    entityPhaseSeed: options.entityPhaseSeed ?? 0,
    behaviorState: options.behaviorState,
    inWater,
    airborne,
    locoPhase: options.locoPhase,
    nearHazard: options.nearHazard,
    dielActivityMultiplier: options.dielActivityMultiplier,
  });

  if (tier === 'rest' || !bout.moving) {
    if (profile.obligateContinuousMover && inWater) {
      // Obligate ram-ventilators & pelagic drifters maintain slow forward flow even when resting/feeding.
      const minFlowMps = profile.speedsMps.forage * 0.78;
      return {
        speedMps: minFlowMps,
        renderSpeedRu: metersPerSecToRenderSpeed(minFlowMps, options.metersPerRenderUnit),
        simSpeed: metersPerSecToSimSpeed(
          minFlowMps,
          options.horizontalScale,
          options.metersPerRenderUnit,
        ),
        tier: 'forage',
        moving: true,
        burstActive: false,
      };
    }
    return {
      speedMps: 0,
      renderSpeedRu: 0,
      simSpeed: 0,
      tier: 'rest',
      moving: false,
      burstActive: false,
    };
  }

  let baseMps: number;
  if (tier === 'burst') {
    baseMps = profile.speedsMps.burst;
  } else if (tier === 'forage') {
    baseMps =
      options.behaviorState === 'dying'
        ? profile.speedsMps.forage * 0.45
        : profile.speedsMps.forage;
  } else {
    // When wantsBurst is true (fleeing/hunting) after anaerobic exhaustion, sustain brisk aerobic top-end.
    baseMps = wantsBurst
      ? profile.speedsMps.cruise * TIRED_ESCAPE_CRUISE_FACTOR
      : profile.speedsMps.cruise;
  }

  const mediumMult = computeMediumSpeedMultiplier(speciesId, {
    biome: options.biome,
    slope: options.slope,
    airborne,
    tier,
  });

  const indivScale = clamp(
    options.individualSpeedScale ?? 1,
    INDIVIDUAL_SPEED_SCALE_RANGE.min,
    INDIVIDUAL_SPEED_SCALE_RANGE.max,
  );
  const juvFactor = juvenileSpeedFactor(options.juvenileScale ?? 1);
  // Diel modulation gently tunes calm patrol/forage speed while keeping escape sprints 100% responsive.
  const dielSpeedMod =
    tier === 'burst' || options.nearHazard
      ? 1.0
      : clamp(
          0.82 + 0.18 * (options.dielActivityMultiplier ?? 1),
          DIEL_SPEED_MOD_RANGE.min,
          DIEL_SPEED_MOD_RANGE.max,
        );

  const condition = clamp(options.conditionFactor ?? 1, 0, 1);

  const speedMps = Math.max(
    0,
    baseMps * mediumMult * bout.pulseEnvelope * indivScale * juvFactor * dielSpeedMod * condition,
  );

  return {
    speedMps,
    renderSpeedRu: metersPerSecToRenderSpeed(speedMps, options.metersPerRenderUnit),
    simSpeed: metersPerSecToSimSpeed(
      speedMps,
      options.horizontalScale,
      options.metersPerRenderUnit,
    ),
    tier,
    moving: speedMps > 1e-4,
    burstActive,
  };
}

/**
 * Every ground or water `computeMediumSpeedMultiplier` tells apart: the simulation's biomes,
 * and the marine names the renderer also passes. Any other land counts as open ground.
 */
export const LOCOMOTION_MEDIA = [
  'water_deep',
  'water_shallow',
  'coastal_shelf',
  'coral_reef',
  'kelp_forest',
  'open_ocean',
  'ocean_coastal',
  'ocean_deep',
  'seagrass',
  'shore',
  'coastal_shore',
  'grass',
  'flower_meadow',
  'forest',
  'dirt',
  'mountain',
  'snow_peak',
  'lava',
] as const;

const speedCeilingCache = new Map<string, { peakMps: number; strideAverageMps: number }>();

function speedCeilings(speciesId: string): { peakMps: number; strideAverageMps: number } {
  const cached = speedCeilingCache.get(speciesId);
  if (cached) return cached;
  const profile = getSpeciesLocomotionProfile(speciesId);
  const { forage, cruise, burst } = profile.speedsMps;
  const bell = profile.id === 'moon_jellyfish';
  const dielMax = DIEL_SPEED_MOD_RANGE.max;
  let peak = 0;
  let average = 0;
  for (const biome of LOCOMOTION_MEDIA) {
    const hops = profile.saltatoryHopper && !isAquaticOrMarineWaterBiome(biome);
    // Fleeing, chasing, a hazard underfoot, or steady travel: the sprint envelope.
    const escapePeak = bell
      ? BELL_PULSE_ENVELOPE.floor + BELL_PULSE_ENVELOPE.swing
      : hops
        ? SPRINT_HOP_ENVELOPE.floor + SPRINT_HOP_ENVELOPE.swing
        : 1;
    // Ambling in bouts.
    const boutPeak = hops ? BOUT_HOP_ENVELOPE.floor + BOUT_HOP_ENVELOPE.swing : 1;
    for (const airborne of [false, true]) {
      const medium = (tier: SpeedTier) =>
        computeMediumSpeedMultiplier(speciesId, { biome, slope: 0, airborne, tier });
      // A sprint ignores the hour of day. The slower tiers go a little faster at an animal's active hours.
      const sprint = burst * medium('burst');
      const travel =
        Math.max(cruise * TIRED_ESCAPE_CRUISE_FACTOR * medium('cruise'), forage * medium('forage')) * dielMax;
      peak = Math.max(
        peak,
        sprint * escapePeak,
        travel * escapePeak,
        Math.max(cruise * medium('cruise'), forage * medium('forage')) * dielMax * boutPeak,
      );
      // Over a whole stride a surge and its coast come out under the tier's figure.
      average = Math.max(average, sprint, travel);
    }
  }
  const individual = INDIVIDUAL_SPEED_SCALE_RANGE.max * juvenileSpeedFactor(JUVENILE_SPEED_SCALE_RANGE.max);
  const out = { peakMps: peak * individual, strideAverageMps: average * individual };
  speedCeilingCache.set(speciesId, out);
  return out;
}

/**
 * The fastest any animal of a species can move in an instant, in m/s: the best of its speed
 * tiers, on the ground or water it is quickest in, for its fastest individual, at the top of
 * a hop or bell pulse. `computeTargetSpeedMps` never returns more, whatever it is given.
 */
export function speciesSpeedCeilingMps(speciesId: string): number {
  return speedCeilings(speciesId).peakMps;
}

/**
 * The fastest any animal of a species can cover ground over a whole stride, in m/s. A hop or
 * bell pulse surges above this and coasts below it, so it leaves the gait envelope out.
 */
export function speciesStrideAverageSpeedCeilingMps(speciesId: string): number {
  return speedCeilings(speciesId).strideAverageMps;
}

/**
 * Integrate yaw heading, angular turn velocity, and aerodynamic/hydrodynamic roll bank
 * with body-mass inertia and minimum forward turn-radius constraints.
 */
export function stepHeadingAndBank(
  speciesId: string,
  options: {
    currentHeading: number;
    desiredHeading: number;
    prevTurnRate: number;
    prevBankRad?: number;
    speedMps: number;
    inWater: boolean;
    airborne: boolean;
    dt: number;
  },
  out?: { heading: number; turnRate: number; bankRad: number },
): {
  heading: number;
  turnRate: number;
  bankRad: number;
} {
  const profile = getSpeciesLocomotionProfile(speciesId);
  const safeDt = clamp(options.dt, 0, 0.5);
  if (safeDt <= 1e-6) {
    const heading = wrapAngleSigned(options.currentHeading);
    const turnRate = options.prevTurnRate;
    const bankRad = options.prevBankRad ?? 0;
    if (out) {
      out.heading = heading;
      out.turnRate = turnRate;
      out.bankRad = bankRad;
      return out;
    }
    return { heading, turnRate, bankRad };
  }

  const baseMaxTurn =
    !options.inWater &&
    !options.airborne &&
    typeof profile.turning.landMaxTurnRateRadPerSec === 'number'
      ? profile.turning.landMaxTurnRateRadPerSec
      : profile.turning.maxTurnRateRadPerSec;

  // Enforce minimum forward turn radius `R_min` when cruising/sprinting forward.
  const radiusCap =
    options.speedMps > 0.25 && profile.turning.minTurnRadiusMeters > 0.05
      ? Math.max(
          baseMaxTurn * 0.42,
          Math.max(options.speedMps, profile.speedsMps.cruise * 0.45) /
            profile.turning.minTurnRadiusMeters,
        )
      : baseMaxTurn;
  const effectiveMaxTurn = Math.min(baseMaxTurn, radiusCap);

  const deltaYaw = wrapAngleSigned(options.desiredHeading - options.currentHeading);
  const desiredTurnRate = clamp(
    deltaYaw / Math.max(safeDt, 0.08),
    -effectiveMaxTurn,
    effectiveMaxTurn,
  );

  const maxDeltaOmega = profile.turning.turnAccelRadPerSec2 * safeDt;
  const turnRate = clamp(
    options.prevTurnRate +
      clamp(desiredTurnRate - options.prevTurnRate, -maxDeltaOmega, maxDeltaOmega),
    -effectiveMaxTurn,
    effectiveMaxTurn,
  );

  // Prevent overshooting small residual heading deltas on the step.
  const stepAngle =
    Math.abs(turnRate * safeDt) > Math.abs(deltaYaw) &&
    Math.sign(turnRate) === Math.sign(deltaYaw)
      ? deltaYaw
      : turnRate * safeDt;
  const heading = wrapAngleSigned(options.currentHeading + stepAngle);

  const speedRatio = clamp(
    options.speedMps / Math.max(0.15, profile.speedsMps.cruise),
    0,
    2.2,
  );
  const targetBank = clamp(
    -turnRate * profile.turning.bankGain * Math.min(1.45, 0.35 + speedRatio * 0.75),
    -profile.turning.maxBankRad,
    profile.turning.maxBankRad,
  );
  const bankAlpha = 1 - Math.exp(-safeDt * 7.5);
  const prevBank = Number.isFinite(options.prevBankRad) ? options.prevBankRad! : 0;
  const bankRad = prevBank + (targetBank - prevBank) * bankAlpha;

  if (out) {
    out.heading = heading;
    out.turnRate = turnRate;
    out.bankRad = bankRad;
    return out;
  }
  return { heading, turnRate, bankRad };
}

/**
 * Advance stride-locked `[0, 2π)` locomotion cycle phase (`speed / strideLength`)
 * separately from calm idle breathing phase — eliminating both foot-sliding at low
 * speed and high-`t` limb/fin vibration from `phase * variableFrequency`.
 */
export function stepStrideAnimationPhase(
  speciesId: string,
  options: {
    prevLocoPhase: number;
    prevIdlePhase: number;
    renderSpeedRu: number;
    actionState: string;
    inWater: boolean;
    airborne: boolean;
    entityScale?: number;
    dt: number;
  },
  out?: {
    locoPhase: number;
    idlePhase: number;
    strideRateRadPerSec: number;
    normalizedSpeed: number;
    walkBlendWeight: number;
  },
): {
  locoPhase: number;
  idlePhase: number;
  strideRateRadPerSec: number;
  normalizedSpeed: number;
  walkBlendWeight: number;
} {
  const profile = getSpeciesLocomotionProfile(speciesId);
  const safeDt = clamp(options.dt, 0, 0.25);
  const scale = clamp(options.entityScale ?? 1, 0.45, 1.5);
  const speedRu = Math.max(0, Number.isFinite(options.renderSpeedRu) ? options.renderSpeedRu : 0);

  let cycleLengthRu: number;
  if (options.airborne) {
    cycleLengthRu = profile.animation.wingbeatRu * scale;
  } else if (options.inWater || options.actionState === 'swim') {
    cycleLengthRu = profile.animation.swimStrokeRu * scale;
  } else if (options.actionState === 'run') {
    cycleLengthRu = profile.animation.runStrideRu * scale;
  } else {
    cycleLengthRu = profile.animation.walkStrideRu * scale;
  }

  const hoverHz =
    options.inWater || profile.id === 'moon_jellyfish'
      ? profile.animation.hoverPulseHz
      : 0;
  // On land (`hoverHz === 0`), stationary agents have exact `0 rad/s` limb cycle rate (zero foot-slide!).
  const strideHz = speedRu / Math.max(0.08, cycleLengthRu);
  const effectiveCycleHz =
    options.actionState === 'idle' && !options.inWater && !options.airborne
      ? 0
      : Math.max(hoverHz, strideHz);

  const strideRateRadPerSec = TWO_PI * Math.min(6.5, effectiveCycleHz);
  const locoPhase = wrapPhaseTwoPi(options.prevLocoPhase + strideRateRadPerSec * safeDt);
  const idlePhase = wrapPhaseTwoPi(
    options.prevIdlePhase + TWO_PI * profile.animation.idleBreathHz * safeDt,
  );

  const refCruiseRu = Math.max(
    0.025,
    metersPerSecToRenderSpeed(
      profile.speedsMps.cruise *
        (options.inWater
          ? 1
          : options.airborne
            ? 1
            : computeMediumSpeedMultiplier(speciesId, {
                biome: 'grass',
                airborne: false,
              })),
    ),
  );
  const normalizedSpeed = clamp(speedRu / refCruiseRu, 0, 2.2);
  const walkBlendWeight = clamp01(normalizedSpeed * 1.15);

  if (out) {
    out.locoPhase = locoPhase;
    out.idlePhase = idlePhase;
    out.strideRateRadPerSec = strideRateRadPerSec;
    out.normalizedSpeed = normalizedSpeed;
    out.walkBlendWeight = walkBlendWeight;
    return out;
  }
  return {
    locoPhase,
    idlePhase,
    strideRateRadPerSec,
    normalizedSpeed,
    walkBlendWeight,
  };
}
