import * as THREE from 'three';

import { poseMarineAnimalRig } from '../marineModels';
import type { AnimalActionState, AnimalRig } from './rigTypes';

/**
 * What the animal is doing beyond its gait: creeping up on prey, leaping onto it, running
 * for its life, reaching up to browse, or pulling at a carcass.
 */
export type RigPosture = 'stalk' | 'pounce' | 'flee' | 'browse' | 'tear';

export type PoseRigOptions = {
  strideLocked?: boolean;
  idlePhase?: number;
  bankRad?: number;
  posture?: RigPosture;
  /** Progress of the leap, 0 at take-off to 1 at the catch. */
  pounceT?: number;
  /** True for the high arcing pounce of a fox. Other hunters lunge low. */
  highPounce?: boolean;
};

function restoreRot(obj: THREE.Object3D | undefined): void {
  if (!obj) return;
  const r = obj.userData.restRot as [number, number, number] | undefined;
  if (r) obj.rotation.set(r[0], r[1], r[2]);
  else obj.rotation.set(0, 0, 0);
}

const setX = (o: THREE.Object3D | undefined, v: number) => { if (o) o.rotation.x = v; };
const setY = (o: THREE.Object3D | undefined, v: number) => { if (o) o.rotation.y = v; };
const setZ = (o: THREE.Object3D | undefined, v: number) => { if (o) o.rotation.z = v; };
const addX = (o: THREE.Object3D | undefined, dv: number) => { if (o) o.rotation.x += dv; };

export function poseAnimalRig(
  rig: AnimalRig,
  state: AnimalActionState,
  phase: number,
  speedNorm: number,
  turnRate = 0,
  dyingProgress = 0,
  options?: PoseRigOptions,
): { verticalOffset: number } {
  rig.bodyPivot.position.set(0, rig.baseBodyY, 0);
  rig.bodyPivot.rotation.set(0, 0, 0);
  rig.headPivot.position.y = rig.baseHeadY;
  rig.headPivot.rotation.set(rig.baseHeadRotX, 0, 0);
  if (rig.neckPivot) rig.neckPivot.rotation.set(rig.baseNeckRotX, 0, 0);
  if (rig.jawPivot) {
    restoreRot(rig.jawPivot);
    rig.jawPivot.scale.setScalar(1);
  }
  restoreRot(rig.tailPivot); restoreRot(rig.tailTipPivot); restoreRot(rig.earL); restoreRot(rig.earR);
  restoreRot(rig.legFL); restoreRot(rig.legFR); restoreRot(rig.legBL); restoreRot(rig.legBR);
  restoreRot(rig.shinFL); restoreRot(rig.shinFR); restoreRot(rig.shinBL); restoreRot(rig.shinBR);
  restoreRot(rig.wingL); restoreRot(rig.wingOuterL); restoreRot(rig.wingR); restoreRot(rig.wingOuterR);
  restoreRot(rig.finL); restoreRot(rig.finR);

  if (state === 'dying') {
    const p = THREE.MathUtils.clamp(dyingProgress, 0.25, 1);
    rig.bodyPivot.rotation.z = Math.PI * 0.48 * p;
    rig.bodyPivot.position.y = rig.baseBodyY * (1 - p * 0.55);
    rig.headPivot.rotation.x = rig.baseHeadRotX + 0.35 * p;
    setZ(rig.wingL, 0.5 * p);
    setZ(rig.wingR, -0.5 * p);
    // Settles into the ground by a share of its own height, so a small animal lying where
    // it fell is still there to see.
    return { verticalOffset: -Math.min(0.18, rig.baseBodyY * 0.3) * p };
  }

  const id = rig.speciesId;
  const strideLocked = Boolean(options?.strideLocked);
  const idlePhase = options?.idlePhase ?? phase;

  const marinePose = poseMarineAnimalRig(rig, state, phase, speedNorm, turnRate, options);
  if (marinePose) return marinePose;

  if (rig.gait === 'slither') return poseSlither(rig, state, phase, speedNorm, idlePhase, strideLocked);

  if (rig.spec.habitat === 'aerial') {
    if (state === 'idle' || state === 'eat' || state === 'walk') {
      if (rig.wingL) rig.wingL.rotation.set(0.18, 0.35, 0.42);
      if (rig.wingOuterL) rig.wingOuterL.rotation.set(0, 0.25, 0.55);
      if (rig.wingR) rig.wingR.rotation.set(0.18, -0.35, -0.42);
      if (rig.wingOuterR) rig.wingOuterR.rotation.set(0, -0.25, -0.55);
      if (state === 'eat') {
        const peck = Math.max(0, Math.sin(idlePhase * 5.0));
        rig.bodyPivot.rotation.x = 0.28 + peck * 0.22;
        rig.headPivot.rotation.x = rig.baseHeadRotX + 0.38 + peck * 0.25;
        return { verticalOffset: 0 };
      }
      rig.headPivot.rotation.y = Math.sin(idlePhase * 1.4) * 0.3;
      const hopW = strideLocked ? phase : phase * 4.5;
      const moveAmp = strideLocked ? THREE.MathUtils.clamp(speedNorm * 4, 0, 1) : 1;
      return { verticalOffset: state === 'walk' ? Math.max(0, Math.sin(hopW)) * 0.12 * moveAmp : 0 };
    }
    const isGliding = (id === 'falcon' || id === 'seagull') && state === 'fly' && Math.sin(idlePhase * 0.55) > 0.22;
    const w = strideLocked ? phase : phase * (id === 'bird' ? 3.2 : id === 'seagull' ? 2.1 : 2.5);
    const flapAmp = state === 'hunt' ? 0.38 : isGliding ? 0.08 : 0.68;
    const [inF, outF] = [Math.sin(w) * flapAmp, Math.sin(w - 0.55) * flapAmp * 0.85];
    setZ(rig.wingL, -inF);
    setZ(rig.wingOuterL, -outF);
    setZ(rig.wingR, inF);
    setZ(rig.wingOuterR, outF);
    const bankRoll = typeof options?.bankRad === 'number' ? options.bankRad : THREE.MathUtils.clamp(-turnRate * 0.55, -0.58, 0.58);
    rig.bodyPivot.rotation.z = bankRoll;
    setX(rig.tailPivot, Math.sin(w - 0.8) * 0.08);
    setZ(rig.tailPivot, -bankRoll * 0.35);
    if (state === 'hunt') {
      rig.bodyPivot.rotation.x = 0.42 + Math.sin(w) * 0.1;
      rig.headPivot.rotation.x = rig.baseHeadRotX + 0.25;
      return { verticalOffset: -1.2 };
    }
    return { verticalOffset: Math.sin(w) * -0.08 + Math.sin(idlePhase * 0.9) * 0.16 };
  }

  if (rig.spec.habitat === 'aquatic') {
    const w = strideLocked ? phase : phase * (2.4 + Math.max(0.45, speedNorm) * 1.4);
    let verticalOffset = 0;
    if (id === 'dolphin') {
      rig.bodyPivot.rotation.x = Math.sin(w) * 0.14;
      setX(rig.tailPivot, Math.sin(w - 0.8) * 0.34);
      setX(rig.tailTipPivot, Math.sin(w - 1.4) * 0.42);
      setZ(rig.finL, Math.sin(w) * 0.16);
      setZ(rig.finR, -Math.sin(w) * 0.16);
      const bw = Math.sin(idlePhase * 0.65);
      if (bw > 0.68 && state !== 'idle' && speedNorm > 0.4) {
        const b = (bw - 0.68) / 0.32;
        verticalOffset = Math.sin(b * Math.PI) * 0.92;
        rig.bodyPivot.rotation.x = -Math.cos(b * Math.PI) * 0.5;
      } else verticalOffset = Math.sin(idlePhase * 1.4) * 0.05;
    } else {
      const amp = id === 'shark' ? 0.18 : 0.24;
      rig.bodyPivot.rotation.y = Math.sin(w) * amp * 0.55;
      rig.headPivot.rotation.y = -Math.sin(w) * amp * 0.35;
      setY(rig.tailPivot, Math.sin(w - 0.95) * amp * 1.65);
      setY(rig.tailTipPivot, Math.sin(w - 1.75) * amp * 2.1);
      setX(rig.finL, Math.sin(w) * 0.18);
      setX(rig.finR, -Math.sin(w) * 0.18);
      if (state === 'hunt' || state === 'eat') setX(rig.jawPivot, Math.max(0, Math.sin(idlePhase * 5.0)) * 0.48);
      verticalOffset = Math.sin(idlePhase * 1.5) * 0.04;
    }
    rig.bodyPivot.rotation.z = typeof options?.bankRad === 'number' ? options.bankRad : THREE.MathUtils.clamp(-turnRate * 0.35, -0.35, 0.35);
    return { verticalOffset };
  }

  if (rig.spec.habitat === 'amphibious' && state === 'swim') {
    const w = strideLocked ? phase : phase * 2.8;
    if (id === 'crocodile') {
      rig.bodyPivot.rotation.y = Math.sin(w) * 0.14;
      setY(rig.tailPivot, Math.sin(w - 0.9) * 0.38);
      setY(rig.tailTipPivot, Math.sin(w - 1.7) * 0.48);
      setY(rig.legFL, 0.45); setY(rig.legFR, -0.45); setY(rig.legBL, 0.5); setY(rig.legBR, -0.5);
    } else if (id === 'turtle') {
      const sw = Math.sin(w) * 0.45;
      setZ(rig.legFL, sw); setZ(rig.legFR, -sw); setX(rig.legBL, -sw * 0.6); setX(rig.legBR, sw * 0.6);
    } else {
      const kick = Math.max(0, Math.sin(w));
      setX(rig.legBL, kick * 0.95); setX(rig.legBR, kick * 0.95);
      addX(rig.shinBL, -kick * 0.65); addX(rig.shinBR, -kick * 0.65);
      setX(rig.legFL, -kick * 0.55); setX(rig.legFR, -kick * 0.55);
    }
    return { verticalOffset: Math.sin(idlePhase * 1.8) * 0.025 };
  }

  if (state === 'idle') {
    rig.headPivot.rotation.y = Math.sin(idlePhase * 0.9) * 0.22;
    rig.headPivot.rotation.x = rig.baseHeadRotX + Math.sin(idlePhase * 1.4) * 0.06;
    setY(rig.tailPivot, Math.sin(idlePhase * 1.6) * 0.16);
    if (id === 'rabbit') {
      setX(rig.earL, -0.18 + Math.sin(idlePhase * 2.5) * 0.1);
      setX(rig.earR, -0.18 + Math.sin(idlePhase * 2.1) * 0.1);
    } else if (id === 'frog' && rig.jawPivot) {
      rig.jawPivot.scale.setScalar(1 + Math.max(0, Math.sin(idlePhase * 2.8)) * 0.35);
    }
    return { verticalOffset: 0 };
  }

  const posture = options?.posture;

  if (posture === 'pounce' && (state === 'hunt' || state === 'run')) {
    // The strike: off the hind legs, forelegs reaching, jaws open, nose coming down onto the prey.
    const t = THREE.MathUtils.clamp(options?.pounceT ?? 0.5, 0, 1);
    const arc = Math.sin(t * Math.PI);
    const lift = options?.highPounce ? 1 : 0.4;
    rig.bodyPivot.rotation.x = (-0.38 + 0.8 * t) * (0.5 + 0.5 * lift);
    const reach = -0.95 + 0.5 * t;
    const push = 0.85 * (1 - 0.6 * t);
    setX(rig.legFL, reach); setX(rig.legFR, reach);
    setX(rig.legBL, push); setX(rig.legBR, push);
    setX(rig.neckPivot, rig.baseNeckRotX + 0.25 + 0.3 * t);
    rig.headPivot.rotation.x = rig.baseHeadRotX + 0.1 + 0.25 * t;
    setX(rig.jawPivot, 0.2 + 0.4 * arc);
    setX(rig.tailPivot, -0.4);
    addX(rig.earL, -0.3); addX(rig.earR, -0.3);
    return { verticalOffset: arc * 0.42 * lift + 0.03 };
  }

  if (state === 'eat' && posture === 'browse') {
    // Reaching into a bush or low branch: head level or raised, plucking.
    const pluck = Math.sin(idlePhase * 3.6);
    if (rig.neckPivot) {
      rig.neckPivot.rotation.x = rig.baseNeckRotX - 0.22 + pluck * 0.07;
      rig.headPivot.rotation.x = rig.baseHeadRotX + 0.12 + pluck * 0.1;
    } else {
      rig.bodyPivot.rotation.x = -0.16;
      rig.headPivot.rotation.x = rig.baseHeadRotX - 0.12 + pluck * 0.1;
    }
    setX(rig.jawPivot, Math.max(0, pluck) * 0.3);
    setY(rig.tailPivot, Math.sin(idlePhase * 1.8) * 0.18);
    return { verticalOffset: 0 };
  }

  if (state === 'eat' && posture === 'tear') {
    // At a carcass: head down, braced, pulling back and shaking.
    const tug = Math.max(0, Math.sin(idlePhase * 3.2));
    if (rig.neckPivot) {
      rig.neckPivot.rotation.x = rig.baseNeckRotX + 0.78 - tug * 0.16;
      rig.headPivot.rotation.x = rig.baseHeadRotX + 0.3;
    } else {
      rig.headPivot.rotation.x = rig.baseHeadRotX + 0.56 - tug * 0.14;
      rig.bodyPivot.rotation.x = 0.16;
    }
    rig.headPivot.rotation.y = Math.sin(idlePhase * 6.4) * 0.2 * tug;
    rig.bodyPivot.position.z = -tug * 0.04;
    setX(rig.jawPivot, 0.12 + tug * 0.4);
    setX(rig.legFL, -0.12); setX(rig.legFR, -0.12);
    setY(rig.tailPivot, Math.sin(idlePhase * 2.2) * 0.3);
    return { verticalOffset: 0 };
  }

  if (state === 'eat' || (state === 'hunt' && speedNorm < 0.12)) {
    const nibble = Math.sin(idlePhase * 4.8);
    if (rig.neckPivot) {
      rig.neckPivot.rotation.x = rig.baseNeckRotX + 0.72 + nibble * 0.08;
      rig.headPivot.rotation.x = rig.baseHeadRotX + 0.28 + nibble * 0.12;
    } else {
      rig.headPivot.rotation.x = rig.baseHeadRotX + 0.52 + nibble * 0.14;
      rig.bodyPivot.rotation.x = 0.14;
    }
    setX(rig.jawPivot, Math.max(0, nibble) * (id === 'crocodile' ? 0.58 : 0.38));
    setY(rig.tailPivot, Math.sin(idlePhase * 3.0) * 0.22);
    return { verticalOffset: 0 };
  }

  const isRun = state === 'run' || state === 'hunt';
  const w = strideLocked ? phase : phase * (isRun ? 4.2 : 2.6);
  const moveAmp = strideLocked ? THREE.MathUtils.clamp(speedNorm * 5.0, 0, 1) : 1;

  if (rig.gait === 'bound') {
    // Back arched, hind feet landing where the fore feet left: the gallop of a small, long body.
    const leap = Math.max(0, Math.sin(w)) * moveAmp;
    const reach = (isRun ? 0.9 : 0.6) * moveAmp;
    rig.bodyPivot.rotation.x = -Math.cos(w) * 0.16 * moveAmp;
    setX(rig.legFL, -Math.sin(w + 0.5) * reach); setX(rig.legFR, -Math.sin(w + 0.75) * reach);
    setX(rig.legBL, Math.sin(w) * reach); setX(rig.legBR, Math.sin(w + 0.2) * reach);
    addX(rig.shinBL, -leap * 0.5); addX(rig.shinBR, -leap * 0.5);
    addX(rig.shinFL, leap * 0.35); addX(rig.shinFR, leap * 0.35);
    addX(rig.neckPivot, Math.cos(w) * 0.12 * moveAmp);
    addX(rig.tailPivot, -(isRun ? 0.55 : 0.12) * moveAmp + Math.sin(w - 0.6) * 0.14 * moveAmp);
    addX(rig.tailTipPivot, -(isRun ? 0.45 : 0.1) * moveAmp + Math.sin(w - 1.2) * 0.16 * moveAmp);
    return { verticalOffset: leap * (isRun ? 0.16 : 0.09) };
  }

  if (id === 'rabbit' || id === 'frog') {
    const hop = Math.max(0, Math.sin(w)) * moveAmp;
    rig.bodyPivot.rotation.x = -Math.cos(w) * 0.22 * moveAmp;
    setX(rig.legFL, -Math.sin(w + 0.4) * 0.65 * moveAmp);
    setX(rig.legFR, -Math.sin(w + 0.4) * 0.65 * moveAmp);
    setX(rig.legBL, Math.sin(w) * 0.85 * moveAmp);
    setX(rig.legBR, Math.sin(w) * 0.85 * moveAmp);
    addX(rig.shinBL, -hop * 0.5); addX(rig.shinBR, -hop * 0.5);
    if (id === 'rabbit') {
      // Running for its life it lays its ears flat along its back.
      const earBack = -0.22 - (posture === 'flee' ? 0.55 : isRun ? 0.25 : 0.08) * moveAmp - hop * 0.15;
      setX(rig.earL, earBack); setX(rig.earR, earBack);
    }
    return { verticalOffset: hop * (id === 'frog' ? 0.26 : 0.2) * (isRun ? 1.35 : 1) };
  }

  if (isRun) {
    const stride = 0.68 * moveAmp;
    const [fl, fr, bl, br] = [Math.sin(w), Math.sin(w + 0.35), Math.sin(w + Math.PI), Math.sin(w + Math.PI + 0.35)];
    setX(rig.legFL, fl * stride); setX(rig.legFR, fr * stride);
    setX(rig.legBL, bl * stride); setX(rig.legBR, br * stride);
    addX(rig.shinFL, Math.max(0, -fl) * 0.45 * moveAmp); addX(rig.shinFR, Math.max(0, -fr) * 0.45 * moveAmp);
    addX(rig.shinBL, -Math.max(0, bl) * 0.42 * moveAmp); addX(rig.shinBR, -Math.max(0, br) * 0.42 * moveAmp);
    rig.bodyPivot.rotation.x = Math.cos(w) * 0.12 * moveAmp;
    rig.bodyPivot.position.y = rig.baseBodyY + Math.abs(Math.sin(w)) * 0.07 * moveAmp;
    setX(rig.neckPivot, rig.baseNeckRotX + (0.18 + Math.sin(w) * 0.08) * moveAmp);
    setX(rig.tailPivot, (-0.35 + Math.sin(w) * 0.18) * moveAmp);
    if (posture === 'flee') {
      // Flat out: neck stretched, ears pinned, and a deer's tail flagged upright.
      setX(rig.neckPivot, rig.baseNeckRotX + (0.36 + Math.sin(w) * 0.06) * moveAmp);
      rig.headPivot.rotation.x = rig.baseHeadRotX - 0.14 * moveAmp;
      addX(rig.earL, -0.5 * moveAmp); addX(rig.earR, -0.5 * moveAmp);
      setX(rig.tailPivot, (id === 'deer' ? -1.15 : 0.3) * moveAmp);
      rig.bodyPivot.position.y += 0.02 * moveAmp;
    }
  } else {
    const plods = id === 'turtle' || rig.gait === 'plod';
    const heavy = id === 'bear' || rig.gait === 'heavy';
    const stride = (plods ? 0.34 : heavy ? 0.44 : 0.52) * moveAmp;
    const [sA, sB] = [Math.sin(w), Math.sin(w + Math.PI)];
    setX(rig.legFL, sA * stride); setX(rig.legBR, sA * stride);
    setX(rig.legFR, sB * stride); setX(rig.legBL, sB * stride);
    addX(rig.shinFL, Math.max(0, -sA) * 0.32 * moveAmp); addX(rig.shinFR, Math.max(0, -sB) * 0.32 * moveAmp);
    addX(rig.shinBL, -Math.max(0, sB) * 0.3 * moveAmp); addX(rig.shinBR, -Math.max(0, sA) * 0.3 * moveAmp);
    rig.bodyPivot.position.y = rig.baseBodyY + Math.abs(Math.cos(w)) * 0.035 * moveAmp;
    rig.bodyPivot.rotation.z = Math.sin(w) * (heavy ? 0.07 : 0.035) * moveAmp + (options?.bankRad ?? 0) * 0.5;
    rig.headPivot.rotation.x = rig.baseHeadRotX + Math.sin(w * 2) * 0.05 * moveAmp;
    setY(rig.tailPivot, Math.sin(w) * 0.24 * moveAmp);
    setY(rig.tailTipPivot, Math.sin(w - 0.6) * 0.28 * moveAmp);
    if (posture === 'stalk') {
      // Creeping in: body low on bent legs, head held low and still, tail down.
      rig.bodyPivot.position.y = rig.baseBodyY * 0.9;
      rig.bodyPivot.rotation.z *= 0.4;
      addX(rig.legFL, 0.34); addX(rig.legFR, 0.34); addX(rig.legBL, 0.34); addX(rig.legBR, 0.34);
      addX(rig.shinFL, -0.68); addX(rig.shinFR, -0.68); addX(rig.shinBL, -0.68); addX(rig.shinBR, -0.68);
      setX(rig.neckPivot, rig.baseNeckRotX + 0.5);
      rig.headPivot.rotation.x = rig.baseHeadRotX - 0.28;
      setX(rig.tailPivot, 0.22);
      setY(rig.tailPivot, Math.sin(w) * 0.06 * moveAmp);
    }
  }
  return { verticalOffset: 0 };
}

/**
 * A legless body moves by passing a sideways wave from head to tail. Each joint yaws a
 * little later than the one ahead of it, and the head counter-turns so it keeps facing
 * the way the animal is going. At rest the snake lies in the S it was built in.
 */
function poseSlither(
  rig: AnimalRig,
  state: AnimalActionState,
  phase: number,
  speedNorm: number,
  idlePhase: number,
  strideLocked: boolean,
): { verticalOffset: number } {
  const flick = Math.max(0, Math.sin(idlePhase * 3.1) - 0.55) / 0.45;
  if (rig.jawPivot) rig.jawPivot.scale.set(1, 1, 0.25 + flick * 0.9);
  const restNeck = (rig.neckPivot?.userData.restRot as [number, number, number] | undefined)?.[1] ?? 0;

  if (state === 'idle' || state === 'eat' || (state === 'hunt' && speedNorm < 0.12)) {
    // Basking, or drawn back before a strike: the fore body lifts and the head scans.
    const rise = state === 'idle' ? 0.12 : 0.34;
    if (rig.neckPivot) rig.neckPivot.rotation.set(-rise, restNeck, 0);
    rig.headPivot.rotation.set(rise * 0.8, -restNeck * 0.72 + Math.sin(idlePhase * 0.8) * 0.2, 0);
    if (state !== 'idle') rig.headPivot.rotation.x += Math.max(0, Math.sin(idlePhase * 4.8)) * 0.3;
    return { verticalOffset: 0 };
  }

  const w = strideLocked ? phase : phase * 2.6;
  const amp = (state === 'run' || state === 'hunt' ? 0.5 : 0.4) * (strideLocked ? THREE.MathUtils.clamp(speedNorm * 5, 0.25, 1) : 1);
  rig.bodyPivot.rotation.y = Math.sin(w) * amp * 0.5;
  if (rig.neckPivot) rig.neckPivot.rotation.set(0, Math.sin(w + 1.3) * amp * 1.25, 0);
  rig.headPivot.rotation.set(0, -Math.sin(w + 1.3) * amp * 0.85 - Math.sin(w) * amp * 0.5, 0);
  if (rig.tailPivot) rig.tailPivot.rotation.set(0, Math.sin(w - 1.3) * amp * 1.35, 0);
  if (rig.tailTipPivot) rig.tailTipPivot.rotation.set(0, Math.sin(w - 2.6) * amp * 1.5, 0);
  return { verticalOffset: 0 };
}
