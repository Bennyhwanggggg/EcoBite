/**
 * One step of the simulation, as a plain command. The worker owns the session and
 * runs these. The main thread sends a command and, on a live frame, gets back a
 * small view plus a picture of the world only when the 10 Hz visual bucket changes.
 * The session itself comes back only when the caller asks (a diet change, an
 * autosave, a debug read), not on every frame.
 */
import type { AttributeVector } from '../attributes/types';
import { readStandingConditions, type StandingConditions } from '../insights/standingNotices';
import {
  gameSessionToVisualSnapshot,
  type VisualCarcass,
  type WorldVisualSnapshot,
} from '../render/simAdapter';
import {
  advanceSessionToWallClock,
  allowSpecies,
  applyDiet,
  applyFood,
  applyHealth,
  createSession,
  deserializeSession,
  populationCounts,
  setAttributes,
  tick,
  type EcologicalImpulse,
  type GameSession,
  type LandCover,
  type SerializedGameSession,
} from './index';
import {
  copyPlayerLayer,
  placeItem,
  removePlaced,
  settlePlayerLayer,
  type PlaceAllowance,
  type PlaceVerdict,
} from './playerLayer';
import type { AnimalEntity } from './types';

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
  /** The species the player has earned, of those that have to be earned. */
  | { op: 'allowSpecies'; species: readonly string[] }
  | { op: 'applyFood'; attrs: Partial<AttributeVector>; immediate?: boolean }
  | { op: 'applyHealth'; attrs: Partial<AttributeVector>; immediate?: boolean }
  | { op: 'setAttributes'; attrs: AttributeVector; immediate?: boolean }
  | { op: 'advance'; seconds: number }
  | { op: 'offline'; seconds: number; stamp: SimStamp }
  | { op: 'pull' }
  /** Put an unlocked item on a home-patch tile. The worker checks the spot again itself. */
  | { op: 'place'; kind: string; gridX: number; gridY: number; allowance: PlaceAllowance }
  | { op: 'removePlaced'; itemId: string }
  /** Install a session built on the main thread (a staged hunt or forage). */
  | { op: 'replace'; session: GameSession }
  /** The worker has parsed and can take the session. No session is required. */
  | { op: 'ping' };

export type SimCommandOptions = {
  forceSnapshot?: boolean;
  visualImmediate?: boolean;
};

export type SimWorkerState = {
  session: GameSession | null;
  /** Last `floor(simTime * 10)` whose picture was posted. */
  lastBucket: number;
};

/**
 * The small part of the session that changes on a step and is not the animal list.
 * A live frame posts this, not the animals' timers and target ids.
 */
export type SimCarry = {
  simTime: number;
  lastSimulatedAtMs?: number;
  localHour?: number;
  timeAccumulator: number;
  attributes: AttributeVector;
  effectiveAttributes: AttributeVector;
  rngState: number;
  nextEntitySeq: number;
  nextFloraSeq: number;
  pendingImpulse?: EcologicalImpulse;
  migrationTimers: GameSession['state']['migrationTimers'];
  recruitTimers: GameSession['state']['recruitTimers'];
  sheltered: GameSession['state']['sheltered'];
  sinceKill: GameSession['state']['sinceKill'];
  landCover: LandCover;
};

/**
 * What the renderer and the inspector read from an animal. The inspector gets the
 * other animal's id during hunts and flight. Timers and stamina stay in the worker.
 */
export type VisualAnimal = {
  id: string;
  species: AnimalEntity['species'];
  speciesId: AnimalEntity['speciesId'];
  position: AnimalEntity['position'];
  velocity: AnimalEntity['velocity'];
  heading: number;
  state: AnimalEntity['state'];
  animState: AnimalEntity['animState'];
  health: number;
  hunger: number;
  satiety: number;
  ageDays: number;
  lifeExpectancyDays: number;
  scale: number;
  juvenile: boolean;
  bankRad?: number;
  turnRate?: number;
  activity?: string;
  targetEntityId?: string;
  threatId?: string;
};

export type SimCommandResult = {
  session: GameSession;
  view: SimView;
  snapshot: WorldVisualSnapshot | null;
  carry: SimCarry;
  catchUp: CatchUpStats | null;
  announced: StandingConditions | null;
  /** The worker's answer to a `place` command. */
  placement: PlaceVerdict | null;
};

export type WireRequest = SimCommand & {
  id: number;
  includeSession: boolean;
  forceSnapshot?: boolean;
  visualImmediate?: boolean;
};

/**
 * A command's fields are copied onto the wire request beside these. A command with a
 * field of the same name would overwrite the request's own, and its reply would be lost.
 */
type WireField = 'id' | 'includeSession' | 'forceSnapshot' | 'visualImmediate';
type CommandField<T> = T extends unknown ? keyof T : never;
export const NO_COMMAND_USES_A_WIRE_FIELD: Extract<CommandField<SimCommand>, WireField> extends never
  ? true
  : never = true;

export type WireReply = {
  id: number;
  view?: SimView;
  snapshot?: WorldVisualSnapshot | null;
  carry?: SimCarry;
  catchUp?: CatchUpStats | null;
  announced?: StandingConditions | null;
  placement?: PlaceVerdict | null;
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

/**
 * The posted picture. This is the only place that chooses which animal fields and which
 * carcass fields the renderer and the inspector receive. Add a field here when one of
 * those starts reading it. Do not spread the whole entity or the whole carcass.
 */
export function visualPicture(session: GameSession, snap: WorldVisualSnapshot): WorldVisualSnapshot {
  if (snap.entities) {
    snap.entities = snap.entities.map((entity) => visualAnimal(entity) as AnimalEntity);
  }
  const carcasses = visualCarcasses(session);
  if (carcasses.length > 0) snap.carcasses = carcasses;
  // Sent even when the layer is empty, so removing the last placed item reaches the renderer.
  if (session.playerLayer) snap.playerLayer = copyPlayerLayer(session.playerLayer);
  return snap;
}

function visualCarcasses(session: GameSession): VisualCarcass[] {
  const list = (session.state as { carcasses?: readonly Record<string, unknown>[] }).carcasses;
  if (!list || list.length === 0) return [];
  return list.map(visualCarcass);
}

function visualCarcass(raw: Record<string, unknown>): VisualCarcass {
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    speciesId: typeof raw.speciesId === 'string' ? raw.speciesId : '',
    ...(typeof raw.hunterId === 'string' ? { hunterId: raw.hunterId } : {}),
    x: numberOrZero(raw.x),
    y: numberOrZero(raw.y),
    z: numberOrZero(raw.z),
    heading: numberOrZero(raw.heading),
    scale: numberOrZero(raw.scale),
    ttl: numberOrZero(raw.ttl),
    duration: numberOrZero(raw.duration),
  };
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function visualAnimal(entity: AnimalEntity): VisualAnimal {
  const activity = (entity as { activity?: unknown }).activity;
  return {
    id: entity.id,
    species: entity.species,
    speciesId: entity.speciesId,
    position: {
      x: entity.position.x,
      y: entity.position.y,
      z: entity.position.z,
      theta: entity.position.theta,
      phi: entity.position.phi,
    },
    velocity: { vx: entity.velocity.vx, vz: entity.velocity.vz },
    heading: entity.heading,
    state: entity.state,
    animState: entity.animState,
    health: entity.health,
    hunger: entity.hunger,
    satiety: entity.satiety,
    ageDays: entity.ageDays,
    lifeExpectancyDays: entity.lifeExpectancyDays,
    scale: entity.scale,
    juvenile: entity.juvenile,
    ...(entity.bankRad !== undefined ? { bankRad: entity.bankRad } : {}),
    ...(entity.turnRate !== undefined ? { turnRate: entity.turnRate } : {}),
    ...(typeof activity === 'string' ? { activity } : {}),
    ...(entity.state === 'hunt' && entity.targetEntityId ? { targetEntityId: entity.targetEntityId } : {}),
    ...(entity.state === 'flee' && entity.threatId ? { threatId: entity.threatId } : {}),
  };
}

export function carryOf(session: GameSession): SimCarry {
  return {
    simTime: session.simTime,
    lastSimulatedAtMs: session.lastSimulatedAtMs,
    localHour: session.localHour,
    timeAccumulator: session.timeAccumulator,
    attributes: session.attributes,
    effectiveAttributes: session.effectiveAttributes,
    rngState: session.state.rngState,
    nextEntitySeq: session.state.nextEntitySeq,
    nextFloraSeq: session.state.nextFloraSeq,
    pendingImpulse: session.state.pendingImpulse,
    migrationTimers: session.state.migrationTimers,
    recruitTimers: session.state.recruitTimers,
    sheltered: session.state.sheltered,
    sinceKill: session.state.sinceKill,
    landCover: session.state.landCover,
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
  return visualPicture(session, gameSessionToVisualSnapshot(session, { immediate }));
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
  let placement: PlaceVerdict | null = null;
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
    case 'allowSpecies': {
      state.session = allowSpecies(requireSession(state), command.species);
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
    case 'ping':
      throw new Error('ping is answered by the worker before the session runs');
    case 'pull': {
      requireSession(state);
      break;
    }
    case 'place': {
      const placed = placeItem(
        requireSession(state),
        command.kind,
        command.gridX,
        command.gridY,
        command.allowance,
      );
      state.session = placed.session;
      placement = placed.verdict;
      break;
    }
    case 'removePlaced': {
      state.session = removePlaced(requireSession(state), command.itemId);
      break;
    }
    case 'replace': {
      state.session = command.session;
      state.lastBucket = -1;
      visualImmediate = options?.visualImmediate ?? true;
      break;
    }
    default: {
      const unknown: never = command;
      throw new Error(`unknown sim command ${String(unknown)}`);
    }
  }

  // The player's layer is brought up to date here, outside the step, which never reads it.
  state.session = settlePlayerLayer(requireSession(state));
  const session = state.session;
  const force =
    options?.forceSnapshot ??
    (command.op !== 'tick' && command.op !== 'stamp' && command.op !== 'pull');
  return {
    session,
    view: viewOf(session),
    snapshot: takeSnapshot(state, session, force, visualImmediate),
    carry: carryOf(session),
    catchUp,
    announced,
    placement,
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
    carry: result.carry,
    catchUp: result.catchUp,
    announced: result.announced,
    placement: result.placement,
    tickMs,
    thread,
  };
  if (request.includeSession) reply.session = result.session;
  return reply;
}
