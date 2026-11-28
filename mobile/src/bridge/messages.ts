/** Messages exchanged between the React Native shell and the Three.js WebView. */

export type AttributeVector = {
  landIntensity: number;
  waterDemand: number;
  trophicPressure: number;
  pollution: number;
  recovery: number;
  energy: number;
};

export type GameSessionSnapshot = {
  worldSeed: number;
  simTime: number;
  attributes: AttributeVector;
  version: 1;
};

export type ShellToWorldMessage =
  | { type: 'shell:ready' }
  | { type: 'shell:load'; session: GameSessionSnapshot | null }
  | { type: 'shell:pause' }
  | { type: 'shell:resume' };

export type WorldToShellMessage =
  | { type: 'world:ready' }
  | { type: 'world:autosave'; session: GameSessionSnapshot }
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
