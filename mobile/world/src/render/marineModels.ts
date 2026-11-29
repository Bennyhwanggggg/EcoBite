import * as THREE from 'three';
import { buildAerialBird } from './models/aerialBirds';
import { buildPelagicSpecies } from './models/pelagicFauna';
import { addPivot, attachSprawledLimbs, loftedGeo } from './models/rigHelpers';
import { addPart, type AnimalActionState, type AnimalRig, type ModelResourcePool, type RigDraft } from './models/rigTypes';
import type { PoseRigOptions } from './models/rigPose';
export type NewMarineSpeciesId = 'clownfish' | 'sardine' | 'shore_crab' | 'moon_jellyfish' | 'common_octopus' | 'sea_turtle' | 'manta_ray' | 'sea_otter' | 'humpback_whale';
export type MarineModelSpeciesId = NewMarineSpeciesId | 'dolphin' | 'shark' | 'seagull';
export function buildMarineSpecies(speciesId: MarineModelSpeciesId, draft: RigDraft, pool: ModelResourcePool): void {
  if (speciesId === 'dolphin' || speciesId === 'shark') { buildPelagicSpecies(speciesId, draft, pool); return; }
  if (speciesId === 'seagull') { buildAerialBird('seagull', draft, pool); return; }
  const { bodyPivot, headPivot } = draft;
  const eyeGeo = pool.geo('m:eye', () => new THREE.OctahedronGeometry(0.032, 0)), darkMat = pool.mat(0x1a2026, 0.45);
  const cone4 = pool.geo('m:cone4', () => new THREE.ConeGeometry(0.1, 0.28, 4));
  const box1 = pool.geo('m:box1', () => new THREE.BoxGeometry(1, 1, 1)), oct = pool.geo('m:oct', () => new THREE.OctahedronGeometry(0.12, 0));
  const addEyes = (x: number, y: number, z: number, sc = 1) => {
    addPart(headPivot, eyeGeo, darkMat, [-x, y, z], undefined, [sc, sc, sc]);
    addPart(headPivot, eyeGeo, darkMat, [x, y, z], undefined, [sc, sc, sc]);
  };
  const makeFins = (x: number, y: number, z: number, hex: number, sc: [number, number, number], rotZ = 1.1) => {
    for (const s of [-1, 1] as const) {
      const f = addPivot(bodyPivot, s < 0 ? 'finL' : 'finR', [s * x, y, z]);
      addPart(f, cone4, pool.mat(hex, 0.55), [s * sc[1] * 0.14, -0.02, 0], [-0.25, 0, -s * rotZ], sc);
      if (s < 0) draft.finL = f; else draft.finR = f;
    }
  };
  const makeTail = (z1: number, z2: number, hex: number, stockSc: [number, number, number]) => {
    const t = addPivot(bodyPivot, 'tailPivot', [0, 0, z1]), tip = addPivot(t, 'tailTipPivot', [0, 0, z2]);
    addPart(t, oct, pool.mat(hex, 0.55), [0, 0, z2 * 0.5], undefined, stockSc);
    draft.tailPivot = t; draft.tailTipPivot = tip; return tip;
  };
  if (speciesId === 'clownfish') {
    addPart(bodyPivot, loftedGeo(pool, 'm:clown', [[-0.24, 0.08, 0.15], [0, 0.12, 0.2], [0.22, 0.09, 0.16]], 7), pool.mat(0xf06a2b, 0.58), [0, 0, 0]);
    for (const z of [0.15, -0.02, -0.18]) {
      addPart(bodyPivot, box1, pool.mat(0xf7f9fa, 0.6), [0, 0, z], undefined, [0.25, 0.36, 0.065]);
      addPart(bodyPivot, box1, darkMat, [0, 0, z + 0.036], undefined, [0.255, 0.365, 0.014]);
    }
    headPivot.position.set(0, 0, 0.22); bodyPivot.add(headPivot);
    addPart(headPivot, oct, pool.mat(0xf06a2b, 0.58), [0, -0.01, 0.04], undefined, [0.7, 0.95, 0.85]); addEyes(0.085, 0.025, 0.06, 0.9);
    draft.dorsalFin = addPart(bodyPivot, cone4, pool.mat(0xf06a2b, 0.58), [0, 0.22, -0.02], [-0.4, 0, 0], [0.3, 0.85, 1.4], 'dorsalFin');
    makeFins(0.11, -0.03, 0.08, 0xf06a2b, [0.35, 0.8, 0.9], 1.15);
    const tip = makeTail(-0.22, -0.12, 0x1e2226, [0.45, 0.7, 0.7]);
    addPart(tip, oct, pool.mat(0xf06a2b, 0.58), [0, 0, -0.07], undefined, [0.28, 1.05, 0.9]);
    addPart(tip, box1, pool.mat(0xf7f9fa, 0.6), [0, 0, -0.12], undefined, [0.05, 0.22, 0.04]);
  } else if (speciesId === 'sardine') {
    const hull = loftedGeo(pool, 'm:sard', [[-0.26, 0.05, 0.07], [0, 0.075, 0.095], [0.24, 0.055, 0.075]], 6);
    for (const [ox, oy, oz] of [[0, 0, 0], [-0.24, -0.05, -0.18], [0.24, 0.04, -0.22]] as const) {
      addPart(bodyPivot, hull, pool.mat(0x3a7ca5, 0.48), [ox, oy + 0.015, oz]);
      addPart(bodyPivot, oct, pool.mat(0xdce8f0, 0.44), [ox, oy - 0.025, oz], undefined, [0.55, 0.45, 2.1]);
      addPart(bodyPivot, cone4, pool.mat(0x3a7ca5, 0.5), [ox, oy, oz - 0.3], [-1.57, 0, 0], [0.25, 0.55, 0.7]);
    }
    headPivot.position.set(0, 0, 0.24); bodyPivot.add(headPivot);
    addPart(headPivot, oct, pool.mat(0xdce8f0, 0.45), [0, 0, 0.04], undefined, [0.45, 0.55, 0.65]); addEyes(0.058, 0.015, 0.04, 0.8);
    draft.dorsalFin = addPart(bodyPivot, cone4, pool.mat(0x3a7ca5, 0.5), [0, 0.13, -0.03], [-0.35, 0, 0], [0.22, 0.65, 0.8], 'dorsalFin');
    makeFins(0.07, -0.03, 0.08, 0x9bb8cc, [0.25, 0.65, 0.65], 1.2);
    const tip = makeTail(-0.24, -0.12, 0x3a7ca5, [0.3, 0.4, 0.65]);
    addPart(tip, cone4, pool.mat(0x3a7ca5, 0.5), [0, 0.055, -0.06], [-0.9, 0, 0], [0.2, 0.7, 0.55]);
    addPart(tip, cone4, pool.mat(0x3a7ca5, 0.5), [0, -0.055, -0.06], [-2.2, 0, 0], [0.2, 0.7, 0.55]);
  } else if (speciesId === 'shore_crab') {
    bodyPivot.position.y = 0.13;
    addPart(bodyPivot, loftedGeo(pool, 'm:crab', [[-0.2, 0.24, 0.09], [0, 0.28, 0.11], [0.18, 0.23, 0.085]], 7), pool.mat(0xc8523b, 0.66), [0, 0.02, 0]);
    addPart(bodyPivot, oct, pool.mat(0x546a5e, 0.72), [0, -0.035, 0], undefined, [1.8, 0.45, 1.4]);
    headPivot.position.set(0, 0.05, 0.18); bodyPivot.add(headPivot);
    addPart(headPivot, box1, pool.mat(0xc8523b, 0.66), [-0.09, 0.03, 0.02], undefined, [0.025, 0.06, 0.025]);
    addPart(headPivot, box1, pool.mat(0xc8523b, 0.66), [0.09, 0.03, 0.02], undefined, [0.025, 0.06, 0.025]);
    addEyes(0.09, 0.065, 0.03, 0.95);
    makeFins(0.22, 0.02, 0.14, 0xd95f43, [0.65, 0.95, 0.75], 0.55);
    attachSprawledLimbs(draft, 0.22, 0.2, -0.01, 0.06, -0.09, (_f, s, leg, shin) => {
      addPart(leg, box1, pool.mat(0xa84330, 0.7), [s * 0.09, 0.01, 0], [0, 0, -s * 0.25], [0.18, 0.04, 0.045]);
      shin.position.set(s * 0.16, 0, 0);
      addPart(shin, cone4, pool.mat(0x8c3626, 0.7), [s * 0.06, -0.06, 0], [0, 0, s * 2.5], [0.28, 0.55, 0.28]);
    });
  } else if (speciesId === 'moon_jellyfish') {
    draft.dorsalFin = addPart(bodyPivot, loftedGeo(pool, 'm:jelly', [[-0.02, 0.29, 0.04, -0.02], [0.06, 0.27, 0.13, 0.06], [0.14, 0.16, 0.16, 0.13]], 8, [0.01, 0.04]), pool.mat(0xa8dce8, 0.42), [0, 0.06, 0], [-1.57, 0, 0], undefined, 'dorsalFin');
    headPivot.position.set(0, 0.1, 0); bodyPivot.add(headPivot);
    for (let i = 0; i < 4; i += 1) {
      const a = i * 1.57;
      addPart(headPivot, oct, pool.mat(0xd88bb8, 0.5), [Math.cos(a) * 0.09, 0, Math.sin(a) * 0.09], undefined, [0.45, 0.25, 0.45]);
      addPart(bodyPivot, box1, pool.mat(0xdfc8f0, 0.5), [Math.cos(a + 0.78) * 0.21, -0.14, Math.sin(a + 0.78) * 0.21], undefined, [0.02, 0.34, 0.02]);
    }
    makeFins(0.19, 0.01, 0, 0xdfc8f0, [0.18, 1.35, 0.18], 0.12);
    const tip = makeTail(0, -0.16, 0xd88bb8, [0.55, 0.95, 0.55]);
    for (const ox of [-0.05, 0.05]) addPart(tip, cone4, pool.mat(0xa8dce8, 0.48), [ox, -0.12, 0], [3.14, 0, 0], [0.35, 0.95, 0.35]);
  } else if (speciesId === 'common_octopus') {
    draft.dorsalFin = addPart(bodyPivot, loftedGeo(pool, 'm:octo', [[-0.38, 0.12, 0.12, 0.08], [-0.18, 0.19, 0.18, 0.12], [0, 0.14, 0.13, 0.06]], 7), pool.mat(0xd97248, 0.62), [0, 0.04, 0], undefined, undefined, 'dorsalFin');
    headPivot.position.set(0, 0.05, 0.08); bodyPivot.add(headPivot);
    addPart(headPivot, oct, pool.mat(0xa84b3a, 0.62), [0, 0.02, 0.04], undefined, [1.1, 0.85, 1.0]);
    addPart(headPivot, cone4, pool.mat(0xc25f3f, 0.62), [0.11, -0.02, -0.02], [1.2, 0.4, 0], [0.35, 0.5, 0.35]);
    addEyes(0.1, 0.06, 0.06, 1.1);
    makeFins(0.14, -0.04, 0.14, 0xd97248, [0.35, 1.25, 0.4], 1.25);
    const tip = makeTail(-0.08, -0.2, 0xe8c6b0, [0.9, 0.4, 0.9]);
    for (let i = 0; i < 6; i += 1) {
      const a = -1.2 + i * 0.48;
      addPart(tip, cone4, pool.mat(i % 2 ? 0xd97248 : 0xe8c6b0, 0.62), [Math.sin(a) * 0.18, -0.02, -Math.cos(a) * 0.18], [-1.45, a, 0], [0.32, 1.2, 0.3]);
    }
  } else if (speciesId === 'sea_turtle') {
    bodyPivot.position.y = 0.18;
    addPart(bodyPivot, loftedGeo(pool, 'm:stShell', [[-0.38, 0.2, 0.08, 0.04], [-0.06, 0.31, 0.13, 0.06], [0.28, 0.24, 0.09, 0.04]], 8), pool.mat(0x4d7c5a, 0.58), [0, 0.02, 0]);
    for (const z of [-0.16, 0.02, 0.18]) addPart(bodyPivot, oct, pool.mat(0x9e7642, 0.6), [0, 0.13, z], undefined, [1.1, 0.32, 0.85]);
    addPart(bodyPivot, oct, pool.mat(0xe4d7a8, 0.65), [0, -0.04, -0.02], undefined, [2.0, 0.4, 2.5]);
    headPivot.position.set(0, 0.03, 0.34); bodyPivot.add(headPivot);
    addPart(headPivot, oct, pool.mat(0x5c8a67, 0.6), [0, 0, 0.09], undefined, [0.75, 0.68, 0.98]); addEyes(0.075, 0.025, 0.12, 0.95);
    attachSprawledLimbs(draft, 0.25, 0.19, -0.02, 0.18, -0.3, (isFront, s, leg, shin) => {
      const w = isFront ? 0.24 : 0.12, l = isFront ? 0.26 : 0.14;
      addPart(leg, box1, pool.mat(0x4d7c5a, 0.6), [s * l * 0.5, 0, 0], [0, -s * 0.2, 0], [l, 0.04, w * 0.6]);
      shin.position.set(s * l, 0, 0);
      addPart(shin, cone4, pool.mat(0x3f694b, 0.6), [s * l * 0.45, 0, -0.03], [0, -s * 0.3, -s * 1.57], [0.22, l * 3.2, 0.55]);
    });
  } else if (speciesId === 'manta_ray') {
    addPart(bodyPivot, loftedGeo(pool, 'm:manta', [[-0.32, 0.18, 0.06], [0, 0.28, 0.09], [0.3, 0.22, 0.065]], 7), pool.mat(0x2a3948, 0.5), [0, 0.01, 0]);
    addPart(bodyPivot, oct, pool.mat(0xeef4f7, 0.5), [0, -0.035, 0.02], undefined, [1.9, 0.3, 2.3]);
    addPart(bodyPivot, box1, pool.mat(0xeef4f7, 0.5), [-0.14, 0.055, 0.12], [0, 0.35, 0], [0.16, 0.02, 0.09]);
    addPart(bodyPivot, box1, pool.mat(0xeef4f7, 0.5), [0.14, 0.055, 0.12], [0, -0.35, 0], [0.16, 0.02, 0.09]);
    headPivot.position.set(0, 0, 0.3); bodyPivot.add(headPivot);
    for (const s of [-1, 1] as const) addPart(headPivot, box1, pool.mat(0x2a3948, 0.5), [s * 0.14, 0, 0.12], [0, -s * 0.15, 0], [0.06, 0.07, 0.22]);
    addEyes(0.17, 0.02, 0.05, 0.95);
    draft.dorsalFin = addPart(bodyPivot, cone4, pool.mat(0x2a3948, 0.5), [0, 0.08, -0.26], [-0.4, 0, 0], [0.22, 0.45, 0.55], 'dorsalFin');
    for (const s of [-1, 1] as const) {
      const f = addPivot(bodyPivot, s < 0 ? 'finL' : 'finR', [s * 0.22, 0, 0.02]);
      addPart(f, box1, pool.mat(0x2a3948, 0.5), [s * 0.18, 0, 0], [0, -s * 0.2, 0], [0.38, 0.045, 0.44]);
      const outer = addPivot(f, s < 0 ? 'wingOuterL' : 'wingOuterR', [s * 0.35, 0, -0.04]);
      addPart(outer, cone4, pool.mat(0x2a3948, 0.5), [s * 0.18, 0, -0.03], [0, 0, -s * 1.57], [0.25, 1.35, 1.35]);
      if (s < 0) { draft.finL = f; draft.wingL = f; draft.wingOuterL = outer; }
      else { draft.finR = f; draft.wingR = f; draft.wingOuterR = outer; }
    }
    const tip = makeTail(-0.32, -0.3, 0x2a3948, [0.2, 0.2, 1.2]);
    addPart(tip, box1, pool.mat(0x2a3948, 0.5), [0, 0, -0.18], undefined, [0.022, 0.022, 0.36]);
  } else if (speciesId === 'sea_otter') {
    bodyPivot.position.y = 0.19;
    addPart(bodyPivot, loftedGeo(pool, 'm:otter', [[-0.36, 0.12, 0.11], [0, 0.155, 0.14], [0.32, 0.13, 0.12]], 7), pool.mat(0x5a3e2b, 0.78), [0, 0, 0]);
    addPart(bodyPivot, oct, pool.mat(0x7a5940, 0.78), [0, -0.04, 0.12], undefined, [0.95, 0.65, 1.5]);
    headPivot.position.set(0, 0.07, 0.34); bodyPivot.add(headPivot);
    addPart(headPivot, oct, pool.mat(0xdfd0b8, 0.74), [0, 0.01, 0.06], undefined, [0.95, 0.88, 1.0]);
    addPart(headPivot, oct, darkMat, [0, 0.01, 0.17], undefined, [0.26, 0.2, 0.22]); addEyes(0.075, 0.045, 0.12, 0.9);
    attachSprawledLimbs(draft, 0.12, 0.14, -0.07, 0.2, -0.24, (isFront, s, leg, shin) => {
      addPart(leg, box1, pool.mat(0x4a3222, 0.78), [0, -0.04, 0], undefined, [0.065, 0.09, 0.065]);
      shin.position.set(0, -0.08, 0);
      addPart(shin, box1, pool.mat(0x3b271a, 0.78), [s * 0.01, -0.03, isFront ? 0.03 : -0.05], undefined, isFront ? [0.06, 0.06, 0.08] : [0.11, 0.04, 0.16]);
    });
    const tail = addPivot(bodyPivot, 'tailPivot', [0, -0.02, -0.36]);
    addPart(tail, cone4, pool.mat(0x5a3e2b, 0.78), [0, 0, -0.18], [-1.57, 0, 0], [0.55, 1.3, 0.42]);
    draft.tailPivot = tail;
  } else {
    addPart(bodyPivot, loftedGeo(pool, 'm:whale', [[-0.48, 0.16, 0.16], [-0.1, 0.24, 0.22], [0.24, 0.25, 0.22], [0.48, 0.19, 0.15]], 8), pool.mat(0x2c3e4f, 0.56), [0, 0.03, 0]);
    const jaw = addPivot(bodyPivot, 'jawPivot', [0, -0.08, 0.14]);
    for (const ox of [-0.09, 0, 0.09]) addPart(jaw, oct, pool.mat(0xdde7ee, 0.58), [ox, 0, 0.08], undefined, [0.65, 0.65, 2.4]);
    draft.jawPivot = jaw;
    headPivot.position.set(0, 0.03, 0.46); bodyPivot.add(headPivot);
    addPart(headPivot, oct, pool.mat(0x2c3e4f, 0.56), [0, 0, 0.12], undefined, [1.4, 0.72, 1.55]); addEyes(0.155, -0.015, 0.04, 1.0);
    draft.earL = addPart(bodyPivot, oct, pool.mat(0xf2f8fc, 0.88), [0, 0.32, 0.24], undefined, [0.45, 0.9, 0.45], 'blowSpout');
    draft.dorsalFin = addPart(bodyPivot, cone4, pool.mat(0x243442, 0.56), [0, 0.22, -0.24], [-0.45, 0, 0], [0.3, 0.55, 0.75], 'dorsalFin');
    makeFins(0.2, -0.07, 0.16, 0xdde7ee, [0.32, 2.1, 0.72], 1.28);
    const tip = makeTail(-0.48, -0.32, 0x2c3e4f, [0.7, 0.75, 1.3]);
    for (const s of [-1, 1] as const) addPart(tip, cone4, pool.mat(0xdde7ee, 0.56), [s * 0.18, 0, -0.08], [-0.25, s * 0.4, s * 1.57], [0.24, 1.25, 0.95]);
  }
}
export function poseMarineAnimalRig(rig: AnimalRig, state: AnimalActionState, phase: number, speedNorm: number, turnRate: number, options?: PoseRigOptions): { verticalOffset: number } | null {
  const id = rig.speciesId, w = options?.strideLocked ? phase : phase * 2.6, idle = options?.idlePhase ?? phase;
  const bank = options?.bankRad ?? THREE.MathUtils.clamp(-turnRate * 0.35, -0.35, 0.35);
  if (state === 'idle' && phase === 0 && idle === 0) return { verticalOffset: 0 };
  if (id === 'moon_jellyfish') {
    const p = Math.sin(w);
    if (rig.dorsalFin) rig.dorsalFin.scale.set(1 - p * 0.12, 1 - p * 0.12, 1 + p * 0.16);
    if (rig.tailPivot) rig.tailPivot.rotation.x = Math.sin(w - 0.9) * 0.24;
    if (rig.finL) rig.finL.rotation.z = 0.12 + Math.sin(w - 0.7) * 0.18; if (rig.finR) rig.finR.rotation.z = -0.12 - Math.sin(w - 0.7) * 0.18;
    rig.bodyPivot.rotation.z = bank * 0.5; return { verticalOffset: p * 0.06 };
  }
  if (id === 'manta_ray') {
    const f = Math.sin(w) * 0.42, o = Math.sin(w - 0.65) * 0.48;
    if (rig.finL) rig.finL.rotation.z = -f; if (rig.wingOuterL) rig.wingOuterL.rotation.z = -o;
    if (rig.finR) rig.finR.rotation.z = f; if (rig.wingOuterR) rig.wingOuterR.rotation.z = o;
    if (rig.tailPivot) rig.tailPivot.rotation.y = Math.sin(w - 0.8) * 0.16; rig.bodyPivot.rotation.z = bank;
    return { verticalOffset: Math.sin(idle * 1.1) * 0.05 };
  }
  if (id === 'humpback_whale') {
    rig.bodyPivot.rotation.x = Math.sin(w) * 0.09;
    if (rig.tailPivot) rig.tailPivot.rotation.x = Math.sin(w - 0.8) * 0.28; if (rig.tailTipPivot) rig.tailTipPivot.rotation.x = Math.sin(w - 1.4) * 0.36;
    if (rig.finL) rig.finL.rotation.z = Math.sin(w) * 0.18; if (rig.finR) rig.finR.rotation.z = -Math.sin(w) * 0.18;
    const sp = Math.max(0, Math.sin(idle * 0.55) - 0.72) * 3.5;
    if (rig.earL) { rig.earL.visible = sp > 0.02; rig.earL.scale.set(0.35 + sp * 0.35, 0.2 + sp * 1.1, 0.35 + sp * 0.35); }
    rig.bodyPivot.rotation.z = bank; return { verticalOffset: sp * 0.18 + Math.sin(idle * 0.8) * 0.04 };
  }
  if (id === 'common_octopus') {
    const jet = state === 'swim' || state === 'hunt' ? Math.sin(w) * 0.32 : Math.sin(idle * 1.6) * 0.14;
    if (rig.finL) rig.finL.rotation.y = 0.25 + jet; if (rig.finR) rig.finR.rotation.y = -0.25 - jet;
    if (rig.tailPivot) rig.tailPivot.rotation.x = Math.sin(w - 0.7) * 0.26; if (rig.tailTipPivot) rig.tailTipPivot.rotation.x = Math.sin(w - 1.3) * 0.3;
    rig.bodyPivot.rotation.z = bank * 0.6; return { verticalOffset: state === 'swim' ? Math.abs(Math.sin(w)) * 0.06 : 0 };
  }
  if (id === 'shore_crab') {
    const mv = state === 'idle' ? 0 : Math.min(1, speedNorm * 2.5), sc = Math.sin(w) * 0.38 * mv;
    rig.bodyPivot.rotation.y = mv > 0.1 ? 0.55 : 0;
    if (rig.legFL) rig.legFL.rotation.z = sc; if (rig.legBR) rig.legBR.rotation.z = -sc;
    if (rig.legFR) rig.legFR.rotation.z = sc; if (rig.legBL) rig.legBL.rotation.z = -sc;
    const claw = state === 'eat' || state === 'hunt' ? 0.45 + Math.sin(idle * 4) * 0.2 : Math.sin(idle * 1.5) * 0.08;
    if (rig.finL) rig.finL.rotation.x = -claw; if (rig.finR) rig.finR.rotation.x = -claw; return { verticalOffset: Math.abs(sc) * 0.04 };
  }
  if (id === 'sea_turtle') {
    if (state === 'swim' || state === 'hunt') {
      const sw = Math.sin(w) * 0.56, br = Math.max(0, Math.sin(idle * 0.45) - 0.8) * 0.7;
      if (rig.legFL) rig.legFL.rotation.z = -sw; if (rig.legFR) rig.legFR.rotation.z = sw;
      rig.bodyPivot.rotation.x = Math.cos(w) * 0.08; rig.bodyPivot.rotation.z = bank;
      rig.headPivot.rotation.x = rig.baseHeadRotX - br * 0.4; return { verticalOffset: br * 0.22 + Math.sin(idle * 1.2) * 0.03 };
    }
    const cr = state === 'idle' ? 0 : Math.sin(w) * 0.34;
    if (rig.legFL) rig.legFL.rotation.y = cr; if (rig.legFR) rig.legFR.rotation.y = -cr; return { verticalOffset: 0 };
  }
  if (id === 'sea_otter') {
    if (state === 'idle' || state === 'eat') {
      rig.bodyPivot.rotation.z = Math.PI * 0.96 + Math.sin(idle * 1.5) * 0.06;
      if (rig.legFL) rig.legFL.rotation.x = -0.6 + Math.sin(idle * 4.2) * 0.2; if (rig.legFR) rig.legFR.rotation.x = -0.6 - Math.sin(idle * 4.2) * 0.2;
      return { verticalOffset: 0.08 + Math.sin(idle * 1.6) * 0.03 };
    }
    rig.bodyPivot.rotation.x = Math.sin(w) * 0.18; if (rig.tailPivot) rig.tailPivot.rotation.x = Math.sin(w - 0.9) * 0.36;
    if (rig.legBL) rig.legBL.rotation.x = Math.sin(w) * 0.45; if (rig.legBR) rig.legBR.rotation.x = Math.sin(w + 0.4) * 0.45;
    rig.bodyPivot.rotation.z = bank; return { verticalOffset: 0 };
  }
  return null;
}
