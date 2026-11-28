import * as THREE from 'three';

const geometryCache = new Map<string, THREE.BufferGeometry>();

function indexGeometryVertices(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  if (!pos) return geo;
  const srcIndex = geo.getIndex();
  const vertLoopCount = srcIndex ? srcIndex.count : pos.count;
  const unique: number[] = [];
  const indices: number[] = [];
  const map = new Map<string, number>();
  for (let k = 0; k < vertLoopCount; k += 1) {
    const i = srcIndex ? srcIndex.getX(k) : k;
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;
    let idx = map.get(key);
    if (idx === undefined) {
      idx = unique.length / 3;
      unique.push(x, y, z);
      map.set(key, idx);
    }
    indices.push(idx);
  }
  geo.dispose();
  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.BufferAttribute(new Float32Array(unique), 3));
  indexed.setIndex(indices);
  return indexed;
}

export function cachedFloraGeometry(
  key: string,
  factory: () => THREE.BufferGeometry,
): THREE.BufferGeometry {
  const existing = geometryCache.get(key);
  if (existing) return existing;
  const created = indexGeometryVertices(factory());
  created.computeVertexNormals();
  created.userData.sharedFloraGeometry = true;
  created.userData.cacheKey = key;
  geometryCache.set(key, created);
  return created;
}

export function getFloraGeometryCacheSize(): number {
  return geometryCache.size;
}

export function clearFloraGeometryCache(): void {
  for (const geo of geometryCache.values()) {
    geo.dispose();
  }
  geometryCache.clear();
}

/** Tapered faceted cylinder with base anchored at y = 0 and top at y = height. */
export function stemCylinderGeo(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  radialSegments = 5,
): THREE.BufferGeometry {
  const key = `cyl:${radiusTop.toFixed(3)}:${radiusBottom.toFixed(3)}:${height.toFixed(3)}:${radialSegments}`;
  return cachedFloraGeometry(key, () => {
    const geo = new THREE.CylinderGeometry(
      radiusTop,
      radiusBottom,
      height,
      radialSegments,
      1,
    );
    geo.translate(0, height * 0.5, 0);
    return geo;
  });
}

/** Faceted cone with base anchored at y = 0 and apex at y = height. */
export function baseConeGeo(
  radius: number,
  height: number,
  radialSegments = 6,
): THREE.BufferGeometry {
  const key = `cone:${radius.toFixed(3)}:${height.toFixed(3)}:${radialSegments}`;
  return cachedFloraGeometry(key, () => {
    const geo = new THREE.ConeGeometry(radius, height, radialSegments, 1);
    geo.translate(0, height * 0.5, 0);
    return geo;
  });
}

/** Faceted organic polyhedron puff for canopy lobes and cushion mounds. */
export function lobePuffGeo(
  radius: number,
  variant: 'ico' | 'dodec' | 'octa' = 'dodec',
): THREE.BufferGeometry {
  const key = `puff:${variant}:${radius.toFixed(3)}`;
  return cachedFloraGeometry(key, () => {
    if (variant === 'ico') return new THREE.IcosahedronGeometry(radius, 0);
    if (variant === 'octa') return new THREE.OctahedronGeometry(radius, 0);
    return new THREE.DodecahedronGeometry(radius, 0);
  });
}

/** Raised hexagonal collar ring for bamboo and reed culm nodes. */
export function culmNodeRingGeo(radius: number, thickness: number): THREE.BufferGeometry {
  const key = `node:${radius.toFixed(3)}:${thickness.toFixed(3)}`;
  return cachedFloraGeometry(key, () => {
    const geo = new THREE.CylinderGeometry(
      radius * 1.16,
      radius * 1.12,
      thickness,
      6,
      1,
    );
    return geo;
  });
}

/** Triangular plank buttress root fin extending along +X from trunk base (y = 0..height). */
export function buttressFinGeo(
  reach: number,
  height: number,
  thickness: number,
): THREE.BufferGeometry {
  const key = `buttress:${reach.toFixed(3)}:${height.toFixed(3)}:${thickness.toFixed(3)}`;
  return cachedFloraGeometry(key, () => {
    const hw = thickness * 0.5;
    const positions = new Float32Array([
      0, 0, -hw,
      reach, 0, 0,
      0, height, -hw * 0.35,

      0, 0, hw,
      0, height, hw * 0.35,
      reach, 0, 0,

      0, 0, -hw,
      0, 0, hw,
      reach, 0, 0,

      0, height, -hw * 0.35,
      reach, 0, 0,
      0, height, hw * 0.35,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  });
}

/**
 * Arched V-creased botanical blade/frond/strap leaf extending outward along +Z
 * from base (0, 0, 0) — 9 vertices, 8 triangles, sharp central midrib for flatShading.
 */
export function archedBladeGeo(
  length: number,
  width: number,
  rise: number,
  droop: number,
): THREE.BufferGeometry {
  const key = `blade:${length.toFixed(3)}:${width.toFixed(3)}:${rise.toFixed(3)}:${droop.toFixed(3)}`;
  return cachedFloraGeometry(key, () => {
    const hw0 = width * 0.32;
    const hw1 = width * 0.5;
    const hw2 = width * 0.28;
    const crease = width * 0.12;

    const z1 = length * 0.42;
    const y1 = rise * 0.78;
    const z2 = length * 0.76;
    const y2 = rise - droop * 0.38;
    const z3 = length;
    const y3 = rise - droop;

    const v = [
      [-hw0, 0.01, 0], // 0 base L
      [0, 0, 0], // 1 base mid
      [hw0, 0.01, 0], // 2 base R
      [-hw1, y1 + crease, z1], // 3 mid1 L
      [0, y1, z1], // 4 mid1 center
      [hw1, y1 + crease, z1], // 5 mid1 R
      [-hw2, y2 + crease * 0.6, z2], // 6 mid2 L
      [0, y2, z2], // 7 mid2 center
      [hw2, y2 + crease * 0.6, z2], // 8 mid2 R
      [0, y3, z3], // 9 tip
    ] as const;

    const tris = [
      [0, 1, 4],
      [0, 4, 3],
      [1, 2, 5],
      [1, 5, 4],
      [3, 4, 7],
      [3, 7, 6],
      [4, 5, 8],
      [4, 8, 7],
      [6, 7, 9],
      [7, 8, 9],
    ] as const;

    const positions = new Float32Array(v.length * 6);
    for (let i = 0; i < v.length; i += 1) {
      positions[i * 3] = v[i]![0];
      positions[i * 3 + 1] = v[i]![1];
      positions[i * 3 + 2] = v[i]![2];
      const backIdx = (v.length + i) * 3;
      positions[backIdx] = v[i]![0];
      positions[backIdx + 1] = v[i]![1] - 0.003;
      positions[backIdx + 2] = v[i]![2];
    }

    const indices: number[] = [];
    for (const [a, b, c] of tris) {
      indices.push(a, b, c);
      indices.push(v.length + a, v.length + c, v.length + b);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    return geo;
  });
}

/** Saw-toothed serrated sclerophyll Banksia leaf extending along +Z. */
export function serratedBanksiaLeafGeo(
  length: number,
  width: number,
): THREE.BufferGeometry {
  const key = `banksiaLeaf:${length.toFixed(3)}:${width.toFixed(3)}`;
  return cachedFloraGeometry(key, () => {
    const teeth = 3;
    const tris: number[] = [];
    const pushDoubleTri = (
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
      cx: number,
      cy: number,
      cz: number,
    ) => {
      tris.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      tris.push(ax, ay - 0.002, az, cx, cy - 0.002, cz, bx, by - 0.002, bz);
    };

    for (let i = 0; i < teeth; i += 1) {
      const z0 = (i / teeth) * length;
      const zMid = ((i + 0.55) / teeth) * length;
      const z1 = ((i + 1) / teeth) * length;
      const taper = i === teeth - 1 ? 0.35 : 1;
      const wOuter = width * 0.55 * taper;
      const wNotch = width * 0.24 * taper;
      const arch0 = Math.sin((i / teeth) * Math.PI) * length * 0.08;
      const archM = Math.sin(((i + 0.55) / teeth) * Math.PI) * length * 0.08;
      const arch1 = Math.sin(((i + 1) / teeth) * Math.PI) * length * 0.08;

      pushDoubleTri(0, arch0, z0, -wOuter, archM + 0.012, zMid, 0, arch1, z1);
      pushDoubleTri(-wOuter, archM + 0.012, zMid, -wNotch, arch1 + 0.006, z1, 0, arch1, z1);
      pushDoubleTri(0, arch0, z0, 0, arch1, z1, wOuter, archM + 0.012, zMid);
      pushDoubleTri(wOuter, archM + 0.012, zMid, 0, arch1, z1, wNotch, arch1 + 0.006, z1);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
    return geo;
  });
}

/** Bilobed fan-shaped Ginkgo leaf cluster pad with signature central cleft. */
export function ginkgoFanPadGeo(radius: number, thickness: number): THREE.BufferGeometry {
  const key = `ginkgoFan:${radius.toFixed(3)}:${thickness.toFixed(3)}`;
  return cachedFloraGeometry(key, () => {
    const angles = [-1.05, -0.68, -0.32, 0.0, 0.32, 0.68, 1.05];
    const radii = [0.85, 1.0, 0.96, 0.64, 0.96, 1.0, 0.85].map((m) => m * radius);
    const tris: number[] = [];
    const ht = thickness * 0.5;

    for (let i = 0; i < angles.length - 1; i += 1) {
      const a0 = angles[i]!;
      const a1 = angles[i + 1]!;
      const r0 = radii[i]!;
      const r1 = radii[i + 1]!;
      const x0 = Math.sin(a0) * r0;
      const z0 = Math.cos(a0) * r0;
      const x1 = Math.sin(a1) * r1;
      const z1 = Math.cos(a1) * r1;

      tris.push(0, ht, 0, x0, ht * 0.3, z0, x1, ht * 0.3, z1);
      tris.push(0, -ht, 0, x1, -ht * 0.3, z1, x0, -ht * 0.3, z0);
      tris.push(x0, ht * 0.3, z0, x0, -ht * 0.3, z0, x1, ht * 0.3, z1);
      tris.push(x1, ht * 0.3, z1, x0, -ht * 0.3, z0, x1, -ht * 0.3, z1);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
    return geo;
  });
}

/** 5-lobed palmate star foliage pad for Japanese maple, ivy, and kapok tiers. */
export function palmatePadGeo(radius: number, thickness: number): THREE.BufferGeometry {
  const key = `palmate:${radius.toFixed(3)}:${thickness.toFixed(3)}`;
  return cachedFloraGeometry(key, () => {
    const pts: [number, number][] = [];
    const lobes = 5;
    for (let i = 0; i < lobes * 2; i += 1) {
      const a = -Math.PI * 0.72 + (i / (lobes * 2 - 1)) * Math.PI * 1.44;
      const r = i % 2 === 0 ? radius : radius * 0.46;
      pts.push([Math.sin(a) * r, Math.cos(a) * r * 0.85 + radius * 0.25]);
    }
    const tris: number[] = [];
    const ht = thickness * 0.5;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, z0] = pts[i]!;
      const [x1, z1] = pts[i + 1]!;
      tris.push(0, ht, 0, x0, 0, z0, x1, 0, z1);
      tris.push(0, -ht, 0, x1, 0, z1, x0, 0, z0);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
    return geo;
  });
}

/** Floating circular water-lily pad with authentic radial V-notch cleft. */
export function notchedLilyPadGeo(radius: number, thickness = 0.018): THREE.BufferGeometry {
  const key = `lilyPad:${radius.toFixed(3)}:${thickness.toFixed(3)}`;
  return cachedFloraGeometry(key, () => {
    const sectors = 11;
    const activeSectors = 10; // leaves 1 wedge open as radial V-notch
    const startAngle = (Math.PI * 2 * 0.5) / sectors;
    const tris: number[] = [];
    const ht = thickness * 0.5;

    for (let i = 0; i < activeSectors; i += 1) {
      const a0 = startAngle + (i / sectors) * Math.PI * 2;
      const a1 = startAngle + ((i + 1) / sectors) * Math.PI * 2;
      const x0 = Math.cos(a0) * radius;
      const z0 = Math.sin(a0) * radius;
      const x1 = Math.cos(a1) * radius;
      const z1 = Math.sin(a1) * radius;

      tris.push(0, ht, 0, x1, ht, z1, x0, ht, z0);
      tris.push(0, -ht, 0, x0, -ht, z0, x1, -ht, z1);
      tris.push(x0, ht, z0, x1, ht, z1, x0, -ht, z0);
      tris.push(x1, ht, z1, x1, -ht, z1, x0, -ht, z0);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
    return geo;
  });
}

/** Un-notched shallowly cupped peltate Sacred Lotus aerial pad. */
export function cuppedLotusPadGeo(radius: number, cupDepth: number): THREE.BufferGeometry {
  const key = `lotusPad:${radius.toFixed(3)}:${cupDepth.toFixed(3)}`;
  return cachedFloraGeometry(key, () => {
    const sectors = 10;
    const tris: number[] = [];
    for (let i = 0; i < sectors; i += 1) {
      const a0 = (i / sectors) * Math.PI * 2;
      const a1 = ((i + 1) / sectors) * Math.PI * 2;
      const wave0 = cupDepth * (0.85 + 0.25 * Math.sin(i * 2.1));
      const wave1 = cupDepth * (0.85 + 0.25 * Math.sin((i + 1) * 2.1));
      const x0 = Math.cos(a0) * radius;
      const z0 = Math.sin(a0) * radius;
      const x1 = Math.cos(a1) * radius;
      const z1 = Math.sin(a1) * radius;

      tris.push(0, 0.008, 0, x1, wave1, z1, x0, wave0, z0);
      tris.push(0, -0.008, 0, x0, wave0 - 0.012, z0, x1, wave1 - 0.012, z1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
    return geo;
  });
}

/** Pleated/fluted star-cross-section columnar cactus segment (y = 0..height). */
export function flutedCactusColumnGeo(
  radius: number,
  height: number,
  ribs = 8,
): THREE.BufferGeometry {
  const key = `saguaroCol:${radius.toFixed(3)}:${height.toFixed(3)}:${ribs}`;
  return cachedFloraGeometry(key, () => {
    const ringCount = ribs * 2;
    const positions: number[] = [];
    // Base ring: 0 .. ringCount-1, Upper ring: ringCount .. 2*ringCount-1
    for (const [y, scaleR] of [
      [0, 0.92],
      [height * 0.88, 1.0],
    ] as const) {
      for (let i = 0; i < ringCount; i += 1) {
        const a = (i / ringCount) * Math.PI * 2;
        const r = (i % 2 === 0 ? radius : radius * 0.76) * scaleR;
        positions.push(Math.cos(a) * r, y, Math.sin(a) * r);
      }
    }
    const baseCenterIdx = ringCount * 2;
    const apexIdx = ringCount * 2 + 1;
    positions.push(0, 0, 0, 0, height, 0);

    const indices: number[] = [];
    for (let i = 0; i < ringCount; i += 1) {
      const next = (i + 1) % ringCount;
      const b0 = i;
      const b1 = next;
      const m0 = ringCount + i;
      const m1 = ringCount + next;
      indices.push(b0, m0, b1);
      indices.push(b1, m0, m1);
      indices.push(m0, apexIdx, m1);
      indices.push(baseCenterIdx, b0, b1);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setIndex(indices);
    return geo;
  });
}

/** Hanging flared tubular bell corolla (apex at y = 0, open bell mouth at y = -length). */
export function bellCorollaGeo(radius: number, length: number): THREE.BufferGeometry {
  const key = `bell:${radius.toFixed(3)}:${length.toFixed(3)}`;
  return cachedFloraGeometry(key, () => {
    const geo = new THREE.CylinderGeometry(radius * 0.28, radius, length, 6, 1, false);
    geo.translate(0, -length * 0.5, 0);
    return geo;
  });
}

/** Boat-shaped keeled Lobster-Claw bract extending along +X. */
export function lobsterClawBractGeo(length: number, height: number): THREE.BufferGeometry {
  const key = `claw:${length.toFixed(3)}:${height.toFixed(3)}`;
  return cachedFloraGeometry(key, () => {
    const hw = height * 0.36;
    const positions = new Float32Array([
      // Left hull
      0, 0, 0,
      length * 0.55, -height * 0.65, 0,
      length * 0.45, height * 0.35, -hw,

      length * 0.55, -height * 0.65, 0,
      length, height * 0.18, 0,
      length * 0.45, height * 0.35, -hw,

      // Right hull
      0, 0, 0,
      length * 0.45, height * 0.35, hw,
      length * 0.55, -height * 0.65, 0,

      length * 0.55, -height * 0.65, 0,
      length * 0.45, height * 0.35, hw,
      length, height * 0.18, 0,

      // Upper deck closure
      0, 0, 0,
      length * 0.45, height * 0.35, -hw,
      length * 0.45, height * 0.35, hw,

      length * 0.45, height * 0.35, -hw,
      length, height * 0.18, 0,
      length * 0.45, height * 0.35, hw,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  });
}
