import * as THREE from 'three';

import { animatePlaceholders, createPlaceholderCritters } from './placeholders';

export type WorldHandle = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  dispose: () => void;
  setPaused: (paused: boolean) => void;
};

/**
 * Large sphere + near-flat camera patch.
 * Radius ≫ camera height so the visible surface reads almost flat.
 */
export function createWorld(container: HTMLElement): WorldHandle {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87b5c9);
  scene.fog = new THREE.Fog(0x87b5c9, 40, 120);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500);
  const sphereRadius = 320;
  const cameraHeight = 12;
  // Place camera above +Z pole patch; look along the tangent toward -X.
  const surfacePoint = new THREE.Vector3(0, 0, sphereRadius);
  const normal = surfacePoint.clone().normalize();
  camera.position.copy(surfacePoint).addScaledVector(normal, cameraHeight);
  const lookTarget = surfacePoint
    .clone()
    .add(new THREE.Vector3(-18, 0, 0))
    .addScaledVector(normal, 1);
  camera.up.copy(normal);
  camera.lookAt(lookTarget);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = false;
  container.appendChild(renderer.domElement);

  const hemi = new THREE.HemisphereLight(0xf0fff0, 0x3e2723, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff3e0, 1.15);
  sun.position.set(40, 60, 20);
  scene.add(sun);

  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(sphereRadius, 64, 48),
    new THREE.MeshStandardMaterial({
      color: 0x4a7c59,
      flatShading: true,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  scene.add(planet);

  // Local tangent "ground" decoys so the patch feels inhabited without glTF yet.
  const localRoot = new THREE.Group();
  localRoot.position.copy(surfacePoint);
  localRoot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  scene.add(localRoot);

  const dirtPatch = new THREE.Mesh(
    new THREE.CircleGeometry(6, 24),
    new THREE.MeshStandardMaterial({ color: 0x8d6e63, flatShading: true }),
  );
  dirtPatch.rotation.x = -Math.PI / 2;
  dirtPatch.position.y = 0.05;
  localRoot.add(dirtPatch);

  const water = new THREE.Mesh(
    new THREE.CircleGeometry(3.2, 24),
    new THREE.MeshStandardMaterial({
      color: 0x4fc3f7,
      flatShading: true,
      transparent: true,
      opacity: 0.85,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(4.5, 0.08, -2);
  localRoot.add(water);

  const lava = new THREE.Mesh(
    new THREE.CircleGeometry(1.6, 16),
    new THREE.MeshStandardMaterial({
      color: 0xe64a19,
      emissive: 0xbf360c,
      emissiveIntensity: 0.35,
      flatShading: true,
    }),
  );
  lava.rotation.x = -Math.PI / 2;
  lava.position.set(-5, 0.09, 3);
  localRoot.add(lava);

  const trees = new THREE.Group();
  for (let i = 0; i < 10; i += 1) {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.18, 1.2, 5),
      new THREE.MeshStandardMaterial({ color: 0x5d4037, flatShading: true }),
    );
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(0.7, 1.4, 6),
      new THREE.MeshStandardMaterial({ color: 0x2e7d32, flatShading: true }),
    );
    canopy.position.y = 1.1;
    const tree = new THREE.Group();
    tree.add(trunk, canopy);
    const a = (i / 10) * Math.PI * 2;
    tree.position.set(Math.cos(a) * 5.5, 0.6, Math.sin(a) * 5.5);
    trees.add(tree);
  }
  localRoot.add(trees);

  const critters = createPlaceholderCritters(12);
  localRoot.add(critters);

  let paused = false;
  let frame = 0;
  const clock = new THREE.Clock();

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = container;
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  resize();
  window.addEventListener('resize', resize);

  const tick = () => {
    frame = requestAnimationFrame(tick);
    if (paused) return;
    const t = clock.getElapsedTime();
    animatePlaceholders(critters, t);
    const waterMat = water.material as THREE.MeshStandardMaterial;
    waterMat.opacity = 0.75 + Math.sin(t * 1.5) * 0.08;
    const lavaMat = lava.material as THREE.MeshStandardMaterial;
    lavaMat.emissiveIntensity = 0.25 + Math.sin(t * 3) * 0.15;
    renderer.render(scene, camera);
  };
  tick();

  return {
    renderer,
    scene,
    camera,
    setPaused: (value: boolean) => {
      paused = value;
      if (!value) clock.start();
    },
    dispose: () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      renderer.dispose();
      container.removeChild(renderer.domElement);
    },
  };
}
