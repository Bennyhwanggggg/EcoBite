import { describe, expect, it } from 'vitest';

import { runSimCommand, toWireReply, visualAnimal, type SimWorkerState } from './simThread';

function fresh(): SimWorkerState {
  return { session: null, lastBucket: -1 };
}

describe('sim thread commands', () => {
  it('a live tick advances time and does not send the session or a new picture', () => {
    const state = fresh();
    const created = runSimCommand(state, {
      op: 'create',
      seed: 7,
      stamp: { nowMs: 1_000, localHour: 12 },
    });
    expect(created.snapshot).not.toBeNull();
    expect(created.session.simTime).toBe(0);

    const stepped = runSimCommand(state, {
      op: 'tick',
      dt: 0.05,
      stamp: { nowMs: 1_050, localHour: 12 },
    });
    expect(stepped.session.simTime).toBeCloseTo(0.05);
    expect(stepped.snapshot).toBeNull();
    expect(stepped.view.entityCount).toBe(stepped.session.state.entities.length);
    expect('entities' in stepped.view).toBe(false);

    const wire = toWireReply({ id: 1, includeSession: false }, stepped, 1.2, 'worker');
    expect(wire.session).toBeUndefined();
    expect(wire.view?.simTime).toBeCloseTo(0.05);
  });

  it('the picture is sent again once sim time crosses the next tenth of a second', () => {
    const state = fresh();
    runSimCommand(state, { op: 'create', seed: 7, stamp: { nowMs: 1_000, localHour: 8 } });
    const stepped = runSimCommand(state, { op: 'tick', dt: 0.05, stamp: { nowMs: 1_050, localHour: 8 } });
    expect(Math.floor(stepped.session.simTime * 10)).toBe(0);
    expect(stepped.snapshot).toBeNull();
    const next = runSimCommand(state, { op: 'tick', dt: 0.06, stamp: { nowMs: 1_110, localHour: 8 } });
    expect(Math.floor(next.session.simTime * 10)).toBeGreaterThan(0);
    expect(next.snapshot).not.toBeNull();
    expect(next.snapshot?.entities?.length).toBe(next.view.entityCount);
  });

  it('a diet command returns the session and does not move sim time', () => {
    const state = fresh();
    const created = runSimCommand(state, {
      op: 'create',
      seed: 3,
      stamp: { nowMs: 1_000, localHour: 9 },
    });
    const before = created.session.effectiveAttributes.pollution;
    const applied = runSimCommand(state, {
      op: 'applyDiet',
      attrs: { ...created.session.attributes, pollution: 0.9 },
    });
    expect(applied.session.simTime).toBe(0);
    expect(applied.session.attributes.pollution).toBeCloseTo(0.9);
    expect(applied.session.effectiveAttributes.pollution).toBeCloseTo(before);
    const wire = toWireReply({ id: 2, includeSession: true }, applied, 0.1, 'worker');
    expect(wire.session?.attributes.pollution).toBeCloseTo(0.9);
  });

  it('a picture of an animal keeps what the renderer reads and leaves the timers behind', () => {
    const state = fresh();
    const created = runSimCommand(state, {
      op: 'create',
      seed: 11,
      stamp: { nowMs: 1_000, localHour: 11 },
    });
    runSimCommand(state, { op: 'tick', dt: 0.05, stamp: { nowMs: 1_050, localHour: 11 } });
    const pictured = runSimCommand(state, {
      op: 'tick',
      dt: 0.06,
      stamp: { nowMs: 1_110, localHour: 11 },
    }).snapshot?.entities?.[0];
    expect(pictured).toBeTruthy();
    expect(pictured && 'position' in pictured).toBe(true);
    expect(pictured && 'health' in pictured).toBe(true);
    expect(pictured && 'sensoryRadius' in pictured).toBe(false);
    expect(pictured && 'targetEntityId' in pictured).toBe(false);
    expect(pictured && 'mateCooldownTimer' in pictured).toBe(false);
    expect(pictured && 'thirst' in pictured).toBe(false);

    const herd = 130;
    const animals = created.session.state.entities;
    const fullBytes = JSON.stringify(animals).length;
    const trimBytes = JSON.stringify(animals.map((entity) => visualAnimal(entity))).length;
    const perFull = fullBytes / animals.length;
    const perTrim = trimBytes / animals.length;
    expect(Math.round(perTrim * herd)).toBeLessThan(Math.round(perFull * herd));
  });

  it('a kill is in the picture, and fields the renderer does not read are left behind', () => {
    const state = fresh();
    const created = runSimCommand(state, {
      op: 'create',
      seed: 11,
      stamp: { nowMs: 1_000, localHour: 11 },
    });
    (created.session.state as unknown as { carcasses: Record<string, unknown>[] }).carcasses = [
      {
        id: 'kill-1',
        speciesId: 'frog',
        x: 1,
        y: 2,
        z: 3,
        heading: 0.4,
        scale: 0.8,
        ttl: 6,
        duration: 12,
        secretTimer: 99,
      },
    ];
    state.lastBucket = -1;
    const snap = runSimCommand(state, { op: 'pull' }, { forceSnapshot: true }).snapshot;
    expect(snap?.carcasses).toEqual([
      {
        id: 'kill-1',
        speciesId: 'frog',
        x: 1,
        y: 2,
        z: 3,
        heading: 0.4,
        scale: 0.8,
        ttl: 6,
        duration: 12,
      },
    ]);
  });
});
