import { DEFAULT_ATTRIBUTES } from '../attributes/types';
import type { EcosystemState, GameSession } from './types';

const SPECIES = ['rabbit', 'deer', 'wolf', 'bird', 'fish', 'tree'] as const;

export function createInitialState(seed: number): EcosystemState {
  // Deterministic placeholder stocks from seed — real food-web math comes later.
  return {
    populations: SPECIES.map((speciesId, index) => ({
      speciesId,
      count: 8 + ((seed + index * 17) % 20),
    })),
  };
}

export function createSession(seed = 20261128): GameSession {
  return {
    worldSeed: seed,
    simTime: 0,
    attributes: { ...DEFAULT_ATTRIBUTES },
    state: createInitialState(seed),
    version: 1,
  };
}

/** Fixed-timestep stub: gentle drift so charts/UI have something to watch later. */
export function tick(session: GameSession, dt: number): GameSession {
  const recovery = session.attributes.recovery;
  const pressure = session.attributes.trophicPressure;

  return {
    ...session,
    simTime: session.simTime + dt,
    state: {
      populations: session.state.populations.map((stock) => {
        const growth = (recovery - pressure) * 0.15 * dt;
        const next = Math.max(0, stock.count * (1 + growth * 0.01));
        return { ...stock, count: next };
      }),
    },
  };
}
