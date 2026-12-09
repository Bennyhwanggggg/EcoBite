/**
 * Continuous fields behind every cover decision: elevation, temperature,
 * moisture, fertility and volcanic activity. Diet moves these fields. It never
 * writes cover directly.
 */
import { DEFAULT_ATTRIBUTES, type AttributeVector } from '../attributes/types';
import { BIOME_INDEX, type EnvironmentRules } from './rules';

const B = BIOME_INDEX;

/** Per-cell inputs to classification. Static parts come from the seed. */
export type CellFields = {
  /** Height above the waterline in elevation units, sea-level shift included. */
  elevation: number;
  /** True inside a sea basin, false for inland water. */
  marine: boolean;
  /** Reef versus kelp leaning in [0, 1]. */
  reefAffinity: number;
  slope: number;
  /** Volcanic activity in [0, 1], highest at a vent. */
  volcanic: number;
  /** Long-run soil moisture in [0, 1]. */
  moisture: number;
  /** Soil fertility for herb-rich meadow in [0, 1]. */
  fertility: number;
  /** A neighbouring cell is under water. */
  touchesWater: boolean;
  /** 0 at the equator, 1 at a pole. The home patch sits at 0. */
  polar: number;
};

/** How far the current diet has pushed each field from its resting value. */
export type ClimateShift = {
  /** Added to every elevation: positive drains water, negative floods. */
  elevationShift: number;
  warmingC: number;
  moistureShift: number;
  fertilityShift: number;
  volcanicShift: number;
  /** Reef and kelp need this above `MARINE_VIGOR_FLOOR` to build. */
  marineVigor: number;
};

export const MARINE_VIGOR_FLOOR = 0.26;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function waterShiftFromAttributes(attrs: AttributeVector): number {
  return (
    (attrs.waterDemand - 0.35) * 0.24 +
    (attrs.pollution - 0.25) * 0.1 -
    (attrs.recovery - 0.5) * 0.1
  );
}

export function climateShiftFromAttributes(
  attrs: AttributeVector,
  rules: EnvironmentRules,
): ClimateShift {
  return {
    elevationShift: waterShiftFromAttributes(attrs),
    warmingC:
      rules.pollutionWarmingC * (attrs.pollution - DEFAULT_ATTRIBUTES.pollution) -
      rules.recoveryCoolingC * (attrs.recovery - DEFAULT_ATTRIBUTES.recovery),
    moistureShift: attrs.recovery * 0.24 - attrs.landIntensity * 0.32 - attrs.pollution * 0.16,
    fertilityShift: attrs.recovery * 0.26 - attrs.pollution * 0.34 - attrs.landIntensity * 0.14,
    volcanicShift: clamp(
      attrs.pollution * 0.36 + attrs.landIntensity * 0.09 - attrs.recovery * 0.08,
      rules.lavaActivity - 0.9,
      rules.lavaActivity - 0.34,
    ),
    marineVigor: 0.58 + attrs.recovery * 0.28 - attrs.pollution * 0.32,
  };
}

/** Growing-season mean temperature from the lapse rate and, on the globe, latitude. */
export function temperatureC(fields: CellFields, shift: ClimateShift, rules: EnvironmentRules): number {
  return (
    rules.seaLevelTempC +
    shift.warmingC -
    rules.lapseRateCPerUnit * Math.max(0, fields.elevation) -
    rules.polarCoolingC * fields.polar * fields.polar
  );
}

/** Soil moisture after drainage and diet. Steep ground sheds water; banks hold it. */
export function effectiveMoisture(fields: CellFields, shift: ClimateShift): number {
  return fields.moisture + shift.moistureShift - fields.slope * 0.1 + (fields.touchesWater ? 0.06 : 0);
}

/**
 * Cover a cell would carry from its own fields alone. Neighbour rules are
 * applied afterwards by `enforceEcologyRules`.
 */
export function classifyCell(fields: CellFields, shift: ClimateShift, rules: EnvironmentRules): number {
  const e = fields.elevation;

  if (e < 0) {
    if (fields.marine) {
      if (e < rules.oceanBelow) return B.open_ocean;
      if (e < rules.shelfBelow && shift.marineVigor > MARINE_VIGOR_FLOOR) {
        return fields.reefAffinity > 0.5 ? B.coral_reef : B.kelp_forest;
      }
      return B.coastal_shelf;
    }
    return e < rules.freshDeepBelow ? B.water_deep : B.water_shallow;
  }

  if (fields.volcanic + shift.volcanicShift >= rules.lavaActivity) return B.lava;

  // Altitudinal belts: nival above the snow line, alpine above the tree line.
  const t = temperatureC(fields, shift, rules);
  if (t <= rules.snowlineIsothermC) return B.snow_peak;
  if (t <= rules.treelineIsothermC) return B.mountain;

  if (e < rules.shoreMaxElevation || (fields.touchesWater && e < rules.bankMaxElevation)) {
    return B.shore;
  }

  // Lowland cover follows the moisture axis of a Whittaker chart: bare, grass, forest.
  const m = effectiveMoisture(fields, shift);
  if (m < rules.aridMoisture) return B.dirt;
  const fertility = fields.fertility + shift.fertilityShift;
  // Forest closes over moist ground unless richer open soil holds it back as herb meadow.
  if (m >= rules.forestMoisture && m >= fertility - 0.04 && fields.slope <= rules.forestMaxSlope) {
    return B.forest;
  }
  if (m >= rules.meadowMoisture && fertility >= rules.meadowFertility) return B.flower_meadow;
  return B.grass;
}
