import * as THREE from 'three';

import { createAnimalSystem, RENDER_ANIMAL_SPECIES, type AnimalSystem } from './animals';
import { createBiome, type BiomeSystem } from './biome';
import {
  describeCameraGreybox,
  PatchCameraControls,
  type CameraMode,
} from './cameraControls';
import { createFloraSystem, type FloraRenderSystem } from './floraSystem';
import { Palette, WORLD } from './palette';
import type { SimSnapshotConsumer, WorldVisualSnapshot } from './simAdapter';
import { createMockVisualSnapshot } from './simAdapter';
import {
  createTerrainField,
  type BiomeFocusTarget,
  type TerrainField,
} from './terrain';

export type WorldOptions = {
  seed?: number;
  initialMode?: CameraMode;
};

export type AtmosphereVisualState = {
  sunIntensity: number;
  hemiIntensity: number;
  fogNear: number;
  fogFar: number;
  fogHex: number;
  sunHex: number;
};

export type AtmosphereTargets = {
  sunIntensity: number;
  hemiIntensity: number;
  fogNear: number;
  fogFar: number;
  fogColor: THREE.Color;
  bgColor: THREE.Color;
  sunColor: THREE.Color;
  hemiGroundColor: THREE.Color;
};

const COL_FOG_THRIVING = new THREE.Color(Palette.skyFog);
const COL_FOG_STRESSED = new THREE.Color(0xc8beae);
const COL_BG_THRIVING = new THREE.Color(Palette.skyHorizon);
const COL_BG_STRESSED = new THREE.Color(0xcfc5b6);
const COL_SUN_THRIVING = new THREE.Color(0xfff4e2);
const COL_SUN_STRESSED = new THREE.Color(0xf5dfc4);
const COL_GROUND_THRIVING = new THREE.Color(0x5c4a38);
const COL_GROUND_STRESSED = new THREE.Color(0x56463b);

export function computeAtmosphereTargets(snapshot: WorldVisualSnapshot): AtmosphereTargets {
  const pollution = snapshot.effectiveAttributes?.pollution ?? snapshot.landCover.lava * 2;
  const recovery =
    snapshot.effectiveAttributes?.recovery ??
    snapshot.landCover.forest + snapshot.landCover.meadow;
  const stressMix = THREE.MathUtils.clamp(
    snapshot.landCover.lava * 2.1 +
      snapshot.landCover.dirt * 0.45 +
      pollution * 0.42 -
      recovery * 0.25,
    0,
    1,
  );

  return {
    sunIntensity: THREE.MathUtils.lerp(1.32, 1.06, stressMix),
    hemiIntensity: THREE.MathUtils.lerp(1.08, 0.9, stressMix),
    fogNear: THREE.MathUtils.lerp(88, 72, stressMix),
    fogFar: THREE.MathUtils.lerp(232, 192, stressMix),
    fogColor: COL_FOG_THRIVING.clone().lerp(COL_FOG_STRESSED, stressMix),
    bgColor: COL_BG_THRIVING.clone().lerp(COL_BG_STRESSED, stressMix),
    sunColor: COL_SUN_THRIVING.clone().lerp(COL_SUN_STRESSED, stressMix),
    hemiGroundColor: COL_GROUND_THRIVING.clone().lerp(COL_GROUND_STRESSED, stressMix),
  };
}

export type WorldHandle = SimSnapshotConsumer & {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: PatchCameraControls;
  biome: BiomeSystem;
  flora: FloraRenderSystem;
  animals: AnimalSystem;
  terrain: TerrainField;
  getAtmosphereState: () => AtmosphereVisualState;
  dispose: () => void;
  setPaused: (paused: boolean) => void;
  setReduceMotion: (value: boolean) => void;
  setMode: (mode: CameraMode) => void;
  getMode: () => CameraMode;
  handleCameraCommand: (action: string, biome?: BiomeFocusTarget) => void;
  /** Camera/sphere ratio summary string for diagnostics. */
  greyboxLabel: string;
};

function createSkyDome(radius: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius, 32, 20);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const top = new THREE.Color(Palette.skyTop);
  const horizon = new THREE.Color(Palette.skyHorizon);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i += 1) {
    const zNorm = THREE.MathUtils.clamp((pos.getZ(i) / radius - 0.65) / 0.35, 0, 1);
    const yMix = THREE.MathUtils.clamp((pos.getY(i) / radius + 0.3) * 0.85, 0, 1);
    const t = THREE.MathUtils.clamp(zNorm * 0.55 + yMix * 0.45, 0, 1);
    tmp.copy(horizon).lerp(top, t);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.name = 'skyDome';
  return sky;
}

/**
 * Large sphere + sculpted mountain/forest/meadow/lake/volcano patch + 14-species cast.
 * Radius ≫ camera height so the visible world reads grounded with a gentle horizon curve.
 */
export function createWorld(
  container: HTMLElement,
  options?: WorldOptions,
): WorldHandle {
  const seed = options?.seed ?? 20261128;
  let mode: CameraMode = options?.initialMode ?? 'play';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(Palette.skyHorizon);
  scene.fog = new THREE.Fog(Palette.skyFog, 86, 225);

  const camera = new THREE.PerspectiveCamera(WORLD.fov, 1, 0.2, 750);
  const sphereRadius = WORLD.sphereRadius;

  const surfacePoint = new THREE.Vector3(0, 0, sphereRadius);
  const normal = surfacePoint.clone().normalize();

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  container.appendChild(renderer.domElement);

  const skyDome = createSkyDome(620);
  scene.add(skyDome);

  const hemi = new THREE.HemisphereLight(0xeaf4f8, 0x5c4a38, 1.05);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff4e2, 1.28);
  sun.position.set(52, 68, 95);
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0xcbe5ef, 0.36);
  rim.position.set(-60, -35, 75);
  scene.add(rim);

  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(sphereRadius - 0.12, 64, 48),
    new THREE.MeshStandardMaterial({
      color: Palette.highland,
      flatShading: true,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  planet.name = 'planet';
  scene.add(planet);

  const localRoot = new THREE.Group();
  localRoot.name = 'patchRoot';
  localRoot.position.copy(surfacePoint);
  localRoot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  scene.add(localRoot);

  const terrain = createTerrainField(seed, undefined, sphereRadius, WORLD.worldRadius);
  const biome = createBiome(seed, terrain);
  localRoot.add(biome.group);

  const flora = createFloraSystem({ seed, terrain });
  localRoot.add(flora.group);

  const animals = createAnimalSystem({
    maxAgents: 512,
    seed,
    terrain,
  });
  localRoot.add(animals.group);

  const controls = new PatchCameraControls(camera, renderer.domElement, {
    sphereRadius,
    patchOrigin: surfacePoint,
    height: WORLD.cameraHeight,
    mode,
    getGroundHeight: (x, z) => terrain.heightAt(x, z),
    getBiomeFocusPose: (targetBiome) => terrain.findBiomeFocusPose(targetBiome),
    waterLevel: WORLD.waterLevel,
  });

  const greyboxLabel = describeCameraGreybox();

  let paused = false;
  let reduceMotion = false;
  let frame = 0;
  let hasAppliedAtmosphereOnce = false;
  const clock = new THREE.Clock();
  let lastSnapshot = createMockVisualSnapshot(seed);
  let targetAtmosphere = computeAtmosphereTargets(lastSnapshot);
  const sceneBg = scene.background as THREE.Color;
  const sceneFog = scene.fog as THREE.Fog;

  const snapAtmosphereToTarget = () => {
    sun.intensity = targetAtmosphere.sunIntensity;
    hemi.intensity = targetAtmosphere.hemiIntensity;
    sun.color.copy(targetAtmosphere.sunColor);
    hemi.groundColor.copy(targetAtmosphere.hemiGroundColor);
    sceneFog.near = targetAtmosphere.fogNear;
    sceneFog.far = targetAtmosphere.fogFar;
    sceneFog.color.copy(targetAtmosphere.fogColor);
    sceneBg.copy(targetAtmosphere.bgColor);
  };

  const updateAtmosphere = (dt: number) => {
    if (reduceMotion) {
      snapAtmosphereToTarget();
      return;
    }
    const alpha = 1 - Math.exp(-dt * 1.8);
    sun.intensity += (targetAtmosphere.sunIntensity - sun.intensity) * alpha;
    hemi.intensity += (targetAtmosphere.hemiIntensity - hemi.intensity) * alpha;
    sun.color.lerp(targetAtmosphere.sunColor, alpha);
    hemi.groundColor.lerp(targetAtmosphere.hemiGroundColor, alpha);
    sceneFog.near += (targetAtmosphere.fogNear - sceneFog.near) * alpha;
    sceneFog.far += (targetAtmosphere.fogFar - sceneFog.far) * alpha;
    sceneFog.color.lerp(targetAtmosphere.fogColor, alpha);
    sceneBg.lerp(targetAtmosphere.bgColor, alpha);
  };

  const getAtmosphereState = (): AtmosphereVisualState => ({
    sunIntensity: sun.intensity,
    hemiIntensity: hemi.intensity,
    fogNear: sceneFog.near,
    fogFar: sceneFog.far,
    fogHex: sceneFog.color.getHex(),
    sunHex: sun.color.getHex(),
  });

  const resize = () => {
    const w = Math.max(container.clientWidth || window.innerWidth || 390, 1);
    const h = Math.max(container.clientHeight || window.innerHeight || 844, 1);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  resize();
  window.addEventListener('resize', resize);

  const syncAnimals = (snapshot: WorldVisualSnapshot, immediate = false) => {
    if (snapshot.entities !== undefined) {
      // Strict 1:1 sync with live `session.state.entities` (both in preview & play!).
      animals.syncEntities(snapshot.entities, { immediate });
      return;
    }
    const counts: Record<string, number> = {};
    for (const p of snapshot.populations) {
      counts[p.speciesId] = p.count;
    }
    animals.syncCounts(counts);
  };

  const applySnapshot = (snapshot: WorldVisualSnapshot) => {
    lastSnapshot = snapshot;
    const immediate =
      Boolean(snapshot.immediate) || reduceMotion || !hasAppliedAtmosphereOnce;
    hasAppliedAtmosphereOnce = true;

    targetAtmosphere = computeAtmosphereTargets(snapshot);
    if (immediate) {
      snapAtmosphereToTarget();
    }

    biome.applyLandCover(
      snapshot.landCover,
      snapshot.terrain,
      snapshot.pondState,
      { immediate },
    );
    if (snapshot.floraStands !== undefined) {
      flora.syncStands(snapshot.floraStands, {
        season: snapshot.season,
        immediate,
      });
    }
    syncAnimals(snapshot, immediate);
  };

  applySnapshot({ ...lastSnapshot, immediate: true });

  const setMode = (nextMode: CameraMode) => {
    mode = nextMode;
    controls.setMode(nextMode, reduceMotion);
    syncAnimals(lastSnapshot);
  };

  const handleCameraCommand = (action: string, targetBiome?: BiomeFocusTarget) => {
    mode = 'play';
    controls.handleCameraCommand(action, targetBiome, reduceMotion);
  };

  (window as unknown as { __ecobiteHandlesCamera?: boolean }).__ecobiteHandlesCamera = true;
  (window as unknown as { __ecobiteWorld?: unknown }).__ecobiteWorld = {
    get animalCount() {
      return animals.getVisibleCount();
    },
    get floraCount() {
      return flora.getVisibleStandCount();
    },
    get floraSpeciesCount() {
      return flora.getActiveSpeciesIds().length;
    },
    atmosphereState: () => getAtmosphereState(),
    waterState: () => biome.getWaterVisualState(),
    biomeChildren: biome.group.children.length,
    patchChildren: localRoot.children.length,
    get cameraPos() {
      return camera.position.toArray();
    },
    greyboxLabel,
    getMode: () => mode,
    setMode,
    handleCameraCommand,
    getCameraState: () => controls.getState(),
    panBy: (dx: number, dy: number) => controls.panByScreenDelta(dx, dy),
    zoomBy: (scale: number) => controls.zoomByScale(scale),
    orbitBy: (dyaw: number, dpitch: number) => controls.orbitBy(dyaw, dpitch),
    setPose: (pose: Parameters<PatchCameraControls['setPose']>[0]) => controls.setPose(pose),
    speciesCounts: () => {
      const out: Record<string, number> = {};
      for (const s of RENDER_ANIMAL_SPECIES) {
        const c = animals.getVisibleCount(s);
        if (c > 0) out[s] = c;
      }
      return out;
    },
    sampleWorldPositions: () => {
      const out: { name: string; world: number[] }[] = [];
      localRoot.updateMatrixWorld(true);
      localRoot.traverse((obj) => {
        if (out.length >= 12) return;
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
      points: animals.getVisibleCount(),
    }),
  };

  const tick = () => {
    frame = requestAnimationFrame(tick);
    if (paused) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    controls.update(dt, reduceMotion);
    updateAtmosphere(dt);
    biome.update(t, reduceMotion);
    flora.update(dt, t, reduceMotion);
    animals.update(dt, reduceMotion);
    renderer.render(scene, camera);
  };
  tick();

  return {
    renderer,
    scene,
    camera,
    controls,
    biome,
    flora,
    animals,
    terrain,
    getAtmosphereState,
    greyboxLabel,
    applySnapshot,
    setMode,
    getMode: () => mode,
    handleCameraCommand,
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
      flora.dispose();
      biome.dispose();
      skyDome.geometry.dispose();
      (skyDome.material as THREE.Material).dispose();
      planet.geometry.dispose();
      (planet.material as THREE.Material).dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
