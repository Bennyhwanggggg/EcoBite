import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { createSession, stageHunt, step, type GameSession } from '../sim';
import {
  buildAnimalRig,
  createAnimalSystem,
  ModelResourcePool,
  poseAnimalRig,
  postureForActivity,
  type AnimalRig,
} from './animals';

/** Every joint angle of a posed rig, to tell one pose from another. */
function jointAngles(rig: AnimalRig): number[] {
  const out: number[] = [];
  for (const joint of [
    rig.bodyPivot, rig.neckPivot, rig.headPivot, rig.jawPivot, rig.tailPivot, rig.earL, rig.earR,
    rig.legFL, rig.legFR, rig.legBL, rig.legBR, rig.shinFL, rig.shinBL,
  ]) {
    if (!joint) continue;
    out.push(joint.rotation.x, joint.rotation.y, joint.rotation.z, joint.position.y);
  }
  return out;
}

function differs(a: number[], b: number[]): boolean {
  return a.some((v, i) => Math.abs(v - b[i]!) > 1e-3);
}

describe('poses for hunting, fleeing and feeding', () => {
  const pool = new ModelResourcePool();

  it('maps what the simulation reports to a pose', () => {
    expect(postureForActivity('stalking')).toBe('stalk');
    expect(postureForActivity('pouncing')).toBe('pounce');
    expect(postureForActivity('fleeing')).toBe('flee');
    expect(postureForActivity('browsing')).toBe('browse');
    expect(postureForActivity('feeding')).toBe('tear');
    for (const plain of ['roaming', 'resting', 'grazing', 'eating', 'chasing', 'foraging', undefined] as const) {
      expect(postureForActivity(plain)).toBeUndefined();
    }
  });

  it('gives walk and run different gaits, and a stalk, a flight and a strike their own postures', () => {
    for (const species of ['fox', 'wolf', 'bear', 'deer'] as const) {
      const rig = buildAnimalRig(species, pool, 1);
      const pose = (state: Parameters<typeof poseAnimalRig>[1], speed: number, posture?: Parameters<typeof postureForActivity>[0]) => {
        const lift = poseAnimalRig(rig, state, 1.1, speed, 0, 0, {
          strideLocked: true,
          idlePhase: 0.7,
          bankRad: 0,
          posture: postureForActivity(posture),
          pounceT: 0.5,
          highPounce: species === 'fox',
        }).verticalOffset;
        return { angles: jointAngles(rig), lift, bodyY: rig.bodyPivot.position.y };
      };
      const walk = pose('walk', 0.8);
      const run = pose('run', 1.6);
      const stalk = pose('walk', 0.8, 'stalking');
      const flee = pose('run', 1.6, 'fleeing');
      const pounce = pose('hunt', 1.6, 'pouncing');

      expect(differs(walk.angles, run.angles), `${species} walk and run`).toBe(true);
      expect(differs(walk.angles, stalk.angles), `${species} stalk`).toBe(true);
      expect(differs(run.angles, flee.angles), `${species} flee`).toBe(true);
      expect(differs(run.angles, pounce.angles), `${species} pounce`).toBe(true);
      // Creeping, it is lower than walking. Leaping, it is off the ground.
      expect(stalk.bodyY, species).toBeLessThan(walk.bodyY);
      expect(pounce.lift, species).toBeGreaterThan(0.1);
      for (const p of [walk, run, stalk, flee, pounce]) {
        expect(p.angles.every(Number.isFinite), species).toBe(true);
      }
    }

    // A fox arcs high onto its prey. A wolf lunges low.
    const fox = buildAnimalRig('fox', pool, 1);
    const wolf = buildAnimalRig('wolf', pool, 1);
    const leap = (rig: AnimalRig, high: boolean) =>
      poseAnimalRig(rig, 'hunt', 1, 1.5, 0, 0, { strideLocked: true, posture: 'pounce', pounceT: 0.5, highPounce: high }).verticalOffset;
    expect(leap(fox, true)).toBeGreaterThan(leap(wolf, false) * 2);
    // The leap rises and comes back down.
    const arc = [0, 0.25, 0.5, 0.75, 1].map(
      (t) => poseAnimalRig(fox, 'hunt', 1, 1.5, 0, 0, { strideLocked: true, posture: 'pounce', pounceT: t, highPounce: true }).verticalOffset,
    );
    expect(arc[2]).toBeGreaterThan(arc[0]!);
    expect(arc[2]).toBeGreaterThan(arc[4]!);
  });

  it('tells grazing from browsing from feeding on a kill', () => {
    const deer = buildAnimalRig('deer', pool, 1);
    const eat = (posture?: 'browse' | 'tear') => {
      poseAnimalRig(deer, 'eat', 0, 0, 0, 0, { strideLocked: true, idlePhase: 0.4, posture });
      return { angles: jointAngles(deer), neck: deer.neckPivot?.rotation.x ?? deer.headPivot.rotation.x };
    };
    const graze = eat();
    const browse = eat('browse');
    expect(differs(graze.angles, browse.angles)).toBe(true);
    // Head down to graze, up to browse.
    expect(browse.neck).toBeLessThan(graze.neck);

    const wolf = buildAnimalRig('wolf', pool, 1);
    poseAnimalRig(wolf, 'eat', 0, 0, 0, 0, { strideLocked: true, idlePhase: 0.5 });
    const plain = jointAngles(wolf);
    poseAnimalRig(wolf, 'eat', 0, 0, 0, 0, { strideLocked: true, idlePhase: 0.5, posture: 'tear' });
    expect(differs(plain, jointAngles(wolf))).toBe(true);
  });

  it('draws a kill where it fell, lying down, and removes it when it has been eaten', () => {
    const animals = createAnimalSystem({ seed: 20261128 });
    const staged = stageHunt(createSession(20261128), { prey: 'frog', gapSim: 1 })!;
    let session: GameSession = staged.session;
    for (let i = 0; i < 400 && !(session.state.carcasses?.length ?? 0); i += 1) session = step(session);
    const carcass = session.state.carcasses![0]!;
    expect(carcass.speciesId).toBe('frog');

    const alive = session.state.entities.length;
    animals.syncEntities(session.state.entities, { immediate: true, carcasses: session.state.carcasses });
    expect(animals.getVisibleCount()).toBe(alive + session.state.carcasses!.length);
    const body = animals.getAgentById(carcass.id)!;
    expect(body).toBeDefined();
    expect(body.speciesId).toBe('frog');
    expect(body.actionState).toBe('dying');
    // It is there at full size at once, not growing in like a newborn.
    expect(body.spawnScaleBlend).toBe(1);

    // The fox is at it, in the feeding pose.
    const fox = animals.getAgentById(staged.predatorId)!;
    expect(fox.actionState).toBe('eat');
    expect(fox.posture).toBe('tear');
    expect(fox.root.position.distanceTo(body.root.position)).toBeLessThan(4);

    animals.update(0.5, false);
    expect(Number.isFinite(body.root.position.x)).toBe(true);
    expect(body.root.scale.x).toBeGreaterThan(0);
    expect(new THREE.Box3().setFromObject(body.root).isEmpty()).toBe(false);

    // Eaten: the carcass leaves the list and the body leaves the scene.
    for (let i = 0; i < 400 && (session.state.carcasses ?? []).some((c) => c.id === carcass.id); i += 1) {
      session = step(session);
    }
    animals.syncEntities(session.state.entities, { carcasses: session.state.carcasses });
    expect(animals.getAgentById(carcass.id)).toBeUndefined();
    animals.dispose();
  });
});
