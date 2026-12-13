/**
 * One step of the simulation, as a plain command. The worker owns the session and
 * runs these. The main thread sends a command and, on a live frame, gets back a
 * small view plus a picture of the world only when the 10 Hz visual bucket changes.
 * The session itself comes back only when the caller asks (a diet change, an
 * autosave, a debug read), not on every frame.
 */
import type { AttributeVector } from '../attributes/types';
import { readStandingConditions, type StandingConditions } from '../insights/standingNotices';
import { gameSessionToVisualSnapshot, type WorldVisualSnapshot } from '../render/simAdapter';
import {
  advanceSessionToWallClock,
  applyDiet,
  applyFood,
  applyHealth,
  createSession,
  deserializeSession,
  populationCounts,
  setAttributes,
  tick,
  type GameSession,
  type SerializedGameSession,
} from './index';

export type SimStamp = { nowMs: number; localHour: number };

export type SimView = {
  simTime: number;
  worldSeed: number;
  attributes: AttributeVector;
  effectiveAttributes: AttributeVector;
  entityCount: number;
  floraCount: number;
  rabbitCount: number;
  lavaArea: number;
};

export type CatchUpStats = {
  elapsedWallSec: number;
  cpuDurationMs: number;
  integratedSubsteps: number;
};

export type SimCommand =
  | { op: 'create'; seed: number; attrs?: AttributeVector; stamp: SimStamp }
  | {
      op: 'restore';
      serialized: SerializedGameSession;
      catchUp: boolean;
      savedAnchorMs?: number;
      stamp: SimStamp;
    }
  | { op: 'tick'; dt: number; stamp: SimStamp }
  | { op: 'catchUp'; lastSimulatedAtMs: number; stamp: SimStamp }
  | { op: 'stamp'; stamp: SimStamp }
  | { op: 'applyDiet'; attrs: AttributeVector; immediate?: boolean }
  | { op: 'applyFood'; attrs: Partial<AttributeVector>; immediate?: boolean }
  | { op: 'applyHealth'; attrs: Partial<AttributeVector>; immediate?: boolean }
  | { op: 'setAttributes'; attrs: AttributeVector; immediate?: boolean }
  | { op: 'advance'; seconds: number }
  | { op: 'offline'; seconds: number; stamp: SimStamp }
  | { op: 'pull' };

export type SimCommandOptions = {
  forceSnapshot?: boolean;
  visualImmediate?: boolean;
};

export type SimWorkerState = {
  session: GameSession | null;
  /** Last `floor(simTime * 10)` whose picture was posted. */
  lastBucket: number;
};

export type SimCommandResult = {
  session: GameSession;
  view: SimView;
  snapshot: WorldVisualSnapshot | null;
  catchUp: CatchUpStats | null;
  announced: StandingConditions | null;
};

export type WireRequest = SimCommand & {
  id: number;
  includeSession: boolean;
  forceSnapshot?: boolean;
  visualImmediate?: boolean;
};

export type WireReply = {
  id: number;
  view?: SimView;
  snapshot?: WorldVisualSnapshot | null;
  catchUp?: CatchUpStats | null;
  announced?: StandingConditions | null;
  tickMs?: number;
  session?: GameSession;
  error?: string;
  thread: 'worker' | 'main';
};

function stampSession(session: GameSession, stamp: SimStamp): GameSession {
  return { ...session, lastSimulatedAtMs: stamp.nowMs, localHour: stamp.localHour };
}

function viewOf(session: GameSession): SimView {
  const counts = populationCounts(session);
  return {
    simTime: session.simTime,
    worldSeed: session.worldSeed,
    attributes: session.attributes,
    effectiveAttributes: session.effectiveAttributes,
    entityCount: session.state.entities.length,
    floraCount: session.state.floraStands.length,
    rabbitCount: counts.rabbit ?? 0,
    lavaArea: session.state.landCover.lavaArea,
  };
}

function takeSnapshot(
  state: SimWorkerState,
  session: GameSession,
  force: boolean,
  immediate: boolean,
): WorldVisualSnapshot | null {
  const bucket = Math.floor(session.simTime * 10);
  if (!force && bucket === state.lastBucket) return null;
  state.lastBucket = bucket;
  return gameSessionToVisualSnapshot(session, { immediate });
}

function requireSession(state: SimWorkerState): GameSession {
  if (!state.session) throw new Error('sim worker has no session');
  return state.session;
}

export function runSimCommand(
  state: SimWorkerState,
  command: SimCommand,
  options?: SimCommandOptions,
): SimCommandResult {
  let catchUp: CatchUpStats | null = null;
  let announced: StandingConditions | null = null;
  let visualImmediate = options?.visualImmediate ?? false;

  switch (command.op) {
    case 'create': {
      state.session = stampSession(createSession(command.seed, command.attrs), command.stamp);
      state.lastBucket = -1;
      visualImmediate = options?.visualImmediate ?? true;
      break;
    }
    case 'restore': {
      let restored = deserializeSession(command.serialized);
      announced = readStandingConditions(restored);
      if (command.catchUp && command.savedAnchorMs !== undefined) {
        const advanced = advanceSessionToWallClock(restored, {
          lastSimulatedAtMs: command.savedAnchorMs,
          nowMs: command.stamp.nowMs,
        });
        restored = advanced.session;
        catchUp = {
          elapsedWallSec: advanced.elapsedWallSec,
          cpuDurationMs: advanced.cpuDurationMs,
          integratedSubsteps: advanced.integratedSubsteps,
        };
        visualImmediate = options?.visualImmediate ?? advanced.elapsedWallSec >= 8;
      } else {
        visualImmediate = options?.visualImmediate ?? true;
      }
      state.session = stampSession(restored, command.stamp);
      state.lastBucket = -1;
      break;
    }
    case 'tick': {
      state.session = tick(stampSession(requireSession(state), command.stamp), command.dt);
      break;
    }
    case 'catchUp': {
      const advanced = advanceSessionToWallClock(requireSession(state), {
        lastSimulatedAtMs: command.lastSimulatedAtMs,
        nowMs: command.stamp.nowMs,
      });
      catchUp = {
        elapsedWallSec: advanced.elapsedWallSec,
        cpuDurationMs: advanced.cpuDurationMs,
        integratedSubsteps: advanced.integratedSubsteps,
      };
      visualImmediate = options?.visualImmediate ?? advanced.elapsedWallSec >= 8;
      state.session = stampSession(advanced.session, command.stamp);
      break;
    }
    case 'stamp': {
      state.session = stampSession(requireSession(state), command.stamp);
      break;
    }
    case 'applyDiet': {
      state.session = applyDiet(requireSession(state), command.attrs, { immediate: command.immediate });
      if (command.immediate) visualImmediate = true;
      break;
    }
    case 'applyFood': {
      state.session = applyFood(requireSession(state), command.attrs, { immediate: command.immediate });
      if (command.immediate) visualImmediate = true;
      break;
    }
    case 'applyHealth': {
      state.session = applyHealth(requireSession(state), command.attrs, { immediate: command.immediate });
      if (command.immediate) visualImmediate = true;
      break;
    }
    case 'setAttributes': {
      state.session = setAttributes(requireSession(state), command.attrs, { immediate: command.immediate });
      if (command.immediate) visualImmediate = true;
      break;
    }
    case 'advance': {
      const safeSec = Number.isFinite(command.seconds) ? Math.min(3600, Math.max(0, command.seconds)) : 0;
      const steps = Math.max(0, Math.round(safeSec / (1 / 30)));
      let session = requireSession(state);
      for (let i = 0; i < steps; i += 1) session = tick(session, 1 / 30);
      state.session = session;
      break;
    }
    case 'offline': {
      const safeSec = Number.isFinite(command.seconds) ? Math.max(0, command.seconds) : 0;
      const anchor = command.stamp.nowMs;
      const advanced = advanceSessionToWallClock(requireSession(state), {
        lastSimulatedAtMs: anchor,
        nowMs: anchor + safeSec * 1000,
      });
      catchUp = {
        elapsedWallSec: advanced.elapsedWallSec,
        cpuDurationMs: advanced.cpuDurationMs,
        integratedSubsteps: advanced.integratedSubsteps,
      };
      state.session = stampSession(advanced.session, command.stamp);
      visualImmediate = options?.visualImmediate ?? true;
      break;
    }
    case 'pull': {
      requireSession(state);
      break;
    }
    default: {
      const unknown: never = command;
      throw new Error(`unknown sim command ${String(unknown)}`);
    }
  }

  const session = requireSession(state);
  const force =
    options?.forceSnapshot ??
    (command.op !== 'tick' && command.op !== 'stamp' && command.op !== 'pull');
  return {
    session,
    view: viewOf(session),
    snapshot: takeSnapshot(state, session, force, visualImmediate),
    catchUp,
    announced,
  };
}

/** What crosses the thread. A live tick does not carry the session. */
export function toWireReply(
  request: { id: number; includeSession: boolean },
  result: SimCommandResult,
  tickMs: number,
  thread: 'worker' | 'main',
): WireReply {
  const reply: WireReply = {
    id: request.id,
    view: result.view,
    snapshot: result.snapshot,
    catchUp: result.catchUp,
    announced: result.announced,
    tickMs,
    thread,
  };
  if (request.includeSession) reply.session = result.session;
  return reply;
}
