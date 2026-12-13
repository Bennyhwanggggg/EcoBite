import type { WorldVisualSnapshot } from '../render/simAdapter';
import SimWorker from './simWorker?worker&inline';
import {
  runSimCommand,
  toWireReply,
  type SimCarry,
  type SimCommand,
  type SimView,
  type SimWorkerState,
  type WireReply,
} from './simThread';
import type { AnimalEntity, GameSession } from './types';

export type { SimCommand } from './simThread';

/**
 * How long a slow device may take to parse the worker before we stop waiting.
 * The session runs on the main thread the whole time. Crossing this bound is
 * the only thing that gives up on the worker.
 */
export const SIM_WORKER_HANDOFF_BOUND_MS = 20_000;

export type SimThreadReason = 'pending' | 'started' | 'unavailable' | 'timeout' | 'worker-died';

export type SimDispatch = SimCommand & {
  includeSession?: boolean;
  forceSnapshot?: boolean;
  visualImmediate?: boolean;
};

export type SimHost = {
  thread: () => 'worker' | 'main';
  reason: () => SimThreadReason | null;
  /** Resolves once the worker has taken the session, or the handoff has been given up. */
  threadSettled: () => Promise<'worker' | 'main'>;
  framesHeld: () => boolean;
  holdDuring: <T>(work: () => Promise<T>) => Promise<T>;
  idle: () => Promise<void>;
  getSession: () => GameSession;
  getView: () => SimView | null;
  dispatch: (command: SimDispatch) => Promise<WireReply>;
};

type Pending = {
  command: SimCommand;
  includeSession: boolean;
  forceSnapshot?: boolean;
  visualImmediate?: boolean;
  resolve: (reply: WireReply) => void;
  reject: (err: Error) => void;
};

/**
 * The session runs on the main thread until the worker has parsed and answers.
 * A slow start delays that handoff. It does not cancel the worker. Only a constructor
 * failure, a startup error, or silence past the handoff bound leaves the step here.
 */
export function createSimHost(
  hooks: {
    onSnapshot: (snapshot: WorldVisualSnapshot) => void;
    onStep: (tickMs: number, view: SimView) => void;
    onThread?: (mode: 'worker' | 'main', reason: SimThreadReason) => void;
  },
  options?: {
    workerFactory?: () => Worker;
    handoffBoundMs?: number;
  },
): SimHost {
  const fallback: SimWorkerState = { session: null, lastBucket: -1 };
  const handoffBoundMs = options?.handoffBoundMs ?? SIM_WORKER_HANDOFF_BOUND_MS;
  let worker: Worker | null = null;
  let where: 'worker' | 'main' = 'main';
  try {
    worker = (options?.workerFactory ?? (() => new SimWorker()))();
  } catch (err) {
    console.warn('[ecobite] sim worker unavailable, running on the main thread', err);
    worker = null;
  }

  let nextId = 0;
  let holds = 0;
  let opened = false;
  let chain: Promise<unknown> = Promise.resolve();
  let full: GameSession | null = null;
  let view: SimView | null = null;
  let currentReason: SimThreadReason | null = null;
  let workerReady = false;
  let handoffStarted = false;
  const pending = new Map<number, Pending>();
  let resolveSettled: (mode: 'worker' | 'main') => void = () => undefined;
  const settled = new Promise<'worker' | 'main'>((resolve) => {
    resolveSettled = resolve;
  });

  const announce = (mode: 'worker' | 'main', reason: SimThreadReason) => {
    if (currentReason === reason) return;
    currentReason = reason;
    hooks.onThread?.(mode, reason);
    if (reason !== 'pending') resolveSettled(mode);
  };

  const scheduleHandoff = () => {
    if (handoffStarted || !workerReady || !full || !worker || where === 'worker') return;
    handoffStarted = true;
    const run = () => doHandoff();
    chain = chain.then(run, run);
  };

  const accept = (reply: WireReply) => {
    if (reply.session) full = reply.session;
    else if (full && reply.carry) full = applyCarry(full, reply.carry, reply.snapshot ?? null);
    if (reply.view) view = reply.view;
    if (reply.snapshot) hooks.onSnapshot(reply.snapshot);
    if (reply.view) hooks.onStep(reply.tickMs ?? 0, reply.view);
  };

  const shutdownWorker = () => {
    const dying = worker;
    worker = null;
    where = 'main';
    try {
      dying?.terminate();
    } catch {
      // The worker is already gone.
    }
  };

  const armFallback = () => {
    if (!full) return;
    fallback.session = full;
    fallback.lastBucket = Math.floor(full.simTime * 10);
  };

  const runLocal = (pendingCommand: Pending): WireReply => {
    const started = performance.now();
    const result = runSimCommand(fallback, pendingCommand.command, {
      forceSnapshot: pendingCommand.forceSnapshot,
      visualImmediate: pendingCommand.visualImmediate,
    });
    const reply = toWireReply(
      { id: 0, includeSession: pendingCommand.includeSession },
      result,
      performance.now() - started,
      'main',
    );
    accept(reply);
    return reply;
  };

    const failOver = (reason: SimThreadReason) => {
    const hadWorker = worker !== null;
    if (!hadWorker && pending.size === 0) return;
    shutdownWorker();
    armFallback();
    if (hadWorker) announce('main', reason);
    const queued = [...pending.values()];
    pending.clear();
    for (const item of queued) {
      try {
        item.resolve(runLocal(item));
      } catch (err) {
        item.reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  const post = (command: SimDispatch, includeSession: boolean): Promise<WireReply> =>
    new Promise((resolve, reject) => {
      if (!worker || where !== 'worker') {
        try {
          resolve(
            runLocal({
              command,
              includeSession,
              forceSnapshot: command.forceSnapshot,
              visualImmediate: command.visualImmediate,
              resolve,
              reject,
            }),
          );
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
        return;
      }
      const id = ++nextId;
      pending.set(id, {
        command,
        includeSession,
        forceSnapshot: command.forceSnapshot,
        visualImmediate: command.visualImmediate,
        resolve,
        reject,
      });
      try {
        const payload: Record<string, unknown> = { id, includeSession };
        for (const [key, value] of Object.entries(command)) {
          if (value !== undefined) payload[key] = value;
        }
        worker.postMessage(payload);
      } catch {
        failOver('worker-died');
      }
    });

  if (worker) {
    worker.onmessage = (event: MessageEvent<WireReply & { ping?: boolean }>) => {
      const reply = event.data;
      const waiter = pending.get(reply.id);
      if (!waiter) return;
      pending.delete(reply.id);
      if (reply.ping) {
        waiter.resolve(reply);
        if (handoffStarted || !worker) return;
        workerReady = true;
        clearTimeout(handoffTimer);
        scheduleHandoff();
        return;
      }
      if (reply.error) {
        waiter.reject(new Error(reply.error));
        return;
      }
      accept(reply);
      waiter.resolve(reply);
    };
    worker.onerror = (event) => {
      const message = event.message || 'sim worker failed';
      if (where !== 'worker') {
        const waiters = [...pending.values()];
        pending.clear();
        shutdownWorker();
        handoffStarted = true;
        for (const waiter of waiters) waiter.reject(new Error(message));
        announce('main', 'unavailable');
        return;
      }
      failOver('worker-died');
    };
    announce('main', 'pending');
    const handoffTimer = setTimeout(() => {
      if (!workerReady) {
        shutdownWorker();
        handoffStarted = true;
        announce('main', 'timeout');
      }
    }, handoffBoundMs);
    const pingId = ++nextId;
    pending.set(pingId, {
      command: { op: 'ping' },
      includeSession: false,
      resolve: () => undefined,
      reject: () => undefined,
    });
    try {
      worker.postMessage({ id: pingId, op: 'ping', includeSession: false });
    } catch {
      clearTimeout(handoffTimer);
      shutdownWorker();
      handoffStarted = true;
      announce('main', 'unavailable');
    }
  }

  const postReplace = (session: GameSession): Promise<boolean> =>
    new Promise((resolve) => {
      if (!worker) {
        resolve(false);
        return;
      }
      const id = ++nextId;
      pending.set(id, {
        command: { op: 'replace', session },
        includeSession: false,
        resolve: () => resolve(true),
        reject: () => resolve(false),
      });
      try {
        worker.postMessage({ id, op: 'replace', session, includeSession: false });
      } catch {
        pending.delete(id);
        resolve(false);
      }
    });

  const doHandoff = async () => {
    holds += 1;
    try {
      const session = full;
      if (!session || !worker || where === 'worker') return;
      const handed = await postReplace(session);
      if (!handed || !worker) {
        shutdownWorker();
        announce('main', 'unavailable');
        return;
      }
      where = 'worker';
      announce('worker', 'started');
    } finally {
      holds -= 1;
    }
  };

  const open = (command: SimDispatch, includeSession: boolean): WireReply => {
    const started = performance.now();
    const result = runSimCommand(fallback, command, {
      forceSnapshot: command.forceSnapshot,
      visualImmediate: command.visualImmediate,
    });
    const localReply = toWireReply(
      { id: 0, includeSession },
      result,
      performance.now() - started,
      'main',
    );
    accept(localReply);
    opened = true;
    if (!worker) announce('main', 'unavailable');
    else scheduleHandoff();
    return localReply;
  };

  const dispatch = (command: SimDispatch): Promise<WireReply> => {
    const includeSession = command.includeSession ?? true;
    const task = () => (opened ? post(command, includeSession) : open(command, includeSession));
    const promise = chain.then(task, task);
    chain = promise.then(
      () => undefined,
      () => undefined,
    );
    return promise;
  };

  return {
    thread: () => where,
    reason: () => currentReason,
    threadSettled: () => settled,
    framesHeld: () => holds > 0,
    holdDuring: (work) => {
      holds += 1;
      return work().finally(() => {
        holds -= 1;
      });
    },
    idle: () => chain.then(() => undefined),
    getSession: () => {
      if (!full) throw new Error('sim session is not ready');
      return full;
    },
    getView: () => view,
    dispatch,
  };
}

function applyCarry(session: GameSession, carry: SimCarry, snapshot: WorldVisualSnapshot | null): GameSession {
  const state: GameSession['state'] = {
    ...session.state,
    effectiveAttributes: carry.effectiveAttributes,
    rngState: carry.rngState,
    nextEntitySeq: carry.nextEntitySeq,
    nextFloraSeq: carry.nextFloraSeq,
    pendingImpulse: carry.pendingImpulse,
    migrationTimers: carry.migrationTimers,
    recruitTimers: carry.recruitTimers,
    sheltered: carry.sheltered,
    sinceKill: carry.sinceKill,
    landCover: carry.landCover,
    entities: patchAnimals(session.state.entities, snapshot?.entities),
    terrain: snapshot?.terrain ?? session.state.terrain,
    floraStands: snapshot?.floraStands ?? session.state.floraStands,
    pondState: snapshot?.pondState ?? session.state.pondState,
    marineState: snapshot?.marineState ?? session.state.marineState,
  };
  // The picture lists the kills still being eaten, so a body that is gone leaves this copy too.
  if (snapshot) {
    state.carcasses = (snapshot.carcasses ?? []) as NonNullable<GameSession['state']['carcasses']>;
  }
  const next: GameSession = {
    ...session,
    simTime: carry.simTime,
    lastSimulatedAtMs: carry.lastSimulatedAtMs,
    localHour: snapshot?.localHour ?? carry.localHour ?? session.localHour,
    attributes: carry.attributes,
    effectiveAttributes: carry.effectiveAttributes,
    timeAccumulator: carry.timeAccumulator,
    state,
  };
  // A picture always carries the player's layer when the worker's session has one.
  if (snapshot) {
    if (snapshot.playerLayer) next.playerLayer = snapshot.playerLayer;
    else delete next.playerLayer;
  }
  return next;
}

/** Keep each animal's timers and target ids. Take position, health, pose and activity from the picture. */
function patchAnimals(full: AnimalEntity[], visual: WorldVisualSnapshot['entities']): AnimalEntity[] {
  if (!visual) return full;
  const byId = new Map(full.map((entity) => [entity.id, entity]));
  const next: AnimalEntity[] = [];
  for (const raw of visual) {
    const prev = byId.get(raw.id);
    if (!prev || !raw.position || !raw.velocity) continue;
    next.push({
      ...prev,
      position: raw.position,
      velocity: raw.velocity,
      heading: raw.heading,
      state: raw.state,
      animState: raw.animState,
      health: raw.health,
      hunger: raw.hunger,
      satiety: raw.satiety,
      ageDays: raw.ageDays,
      lifeExpectancyDays: raw.lifeExpectancyDays,
      scale: raw.scale,
      juvenile: raw.juvenile,
      bankRad: raw.bankRad,
      turnRate: raw.turnRate,
      activity: raw.activity,
    });
  }
  return next.length > 0 ? next : full;
}
