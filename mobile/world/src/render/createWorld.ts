import * as THREE from 'three';

import { createAnimalSystem } from './animals';
import { createBiome } from './biome';
import {
  describeCameraGreybox,
  PatchCameraControls,
} from './cameraControls';
import { Palette, WORLD } from './palette';
import type { SimSnapshotConsumer, WorldVisualSnapshot } from './simAdapter';
import { createMockVisualSnapshot } from './simAdapter';

export type WorldHandle = SimSnapshotConsumer & {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: PatchCameraControls;
  dispose: () => void;
  setPaused: (paused: boolean) => void;
  setReduceMotion: (value: boolean) => void;
  /** Greybox camera/sphere ratio string for HUD / docs. */
  greyboxLabel: string;
};

/**
 * Large sphere + near-flat camera patch + diverse living greybox.
 * Radius ≫ camera height so the visible surface reads almost flat.
 */
export function createWorld(container: HTMLElement): WorldHandle {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(Palette.skyHorizon);
  scene.fog = new THREE.Fog(Palette.skyHorizon, 55, 140);

  const camera = new THREE.PerspectiveCamera(WORLD.fov, 1, 0.1, 600);
  const sphereRadius = WORLD.sphereRadius;

  // Playable patch near +Z pole.
  const surfacePoint = new THREE.Vector3(0, 0, sphereRadius);
  const normal = surfacePoint.clone().normalize();

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = false;
  container.appendChild(renderer.domElement);

  const hemi = new THREE.HemisphereLight(0xf2f6f3, 0x3e2723, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff3e0, 1.1);
  sun.position.set(40, 55, 25);
  scene.add(sun);

  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(sphereRadius, 64, 48),
    new THREE.MeshStandardMaterial({
      color: Palette.moss,
      flatShading: true,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  planet.name = 'planet';
  scene.add(planet);

  // Local tangent frame: +Y = sphere normal.
  const localRoot = new THREE.Group();
  localRoot.name = 'patchRoot';
  localRoot.position.copy(surfacePoint);
  localRoot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  scene.add(localRoot);

  const biome = createBiome();
  localRoot.add(biome.group);

  const animals = createAnimalSystem({ maxAgents: 48 });
  localRoot.add(animals.group);

  const controls = new PatchCameraControls(camera, renderer.domElement, {
    sphereRadius,
    patchOrigin: surfacePoint,
    height: WORLD.cameraHeight,
  });

  const greyboxLabel = describeCameraGreybox();

  let paused = false;
  let reduceMotion = false;
  let frame = 0;
  const clock = new THREE.Clock();
  let lastSnapshot = createMockVisualSnapshot();

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = container;
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  resize();
  window.addEventListener('resize', resize);

  const applySnapshot = (snapshot: WorldVisualSnapshot) => {
    lastSnapshot = snapshot;
    biome.applyLandCover(snapshot.landCover);
    const counts: Record<string, number> = {};
    for (const p of snapshot.populations) {
      counts[p.speciesId] = p.count;
    }
    animals.syncCounts(counts);
  };

  // Initial mock / greybox diversity before first sim tick arrives.
  applySnapshot(lastSnapshot);

  // Dev-only scene probe for greybox QA (Vite / Playwright).
  if (import.meta.env.DEV) {
    (window as unknown as { __ecobiteWorld?: unknown }).__ecobiteWorld = {
      animalCount: animals.agents.length,
      biomeChildren: biome.group.children.length,
      patchChildren: localRoot.children.length,
      cameraPos: camera.position.toArray(),
      greyboxLabel,
      sampleWorldPositions: () => {
        const out: { name: string; world: number[] }[] = [];
        localRoot.updateMatrixWorld(true);
        localRoot.traverse((obj) => {
          if (out.length >= 8) return;
          if (obj.name) {
            const v = new THREE.Vector3();
            obj.getWorldPosition(v);
            out.push({ name: obj.name, world: v.toArray() });
          }
        });
        return out;
      },
      renderInfo: () => ({
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        points: animals.agents.filter((a) => a.root.visible).length,
      }),
    };
  }

  const tick = () => {
    frame = requestAnimationFrame(tick);
    if (paused) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    biome.update(t, reduceMotion);
    animals.update(dt, reduceMotion);
    renderer.render(scene, camera);
  };
  tick();

  return {
    renderer,
    scene,
    camera,
    controls,
    greyboxLabel,
    applySnapshot,
    setPaused: (value: boolean) => {
      paused = value;
      controls.setEnabled(!value);
      if (!value) clock.start();
    },
    setReduceMotion: (value: boolean) => {
      reduceMotion = value;
    },
    dispose: () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      controls.dispose();
      animals.dispose();
      biome.dispose();
      planet.geometry.dispose();
      (planet.material as THREE.Material).dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
