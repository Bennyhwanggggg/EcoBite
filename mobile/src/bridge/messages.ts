/** Messages exchanged between the React Native shell and the Three.js WebView. */

export type AttributeVector = {
  landIntensity: number;
  waterDemand: number;
  trophicPressure: number;
  pollution: number;
  recovery: number;
  energy: number;
};

export type PopulationStock = {
  speciesId: string;
  count: number;
  hunger?: number;
};

export type LandCover = {
  forestArea: number;
  treeArea: number;
  waterArea: number;
  dirtArea: number;
  lavaArea: number;
  flowerArea: number;
  /** Optional extended terrain channels when spatial/mountain terrain is active. */
  meadowArea?: number;
  grassArea?: number;
  mountainArea?: number;
  rockArea?: number;
};

export type SimSample = {
  simTime: number;
  populations: Record<string, number>;
  landCover: LandCover;
};

export type TimeSeriesLandSample = {
  treeArea: number;
  waterArea: number;
  lavaArea: number;
  forestArea?: number;
  dirtArea?: number;
  flowerArea?: number;
  meadowArea?: number;
  grassArea?: number;
  mountainArea?: number;
  rockArea?: number;
};

export type TimeSeriesSample = {
  t: number;
  populations: Record<string, number>;
  land: TimeSeriesLandSample;
};

export type InsightCallout = {
  id: string;
  at: number;
  text: string;
};

export type HypoxiaRiskLevel = 'none' | 'moderate' | 'severe';

export type BotanicalBucketId =
  | 'canopy_trees'
  | 'shrubs_climbers'
  | 'meadow_flowers'
  | 'grass_fern_moss'
  | 'wetland_aquatic'
  | 'regional_biomes'
  | 'marine_habitats';

export type BotanicalGroupSummary = {
  id: BotanicalBucketId;
  label: string;
  standCount: number;
  speciesCount: number;
  catalogCount?: number;
};

export type BotanicalTelemetry = {
  totalStands: number;
  activeSpeciesCount: number;
  catalogSpeciesTotal?: number;
  meanHealth?: number;
  floweringCount?: number;
  fruitingCount?: number;
  groups?: BotanicalGroupSummary[];
};

export type PondTelemetry = {
  dissolvedOxygen: number;
  floatingCover: number;
  underwaterLight: number;
  submergedBiomass?: number;
  plantDetritus?: number;
  hypoxiaRisk?: HypoxiaRiskLevel;
};

export type MarineTelemetry = {
  temperatureC: number;
  pH: number;
  dissolvedOxygenMgL: number;
  salinityPsu: number;
  nitrateLoad: number;
  turbidity: number;
  plasticLoad: number;
  carbonateSaturation: number;
  acousticDisturbance: number;
  hypoxiaRisk?: HypoxiaRiskLevel;
  coralBleachingIndex?: number;
};

export type DayCyclePhaseId =
  | 'night'
  | 'dawn'
  | 'morning'
  | 'midday'
  | 'golden_hour'
  | 'twilight';

export type DayCycleTelemetry = {
  localHour: number;
  formattedClock: string;
  phase: DayCyclePhaseId;
  phaseLabel: string;
  isNight: boolean;
};

export type InsightsSnapshot = {
  simTime: number;
  lastSimulatedAtMs?: number;
  dayCycle?: DayCycleTelemetry;
  populations: PopulationStock[];
  landCover: LandCover;
  botanical?: BotanicalTelemetry;
  pond?: PondTelemetry;
  marine?: MarineTelemetry;
  timeSeries: TimeSeriesSample[];
  callouts: InsightCallout[];
};

export type WorldSnapshot = InsightsSnapshot;

export type GameSessionState = {
  populations: PopulationStock[];
  landCover: LandCover;
  entities?: unknown[];
  terrain?: unknown;
  floraStands?: unknown[];
  pondState?: PondTelemetry | unknown;
  marineState?: MarineTelemetry | unknown;
  effectiveAttributes?: AttributeVector;
  pendingImpulse?: Partial<Record<keyof AttributeVector, number>>;
  nextEntitySeq?: number;
  nextFloraSeq?: number;
  rngState?: number;
  migrationTimers?: Record<string, number>;
};

/** Matches world `serializeSession` / `SerializedGameSession`. */
export type GameSessionSnapshot = {
  worldSeed: number;
  simTime: number;
  lastSimulatedAtMs?: number;
  localHour?: number;
  attributes: AttributeVector;
  effectiveAttributes?: AttributeVector;
  state: GameSessionState;
  samples?: SimSample[];
  version: 1;
};

export type WorldMode = 'preview' | 'play';

export type BiomeFocusId =
  | 'forest'
  | 'lake'
  | 'pond'
  | 'ocean'
  | 'mountains'
  | 'volcano';

export type CameraAction =
  | 'default'
  | 'reset'
  | 'pond'
  | 'ocean'
  | 'zoomIn'
  | 'zoomOut'
  | 'focusBiome';

export type AttributeInputSource = 'diet' | 'food' | 'health';

export type ShellToWorldMessage =
  | { type: 'shell:ready' }
  | { type: 'shell:mode'; mode: WorldMode }
  | {
      type: 'shell:load';
      session: GameSessionSnapshot | null;
      savedAtMs?: number;
      nowMs?: number;
    }
  | { type: 'shell:pause' }
  | { type: 'shell:resume' }
  | {
      type: 'shell:setAttributes';
      attributes: AttributeVector;
      source?: AttributeInputSource;
      immediate?: boolean;
    }
  | { type: 'shell:requestAutosave' }
  | { type: 'shell:reduceMotion'; reduceMotion: boolean }
  | { type: 'shell:camera'; action: CameraAction; biome?: BiomeFocusId }
  | { type: 'shell:reset' };

export type WorldToShellMessage =
  | { type: 'world:ready' }
  | { type: 'world:autosave'; session: GameSessionSnapshot }
  | { type: 'world:insights'; snapshot: InsightsSnapshot }
  | { type: 'world:error'; message: string };

export function parseWorldMessage(raw: string): WorldToShellMessage | null {
  try {
    const data = JSON.parse(raw) as WorldToShellMessage;
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}
