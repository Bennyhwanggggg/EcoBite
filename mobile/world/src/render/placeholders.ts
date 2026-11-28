import * as THREE from 'three';

/** Low-poly geometric stand-ins until animated glTF packs arrive. */
export function createPlaceholderCritters(count: number): THREE.Group {
  const group = new THREE.Group();
  const palette = [0x7cb342, 0xc8e6c9, 0x8d6e63, 0x5d4037, 0x90a4ae, 0xffab91];

  for (let i = 0; i < count; i += 1) {
    const mesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.35 + (i % 3) * 0.08, 0),
      new THREE.MeshStandardMaterial({
        color: palette[i % palette.length],
        flatShading: true,
      }),
    );
    const angle = (i / count) * Math.PI * 2;
    const radius = 2.2 + (i % 4) * 0.35;
    mesh.position.set(Math.cos(angle) * radius, 0.4, Math.sin(angle) * radius);
    mesh.userData.bobPhase = i * 0.7;
    group.add(mesh);
  }

  return group;
}

export function animatePlaceholders(group: THREE.Group, time: number): void {
  group.children.forEach((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const phase = child.userData.bobPhase as number;
    child.position.y = 0.35 + Math.sin(time * 2 + phase) * 0.12;
    child.rotation.y = time * 0.6 + phase;
  });
}
