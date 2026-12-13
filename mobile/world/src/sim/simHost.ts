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

/** A blob worker that never answers is abandoned after this, and the step stays on the main thread. */
export const SIM_WORKER_STARTUP_TIMEOUT_MS = 1200;

export type SimThreadReason = 'started' | 'unavailable' | 'timeout' | 'worker-died';

export type SimDispatch = SimCommand & {
  includeSession?: boolean;
  forceSnapshot?: boolean;
  visualImmediate?: boolean;
};

export type SimHost = {
  thread: () => 'worker' | 'main';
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
 * The session is created here first. The worker is then handed that same session.
 * If it cannot be constructed, errors, or does not answer before the startup timeout,
 * commands keep running on the copy that never left this thread.
 */
export function createSimHost(
  hooks: {
    onSnapshot: (snapshot: WorldVisualSnapshot) => void;
    onStep: (tickMs: number, view: SimView) => void;
    onThread?: (mode: 'worker' | 'main', reason: SimThreadReason) => void;
  },
  options?: {
    workerFactory?: () => Worker;
    startupTimeoutMs?: number;
  },
): SimHost {
  const fallback: SimWorkerState = { session: null, lastBucket: -1 };
  const startupTimeoutMs = options?.startupTimeoutMs ?? SIM_WORKER_STARTUP_TIMEOUT_MS;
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
  let announced: 'worker' | 'main' | null = null;
  const pending = new Map<number, Pending>();

  const announce = (mode: 'worker' | 'main', reason: SimThreadReason) => {
    if (announced === mode && reason !== 'worker-died') return;
    announced = mode;
    hooks.onThread?.(mode, reason);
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
    worker.onmessage = (event: MessageEvent<WireReply>) => {
      const reply = event.data;
      const waiter = pending.get(reply.id);
      if (!waiter) return;
      pending.delete(reply.id);
      if (reply.error) {
        waiter.reject(new Error(reply.error));
        return;
      }
      accept(reply);
      waiter.resolve(reply);
    };
    worker.onerror = (event) => {
      const message = event.message || 'sim worker failed';
      if (!opened) {
        const waiters = [...pending.values()];
        pending.clear();
        shutdownWorker();
        for (const waiter of waiters) waiter.reject(new Error(message));
        return;
      }
      failOver('worker-died');
    };
  }

  const adopt = (session: GameSession): Promise<'ok' | 'timeout' | 'dead'> =>
    new Promise((resolve) => {
      if (!worker) {
        resolve('dead');
        return;
      }
      const id = ++nextId;
      let settled = false;
      const finish = (result: 'ok' | 'timeout' | 'dead') => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        pending.delete(id);
        if (result !== 'ok') shutdownWorker();
        resolve(result);
      };
      const timer = setTimeout(() => finish('timeout'), startupTimeoutMs);
      pending.set(id, {
        command: { op: 'replace', session },
        includeSession: false,
        resolve: () => finish('ok'),
        reject: () => finish('dead'),
      });
      try {
        worker.postMessage({ id, op: 'replace', session, includeSession: false });
      } catch {
        finish('dead');
      }
    });

  const open = async (command: SimDispatch, includeSession: boolean): Promise<WireReply> => {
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
    if (!worker) {
      opened = true;
      announce('main', 'unavailable');
      return localReply;
    }
    const handed = await adopt(result.session);
    opened = true;
    if (handed === 'ok') {
      where = 'worker';
      announce('worker', 'started');
      return { ...localReply, thread: 'worker' };
    }
    announce('main', handed === 'timeout' ? 'timeout' : 'unavailable');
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
  const state: GameSession['state'] & { carcasses?: NonNullable<WorldVisualSnapshot['carcasses']> } = {
    ...session.state,
    effectiveAttributes: carry.effectiveAttributes,
    rngState: carry.rngState,
    nextEntitySeq: carry.nextEntitySeq,
    nextFloraSeq: carry.nextFloraSeq,
    pendingImpulse: carry.pendingImpulse,
    migrationTimers: carry.migrationTimers,
    landCover: carry.landCover,
    entities: patchAnimals(session.state.entities, snapshot?.entities),
    terrain: snapshot?.terrain ?? session.state.terrain,
    floraStands: snapshot?.floraStands ?? session.state.floraStands,
    pondState: snapshot?.pondState ?? session.state.pondState,
    marineState: snapshot?.marineState ?? session.state.marineState,
  };
  if (snapshot?.carcasses && snapshot.carcasses.length > 0) state.carcasses = snapshot.carcasses;
  return {
    ...session,
    simTime: carry.simTime,
    lastSimulatedAtMs: carry.lastSimulatedAtMs,
    localHour: snapshot?.localHour ?? carry.localHour ?? session.localHour,
    attributes: carry.attributes,
    effectiveAttributes: carry.effectiveAttributes,
    timeAccumulator: carry.timeAccumulator,
    state,
  };
}

/** Keep each animal's timers and target ids. Take position, health and pose from the picture. */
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
    });
  }
  return next.length > 0 ? next : full;
}
