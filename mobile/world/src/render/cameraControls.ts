import * as THREE from 'three';

import { WORLD } from './palette';
import { sphereDirectionToCoords } from './sphereMath';
import type { BiomeFocusTarget } from './terrain';

export type CameraMode = 'preview' | 'play';

export type ShellCameraCommand =
  | 'default'
  | 'reset'
  | 'pond'
  | 'lake'
  | 'ocean'
  | 'mountains'
  | 'volcano'
  | 'forest'
  | 'zoomIn'
  | 'zoom_in'
  | 'zoomOut'
  | 'zoom_out'
  | 'focusBiome'
  | 'focus_biome';

export type PatchCameraOptions = {
  sphereRadius: number;
  /** Surface point that defines the home pole on the sphere (world space). */
  patchOrigin: THREE.Vector3;
  /** Initial eye distance above look target. */
  height?: number;
  minZoom?: number;
  maxZoom?: number;
  minPitch?: number;
  maxPitch?: number;
  maxPan?: number;
  mode?: CameraMode;
  /** Coordinate-free 3D unit-sphere height query `(ux, uy, uz) => elevation` in `localRoot` space. */
  getGroundHeightAtLocalDir?: (ux: number, uy: number, uz: number) => number;
  /** Fallback geodesic tangent height query `(x, z) => elevation`. */
  getGroundHeight?: (x: number, z: number) => number;
  /** Optional biome focus pose resolver for HUD biome chips. */
  getBiomeFocusPose?: (biome: BiomeFocusTarget) => {
    panX: number;
    panZ: number;
    height: number;
    yaw: number;
    pitch: number;
  };
  waterLevel?: number;
};

export type CameraPoseState = {
  panX: number;
  panZ: number;
  height: number;
  targetHeight: number;
  yaw: number;
  pitch: number;
  mode: CameraMode;
  /** Unit radial normal `[x, y, z]` of the look-anchor in world space. */
  anchorNormal: [number, number, number];
  /** Cumulative great-circle arc radians panned across the session. */
  greatCircleArcRad: number;
};

type ActivePoint = {
  x: number;
  y: number;
  button?: number;
  orbitModifier?: boolean;
};

const PREVIEW_POSE = {
  panX: -1.5,
  panZ: 2.5,
  height: 15.8,
  yaw: -0.1,
  pitch: 0.34,
};

const DEFAULT_PLAY_POSE = {
  panX: 0.5,
  panZ: 4.5,
  yaw: -0.04,
  pitch: 0.54,
};

/** Minimum radial eye clearance (render units) above sculpted mountain peaks & water. */
export const MIN_CAMERA_TERRAIN_CLEARANCE = 2.2;

function wrapAngleDelta(delta: number): number {
  let a = ((delta + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  if (a === -Math.PI) a = Math.PI;
  return a;
}

/**
 * Great-circle 360° spherical camera controls on an orthonormal tangent frame (`SO(3)` quaternion):
 * - 1-finger drag / primary pointer drag: seamless great-circle panning for 360°, 720°, or unlimited
 *   revolutions in ANY direction (including across poles & antipode) with zero edge clamp or gimbal lock
 * - 2-finger pinch: damped altitude zoom interpolation above terrain/water with mountain-peak clearance
 * - 2-finger twist + midpoint drag: smooth twist-orbit yaw + great-circle pan
 * - `preview` mode: gentle scenic drift for Homescreen
 * - `handleCameraCommand`: supports `'default'`, `'pond'`, `'ocean'`, `'reset'`, `'zoomIn'`, `'zoomOut'`, `'focusBiome'`
 */
export class PatchCameraControls {
  readonly camera: THREE.PerspectiveCamera;

  private readonly sphereRadius: number;
  private readonly homeNormal: THREE.Vector3;
  private readonly homeEast: THREE.Vector3;
  private readonly homeNorth: THREE.Vector3;
  private readonly getGroundHeightAtLocalDir?: (ux: number, uy: number, uz: number) => number;
  private readonly getGroundHeight?: (x: number, z: number) => number;
  private readonly getBiomeFocusPose?: PatchCameraOptions['getBiomeFocusPose'];
  private readonly waterLevel: number;

  private height: number;
  private targetHeight: number;
  private readonly defaultHeight: number;
  private readonly minZoom: number;
  private readonly maxZoom: number;
  private readonly minPitch: number;
  private readonly maxPitch: number;

  /** Active orthonormal tangent-frame rotation on the unit sphere relative to `(homeEast, homeNorth, homeNormal)`. */
  private readonly frameQuat = new THREE.Quaternion();
  private readonly savedPlayQuat = new THREE.Quaternion();
  private readonly transitionFromQuat = new THREE.Quaternion();
  private readonly effQuat = new THREE.Quaternion();
  private readonly deltaQuat = new THREE.Quaternion();

  private yaw: number = DEFAULT_PLAY_POSE.yaw;
  private pitch: number = DEFAULT_PLAY_POSE.pitch;
  private smoothedGroundElev = 0;
  private groundInitialized = false;
  private greatCircleArcRad = 0;

  private savedPlayPose = {
    height: WORLD.cameraHeight as number,
    yaw: DEFAULT_PLAY_POSE.yaw,
    pitch: DEFAULT_PLAY_POSE.pitch,
  };

  private mode: CameraMode = 'play';
  private previewTime = 0;
  private transitionProgress = 1;
  private transitionFrom = {
    height: WORLD.cameraHeight as number,
    yaw: 0,
    pitch: 0.54,
  };

  /** Great-circle tangent glide velocities (render units / sec along local `east` & `north`). */
  private velEast = 0;
  private velNorth = 0;
  private velLogZoom = 0;
  private velYaw = 0;

  private pointers = new Map<number, ActivePoint>();
  private lastTouchStamp = -10_000;
  private lastPinchDist = 0;
  private lastPinchAngle = 0;
  private lastMidX = 0;
  private lastMidY = 0;

  private enabled = true;
  private readonly dom: HTMLElement;
  private readonly lookTarget = new THREE.Vector3();
  private readonly eastVec = new THREE.Vector3();
  private readonly northVec = new THREE.Vector3();
  private readonly normalVec = new THREE.Vector3();
  private readonly offsetVec = new THREE.Vector3();
  private readonly scratchAxis = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    dom: HTMLElement,
    options: PatchCameraOptions,
  ) {
    this.camera = camera;
    this.dom = dom;
    this.sphereRadius = options.sphereRadius;
    this.homeNormal = options.patchOrigin.clone().normalize();
    this.defaultHeight = options.height ?? WORLD.cameraHeight;
    this.height = this.defaultHeight;
    this.targetHeight = this.defaultHeight;
    this.savedPlayPose.height = this.defaultHeight;
    this.minZoom = options.minZoom ?? WORLD.minZoom;
    this.maxZoom = options.maxZoom ?? WORLD.maxZoom;
    this.minPitch = options.minPitch ?? WORLD.minPitch;
    this.maxPitch = options.maxPitch ?? WORLD.maxPitch;
    this.getGroundHeightAtLocalDir = options.getGroundHeightAtLocalDir;
    this.getGroundHeight = options.getGroundHeight;
    this.getBiomeFocusPose = options.getBiomeFocusPose;
    this.waterLevel = options.waterLevel ?? WORLD.waterLevel;

    const worldUp =
      Math.abs(this.homeNormal.y) > 0.9
        ? new THREE.Vector3(1, 0, 0)
        : new THREE.Vector3(0, 1, 0);
    this.homeEast = new THREE.Vector3()
      .crossVectors(worldUp, this.homeNormal)
      .normalize();
    this.homeNorth = new THREE.Vector3()
      .crossVectors(this.homeNormal, this.homeEast)
      .normalize();

    this.setFrameFromCoords(DEFAULT_PLAY_POSE.panX, DEFAULT_PLAY_POSE.panZ, this.frameQuat);
    this.savedPlayQuat.copy(this.frameQuat);

    this.onTouchStart = this.onTouchStart.bind(this);
    this.onTouchMove = this.onTouchMove.bind(this);
    this.onTouchEnd = this.onTouchEnd.bind(this);
    this.onGesturePrevent = this.onGesturePrevent.bind(this);
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onWheel = this.onWheel.bind(this);
    this.onContextMenu = this.onContextMenu.bind(this);

    if (dom.style) {
      dom.style.touchAction = 'none';
      dom.style.userSelect = 'none';
      (dom.style as unknown as Record<string, string>).webkitUserSelect = 'none';
      (dom.style as unknown as Record<string, string>).webkitTouchCallout = 'none';
    }

    dom.addEventListener('touchstart', this.onTouchStart, { passive: false });
    dom.addEventListener('touchmove', this.onTouchMove, { passive: false });
    dom.addEventListener('touchend', this.onTouchEnd, { passive: false });
    dom.addEventListener('touchcancel', this.onTouchEnd, { passive: false });
    dom.addEventListener('gesturestart', this.onGesturePrevent as EventListener, { passive: false });
    dom.addEventListener('gesturechange', this.onGesturePrevent as EventListener, { passive: false });
    dom.addEventListener('gestureend', this.onGesturePrevent as EventListener, { passive: false });

    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);

    if (options.mode === 'preview') {
      this.mode = 'preview';
      this.setFrameFromCoords(PREVIEW_POSE.panX, PREVIEW_POSE.panZ, this.frameQuat);
      this.height = PREVIEW_POSE.height;
      this.targetHeight = PREVIEW_POSE.height;
      this.yaw = PREVIEW_POSE.yaw;
      this.pitch = PREVIEW_POSE.pitch;
    }

    this.apply(true);
  }

  private setFrameFromCoords(panX: number, panZ: number, outQuat: THREE.Quaternion): THREE.Quaternion {
    const d = Math.hypot(panX, panZ);
    if (d < 1e-9) return outQuat.identity();
    const travel = this.scratchDir
      .set(0, 0, 0)
      .addScaledVector(this.homeEast, panX / d)
      .addScaledVector(this.homeNorth, -panZ / d)
      .normalize();
    this.scratchAxis.crossVectors(this.homeNormal, travel).normalize();
    return outQuat.setFromAxisAngle(this.scratchAxis, d / this.sphereRadius).normalize();
  }

  private coordsFromQuat(q: THREE.Quaternion): { panX: number; panZ: number; normal: THREE.Vector3 } {
    const n = this.scratchDir.copy(this.homeNormal).applyQuaternion(q).normalize();
    const ux = n.dot(this.homeEast);
    const uy = n.dot(this.homeNormal);
    const uz = -n.dot(this.homeNorth);
    const { x, z } = sphereDirectionToCoords(ux, uy, uz, this.sphereRadius);
    return { panX: x, panZ: z, normal: n.clone() };
  }

  private sampleGroundAtWorldNormal(worldNormal: THREE.Vector3): number {
    const ux = worldNormal.dot(this.homeEast);
    const uy = worldNormal.dot(this.homeNormal);
    const uz = -worldNormal.dot(this.homeNorth);
    if (this.getGroundHeightAtLocalDir) {
      return this.getGroundHeightAtLocalDir(ux, uy, uz);
    }
    if (this.getGroundHeight) {
      const { x, z } = sphereDirectionToCoords(ux, uy, uz, this.sphereRadius);
      return this.getGroundHeight(x, z);
    }
    return 0;
  }

  /** Active spherical frame rotation relative to `patchOrigin` for sky/sun synchronization. */
  getFrameQuaternion(out = new THREE.Quaternion()): THREE.Quaternion {
    if (this.transitionProgress < 1) {
      const ease = 1 - Math.pow(1 - this.transitionProgress, 3);
      return out.slerpQuaternions(this.transitionFromQuat, this.frameQuat, ease).normalize();
    }
    return out.copy(this.frameQuat);
  }

  /** Unit world-space surface normal of the active look-anchor on the sphere. */
  getAnchorNormal(out = new THREE.Vector3()): THREE.Vector3 {
    const q = this.getFrameQuaternion(this.effQuat);
    return out.copy(this.homeNormal).applyQuaternion(q).normalize();
  }

  setEnabled(value: boolean): void {
    this.enabled = value;
    if (!value) {
      this.pointers.clear();
      this.velEast = 0;
      this.velNorth = 0;
      this.velLogZoom = 0;
      this.velYaw = 0;
    }
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(nextMode: CameraMode, immediate = false): void {
    if (this.mode === nextMode) return;
    this.pointers.clear();
    this.velEast = 0;
    this.velNorth = 0;
    this.velLogZoom = 0;
    this.velYaw = 0;
    this.lastPinchDist = 0;

    if (nextMode === 'preview') {
      this.savedPlayQuat.copy(this.frameQuat);
      this.savedPlayPose = {
        height: this.targetHeight,
        yaw: this.yaw,
        pitch: this.pitch,
      };
      this.mode = 'preview';
      this.previewTime = 0;
      this.setFrameFromCoords(PREVIEW_POSE.panX, PREVIEW_POSE.panZ, this.frameQuat);
      this.height = PREVIEW_POSE.height;
      this.targetHeight = PREVIEW_POSE.height;
      this.yaw = PREVIEW_POSE.yaw;
      this.pitch = PREVIEW_POSE.pitch;
      this.transitionProgress = 1;
      this.apply(true);
      return;
    }

    this.transitionFromQuat.copy(this.frameQuat);
    this.transitionFrom = {
      height: this.height,
      yaw: this.yaw,
      pitch: this.pitch,
    };
    this.mode = 'play';
    this.frameQuat.copy(this.savedPlayQuat);
    this.targetHeight = THREE.MathUtils.clamp(this.savedPlayPose.height, this.minZoom, this.maxZoom);
    this.height = this.targetHeight;
    this.yaw = this.savedPlayPose.yaw;
    this.pitch = THREE.MathUtils.clamp(this.savedPlayPose.pitch, this.minPitch, this.maxPitch);
    this.transitionProgress = immediate ? 1 : 0;
    this.apply(immediate);
  }

  /** Smoothly slerp along a great-circle arc to a target pose (`reset`, `pond`, `ocean`, etc.). */
  transitionToPose(
    target: Partial<Pick<CameraPoseState, 'panX' | 'panZ' | 'height' | 'yaw' | 'pitch'>>,
    immediate = false,
  ): void {
    this.getFrameQuaternion(this.transitionFromQuat);
    this.transitionFrom = {
      height: this.height,
      yaw: this.yaw,
      pitch: this.pitch,
    };
    if (typeof target.panX === 'number' || typeof target.panZ === 'number') {
      const cur = this.coordsFromQuat(this.frameQuat);
      this.setFrameFromCoords(
        typeof target.panX === 'number' ? target.panX : cur.panX,
        typeof target.panZ === 'number' ? target.panZ : cur.panZ,
        this.frameQuat,
      );
    }
    if (typeof target.height === 'number') {
      this.targetHeight = THREE.MathUtils.clamp(target.height, this.minZoom, this.maxZoom);
      if (immediate) this.height = this.targetHeight;
    }
    if (typeof target.yaw === 'number') {
      this.yaw = this.transitionFrom.yaw + wrapAngleDelta(target.yaw - this.transitionFrom.yaw);
    }
    if (typeof target.pitch === 'number') {
      this.pitch = THREE.MathUtils.clamp(target.pitch, this.minPitch, this.maxPitch);
    }
    this.velEast = 0;
    this.velNorth = 0;
    this.velLogZoom = 0;
    this.velYaw = 0;
    this.transitionProgress = immediate ? 1 : 0;
    this.apply(immediate);
  }

  /** Execute `shell:camera` commands (`default`, `pond`, `ocean`, `reset`, `zoomIn`, `zoomOut`, `focusBiome`). */
  handleCameraCommand(
    action: string,
    biome?: BiomeFocusTarget | string,
    immediate = false,
  ): void {
    if (this.mode !== 'play') {
      this.setMode('play', true);
    }
    const act = action.trim();
    const actLower = act.toLowerCase();

    if (act === 'zoomIn' || actLower === 'zoom_in' || actLower === 'zoomin') {
      this.transitionProgress = 1;
      this.zoomByScale(0.76, immediate);
      return;
    }
    if (act === 'zoomOut' || actLower === 'zoom_out' || actLower === 'zoomout') {
      this.transitionProgress = 1;
      this.zoomByScale(1.32, immediate);
      return;
    }
    if (actLower === 'reset' || actLower === 'default') {
      this.transitionToPose(
        {
          panX: DEFAULT_PLAY_POSE.panX,
          panZ: DEFAULT_PLAY_POSE.panZ,
          height: this.defaultHeight,
          yaw: DEFAULT_PLAY_POSE.yaw,
          pitch: DEFAULT_PLAY_POSE.pitch,
        },
        immediate,
      );
      return;
    }

    // Support direct preset names (`'pond'`, `'lake'`, `'ocean'`, `'mountains'`, `'volcano'`, `'forest'`)
    // as well as `action === 'focusBiome' | 'focus_biome'` with `biome`.
    const rawTarget =
      actLower === 'focusbiome' || actLower === 'focus_biome'
        ? (typeof biome === 'string' ? biome.toLowerCase() : 'forest')
        : actLower;

    let targetBiome: BiomeFocusTarget | null = null;
    if (rawTarget === 'pond' || rawTarget === 'lake') targetBiome = 'lake';
    else if (rawTarget === 'ocean' || rawTarget === 'sea') targetBiome = 'ocean';
    else if (rawTarget === 'mountains' || rawTarget === 'mountain') targetBiome = 'mountains';
    else if (rawTarget === 'volcano' || rawTarget === 'lava') targetBiome = 'volcano';
    else if (rawTarget === 'forest') targetBiome = 'forest';

    if (targetBiome) {
      const fallbackPoses: Record<BiomeFocusTarget, { panX: number; panZ: number; height: number; yaw: number; pitch: number }> = {
        forest: { panX: -24, panZ: -6, height: 15.5, yaw: 0.18, pitch: 0.5 },
        lake: { panX: 8.5, panZ: -8, height: 15, yaw: -0.28, pitch: 0.48 },
        pond: { panX: 8.5, panZ: -8, height: 15, yaw: -0.28, pitch: 0.48 },
        ocean: { panX: 40, panZ: 0, height: 15, yaw: -0.28, pitch: 0.48 },
        mountains: { panX: -12, panZ: -32, height: 22, yaw: 0.06, pitch: 0.42 },
        volcano: { panX: -31, panZ: 28, height: 16.5, yaw: 0.42, pitch: 0.52 },
      };
      const pose = this.getBiomeFocusPose
        ? this.getBiomeFocusPose(targetBiome)
        : fallbackPoses[targetBiome];
      this.transitionToPose(pose, immediate);
    }
  }

  getState(): CameraPoseState {
    const q = this.getFrameQuaternion(this.effQuat);
    const { panX, panZ, normal } = this.coordsFromQuat(q);
    return {
      panX,
      panZ,
      height: this.height,
      targetHeight: this.targetHeight,
      yaw: this.yaw,
      pitch: this.pitch,
      mode: this.mode,
      anchorNormal: [normal.x, normal.y, normal.z],
      greatCircleArcRad: this.greatCircleArcRad,
    };
  }

  setPose(partial: Partial<Pick<CameraPoseState, 'panX' | 'panZ' | 'height' | 'yaw' | 'pitch'>>): void {
    if (typeof partial.panX === 'number' || typeof partial.panZ === 'number') {
      const cur = this.coordsFromQuat(this.frameQuat);
      this.setFrameFromCoords(
        typeof partial.panX === 'number' ? partial.panX : cur.panX,
        typeof partial.panZ === 'number' ? partial.panZ : cur.panZ,
        this.frameQuat,
      );
    }
    if (typeof partial.height === 'number') {
      this.targetHeight = THREE.MathUtils.clamp(partial.height, this.minZoom, this.maxZoom);
      this.height = this.targetHeight;
    }
    if (typeof partial.yaw === 'number') this.yaw = partial.yaw;
    if (typeof partial.pitch === 'number') {
      this.pitch = THREE.MathUtils.clamp(partial.pitch, this.minPitch, this.maxPitch);
    }
    this.velEast = 0;
    this.velNorth = 0;
    this.velLogZoom = 0;
    this.velYaw = 0;
    this.transitionProgress = 1;
    this.apply(true);
  }

  /** Rotate `frameQuat` along an exact great-circle geodesic by local tangent `(moveEast, moveNorth)` units. */
  panByTangentDelta(moveEast: number, moveNorth: number): void {
    if (!Number.isFinite(moveEast) || !Number.isFinite(moveNorth)) return;
    const ds = Math.hypot(moveEast, moveNorth);
    if (ds < 1e-9) return;

    const east = this.eastVec.copy(this.homeEast).applyQuaternion(this.frameQuat).normalize();
    const north = this.northVec.copy(this.homeNorth).applyQuaternion(this.frameQuat).normalize();
    const normal = this.normalVec.copy(this.homeNormal).applyQuaternion(this.frameQuat).normalize();

    const travel = this.scratchDir
      .set(0, 0, 0)
      .addScaledVector(east, moveEast / ds)
      .addScaledVector(north, moveNorth / ds)
      .normalize();

    this.scratchAxis.crossVectors(normal, travel).normalize();
    const dTheta = ds / this.sphereRadius;
    this.deltaQuat.setFromAxisAngle(this.scratchAxis, dTheta);
    this.frameQuat.premultiply(this.deltaQuat).normalize();
    this.greatCircleArcRad += Math.abs(dTheta);
    this.apply();
  }

  /** Pan in screen-aligned camera frame (`screenDx`, `screenDy` in CSS pixels) along a great circle. */
  panByScreenDelta(screenDx: number, screenDy: number): { moveEast: number; moveNorth: number } {
    const viewH = Math.max(this.dom.clientHeight || 640, 240);
    const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const unitsPerPx = (2 * this.height * Math.tan(fovRad * 0.5)) / viewH;
    const pitchScale = 1 / Math.max(0.42, Math.sin(this.pitch));

    const moveRight = -screenDx * unitsPerPx;
    const moveForward = screenDy * unitsPerPx * Math.min(pitchScale, 1.85);

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);

    // Camera looks from `(+sinY * east - cosY * north)` toward `(0, 0)`, so forward on screen is `(-sinY * east + cosY * north)`!
    const moveEast = moveRight * cosY - moveForward * sinY;
    const moveNorth = moveRight * sinY + moveForward * cosY;

    this.panByTangentDelta(moveEast, moveNorth);
    return { moveEast, moveNorth };
  }

  /** Zoom by a multiplicative scale factor (`< 1` zooms in, `> 1` zooms out). */
  zoomByScale(scale: number, immediate = true): void {
    if (!Number.isFinite(scale) || scale <= 0) return;
    this.targetHeight = THREE.MathUtils.clamp(
      this.targetHeight * scale,
      this.minZoom,
      this.maxZoom,
    );
    if (immediate) {
      this.height = this.targetHeight;
    } else {
      this.height = THREE.MathUtils.clamp(
        THREE.MathUtils.lerp(this.height, this.targetHeight, 0.58),
        this.minZoom,
        this.maxZoom,
      );
    }
    this.apply();
  }

  /** Orbit camera yaw and pitch in radians. */
  orbitBy(deltaYaw: number, deltaPitch: number): void {
    this.yaw += deltaYaw;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + deltaPitch,
      this.minPitch,
      this.maxPitch,
    );
    this.apply();
  }

  /** Advance smooth great-circle pan inertia, damped pinch-zoom, preview scenic orbit, or transitions. */
  update(dt: number, reduceMotion = false): void {
    const safeDt = Math.min(Math.max(0, dt), 0.1);

    if (this.mode === 'preview') {
      if (!reduceMotion) {
        this.previewTime += safeDt;
        const t = this.previewTime;
        const px = PREVIEW_POSE.panX + Math.sin(t * 0.22) * 3.8;
        const pz = PREVIEW_POSE.panZ + Math.cos(t * 0.16) * 2.0 - 2.0;
        this.setFrameFromCoords(px, pz, this.frameQuat);
        this.yaw = PREVIEW_POSE.yaw + Math.sin(t * 0.18) * 0.12;
        this.pitch = PREVIEW_POSE.pitch + Math.sin(t * 0.27) * 0.022;
        this.height = PREVIEW_POSE.height + Math.cos(t * 0.2) * 0.7;
        this.targetHeight = this.height;
      } else {
        this.setFrameFromCoords(PREVIEW_POSE.panX, PREVIEW_POSE.panZ, this.frameQuat);
        this.yaw = PREVIEW_POSE.yaw;
        this.pitch = PREVIEW_POSE.pitch;
        this.height = PREVIEW_POSE.height;
        this.targetHeight = PREVIEW_POSE.height;
      }
      this.apply(reduceMotion);
      return;
    }

    let dirty = false;

    if (this.transitionProgress < 1) {
      if (reduceMotion) {
        this.transitionProgress = 1;
        this.height = this.targetHeight;
      } else {
        this.transitionProgress = Math.min(1, this.transitionProgress + safeDt * 2.4);
      }
      dirty = true;
    }

    // Damped pinch-zoom height interpolation + post-pinch momentum.
    if (reduceMotion) {
      if (Math.abs(this.height - this.targetHeight) > 1e-5) {
        this.height = this.targetHeight;
        dirty = true;
      }
      this.velEast = 0;
      this.velNorth = 0;
      this.velLogZoom = 0;
      this.velYaw = 0;
    } else {
      if (this.pointers.size === 0 && Math.abs(this.velLogZoom) > 0.005) {
        this.targetHeight = THREE.MathUtils.clamp(
          this.targetHeight * Math.exp(this.velLogZoom * safeDt),
          this.minZoom,
          this.maxZoom,
        );
        this.velLogZoom *= Math.exp(-9.5 * safeDt);
        dirty = true;
      }
      if (Math.abs(this.height - this.targetHeight) > 1e-4) {
        this.height = THREE.MathUtils.damp(this.height, this.targetHeight, 13.5, safeDt);
        dirty = true;
      }
      if (this.pointers.size === 0 && Math.abs(this.velYaw) > 0.003) {
        this.yaw += this.velYaw * safeDt;
        this.velYaw *= Math.exp(-9.0 * safeDt);
        dirty = true;
      }
      if (
        this.pointers.size === 0 &&
        (Math.abs(this.velEast) > 0.01 || Math.abs(this.velNorth) > 0.01)
      ) {
        this.panByTangentDelta(this.velEast * safeDt, this.velNorth * safeDt);
        const decay = Math.exp(-7.2 * safeDt);
        this.velEast *= decay;
        this.velNorth *= decay;
        dirty = false; // panByTangentDelta already called apply()
      }
    }

    // Smooth ground-elevation tracking above sculpted ridges & valleys.
    const anchorNorm = this.getAnchorNormal(this.normalVec);
    const rawGround = Math.max(this.waterLevel, this.sampleGroundAtWorldNormal(anchorNorm));
    if (Math.abs(rawGround - this.smoothedGroundElev) > 1e-3) {
      if (reduceMotion || !this.groundInitialized) {
        this.smoothedGroundElev = rawGround;
      } else {
        this.smoothedGroundElev = Math.max(
          rawGround - 0.35,
          THREE.MathUtils.damp(this.smoothedGroundElev, rawGround, 10.5, safeDt),
        );
      }
      dirty = true;
    }

    if (dirty) {
      this.apply(reduceMotion);
    }
  }

  dispose(): void {
    this.dom.removeEventListener('touchstart', this.onTouchStart);
    this.dom.removeEventListener('touchmove', this.onTouchMove);
    this.dom.removeEventListener('touchend', this.onTouchEnd);
    this.dom.removeEventListener('touchcancel', this.onTouchEnd);
    this.dom.removeEventListener('gesturestart', this.onGesturePrevent as EventListener);
    this.dom.removeEventListener('gesturechange', this.onGesturePrevent as EventListener);
    this.dom.removeEventListener('gestureend', this.onGesturePrevent as EventListener);

    this.dom.removeEventListener('pointerdown', this.onPointerDown);
    this.dom.removeEventListener('pointermove', this.onPointerMove);
    this.dom.removeEventListener('pointerup', this.onPointerUp);
    this.dom.removeEventListener('pointercancel', this.onPointerUp);
    this.dom.removeEventListener('wheel', this.onWheel);
    this.dom.removeEventListener('contextmenu', this.onContextMenu);
    this.pointers.clear();
  }

  /** Recompute camera transform on the 360° sphere with mountain-peak clearance. */
  apply(snapGround = false): void {
    const ease =
      this.transitionProgress < 1
        ? 1 - Math.pow(1 - this.transitionProgress, 3)
        : 1;

    const q = this.getFrameQuaternion(this.effQuat);
    const effHeight =
      ease < 1
        ? THREE.MathUtils.lerp(this.transitionFrom.height, this.targetHeight, ease)
        : this.height;
    const effYaw =
      ease < 1
        ? THREE.MathUtils.lerp(this.transitionFrom.yaw, this.yaw, ease)
        : this.yaw;
    const effPitch =
      ease < 1
        ? THREE.MathUtils.lerp(this.transitionFrom.pitch, this.pitch, ease)
        : this.pitch;

    const normal = this.normalVec.copy(this.homeNormal).applyQuaternion(q).normalize();
    const east = this.eastVec.copy(this.homeEast).applyQuaternion(q).normalize();
    const north = this.northVec.copy(this.homeNorth).applyQuaternion(q).normalize();

    const rawSurfaceElev = Math.max(this.waterLevel, this.sampleGroundAtWorldNormal(normal));
    if (snapGround || !this.groundInitialized) {
      this.smoothedGroundElev = rawSurfaceElev;
      this.groundInitialized = true;
    } else {
      // Never allow look-target to dip deep inside a newly reached mountain peak!
      this.smoothedGroundElev = Math.max(
        rawSurfaceElev - 0.35,
        THREE.MathUtils.lerp(this.smoothedGroundElev, rawSurfaceElev, 0.38),
      );
    }

    this.lookTarget.copy(normal).multiplyScalar(this.sphereRadius + this.smoothedGroundElev);

    const cosP = Math.cos(effPitch);
    const sinP = Math.sin(effPitch);
    this.offsetVec
      .set(0, 0, 0)
      .addScaledVector(east, Math.sin(effYaw) * cosP * effHeight)
      .addScaledVector(north, -Math.cos(effYaw) * cosP * effHeight)
      .addScaledVector(normal, sinP * effHeight);

    this.camera.position.copy(this.lookTarget).add(this.offsetVec);

    // Multi-point eye & near-frustum mountain-peak clearance check on the 3D sphere.
    if (this.getGroundHeightAtLocalDir || this.getGroundHeight) {
      const eyeDir = this.scratchAxis.copy(this.camera.position).normalize();
      let maxGround = Math.max(this.waterLevel, this.sampleGroundAtWorldNormal(eyeDir));
      const padRad = 1.25 / this.sphereRadius;
      for (const [pe, pn] of [[padRad, 0], [-padRad, 0], [0, padRad], [0, -padRad]] as const) {
        const probe = this.scratchDir
          .copy(eyeDir)
          .addScaledVector(east, pe)
          .addScaledVector(north, pn)
          .normalize();
        const g = this.sampleGroundAtWorldNormal(probe);
        if (g > maxGround) maxGround = g;
      }
      const minEyeRadius = this.sphereRadius + maxGround + MIN_CAMERA_TERRAIN_CLEARANCE;
      if (this.camera.position.length() < minEyeRadius) {
        this.camera.position.setLength(minEyeRadius);
      }
    }

    // Align camera `up` with the local radial normal at the camera eye so looking steeply down never flips!
    const eyeUp = this.scratchAxis.copy(this.camera.position).normalize();
    this.camera.up.copy(eyeUp);
    this.camera.lookAt(this.lookTarget);
  }

  private isInteractive(): boolean {
    return this.enabled && this.mode === 'play';
  }

  private onGesturePrevent(event: Event): void {
    if (event.cancelable) event.preventDefault();
  }

  private onContextMenu(event: Event): void {
    event.preventDefault();
  }

  private onTouchStart(event: TouchEvent): void {
    this.lastTouchStamp = performance.now();
    if (!this.isInteractive()) return;
    if (event.cancelable) event.preventDefault();

    this.transitionProgress = 1;
    this.velEast = 0;
    this.velNorth = 0;
    this.velLogZoom = 0;
    this.velYaw = 0;
    this.syncFromTouches(event.touches, true);
  }

  private onTouchMove(event: TouchEvent): void {
    this.lastTouchStamp = performance.now();
    if (!this.isInteractive()) return;
    if (event.cancelable) event.preventDefault();

    this.handleMultiPointMove(event.touches);
  }

  private onTouchEnd(event: TouchEvent): void {
    this.lastTouchStamp = performance.now();
    if (!this.isInteractive()) {
      this.pointers.clear();
      return;
    }
    this.syncFromTouches(event.touches, true);
  }

  private syncFromTouches(touches: TouchList, resetMultiBaseline: boolean): void {
    this.pointers.clear();
    for (let i = 0; i < touches.length; i += 1) {
      const t = touches[i]!;
      this.pointers.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
    if (resetMultiBaseline) {
      this.captureTwoFingerBaseline();
    }
  }

  private handleMultiPointMove(touches: TouchList): void {
    if (touches.length === 1) {
      const t = touches[0]!;
      const prev = this.pointers.get(t.identifier);
      if (prev) {
        const dx = t.clientX - prev.x;
        const dy = t.clientY - prev.y;
        const step = this.panByScreenDelta(dx, dy);
        this.velEast = step.moveEast * 18;
        this.velNorth = step.moveNorth * 18;
      }
      this.pointers.set(t.identifier, { x: t.clientX, y: t.clientY });
      return;
    }

    if (touches.length >= 2) {
      const a = touches[0]!;
      const b = touches[1]!;
      this.pointers.set(a.identifier, { x: a.clientX, y: a.clientY });
      this.pointers.set(b.identifier, { x: b.clientX, y: b.clientY });
      this.applyTwoPointStep(a.clientX, a.clientY, b.clientX, b.clientY);
    }
  }

  private captureTwoFingerBaseline(): void {
    const pts = [...this.pointers.values()];
    if (pts.length >= 2) {
      const a = pts[0]!;
      const b = pts[1]!;
      this.lastPinchDist = Math.hypot(b.x - a.x, b.y - a.y);
      this.lastPinchAngle = Math.atan2(b.y - a.y, b.x - a.x);
      this.lastMidX = (a.x + b.x) * 0.5;
      this.lastMidY = (a.y + b.y) * 0.5;
    } else {
      this.lastPinchDist = 0;
    }
  }

  private applyTwoPointStep(ax: number, ay: number, bx: number, by: number): void {
    const dist = Math.hypot(bx - ax, by - ay);
    const angle = Math.atan2(by - ay, bx - ax);
    const midX = (ax + bx) * 0.5;
    const midY = (ay + by) * 0.5;

    if (this.lastPinchDist > 4 && dist > 4) {
      const logRatio = THREE.MathUtils.clamp(Math.log(this.lastPinchDist / dist), -0.38, 0.38);
      this.targetHeight = THREE.MathUtils.clamp(
        this.targetHeight * Math.exp(logRatio),
        this.minZoom,
        this.maxZoom,
      );
      this.height = THREE.MathUtils.clamp(
        THREE.MathUtils.lerp(this.height, this.targetHeight, 0.62),
        this.minZoom,
        this.maxZoom,
      );
      this.velLogZoom = logRatio * 7.5;

      const dAngle = THREE.MathUtils.clamp(wrapAngleDelta(angle - this.lastPinchAngle), -0.35, 0.35);
      this.yaw += dAngle * 0.85;
      this.velYaw = dAngle * 7.0;

      const midDx = midX - this.lastMidX;
      const midDy = midY - this.lastMidY;
      if (Math.abs(midDx) > 0.01 || Math.abs(midDy) > 0.01) {
        this.panByScreenDelta(midDx, midDy);
      } else {
        this.apply();
      }
    } else {
      this.apply();
    }

    this.lastPinchDist = dist;
    this.lastPinchAngle = angle;
    this.lastMidX = midX;
    this.lastMidY = midY;
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'touch' && performance.now() - this.lastTouchStamp < 500) {
      return;
    }
    if (!this.isInteractive()) return;

    this.transitionProgress = 1;
    this.velEast = 0;
    this.velNorth = 0;
    this.velLogZoom = 0;
    this.velYaw = 0;

    try {
      this.dom.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic PointerEvents or WebKit edge cases may not own active pointerId.
    }

    const orbitModifier =
      event.button === 2 ||
      event.button === 1 ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey;

    this.pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      button: event.button,
      orbitModifier,
    });

    if (this.pointers.size >= 2) {
      this.captureTwoFingerBaseline();
    }
  }

  private onPointerMove(event: PointerEvent): void {
    if (event.pointerType === 'touch' && performance.now() - this.lastTouchStamp < 500) {
      return;
    }
    if (!this.isInteractive()) return;

    const prev = this.pointers.get(event.pointerId);
    if (!prev) return;

    const next: ActivePoint = {
      x: event.clientX,
      y: event.clientY,
      button: prev.button,
      orbitModifier:
        prev.orbitModifier || event.shiftKey || event.altKey || event.ctrlKey,
    };

    if (this.pointers.size === 1) {
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      if (next.orbitModifier) {
        this.orbitBy(-dx * 0.0055, dy * 0.0045);
      } else {
        const step = this.panByScreenDelta(dx, dy);
        this.velEast = step.moveEast * 18;
        this.velNorth = step.moveNorth * 18;
      }
      this.pointers.set(event.pointerId, next);
      return;
    }

    this.pointers.set(event.pointerId, next);
    const pts = [...this.pointers.values()];
    if (pts.length >= 2) {
      this.applyTwoPointStep(pts[0]!.x, pts[0]!.y, pts[1]!.x, pts[1]!.y);
    }
  }

  private onPointerUp(event: PointerEvent): void {
    if (event.pointerType === 'touch' && performance.now() - this.lastTouchStamp < 500) {
      return;
    }
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) {
      this.lastPinchDist = 0;
    } else {
      this.captureTwoFingerBaseline();
    }
  }

  private onWheel(event: WheelEvent): void {
    if (!this.isInteractive()) return;
    if (event.cancelable) event.preventDefault();

    const modeScale =
      event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 240 : 1;
    const rawDeltaY = event.deltaY * modeScale;
    if (!Number.isFinite(rawDeltaY) || Math.abs(rawDeltaY) < 1e-4) return;

    this.transitionProgress = 1;
    const zoomStep = THREE.MathUtils.clamp(
      event.ctrlKey ? rawDeltaY * 0.008 : rawDeltaY * 0.0018,
      -0.35,
      0.35,
    );
    const factor = Math.exp(zoomStep);
    this.velLogZoom = THREE.MathUtils.clamp(zoomStep * 4.0, -2.8, 2.8);
    this.zoomByScale(factor, false);
  }
}

/** Documented camera/sphere ratios for QA & diagnostics. */
export function describeCameraGreybox(
  radius = WORLD.sphereRadius,
  height = WORLD.cameraHeight,
): string {
  return `sphere r=${radius}, camera h=${height}, ratio=${(radius / height).toFixed(1)}:1, FOV=${WORLD.fov}°`;
}
