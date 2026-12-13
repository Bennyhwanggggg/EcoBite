import * as THREE from 'three';

import type { ModelResourcePool, RigDraft } from './rigTypes';

/**
 * A rig is built from many small parts, and a mesh is one draw call. Parts that
 * never move against each other (the skull, cheeks, nose and eyes of one head) are
 * baked here into one mesh per articulated pivot, with the colour and roughness of
 * each part carried per vertex. Joints, silhouettes and triangles are unchanged.
 */

type Part = { mesh: THREE.Mesh; matrix: THREE.Matrix4 };

const scratchVec = new THREE.Vector3();
const scratchNormalMatrix = new THREE.Matrix3();

function fnv(hash: number, value: number): number {
  let h = hash ^ (value | 0);
  h = Math.imul(h, 16777619);
  return h >>> 0;
}

function partsKey(parts: readonly Part[]): string {
  let a = 2166136261;
  let b = 0x9e3779b9;
  for (const { mesh, matrix } of parts) {
    const material = mesh.material as THREE.MeshStandardMaterial;
    a = fnv(a, mesh.geometry.id);
    a = fnv(a, material.color.getHex());
    a = fnv(a, Math.round(material.roughness * 1000));
    b = fnv(b, mesh.geometry.id * 31 + material.color.getHex());
    const e = matrix.elements;
    for (let i = 0; i < 16; i += 1) {
      const q = Math.round(e[i]! * 100000);
      a = fnv(a, q);
      b = fnv(b, q ^ (i * 0x45d9f3b));
    }
  }
  return `rig:${parts.length}:${a.toString(36)}:${b.toString(36)}`;
}

function buildMergedGeometry(parts: readonly Part[]): THREE.BufferGeometry {
  let vertexCount = 0;
  let indexCount = 0;
  for (const { mesh } of parts) {
    const position = mesh.geometry.getAttribute('position');
    vertexCount += position.count;
    indexCount += mesh.geometry.getIndex()?.count ?? position.count;
  }

  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const roughness = new Float32Array(vertexCount);
  const indices = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);

  let vertexAt = 0;
  let indexAt = 0;
  for (const { mesh, matrix } of parts) {
    const geometry = mesh.geometry;
    const material = mesh.material as THREE.MeshStandardMaterial;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const index = geometry.getIndex();
    scratchNormalMatrix.getNormalMatrix(matrix);
    // A mirrored part turns its triangles inside out; wind them back.
    const mirrored = matrix.determinant() < 0;

    for (let i = 0; i < position.count; i += 1) {
      const at = (vertexAt + i) * 3;
      scratchVec.fromBufferAttribute(position, i).applyMatrix4(matrix);
      positions[at] = scratchVec.x;
      positions[at + 1] = scratchVec.y;
      positions[at + 2] = scratchVec.z;
      if (normal) {
        scratchVec.fromBufferAttribute(normal, i).applyMatrix3(scratchNormalMatrix).normalize();
        normals[at] = scratchVec.x;
        normals[at + 1] = scratchVec.y;
        normals[at + 2] = scratchVec.z;
      } else {
        normals[at + 1] = 1;
      }
      colors[at] = material.color.r;
      colors[at + 1] = material.color.g;
      colors[at + 2] = material.color.b;
      roughness[vertexAt + i] = material.roughness;
    }

    const triangleVertices = index ? index.count : position.count;
    for (let i = 0; i < triangleVertices; i += 3) {
      const a = vertexAt + (index ? index.getX(i) : i);
      const b = vertexAt + (index ? index.getX(i + 1) : i + 1);
      const c = vertexAt + (index ? index.getX(i + 2) : i + 2);
      indices[indexAt] = a;
      indices[indexAt + 1] = mirrored ? c : b;
      indices[indexAt + 2] = mirrored ? b : c;
      indexAt += 3;
    }
    vertexAt += position.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setAttribute('aRough', new THREE.BufferAttribute(roughness, 1));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Bake the static parts under each articulated pivot of a rig into one mesh.
 * Anything a pose moves (the pivots, and the few meshes a pose scales or hides)
 * is left as it is. Returns the number of parts the rig was built from.
 */
export function consolidateRigMeshes(
  root: THREE.Group,
  draft: RigDraft,
  pool: ModelResourcePool,
): number {
  const articulated = new Set<THREE.Object3D>([root]);
  for (const value of Object.values(draft)) {
    if (value instanceof THREE.Object3D) articulated.add(value);
  }

  const holdsArticulated = (node: THREE.Object3D): boolean => {
    if (articulated.has(node)) return true;
    for (const child of node.children) {
      if (holdsArticulated(child)) return true;
    }
    return false;
  };

  let sculptedParts = 0;
  root.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) sculptedParts += 1;
  });

  const consolidate = (owner: THREE.Object3D): void => {
    const parts: Part[] = [];
    const nested: THREE.Object3D[] = [];

    const collect = (node: THREE.Object3D, toOwner: THREE.Matrix4 | null): void => {
      for (const child of node.children) {
        if (articulated.has(child)) {
          if (!(child as THREE.Mesh).isMesh) nested.push(child);
          continue;
        }
        child.updateMatrix();
        const matrix = toOwner ? toOwner.clone().multiply(child.matrix) : child.matrix.clone();
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (!Array.isArray(mesh.material) && pool.owns(mesh.material)) parts.push({ mesh, matrix });
        } else if (holdsArticulated(child)) {
          // A plain group with a joint inside it keeps its own transform.
          nested.push(child);
        } else {
          collect(child, matrix);
        }
      }
    };
    collect(owner, null);

    if (parts.length > 1) {
      const geometry = pool.geo(partsKey(parts), () => buildMergedGeometry(parts));
      const merged = new THREE.Mesh(geometry, pool.mergedMaterial());
      merged.name = parts.find((part) => part.mesh.name)?.mesh.name ?? '';
      for (const { mesh } of parts) mesh.removeFromParent();
      owner.add(merged);
    }
    for (const child of nested) consolidate(child);
  };
  consolidate(root);

  root.userData.sculptedParts = sculptedParts;
  return sculptedParts;
}
