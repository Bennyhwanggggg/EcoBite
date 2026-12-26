import * as THREE from 'three';

import { createAnimalSystem, RENDER_ANIMAL_SPECIES, type AnimalSystem } from './animals';
import { createBiome, type BiomeSystem } from './biome';
import {
  describeCameraGreybox,
  PatchCameraControls,
  type CameraMode,
} from './cameraControls';
import {
  createCreatureInspector,
  describeCreatureEncounter,
  type CreatureInspectorHandle,
} from './creatureInspector';
import {
  createFloraSystem,
  showcaseFloraSeason,
  type FloraRenderSystem,
} from './floraSystem';
import { Palette, RENDER_HORIZONTAL_SCALE, WORLD } from './palette';
import { createPlayerPlaces, drawnGroundAtTile, type PlayerPlaces } from './playerPlaces';
import type { SimSnapshotConsumer, WorldVisualSnapshot } from './simAdapter';
import { createMockVisualSnapshot } from './simAdapter';
import { placedStands } from '../sim/playerLayer';
import {
  computeRealWorldDayCycle,
  type DayCyclePhaseId,
  type DayCycleState,
} from '../sim/realTimeClock';
import {
  createTerrainField,
  type BiomeFocusTarget,
  type TerrainField,
} from './terrain';
import type { GroundType } from '../environment/rules';
import type { ColorScheme } from '../ui/worldTheme';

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
  phase: DayCyclePhaseId;
  phaseLabel: string;
  formattedClock: string;
  localHour: number;
  solarElevationDeg: number;
};

export type AtmosphereTargets = {
  sunIntensity: number;
  hemiIntensity: number;
  rimIntensity: number;
  fogNear: number;
  fogFar: number;
  fogColor: THREE.Color;
  bgColor: THREE.Color;
  skyTopColor: THREE.Color;
  sunColor: THREE.Color;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  rimColor: THREE.Color;
  sunPosition: THREE.Vector3;
  dayCycle: DayCycleState;
};

export function computeAtmosphereTargets(
  snapshot: WorldVisualSnapshot,
  options?: {
    previewShowcase?: boolean;
    nowMs?: number;
    overrideHour?: number | null;
  },
): AtmosphereTargets {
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

  const resolvedOverrideHour =
    typeof options?.overrideHour === 'number' && Number.isFinite(options.overrideHour)
      ? options.overrideHour
      : typeof snapshot.localHour === 'number' && Number.isFinite(snapshot.localHour)
        ? snapshot.localHour
        : options?.nowMs === undefined && !options?.previewShowcase
          ? 12.5
          : null;

  const dayCycle = computeRealWorldDayCycle({
    nowMs: options?.nowMs,
    overrideHour: resolvedOverrideHour,
    previewShowcase: options?.previewShowcase,
    stressMix,
  });

  const { lighting } = dayCycle;

  return {
    sunIntensity: lighting.keyIntensity,
    hemiIntensity: lighting.hemiIntensity,
    rimIntensity: lighting.rimIntensity,
    fogNear: 88 * lighting.fogNearScale,
    fogFar: 232 * lighting.fogFarScale,
    fogColor: new THREE.Color(lighting.fogHex),
    bgColor: new THREE.Color(lighting.skyHorizonHex),
    skyTopColor: new THREE.Color(lighting.skyTopHex),
    sunColor: new THREE.Color(lighting.keyHex),
    hemiSkyColor: new THREE.Color(lighting.hemiSkyHex),
    hemiGroundColor: new THREE.Color(lighting.hemiGroundHex),
    rimColor: new THREE.Color(lighting.rimHex),
    sunPosition: new THREE.Vector3(
      lighting.keyPosition[0],
      lighting.keyPosition[1],
      lighting.keyPosition[2],
    ),
    dayCycle,
  };
}

export type WorldHandle = SimSnapshotConsumer & {
  /** Seed of the environment this scene was built for. */
  seed: number;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: PatchCameraControls;
  biome: BiomeSystem;
  flora: FloraRenderSystem;
  animals: AnimalSystem;
  inspector: CreatureInspectorHandle;
  places: PlayerPlaces;
  terrain: TerrainField;
  /**
   * The home-patch tile drawn at the middle of the screen. Off the patch the indices are -1.
   * Null over the sky.
   */
  tileAtScreenCentre: () => { gridX: number; gridY: number } | null;
  /** The ground drawn at a home-patch tile's centre, which a sculpted landform can change. */
  drawnGroundAt: (gridX: number, gridY: number) => GroundType | null;
  getAtmosphereState: () => AtmosphereVisualState;
  getDayCycleState: () => DayCycleState;
  setLocalHourOverride: (hour: number | null) => void;
  dispose: () => void;
  setPaused: (paused: boolean) => void;
  setReduceMotion: (value: boolean) => void;
  setThemeScheme: (scheme: ColorScheme) => void;
  setMode: (mode: CameraMode) => void;
  getMode: () => CameraMode;
  handleCameraCommand: (action: string, biome?: BiomeFocusTarget) => void;
  setPerfLogging: (enabled: boolean) => void;
  readPerfSamples: () => {
    jsMs: number;
    renderMs: number;
    frameMs: number;
    calls: number;
    triangles: number;
    creatures: number;
    flora: number;
    panning: boolean;
  }[];
  /** Camera/sphere ratio summary string for diagnostics. */
  greyboxLabel: string;
};

function updateSkyDomeGradient(
  skyDome: THREE.Mesh,
  radius: number,
  topColor: THREE.Color,
  horizonColor: THREE.Color,
): void {
  const pos = skyDome.geometry.getAttribute('position') as THREE.BufferAttribute;
  const colorAttr = skyDome.geometry.getAttribute('color') as THREE.BufferAttribute;
  const colors = colorAttr.array as Float32Array;
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i += 1) {
    const zNorm = THREE.MathUtils.clamp((pos.getZ(i) / radius - 0.65) / 0.35, 0, 1);
    const yMix = THREE.MathUtils.clamp((pos.getY(i) / radius + 0.3) * 0.85, 0, 1);
    const t = THREE.MathUtils.clamp(zNorm * 0.55 + yMix * 0.45, 0, 1);
    tmp.copy(horizonColor).lerp(topColor, t);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  colorAttr.needsUpdate = true;
}

function createSkyDome(radius: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius, 32, 20);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.name = 'skyDome';
  updateSkyDomeGradient(
    sky,
    radius,
    new THREE.Color(Palette.skyTop),
    new THREE.Color(Palette.skyHorizon),
  );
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
  const seed = (options?.seed ?? 20261128) >>> 0;
  let mode: CameraMode = options?.initialMode ?? 'play';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(Palette.skyHorizon);
  scene.fog = new THREE.Fog(Palette.skyFog, 86, 225);

  const camera = new THREE.PerspectiveCamera(WORLD.fov, 1, 0.25, 1100);
  const sphereRadius = WORLD.sphereRadius;

  const surfacePoint = new THREE.Vector3(0, 0, sphereRadius);
  const normal = surfacePoint.clone().normalize();

  const renderer = new THREE.WebGLRenderer({
    // Flat-shaded facets gain little from MSAA, and a 2× framebuffer is most of a phone fill budget.
    antialias: false,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  container.appendChild(renderer.domElement);

  const skyDome = createSkyDome(680);
  scene.add(skyDome);

  const hemi = new THREE.HemisphereLight(0xeaf4f8, 0x5c4a38, 1.05);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff4e2, 1.28);
  sun.position.set(52, 68, 95);
  scene.add(sun);

  const rimBasePos = new THREE.Vector3(-60, -35, 75);
  const rim = new THREE.DirectionalLight(0xcbe5ef, 0.36);
  rim.position.copy(rimBasePos);
  scene.add(rim);

  const localRoot = new THREE.Group();
  localRoot.name = 'patchRoot';
  localRoot.position.copy(surfacePoint);
  localRoot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  scene.add(localRoot);

  const terrain = createTerrainField(seed, undefined, sphereRadius, WORLD.worldRadius);
  const biome = createBiome(seed, terrain);
  localRoot.add(biome.group);

  const flora = createFloraSystem({ seed, terrain, enableGlobalBiosphere: true });
  localRoot.add(flora.group);

  const animals = createAnimalSystem({
    maxAgents: 512,
    seed,
    terrain,
    enableGlobalBiosphere: true,
  });
  localRoot.add(animals.group);

  const controls = new PatchCameraControls(camera, renderer.domElement, {
    sphereRadius,
    patchOrigin: surfacePoint,
    height: WORLD.cameraHeight,
    mode,
    getGroundHeightAtLocalDir: (ux, uy, uz) => terrain.heightAtDirection(ux, uy, uz),
    getGroundHeight: (x, z) => terrain.heightAt(x, z),
    getBiomeFocusPose: (targetBiome) => terrain.findBiomeFocusPose(targetBiome),
    waterLevel: WORLD.waterLevel,
  });

  const inspector = createCreatureInspector({
    container,
    canvas: renderer.domElement,
    camera,
    animals,
    getMode: () => mode,
    describeEncounter: (id) => describeCreatureEncounter(lastSnapshot, id),
    sphereRadius,
  });
  localRoot.add(inspector.ringGroup);

  const places = createPlayerPlaces({ terrain });
  localRoot.add(places.group);

  const greyboxLabel = describeCameraGreybox();

  let paused = false;
  let reduceMotion = false;
  let frame = 0;
  let hasAppliedAtmosphereOnce = false;
  let localHourOverride: number | null = null;
  let lastClockRefreshSec = 0;
  const clock = new THREE.Clock();
  let lastSnapshot = createMockVisualSnapshot(seed);
  let targetAtmosphere = computeAtmosphereTargets(lastSnapshot, {
    previewShowcase: mode === 'preview',
    nowMs: Date.now(),
    overrideHour: localHourOverride,
  });
  const sceneBg = scene.background as THREE.Color;
  const sceneFog = scene.fog as THREE.Fog;
  const currentSkyTop = targetAtmosphere.skyTopColor.clone();
  const lastPaintedSkyTop = new THREE.Color(-1, -1, -1);
  const lastPaintedSkyHorizon = new THREE.Color(-1, -1, -1);

  const currentSunBasePos = targetAtmosphere.sunPosition.clone();
  const viewFrustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const frameSyncQuat = new THREE.Quaternion();
  const anchorNormScratch = new THREE.Vector3();

  const syncSphericalSkyAndLights = () => {
    controls.getFrameQuaternion(frameSyncQuat);
    controls.getAnchorNormal(anchorNormScratch);
    skyDome.quaternion.copy(frameSyncQuat);
    hemi.position.copy(anchorNormScratch).multiplyScalar(sphereRadius);
    sun.position.copy(currentSunBasePos).applyQuaternion(frameSyncQuat);
    rim.position.copy(rimBasePos).applyQuaternion(frameSyncQuat);
    // Convert world-space anchor normal `(wx, wy, wz)` to `localRoot` unit direction `(wx, wz, -wy)`.
    const localUx = anchorNormScratch.x;
    const localUy = anchorNormScratch.z;
    const localUz = -anchorNormScratch.y;
    flora.setViewAnchorNormal(localUx, localUy, localUz);
    animals.setViewAnchorNormal(localUx, localUy, localUz);
    biome.setViewAnchor(localUx, localUy, localUz);
  };

  const refreshSkyDomeIfNeeded = () => {
    const diff =
      Math.abs(currentSkyTop.r - lastPaintedSkyTop.r) +
      Math.abs(currentSkyTop.g - lastPaintedSkyTop.g) +
      Math.abs(currentSkyTop.b - lastPaintedSkyTop.b) +
      Math.abs(sceneBg.r - lastPaintedSkyHorizon.r) +
      Math.abs(sceneBg.g - lastPaintedSkyHorizon.g) +
      Math.abs(sceneBg.b - lastPaintedSkyHorizon.b);
    if (diff > 0.004) {
      updateSkyDomeGradient(skyDome, 680, currentSkyTop, sceneBg);
      lastPaintedSkyTop.copy(currentSkyTop);
      lastPaintedSkyHorizon.copy(sceneBg);
    }
  };

  const snapAtmosphereToTarget = () => {
    sun.intensity = targetAtmosphere.sunIntensity;
    hemi.intensity = targetAtmosphere.hemiIntensity;
    rim.intensity = targetAtmosphere.rimIntensity;
    sun.color.copy(targetAtmosphere.sunColor);
    currentSunBasePos.copy(targetAtmosphere.sunPosition);
    hemi.color.copy(targetAtmosphere.hemiSkyColor);
    hemi.groundColor.copy(targetAtmosphere.hemiGroundColor);
    rim.color.copy(targetAtmosphere.rimColor);
    sceneFog.near = targetAtmosphere.fogNear;
    sceneFog.far = targetAtmosphere.fogFar;
    sceneFog.color.copy(targetAtmosphere.fogColor);
    sceneBg.copy(targetAtmosphere.bgColor);
    currentSkyTop.copy(targetAtmosphere.skyTopColor);
    refreshSkyDomeIfNeeded();
    syncSphericalSkyAndLights();
  };

  const updateAtmosphere = (dt: number) => {
    if (reduceMotion) {
      snapAtmosphereToTarget();
      return;
    }
    const alpha = 1 - Math.exp(-dt * 1.8);
    sun.intensity += (targetAtmosphere.sunIntensity - sun.intensity) * alpha;
    hemi.intensity += (targetAtmosphere.hemiIntensity - hemi.intensity) * alpha;
    rim.intensity += (targetAtmosphere.rimIntensity - rim.intensity) * alpha;
    sun.color.lerp(targetAtmosphere.sunColor, alpha);
    currentSunBasePos.lerp(targetAtmosphere.sunPosition, alpha);
    hemi.color.lerp(targetAtmosphere.hemiSkyColor, alpha);
    hemi.groundColor.lerp(targetAtmosphere.hemiGroundColor, alpha);
    rim.color.lerp(targetAtmosphere.rimColor, alpha);
    sceneFog.near += (targetAtmosphere.fogNear - sceneFog.near) * alpha;
    sceneFog.far += (targetAtmosphere.fogFar - sceneFog.far) * alpha;
    sceneFog.color.lerp(targetAtmosphere.fogColor, alpha);
    sceneBg.lerp(targetAtmosphere.bgColor, alpha);
    currentSkyTop.lerp(targetAtmosphere.skyTopColor, alpha);
    refreshSkyDomeIfNeeded();
    syncSphericalSkyAndLights();
  };

  const getAtmosphereState = (): AtmosphereVisualState => ({
    sunIntensity: sun.intensity,
    hemiIntensity: hemi.intensity,
    fogNear: sceneFog.near,
    fogFar: sceneFog.far,
    fogHex: sceneFog.color.getHex(),
    sunHex: sun.color.getHex(),
    phase: targetAtmosphere.dayCycle.phase,
    phaseLabel: targetAtmosphere.dayCycle.phaseLabel,
    formattedClock: targetAtmosphere.dayCycle.formattedClock,
    localHour: targetAtmosphere.dayCycle.localHour,
    solarElevationDeg: targetAtmosphere.dayCycle.solarElevationDeg,
  });

  const getDayCycleState = (): DayCycleState => targetAtmosphere.dayCycle;

  const setLocalHourOverride = (hour: number | null) => {
    localHourOverride = hour;
    targetAtmosphere = computeAtmosphereTargets(lastSnapshot, {
      previewShowcase: mode === 'preview',
      nowMs: Date.now(),
      overrideHour: localHourOverride,
    });
    if (reduceMotion) {
      snapAtmosphereToTarget();
    }
  };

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
      animals.syncEntities(snapshot.entities, { immediate, carcasses: snapshot.carcasses });
      return;
    }
    const counts: Record<string, number> = {};
    for (const p of snapshot.populations) {
      counts[p.speciesId] = p.count;
    }
    animals.syncCounts(counts);
  };

  const syncFlora = (snapshot: WorldVisualSnapshot, immediate: boolean) => {
    if (snapshot.floraStands === undefined) return;
    // Placed plantings are species the world already grows, so they ride in its batches.
    const placed = placedStands(snapshot.playerLayer, snapshot.terrain ?? terrain.getSimGrid());
    const stands = placed.length > 0 ? [...placed, ...snapshot.floraStands] : snapshot.floraStands;
    flora.syncStands(stands, {
      season:
        mode === 'preview' && snapshot.season
          ? showcaseFloraSeason(snapshot.season)
          : snapshot.season,
      immediate,
    });
  };

  const applySnapshot = (snapshot: WorldVisualSnapshot) => {
    lastSnapshot = snapshot;
    const immediate =
      Boolean(snapshot.immediate) || reduceMotion || !hasAppliedAtmosphereOnce;
    hasAppliedAtmosphereOnce = true;

    targetAtmosphere = computeAtmosphereTargets(snapshot, {
      previewShowcase: mode === 'preview' && localHourOverride === null,
      nowMs: Date.now(),
      overrideHour: localHourOverride,
    });
    if (immediate) {
      snapAtmosphereToTarget();
    }

    const landT = performance.now();
    biome.applyLandCover(
      snapshot.landCover,
      snapshot.terrain,
      snapshot.pondState,
      { immediate, marineState: snapshot.marineState },
    );
    const floraT = performance.now();
    syncFlora(snapshot, immediate);
    places.sync(snapshot.playerLayer, snapshot.terrain ?? terrain.getSimGrid());
    const animalT = performance.now();
    syncAnimals(snapshot, immediate);
    (window as Window & { __ecobiteSnapParts?: { land: number; flora: number; animals: number } }).__ecobiteSnapParts = {
      land: floraT - landT,
      flora: animalT - floraT,
      animals: performance.now() - animalT,
    };
  };

  applySnapshot({ ...lastSnapshot, immediate: true });

  const setMode = (nextMode: CameraMode) => {
    const modeChanged = mode !== nextMode;
    mode = nextMode;
    controls.setMode(nextMode, reduceMotion);
    // The preview and Play draw winter differently, so the plants follow the mode at once.
    if (modeChanged) syncFlora(lastSnapshot, false);
    targetAtmosphere = computeAtmosphereTargets(lastSnapshot, {
      previewShowcase: mode === 'preview' && localHourOverride === null,
      nowMs: Date.now(),
      overrideHour: localHourOverride,
    });
    if (reduceMotion) {
      snapAtmosphereToTarget();
    }
    if (nextMode !== 'play') {
      inspector.selectEntity(null);
    }
    syncAnimals(lastSnapshot);
  };

  const tileAtScreenCentre = (): { gridX: number; gridY: number } | null => {
    const rect = renderer.domElement.getBoundingClientRect();
    const hit = controls.groundAtClientPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (!hit) return null;
    // World direction `(wx, wy, wz)` is `localRoot` direction `(wx, wz, -wy)`.
    const coords = terrain.coordsFromDirection(hit.direction[0], hit.direction[2], -hit.direction[1]);
    const grid = terrain.getSimGrid();
    const half = grid.patchSize / 2;
    const x = coords.x / RENDER_HORIZONTAL_SCALE;
    const z = coords.z / RENDER_HORIZONTAL_SCALE;
    if (Math.abs(x) >= half || Math.abs(z) >= half) return { gridX: -1, gridY: -1 };
    return {
      gridX: Math.min(grid.width - 1, Math.floor(((x + half) / grid.patchSize) * grid.width)),
      gridY: Math.min(grid.height - 1, Math.floor(((z + half) / grid.patchSize) * grid.height)),
    };
  };

  const handleCameraCommand = (action: string, targetBiome?: BiomeFocusTarget) => {
    const leftPreview = mode !== 'play';
    mode = 'play';
    controls.handleCameraCommand(action, targetBiome, reduceMotion);
    if (leftPreview) syncFlora(lastSnapshot, false);
  };

  (window as unknown as { __ecobiteHandlesCamera?: boolean }).__ecobiteHandlesCamera = true;
  (window as unknown as { __ecobiteWorld?: unknown }).__ecobiteWorld = {
    /** Seed of the environment the scene was built for. */
    seed,
    get animalCount() {
      return animals.getVisibleCount();
    },
    get visibleCapAnimalCount() {
      controls.getAnchorNormal(anchorNormScratch);
      return animals.getVisibleCountInCap(
        anchorNormScratch.x,
        anchorNormScratch.z,
        -anchorNormScratch.y,
        0.78,
      );
    },
    get floraCount() {
      return flora.getVisibleStandCount();
    },
    get visibleCapFloraCount() {
      controls.getAnchorNormal(anchorNormScratch);
      return flora.getVisibleStandCountInCap(
        anchorNormScratch.x,
        anchorNormScratch.z,
        -anchorNormScratch.y,
        0.78,
      );
    },
    get floraSpeciesCount() {
      return flora.getActiveSpeciesIds().length;
    },
    /**
     * Parts drawn for each plant, and whether the plant is in the camera's view:
     * inside the frame and not behind the curve of the globe. Hills are ignored,
     * so a plant hidden only by terrain still counts as in view.
     */
    floraDrawnParts: () => {
      localRoot.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      const globeCenter = localRoot.localToWorld(new THREE.Vector3(0, -sphereRadius, 0));
      const eye = camera.getWorldPosition(new THREE.Vector3());
      const point = new THREE.Vector3();
      const sight = new THREE.Vector3();
      const toCenter = new THREE.Vector3();
      const seen = (local: THREE.Vector3): boolean => {
        point.copy(local);
        flora.group.localToWorld(point);
        sight.subVectors(point, eye);
        const along = THREE.MathUtils.clamp(
          toCenter.subVectors(globeCenter, eye).dot(sight) / sight.lengthSq(),
          0,
          1,
        );
        const nearest = toCenter.copy(eye).addScaledVector(sight, along).distanceTo(globeCenter);
        if (nearest < sphereRadius - 0.5) return false;
        point.project(camera);
        return Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && Math.abs(point.z) <= 1;
      };
      return flora.getDrawnParts().map((parts) => {
        const placement = flora.getStandPlacement(parts.id);
        const inView = placement
          ? seen(placement.worldPos) ||
            seen(
              placement.worldPos
                .clone()
                .addScaledVector(placement.radialNormal, placement.scaledHeight),
            )
          : false;
        return { ...parts, inView };
      });
    },
    atmosphereState: () => getAtmosphereState(),
    dayCycleState: () => getDayCycleState(),
    setLocalHourOverride,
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
    /** Pan as if the ground at mid-screen were dragged by `(dx, dy)` CSS pixels. */
    panBy: (dx: number, dy: number) => {
      controls.panByScreenDelta(dx, dy);
      syncSphericalSkyAndLights();
    },
    /** Ground drawn at a client point, and where a ground point is drawn: for gesture tests. */
    groundAtClient: (clientX: number, clientY: number) =>
      controls.groundAtClientPoint(clientX, clientY),
    clientOfGround: (direction: [number, number, number], radius: number) =>
      controls.clientPointOfGround(direction, radius),
    screenCentreGroundPerPx: () => controls.getScreenCentreGroundPerPx(),
    isGliding: () => controls.isGliding(),
    panGreatCircleDeg: (eastDeg: number, northDeg: number) => {
      const radPerDeg = Math.PI / 180;
      controls.panByTangentDelta(eastDeg * radPerDeg * sphereRadius, northDeg * radPerDeg * sphereRadius);
      syncSphericalSkyAndLights();
    },
    zoomBy: (scale: number) => controls.zoomByScale(scale),
    orbitBy: (dyaw: number, dpitch: number) => controls.orbitBy(dyaw, dpitch),
    setPose: (pose: Parameters<PatchCameraControls['setPose']>[0]) => {
      controls.setPose(pose);
      syncSphericalSkyAndLights();
    },
    selectCreature: (entityId: string | null) => inspector.selectEntity(entityId),
    /**
     * How an animal is drawn now, or what is left of a kill (`carcass-<animal id>`).
     * Null when nothing is drawn for that id.
     */
    drawnAnimal: (entityId: string) => {
      const agent = animals.getAgentById(entityId);
      return agent ? { speciesId: agent.speciesId, action: agent.actionState } : null;
    },
    tapCreatureAt: (clientX: number, clientY: number) =>
      inspector.tapAtClientPoint(clientX, clientY),
    getSelectedCreature: () => inspector.getSelectedViewModel(),
    /** Colour of the selection ring's inner band, as `rrggbb`. */
    selectionRingColor: () => inspector.getRingColorHex(),
    /** Where the selected creature's card lands if the creature were at this screen point. */
    inspectorCardBoxAt: (clientX: number, clientY: number) =>
      inspector.layoutCardAt(clientX, clientY),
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
    /** Structures, visitors and the placing marker as drawn. */
    placedStats: () => places.getStats(),
    tileAtScreenCentre: () => tileAtScreenCentre(),
    renderInfo: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      points: animals.getVisibleCount(),
    }),
  };

  type PerfSample = {
    jsMs: number;
    renderMs: number;
    frameMs: number;
    calls: number;
    triangles: number;
    creatures: number;
    flora: number;
    panning: boolean;
    cameraMs: number;
    atmoMs: number;
    biomeMs: number;
    floraMs: number;
    animalMs: number;
    inspectorMs: number;
    simMs: number;
    snapMs: number;
    snapLand: number;
    snapFlora: number;
    snapAnimals: number;
  };
  const perfSamples: PerfSample[] = [];
  const perfBatch: PerfSample[] = [];
  let perfEnabled = false;
  let lastPerfLog = 0;
  let lastFrameStamp = 0;

  const postPerf = (payload: unknown) => {
    try {
      (
        window as Window & { ReactNativeWebView?: { postMessage: (message: string) => void } }
      ).ReactNativeWebView?.postMessage(JSON.stringify(payload));
    } catch {
      // Perf logging must not interrupt the frame.
    }
  };

  const flushPerfBatch = () => {
    if (perfBatch.length === 0) return;
    const frames = perfBatch.splice(0, perfBatch.length).map((sample) => ({
      frameMs: sample.frameMs,
      jsMs: sample.jsMs,
      renderMs: sample.renderMs,
      panning: sample.panning,
      calls: sample.calls,
      triangles: sample.triangles,
      creatures: sample.creatures,
      flora: sample.flora,
    }));
    postPerf({ type: 'world:perf', frames });
  };

  const summarizePerf = (samples: PerfSample[]) => {
    const pick = (key: 'jsMs' | 'renderMs' | 'frameMs') => {
      const sorted = samples.map((s) => s[key]).sort((a, b) => a - b);
      const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))] ?? 0;
      const mean = sorted.reduce((sum, n) => sum + n, 0) / Math.max(1, sorted.length);
      return { mean, p50: at(50), p95: at(95) };
    };
    const last = samples[samples.length - 1];
    return {
      n: samples.length,
      js: pick('jsMs'),
      render: pick('renderMs'),
      frame: pick('frameMs'),
      calls: last?.calls ?? 0,
      triangles: last?.triangles ?? 0,
      creatures: last?.creatures ?? 0,
      flora: last?.flora ?? 0,
      panning: samples.some((s) => s.panning),
    };
  };

  const tick = () => {
    frame = requestAnimationFrame(tick);
    const now = performance.now();
    const frameMs = lastFrameStamp > 0 ? now - lastFrameStamp : 0;
    lastFrameStamp = now;
    if (paused) return;
    const jsStart = performance.now();
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    if (t - lastClockRefreshSec >= 4) {
      lastClockRefreshSec = t;
      targetAtmosphere = computeAtmosphereTargets(lastSnapshot, {
        previewShowcase: mode === 'preview' && localHourOverride === null,
        nowMs: Date.now(),
        overrideHour: localHourOverride,
      });
    }
    const mark = () => performance.now();
    let cursor = mark();
    controls.update(dt, reduceMotion);
    const cameraMs = mark() - cursor;
    cursor = mark();
    updateAtmosphere(dt);
    const atmoMs = mark() - cursor;
    cursor = mark();
    biome.update(t, reduceMotion);
    const biomeMs = mark() - cursor;
    cursor = mark();
    flora.update(dt, t, reduceMotion);
    const floraMs = mark() - cursor;
    cursor = mark();
    animals.setPinnedEntityId(inspector.getSelectedEntityId());
    camera.updateMatrixWorld();
    viewProjection
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(localRoot.matrixWorld);
    animals.setViewFrustum(viewFrustum.setFromProjectionMatrix(viewProjection));
    animals.update(dt, reduceMotion);
    const animalMs = mark() - cursor;
    cursor = mark();
    inspector.update(dt, reduceMotion);
    places.update(t, reduceMotion);
    const inspectorMs = mark() - cursor;
    const jsMs = performance.now() - jsStart;
    const renderStart = performance.now();
    renderer.render(scene, camera);
    const renderMs = performance.now() - renderStart;
    if (perfEnabled && frameMs > 0) {
      perfSamples.push({
        jsMs,
        renderMs,
        frameMs,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        creatures: animals.getVisibleCount(),
        flora: flora.getVisibleStandCount(),
        panning: controls.isDrivenPan(now),
        cameraMs,
        atmoMs,
        biomeMs,
        floraMs,
        animalMs,
        inspectorMs,
        simMs: (window as Window & { __ecobiteSimMs?: number }).__ecobiteSimMs ?? 0,
        snapMs: (window as Window & { __ecobiteSnapMs?: number }).__ecobiteSnapMs ?? 0,
        snapLand: (window as Window & { __ecobiteSnapParts?: { land: number } }).__ecobiteSnapParts?.land ?? 0,
        snapFlora: (window as Window & { __ecobiteSnapParts?: { flora: number } }).__ecobiteSnapParts?.flora ?? 0,
        snapAnimals: (window as Window & { __ecobiteSnapParts?: { animals: number } }).__ecobiteSnapParts?.animals ?? 0,
      });
      if (perfSamples.length > 180) perfSamples.shift();
      perfBatch.push(perfSamples[perfSamples.length - 1]!);
      if (perfBatch.length >= 24) flushPerfBatch();
      if (now - lastPerfLog > 2000 && perfSamples.length >= 20) {
        lastPerfLog = now;
        flushPerfBatch();
        const summary = summarizePerf(perfSamples);
        console.info(`EcoBitePerf summary ${JSON.stringify(summary)}`);
        postPerf({ type: 'world:perf', summary });
      }
    }
  };
  tick();

  return {
    seed,
    renderer,
    scene,
    camera,
    controls,
    biome,
    flora,
    animals,
    inspector,
    places,
    terrain,
    tileAtScreenCentre,
    drawnGroundAt: (gridX, gridY) => drawnGroundAtTile(terrain, terrain.getSimGrid(), gridX, gridY),
    getAtmosphereState,
    getDayCycleState,
    setLocalHourOverride,
    greyboxLabel,
    applySnapshot,
    setMode,
    getMode: () => mode,
    handleCameraCommand,
    setPerfLogging: (enabled: boolean) => {
      perfEnabled = enabled;
      if (!enabled) {
        perfSamples.length = 0;
        perfBatch.length = 0;
      }
    },
    readPerfSamples: () => perfSamples.slice(),
    setPaused: (value: boolean) => {
      paused = value;
      controls.setEnabled(!value);
      if (!value) clock.start();
    },
    setReduceMotion: (value: boolean) => {
      reduceMotion = value;
    },
    /** Light or dark for the inspector's selection ring. Nothing else in the scene follows the theme. */
    setThemeScheme: (scheme: ColorScheme) => {
      inspector.setScheme(scheme);
    },
    dispose: () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      inspector.dispose();
      places.dispose();
      controls.dispose();
      animals.dispose();
      flora.dispose();
      biome.dispose();
      skyDome.geometry.dispose();
      (skyDome.material as THREE.Material).dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
