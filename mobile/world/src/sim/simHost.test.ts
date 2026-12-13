import { describe, expect, it } from 'vitest';

import { createSimHost, type SimThreadReason } from './simHost';
import { runSimCommand, toWireReply, type SimWorkerState, type WireRequest } from './simThread';

const stamp = { nowMs: 5_000, localHour: 10 };

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  terminated = false;
  /** `silent` never replies. `die-next` errors on the next message after adopt. */
  mode: 'ok' | 'silent' | 'die-next' = 'ok';
  delayMs = 0;
  private seen = 0;
  private state: SimWorkerState = { session: null, lastBucket: -1 };

  postMessage(data: WireRequest): void {
    if (this.terminated) return;
    this.seen += 1;
    const die = this.mode === 'die-next' && this.seen > 1;
    const run = () => {
      if (this.terminated) return;
      if (this.mode === 'silent') return;
      if (die) {
        this.onerror?.({ message: 'worker died' });
        return;
      }
      const result = runSimCommand(this.state, data, {
        forceSnapshot: data.forceSnapshot,
        visualImmediate: data.visualImmediate,
      });
      this.onmessage?.({ data: toWireReply(data, result, 0.4, 'worker') } as MessageEvent);
    };
    if (this.delayMs > 0) setTimeout(run, this.delayMs);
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
      startupTimeoutMs: timeoutMs,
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
    expect(reasons).toEqual(['timeout']);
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
    expect(sim.thread()).toBe('worker');
    const stepped = await sim.dispatch({
      op: 'tick',
      dt: 0.05,
      stamp: { nowMs: 5_050, localHour: 10 },
      includeSession: true,
    });
    expect(sim.thread()).toBe('main');
    expect(reasons).toEqual(['started', 'worker-died']);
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
});
