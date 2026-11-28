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
};

export type SimSample = {
  simTime: number;
  populations: Record<string, number>;
  landCover: LandCover;
};

export type TimeSeriesSample = {
  t: number;
  populations: Record<string, number>;
  land: Pick<LandCover, 'treeArea' | 'waterArea' | 'lavaArea'>;
};

export type InsightCallout = {
  id: string;
  at: number;
  text: string;
};

export type InsightsSnapshot = {
  simTime: number;
  populations: PopulationStock[];
  landCover: LandCover;
  timeSeries: TimeSeriesSample[];
  callouts: InsightCallout[];
};

/** Matches world `serializeSession` / `SerializedGameSession`. */
export type GameSessionSnapshot = {
  worldSeed: number;
  simTime: number;
  attributes: AttributeVector;
  state: {
    populations: PopulationStock[];
    landCover: LandCover;
  };
  samples?: SimSample[];
  version: 1;
};

export type ShellToWorldMessage =
  | { type: 'shell:ready' }
  | { type: 'shell:load'; session: GameSessionSnapshot | null }
  | { type: 'shell:pause' }
  | { type: 'shell:resume' }
  | { type: 'shell:setAttributes'; attributes: AttributeVector }
  | { type: 'shell:requestAutosave' }
  | { type: 'shell:reduceMotion'; reduceMotion: boolean }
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
