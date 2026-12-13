import { describe, expect, it } from 'vitest';

import { createSimHost, type SimThreadReason } from './simHost';
import { runSimCommand, toWireReply, type SimWorkerState, type WireRequest } from './simThread';

const stamp = { nowMs: 5_000, localHour: 10 };

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  terminated = false;
  /** `silent` never replies. `die-next` errors when a tick arrives, after the handoff. */
  mode: 'ok' | 'silent' | 'die-next' = 'ok';
  delayMs = 0;
  /** How long the worker takes to answer the startup ping. */
  pingDelay = 0;
  private state: SimWorkerState = { session: null, lastBucket: -1 };

  postMessage(data: WireRequest): void {
    if (this.terminated) return;
    const run = () => {
      if (this.terminated) return;
      if (this.mode === 'silent') return;
      if (data.op === 'ping') {
        this.onmessage?.({ data: { id: data.id, ping: true, thread: 'worker' } } as MessageEvent);
        return;
      }
      if (this.mode === 'die-next' && data.op === 'tick') {
        this.onerror?.({ message: 'worker died' });
        return;
      }
      const result = runSimCommand(this.state, data, {
        forceSnapshot: data.forceSnapshot,
        visualImmediate: data.visualImmediate,
      });
      this.onmessage?.({ data: toWireReply(data, result, 0.4, 'worker') } as MessageEvent);
    };
    const delay = data.op === 'ping' ? this.pingDelay : this.delayMs;
    if (delay > 0) setTimeout(run, delay);
    else queueMicrotask(run);
  }

  terminate(): void {
    this.terminated = true;
  }
}

function hostWith(worker: FakeWorker | null, timeoutMs = 400) {
  const reasons: SimThreadReason[] = [];
  const pictures: { sensory: boolean }[] = [];
  const sim = createSimHost(
    {
      onSnapshot: (snapshot) => {
        const animal = snapshot.entities?.[0];
        pictures.push({ sensory: Boolean(animal && 'sensoryRadius' in animal) });
      },
      onStep: () => undefined,
      onThread: (_mode, reason) => reasons.push(reason),
    },
    {
      workerFactory: () => {
        if (!worker) throw new Error('blob workers are blocked');
        return worker as unknown as Worker;
      },
      handoffBoundMs: timeoutMs,
    },
  );
  return { sim, reasons, pictures };
}

describe('sim host fallback', () => {
  it('a worker that cannot be constructed keeps the new session on the main thread', async () => {
    const { sim, reasons } = hostWith(null);
    const reply = await sim.dispatch({ op: 'create', seed: 4, stamp, includeSession: true });
    expect(sim.thread()).toBe('main');
    expect(reasons).toEqual(['unavailable']);
    expect(reply.session?.state.entities.length).toBeGreaterThan(0);
    const stepped = await sim.dispatch({
      op: 'tick',
      dt: 0.05,
      stamp: { nowMs: 5_050, localHour: 10 },
      includeSession: true,
    });
    expect(stepped.session?.simTime).toBeCloseTo(0.05);
    expect(stepped.session?.state.entities[0]?.sensoryRadius).toEqual(expect.any(Number));
  });

  it('a worker that never answers is abandoned and the startup session is kept', async () => {
    const worker = new FakeWorker();
    worker.mode = 'silent';
    const { sim, reasons } = hostWith(worker, 40);
    const reply = await sim.dispatch({ op: 'create', seed: 4, stamp, includeSession: true });
    expect(sim.thread()).toBe('main');
    expect(reasons).toContain('pending');
    await sim.threadSettled();
    expect(sim.reason()).toBe('timeout');
    expect(worker.terminated).toBe(true);
    const born = reply.session?.state.entities.length ?? 0;
    expect(born).toBeGreaterThan(0);
    expect(sim.getSession().state.entities).toHaveLength(born);
    const stepped = await sim.dispatch({
      op: 'tick',
      dt: 0.05,
      stamp: { nowMs: 5_050, localHour: 10 },
      includeSession: true,
    });
    expect(stepped.session?.simTime).toBeCloseTo(0.05);
    expect(stepped.thread).toBe('main');
  });

  it('a worker that dies mid-session continues that session on the main thread', async () => {
    const worker = new FakeWorker();
    worker.mode = 'die-next';
    const { sim, reasons } = hostWith(worker);
    await sim.dispatch({ op: 'create', seed: 4, stamp, includeSession: true });
    await sim.threadSettled();
    expect(sim.thread()).toBe('worker');
    const stepped = await sim.dispatch({
      op: 'tick',
      dt: 0.05,
      stamp: { nowMs: 5_050, localHour: 10 },
      includeSession: true,
    });
    expect(sim.thread()).toBe('main');
    expect(reasons).toEqual(['pending', 'started', 'worker-died']);
    expect(stepped.session?.simTime).toBeCloseTo(0.05);
    expect(stepped.session?.state.entities[0]?.sensoryRadius).toEqual(expect.any(Number));
    const again = await sim.dispatch({
      op: 'tick',
      dt: 0.05,
      stamp: { nowMs: 5_100, localHour: 10 },
      includeSession: true,
    });
    expect(again.session?.simTime).toBeCloseTo(0.1);
    expect(again.thread).toBe('main');
  });

  it('an autosave, a diet and a reset wait for the step in flight and save the full session', async () => {
    const worker = new FakeWorker();
    worker.delayMs = 30;
    const { sim, pictures } = hostWith(worker, 500);
    await sim.dispatch({ op: 'create', seed: 4, stamp, includeSession: true });
    await sim.threadSettled();
    expect(sim.thread()).toBe('worker');
    expect(pictures.some((picture) => picture.sensory)).toBe(false);
    expect(sim.getSession().state.entities[0]?.sensoryRadius).toEqual(expect.any(Number));

    let tickDone = false;
    const tick = sim
      .dispatch({
        op: 'tick',
        dt: 0.05,
        stamp: { nowMs: 5_050, localHour: 10 },
        includeSession: false,
      })
      .then(() => {
        tickDone = true;
      });
    const save = sim.dispatch({
      op: 'stamp',
      stamp: { nowMs: 5_050, localHour: 10 },
      includeSession: true,
    });
    const diet = sim.dispatch({
      op: 'applyDiet',
      attrs: { ...sim.getSession().attributes, pollution: 0.9 },
      includeSession: true,
    });
    const reset = sim.dispatch({
      op: 'create',
      seed: 99,
      stamp: { nowMs: 5_060, localHour: 10 },
      includeSession: true,
    });
    await Promise.resolve();
    expect(tickDone).toBe(false);

    const saved = await save;
    expect(tickDone).toBe(true);
    expect(saved.session?.simTime).toBeCloseTo(0.05);
    expect(saved.session?.state.entities[0]?.sensoryRadius).toEqual(expect.any(Number));
    expect(saved.session?.state.entities[0]?.targetEntityId === null || typeof saved.session?.state.entities[0]?.targetEntityId === 'string').toBe(true);

    const afterDiet = await diet;
    expect(afterDiet.session?.attributes.pollution).toBeCloseTo(0.9);
    expect(afterDiet.session?.simTime).toBeCloseTo(0.05);

    const afterReset = await reset;
    expect(afterReset.session?.worldSeed).toBe(99);
    expect(afterReset.session?.simTime).toBe(0);
    await tick;
  });

  it('replace installs a session from the main thread and returns it', async () => {
    const { sim } = hostWith(new FakeWorker());
    await sim.dispatch({ op: 'create', seed: 4, stamp, includeSession: true });
    await sim.threadSettled();
    const next = structuredClone(sim.getSession());
    next.simTime = 42;
    next.state.entities[0]!.health = 0.25;
    const reply = await sim.dispatch({
      op: 'replace',
      session: next,
      includeSession: true,
      forceSnapshot: true,
    });
    expect(reply.session?.simTime).toBe(42);
    expect(sim.getSession().state.entities[0]?.health).toBeCloseTo(0.25);
    expect(sim.getSession().state.entities[0]?.sensoryRadius).toEqual(expect.any(Number));
    expect(sim.thread()).toBe('worker');
  });

  it('offline catch-up runs after the step already in flight', async () => {
    const worker = new FakeWorker();
    worker.delayMs = 20;
    const { sim } = hostWith(worker, 500);
    await sim.dispatch({ op: 'create', seed: 4, stamp, includeSession: true });
    await sim.threadSettled();
    const tick = sim.dispatch({
      op: 'tick',
      dt: 0.05,
      stamp: { nowMs: 5_050, localHour: 10 },
      includeSession: false,
    });
    const caught = await sim.dispatch({
      op: 'catchUp',
      lastSimulatedAtMs: 5_050,
      stamp: { nowMs: 5_050 + 86_400_000, localHour: 12 },
      includeSession: true,
    });
    expect(caught.catchUp?.elapsedWallSec).toBeGreaterThan(80_000);
    expect(caught.session?.simTime).toBeGreaterThan(1);
    expect(caught.session?.state.entities[0]?.sensoryRadius).toEqual(expect.any(Number));
    await tick;
  });

  it('a worker that answers slowly still takes over, without a lost or repeated step', async () => {
    const worker = new FakeWorker();
    worker.pingDelay = 400;
    const { sim, reasons } = hostWith(worker, 2_000);
    await sim.dispatch({ op: 'create', seed: 4, stamp, includeSession: true });
    expect(sim.thread()).toBe('main');
    const first = await sim.dispatch({
      op: 'tick',
      dt: 0.05,
      stamp: { nowMs: 5_050, localHour: 10 },
      includeSession: true,
    });
    const atHandoff = first.session?.simTime ?? 0;
    expect(atHandoff).toBeCloseTo(0.05);
    await sim.threadSettled();
    expect(sim.thread()).toBe('worker');
    expect(reasons).toContain('started');
    const second = await sim.dispatch({
      op: 'tick',
      dt: 0.05,
      stamp: { nowMs: 5_100, localHour: 10 },
      includeSession: true,
    });
    expect(second.session?.simTime).toBeCloseTo(atHandoff + 0.05);
    expect(second.thread).toBe('worker');
    expect(second.session?.state.entities[0]?.sensoryRadius).toEqual(expect.any(Number));
  });

  it.each([
    ['on the worker', true],
    ['on the main thread', false],
  ] as const)('keeps the kills and what each animal is doing current between full sessions, %s', async (_where, withWorker) => {
    const { sim } = hostWith(withWorker ? new FakeWorker() : null);
    const created = await sim.dispatch({ op: 'create', seed: 4, stamp, includeSession: true });
    await sim.threadSettled();
    expect(sim.thread()).toBe(withWorker ? 'worker' : 'main');

    // A staged world: one kill with a quarter of a second left on it.
    const base = created.session!;
    const feeder = base.state.entities[0]!;
    const staged = {
      ...base,
      state: {
        ...base.state,
        // The first animal is at the end of a meal, so what it is doing is about to change.
        entities: [
          { ...feeder, state: 'eat' as const, activity: 'feeding' as const, actionTimer: 0.15, mealRemaining: 0 },
          ...base.state.entities.slice(1),
        ],
        carcasses: [
          { id: 'carcass-x', speciesId: 'rabbit' as const, x: 0, y: 0, z: 0, heading: 0, scale: 1, ttl: 0.25, duration: 8 },
        ],
      },
    };
    await sim.dispatch({ op: 'replace', session: staged, includeSession: true });
    expect(sim.getSession().state.carcasses?.map((c) => c.id)).toEqual(['carcass-x']);

    // Live frames return a picture, not the session. This thread's copy follows the picture.
    let nowMs = stamp.nowMs;
    const liveFrame = async () => {
      nowMs += 100;
      const reply = await sim.dispatch({ op: 'tick', dt: 0.1, stamp: { nowMs, localHour: 10 }, includeSession: false });
      expect(reply.session).toBeUndefined();
    };
    await liveFrame();
    expect(sim.getSession().state.carcasses?.map((c) => c.id)).toEqual(['carcass-x']);
    await liveFrame();
    await liveFrame();
    // Eaten: the body has left the copy too, not only the session that is being stepped.
    expect(sim.getSession().state.carcasses).toEqual([]);
    const doing = sim.getSession().state.entities.find((e) => e.id === feeder.id)?.activity;
    const stepped = (await sim.dispatch({ op: 'pull', includeSession: true })).session!;
    const really = stepped.state.entities.find((e) => e.id === feeder.id)?.activity;
    expect(really).not.toBe('feeding');
    expect(doing).toBe(really);
  });

  it('places and removes through the worker, and this thread’s copy of the layer follows the picture', async () => {
    const worker = new FakeWorker();
    const { sim } = hostWith(worker);
    await sim.dispatch({ op: 'create', seed: 20261128, stamp, includeSession: true });
    expect(await sim.threadSettled()).toBe('worker');
    const allowance = { places: 3, kinds: ['stone-cairn', 'log-pile'] };
    const turf = sim.getSession().state.terrain.tiles.filter((t) => t.biome === 'grass');

    let placed = 0;
    for (const tile of turf) {
      const reply = await sim.dispatch({
        op: 'place',
        kind: placed === 0 ? 'stone-cairn' : 'log-pile',
        gridX: tile.gx,
        gridY: tile.gy,
        allowance,
        // As a live frame: only the picture comes back.
        includeSession: false,
      });
      expect(reply.session).toBeUndefined();
      if (reply.placement?.ok) placed += 1;
      if (placed === 2) break;
    }
    expect(sim.getSession().playerLayer?.items.map((item) => item.id)).toEqual(['pl-1', 'pl-2']);

    // The reply to a remove finds its way back, though the command names an item by id too.
    const removed = await sim.dispatch({ op: 'removePlaced', itemId: 'pl-1', includeSession: false });
    expect(removed.thread).toBe('worker');
    expect(sim.getSession().playerLayer?.items.map((item) => item.id)).toEqual(['pl-2']);
    await sim.dispatch({ op: 'removePlaced', itemId: 'pl-2', includeSession: false });
    expect(sim.getSession().playerLayer?.items).toEqual([]);

    // A new world has no layer, and this thread's copy drops the old one with it.
    await sim.dispatch({ op: 'create', seed: 9, stamp, includeSession: false });
    expect(sim.getSession().playerLayer).toBeUndefined();
    expect((await sim.dispatch({ op: 'pull', includeSession: true })).session?.playerLayer).toBeUndefined();
  });
});
