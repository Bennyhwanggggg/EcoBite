import type { WorldVisualSnapshot } from '../render/simAdapter';
import SimWorker from './simWorker?worker&inline';
import {
  runSimCommand,
  toWireReply,
  type SimCommand,
  type SimView,
  type SimWorkerState,
  type WireReply,
} from './simThread';
import type { GameSession } from './types';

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

/**
 * Owns the session on a worker. Commands run one at a time. A live tick does not
 * copy the session back; the picture of the world is posted only when its 10 Hz
 * bucket changes. If the worker cannot start, the same commands run here so the
 * world still comes up.
 */
export function createSimHost(hooks: {
  onSnapshot: (snapshot: WorldVisualSnapshot) => void;
  onStep: (tickMs: number, view: SimView) => void;
}): SimHost {
  const fallback: SimWorkerState = { session: null, lastBucket: -1 };
  let worker: Worker | null = null;
  let where: 'worker' | 'main' = 'main';
  try {
    worker = new SimWorker();
    where = 'worker';
  } catch (err) {
    console.warn('[ecobite] sim worker unavailable, running on the main thread', err);
  }

  let nextId = 0;
  let holds = 0;
  let chain: Promise<unknown> = Promise.resolve();
  let cached: GameSession | null = null;
  let view: SimView | null = null;
  const pending = new Map<number, { resolve: (reply: WireReply) => void; reject: (err: Error) => void }>();

  const accept = (reply: WireReply) => {
    if (reply.session) cached = reply.session;
    else if (cached && reply.view) cached = absorb(cached, reply.view, reply.snapshot ?? null);
    if (reply.view) view = reply.view;
    if (reply.snapshot) hooks.onSnapshot(reply.snapshot);
    if (reply.view) hooks.onStep(reply.tickMs ?? 0, reply.view);
  };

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
      for (const waiter of pending.values()) waiter.reject(new Error(message));
      pending.clear();
    };
  }

  const dispatch = (command: SimDispatch): Promise<WireReply> => {
    const id = ++nextId;
    const includeSession = command.includeSession ?? true;
    const task = () =>
      new Promise<WireReply>((resolve, reject) => {
        if (worker && where === 'worker') {
          pending.set(id, { resolve, reject });
          const payload: Record<string, unknown> = { id, includeSession };
          for (const [key, value] of Object.entries(command)) {
            if (value !== undefined) payload[key] = value;
          }
          worker.postMessage(payload);
          return;
        }
        try {
          const started = performance.now();
          const result = runSimCommand(fallback, command, {
            forceSnapshot: command.forceSnapshot,
            visualImmediate: command.visualImmediate,
          });
          const reply = toWireReply({ id, includeSession }, result, performance.now() - started, 'main');
          accept(reply);
          resolve(reply);
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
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
      if (!cached) throw new Error('sim session is not ready');
      return cached;
    },
    getView: () => view,
    dispatch,
  };
}

/**
 * Keep the main-thread copy close enough for a debug read without a second copy
 * of the world. The snapshot's lists are the ones the worker already sent.
 */
function absorb(session: GameSession, view: SimView, snapshot: WorldVisualSnapshot | null): GameSession {
  return {
    ...session,
    simTime: view.simTime,
    worldSeed: view.worldSeed,
    attributes: view.attributes,
    effectiveAttributes: view.effectiveAttributes,
    localHour: snapshot?.localHour ?? session.localHour,
    state: {
      ...session.state,
      effectiveAttributes: view.effectiveAttributes,
      landCover: { ...session.state.landCover, lavaArea: view.lavaArea },
      entities: snapshot?.entities ?? session.state.entities,
      floraStands: snapshot?.floraStands ?? session.state.floraStands,
      terrain: snapshot?.terrain ?? session.state.terrain,
      pondState: snapshot?.pondState ?? session.state.pondState,
      marineState: snapshot?.marineState ?? session.state.marineState,
    },
  };
}
