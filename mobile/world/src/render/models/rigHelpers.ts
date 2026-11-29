import * as THREE from 'three';

import { addPart, markRestRot, type ModelResourcePool, type RigDraft } from './rigTypes';

export type FootStyle = 'paw' | 'hoof' | 'claw';

/**
 * Build a faceted low-poly lofted hull along `+Z` from elliptical `[z, rx, ry, yCenter]` stations.
 */
export function loftedGeo(
  pool: ModelResourcePool,
  key: string,
  rings: readonly [number, number, number, number?][],
  segs = 6,
  caps: [number, number] = [0.05, 0.05],
): THREE.BufferGeometry {
  return pool.geo(key, () => {
    const ringPts = rings.map(([z, rx, ry, yc = 0]) => {
      const pts: [number, number, number][] = [];
      for (let s = 0; s < segs; s += 1) {
        const th = (s / segs) * Math.PI * 2;
        pts.push([Math.sin(th) * rx, yc + Math.cos(th) * ry, z]);
      }
      return pts;
    });
    const verts: number[] = [];
    const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
      verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    };
    const r0 = rings[0]!;
    const rN = rings[rings.length - 1]!;
    const backApex: [number, number, number] = [0, r0[3] ?? 0, r0[0] - caps[0]];
    const frontApex: [number, number, number] = [0, rN[3] ?? 0, rN[0] + caps[1]];
    for (let s = 0; s < segs; s += 1) {
      const sn = (s + 1) % segs;
      pushTri(backApex, ringPts[0]![s]!, ringPts[0]![sn]!);
      pushTri(frontApex, ringPts[rings.length - 1]![sn]!, ringPts[rings.length - 1]![s]!);
    }
    for (let i = 0; i < rings.length - 1; i += 1) {
      for (let s = 0; s < segs; s += 1) {
        const sn = (s + 1) % segs;
        pushTri(ringPts[i]![s]!, ringPts[i + 1]![s]!, ringPts[i]![sn]!);
        pushTri(ringPts[i]![sn]!, ringPts[i + 1]![s]!, ringPts[i + 1]![sn]!);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    return geo;
  });
}

export function addPivot(
  parent: THREE.Object3D,
  name: string,
  pos: [number, number, number],
  rotX = 0,
): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(pos[0], pos[1], pos[2]);
  if (rotX !== 0) g.rotation.x = rotX;
  markRestRot(g);
  parent.add(g);
  return g;
}

export function attachSprawledLimbs(
  draft: RigDraft,
  frontX: number,
  backX: number,
  y: number,
  frontZ: number,
  backZ: number,
  buildOne: (isFront: boolean, sign: -1 | 1, leg: THREE.Group, shin: THREE.Group) => void,
): void {
  for (const [isFront, xAbs, zPos] of [[true, frontX, frontZ], [false, backX, backZ]] as const) {
    for (const s of [-1, 1] as const) {
      const leg = addPivot(draft.bodyPivot, isFront ? (s < 0 ? 'legFL' : 'legFR') : s < 0 ? 'legBL' : 'legBR', [s * xAbs, y, zPos]);
      const shin = addPivot(leg, 'shin', [0, 0, 0]);
      buildOne(isFront, s, leg, shin);
      if (isFront && s < 0) { draft.legFL = leg; draft.shinFL = shin; }
      else if (isFront) { draft.legFR = leg; draft.shinFR = shin; }
      else if (s < 0) { draft.legBL = leg; draft.shinBL = shin; }
      else { draft.legBR = leg; draft.shinBR = shin; }
    }
  }
}

export function addPair(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pos: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number],
): [THREE.Mesh, THREE.Mesh] {
  const l = addPart(parent, geo, mat, [-pos[0], pos[1], pos[2]], rot ? [rot[0], -rot[1], -rot[2]] : undefined, scale);
  const r = addPart(parent, geo, mat, [pos[0], pos[1], pos[2]], rot, scale);
  return [l, r];
}

export function addEars(
  draft: RigDraft,
  outerGeo: THREE.BufferGeometry,
  innerGeo: THREE.BufferGeometry,
  outerMat: THREE.Material,
  innerMat: THREE.Material,
  pos: [number, number, number],
  rot: [number, number, number],
  partOffsets: [[number, number, number], [number, number, number]],
): void {
  for (const s of [-1, 1] as const) {
    const ear = new THREE.Group();
    ear.name = s < 0 ? 'earL' : 'earR';
    ear.position.set(s * pos[0], pos[1], pos[2]);
    ear.rotation.set(rot[0], s * rot[1], -s * rot[2]);
    markRestRot(ear);
    addPart(ear, outerGeo, outerMat, partOffsets[0]);
    addPart(ear, innerGeo, innerMat, partOffsets[1]);
    draft.headPivot.add(ear);
    if (s < 0) draft.earL = ear;
    else draft.earR = ear;
  }
}

export function makeMammalLimb(
  pool: ModelResourcePool,
  upperHex: number,
  lowerHex: number,
  footHex: number,
  len: number,
  thick: number,
  style: FootStyle,
  name: string,
): { hip: THREE.Group; shin: THREE.Group } {
  const hip = new THREE.Group();
  hip.name = name;
  const uLen = len * 0.52;
  const lLen = len * 0.48;
  const uGeo = pool.geo(`mLegU:${thick.toFixed(3)}:${uLen.toFixed(3)}`, () =>
    new THREE.CylinderGeometry(thick * 0.72, thick * 1.08, uLen, 6).rotateX(Math.PI),
  );
  const jointGeo = pool.geo(`mJoint:${thick.toFixed(3)}`, () =>
    new THREE.DodecahedronGeometry(thick * 0.74, 0),
  );
  const lGeo = pool.geo(`mLegL:${thick.toFixed(3)}:${lLen.toFixed(3)}`, () =>
    new THREE.CylinderGeometry(thick * 0.5, thick * 0.72, lLen, 5).rotateX(Math.PI),
  );
  addPart(hip, uGeo, pool.mat(upperHex), [0, -uLen * 0.48, 0]);
  addPart(hip, jointGeo, pool.mat(upperHex), [0, -uLen, 0.01], undefined, [0.9, 0.85, 0.95]);

  const shin = new THREE.Group();
  shin.name = `${name}Shin`;
  shin.position.set(0, -uLen, 0);
  markRestRot(shin);
  hip.add(shin);
  addPart(shin, lGeo, pool.mat(lowerHex), [0, -lLen * 0.48, 0]);

  if (style === 'hoof') {
    const cloven = pool.geo(`hoof:${thick.toFixed(3)}`, () =>
      new THREE.CylinderGeometry(thick * 0.44, thick * 0.6, thick * 0.9, 4),
    );
    addPart(shin, cloven, pool.mat(footHex, 0.65), [-thick * 0.2, -lLen + thick * 0.22, thick * 0.16]);
    addPart(shin, cloven, pool.mat(footHex, 0.65), [thick * 0.2, -lLen + thick * 0.22, thick * 0.16]);
  } else {
    const padGeo = pool.geo(`pad:${style}:${thick.toFixed(3)}`, () =>
      new THREE.DodecahedronGeometry(thick * (style === 'claw' ? 0.88 : 0.72), 0),
    );
    addPart(shin, padGeo, pool.mat(footHex), [0, -lLen + thick * 0.28, thick * 0.3], undefined, style === 'claw' ? [1.05, 0.52, 1.42] : [0.88, 0.52, 1.3]);
    if (style === 'claw') {
      const clawGeo = pool.geo(`bClaw:${thick.toFixed(3)}`, () =>
        new THREE.ConeGeometry(thick * 0.18, thick * 0.55, 3).rotateX(Math.PI / 2),
      );
      for (const cx of [-0.36, 0, 0.36]) {
        addPart(shin, clawGeo, pool.mat(0x231a14, 0.5), [cx * thick, -lLen + thick * 0.16, thick * 1.1]);
      }
    }
  }
  markRestRot(hip);
  return { hip, shin };
}

export function attachQuadLimbs(
  draft: RigDraft,
  pool: ModelResourcePool,
  colors: [number, number, number],
  dims: [number, number, number, number],
  style: FootStyle,
  frontOff: [number, number, number],
  backOff: [number, number, number],
): void {
  const [uHex, lHex, fHex] = colors;
  const [fLen, bLen, fThick, bThick] = dims;
  const fl = makeMammalLimb(pool, uHex, lHex, fHex, fLen, fThick, style, 'legFL');
  const fr = makeMammalLimb(pool, uHex, lHex, fHex, fLen, fThick, style, 'legFR');
  const bl = makeMammalLimb(pool, uHex, lHex, fHex, bLen, bThick, style, 'legBL');
  const br = makeMammalLimb(pool, uHex, lHex, fHex, bLen, bThick, style, 'legBR');
  fl.hip.position.set(-frontOff[0], frontOff[1], frontOff[2]);
  fr.hip.position.set(frontOff[0], frontOff[1], frontOff[2]);
  bl.hip.position.set(-backOff[0], backOff[1], backOff[2]);
  br.hip.position.set(backOff[0], backOff[1], backOff[2]);
  draft.bodyPivot.add(fl.hip, fr.hip, bl.hip, br.hip);
  draft.legFL = fl.hip;
  draft.legFR = fr.hip;
  draft.legBL = bl.hip;
  draft.legBR = br.hip;
  draft.shinFL = fl.shin;
  draft.shinFR = fr.shin;
  draft.shinBL = bl.shin;
  draft.shinBR = br.shin;
}
