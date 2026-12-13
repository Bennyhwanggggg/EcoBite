import * as THREE from 'three';

import { CAMERA_TUNING } from './cameraTuning';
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

type Contact = { id: number; x: number; y: number };

/** The ground point a gesture holds: under the finger, or under the midpoint of two. */
type HeldGround = {
  /** Unit direction of the point from the globe centre, and the radius it sits at. */
  anchor: THREE.Vector3;
  anchorRadius: number;
  hasAnchor: boolean;
};

function emptyHold(): HeldGround {
  return { anchor: new THREE.Vector3(), anchorRadius: 0, hasAnchor: false };
}

/** One finger (or the primary mouse button) on the world. */
type DragGesture = {
  id: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  /** False until the finger has travelled the tap slop. Until then the camera does not move. */
  engaged: boolean;
  /** Mouse-only: the drag orbits instead of panning. */
  orbit: boolean;
} & HeldGround;

/** Two fingers on the world. */
type PinchGesture = {
  idA: number;
  idB: number;
  startDist: number;
  startAngle: number;
  startMidX: number;
  startMidY: number;
  lastDist: number;
  lastAngle: number;
  lastMidX: number;
  lastMidY: number;
  /** False until the fingers have spread, closed or travelled past their slop. */
  engaged: boolean;
  twistEngaged: boolean;
} & HeldGround;

/** One step of an engaged one-finger drag, kept to measure the release speed. */
type DragSample = {
  fromMs: number;
  toMs: number;
  dxPx: number;
  dyPx: number;
  east: number;
  north: number;
};

type WebKitGestureEvent = Event & {
  scale?: number;
  rotation?: number;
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
 * Great-circle 360° spherical camera controls on an orthonormal tangent frame (`SO(3)` quaternion).
 * In play mode the camera moves only because of a gesture or a shell camera command:
 * - 1-finger drag: the ground grabbed under the finger stays under it, at every zoom, for
 *   unlimited revolutions in any direction (across poles and the antipode) with no edge clamp.
 *   A touch that travels less than the tap slop does not move the camera.
 * - Lifting a moving finger starts a short glide from the finger's release speed. A finger that
 *   stopped first, a cancelled touch, or a two-finger gesture leaves no glide.
 * - 2 fingers: pinch zooms about the fingers, moving both pans, twisting past a threshold turns.
 * - Mouse wheel and trackpad (desktop preview only): scroll pans, modifier or pinch wheel zooms.
 * - `preview` mode: gentle scenic drift for the title screen.
 * - `handleCameraCommand`: `'default'`, `'pond'`, `'ocean'`, `'reset'`, `'zoomIn'`, `'zoomOut'`, `'focusBiome'`.
 * Tuning lives in `cameraTuning.ts`.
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

  /** Glide after a moving finger lifts (render units / sec along local `east` & `north`). */
  private glideEast = 0;
  private glideNorth = 0;
  private glideStopSpeed = 0;
  private glideElapsedSec = 0;
  private gliding = false;
  /** Zoom and turn carry-over from the wheel and WebKit `GestureEvent` paths only. */
  private velLogZoom = 0;
  private velYaw = 0;

  /** Strictly separated touch vs pointer state so WebKit touch+pointer dispatch order never conflicts. */
  private touchPoints = new Map<number, { x: number; y: number }>();
  private mousePointers = new Map<number, ActivePoint>();
  private hasSeenTouchEvent = false;
  private lastHandledPointerEvent: Event | null = null;

  private drag: DragGesture | null = null;
  private pinch: PinchGesture | null = null;
  private readonly dragSamples: DragSample[] = [];
  /** Time of the last finger movement of an engaged drag. */
  private lastDragMoveMs = 0;
  /** Time of the previous touch or pointer event. */
  private lastInputMs = 0;

  private lastGestureScale = 1;
  private lastGestureRotation = 0;

  private enabled = true;
  private lastDrivenPanMs = -1e9;
  private readonly dom: HTMLElement;
  private readonly hostWin: Window | null;
  private readonly hostDoc: Document | null;
  private readonly lookTarget = new THREE.Vector3();
  private readonly eastVec = new THREE.Vector3();
  private readonly northVec = new THREE.Vector3();
  private readonly normalVec = new THREE.Vector3();
  private readonly offsetVec = new THREE.Vector3();
  private readonly scratchAxis = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly rayOrigin = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  private readonly hitDir = new THREE.Vector3();
  private readonly stepFrom = new THREE.Vector3();
  private readonly stepTo = new THREE.Vector3();
  private readonly solveAxis = new THREE.Vector3();
  private readonly beforeNormal = new THREE.Vector3();
  private readonly beforeEast = new THREE.Vector3();
  private readonly beforeNorth = new THREE.Vector3();
  private readonly afterNormal = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    dom: HTMLElement,
    options: PatchCameraOptions,
  ) {
    this.camera = camera;
    this.dom = dom;
    const ownerDoc = (dom as { ownerDocument?: Document | null }).ownerDocument ?? null;
    const ownerWin = ownerDoc?.defaultView ?? null;
    this.hostWin =
      ownerWin && typeof ownerWin.addEventListener === 'function'
        ? ownerWin
        : typeof window !== 'undefined' && typeof window.addEventListener === 'function'
          ? window
          : null;
    this.hostDoc =
      ownerDoc && typeof ownerDoc.addEventListener === 'function'
        ? ownerDoc
        : typeof document !== 'undefined' && typeof document.addEventListener === 'function'
          ? document
          : null;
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
    this.onTouchCancel = this.onTouchCancel.bind(this);
    this.onInputLost = this.onInputLost.bind(this);
    this.onGestureStart = this.onGestureStart.bind(this);
    this.onGestureChange = this.onGestureChange.bind(this);
    this.onGestureEnd = this.onGestureEnd.bind(this);
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onWheel = this.onWheel.bind(this);
    this.onContextMenu = this.onContextMenu.bind(this);

    if (dom.style) {
      dom.style.touchAction = 'none';
      dom.style.userSelect = 'none';
      (dom.style as unknown as Record<string, string>).overscrollBehavior = 'none';
      (dom.style as unknown as Record<string, string>).webkitUserSelect = 'none';
      (dom.style as unknown as Record<string, string>).webkitTouchCallout = 'none';
    }

    dom.addEventListener('touchstart', this.onTouchStart, { passive: false });
    dom.addEventListener('touchmove', this.onTouchMove, { passive: false });
    dom.addEventListener('touchend', this.onTouchEnd, { passive: false });
    dom.addEventListener('touchcancel', this.onTouchCancel, { passive: false });
    dom.addEventListener('gesturestart', this.onGestureStart as EventListener, { passive: false });
    dom.addEventListener('gesturechange', this.onGestureChange as EventListener, { passive: false });
    dom.addEventListener('gestureend', this.onGestureEnd as EventListener, { passive: false });

    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('lostpointercapture', this.onPointerUp as EventListener);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);

    if (this.hostWin) {
      this.hostWin.addEventListener('pointermove', this.onPointerMove);
      this.hostWin.addEventListener('pointerup', this.onPointerUp);
      this.hostWin.addEventListener('pointercancel', this.onPointerUp);
      this.hostWin.addEventListener('blur', this.onInputLost);
    }
    this.hostDoc?.addEventListener('visibilitychange', this.onInputLost);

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

  private activeInputCount(): number {
    return this.touchPoints.size + this.mousePointers.size;
  }

  private setFrameFromCoords(panX: number, panZ: number, outQuat: THREE.Quaternion): THREE.Quaternion {
    if (!Number.isFinite(panX) || !Number.isFinite(panZ)) return outQuat;
    const d = Math.hypot(panX, panZ);
    if (!Number.isFinite(d) || d < 1e-9) return outQuat.identity();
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
    if (!value) this.dropGestures();
  }

  /** Forget every finger and stop anything still coasting. The camera stays where it is. */
  private dropGestures(): void {
    this.touchPoints.clear();
    this.mousePointers.clear();
    this.drag = null;
    this.pinch = null;
    this.dragSamples.length = 0;
    this.stopCoasting();
  }

  /** After the camera is moved by a command, fingers that are down take hold again where they are. */
  private releaseHeldGround(): void {
    if (this.drag) this.drag.hasAnchor = false;
    if (this.pinch) this.pinch.hasAnchor = false;
  }

  private stopGlide(): void {
    this.gliding = false;
    this.glideEast = 0;
    this.glideNorth = 0;
    this.glideElapsedSec = 0;
  }

  private stopCoasting(): void {
    this.stopGlide();
    this.velLogZoom = 0;
    this.velYaw = 0;
  }

  /** True while the camera is coasting after a finger lifted. */
  isGliding(): boolean {
    return this.gliding;
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(nextMode: CameraMode, immediate = false): void {
    if (this.mode === nextMode) return;
    this.dropGestures();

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
    const hasPanX = typeof target.panX === 'number' && Number.isFinite(target.panX);
    const hasPanZ = typeof target.panZ === 'number' && Number.isFinite(target.panZ);
    if (hasPanX || hasPanZ) {
      const cur = this.coordsFromQuat(this.frameQuat);
      this.setFrameFromCoords(
        hasPanX ? target.panX! : cur.panX,
        hasPanZ ? target.panZ! : cur.panZ,
        this.frameQuat,
      );
    }
    if (typeof target.height === 'number' && Number.isFinite(target.height)) {
      this.targetHeight = THREE.MathUtils.clamp(target.height, this.minZoom, this.maxZoom);
      if (immediate) this.height = this.targetHeight;
    }
    if (typeof target.yaw === 'number' && Number.isFinite(target.yaw)) {
      this.yaw = this.transitionFrom.yaw + wrapAngleDelta(target.yaw - this.transitionFrom.yaw);
    }
    if (typeof target.pitch === 'number' && Number.isFinite(target.pitch)) {
      this.pitch = THREE.MathUtils.clamp(target.pitch, this.minPitch, this.maxPitch);
    }
    this.stopCoasting();
    this.releaseHeldGround();
    this.transitionProgress = immediate ? 1 : 0;
    this.apply(immediate);
  }

  /** Execute `shell:camera` commands (`default`, `pond`, `ocean`, `reset`, `zoomIn`, `zoomOut`, `focusBiome`). */
  handleCameraCommand(
    action: string,
    biome?: BiomeFocusTarget | string,
    immediate = false,
  ): void {
    if (typeof action !== 'string') return;
    if (this.mode !== 'play') {
      this.setMode('play', true);
    }
    const act = action.trim();
    if (!act) return;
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
    if (!partial || typeof partial !== 'object') return;
    const hasPanX = typeof partial.panX === 'number' && Number.isFinite(partial.panX);
    const hasPanZ = typeof partial.panZ === 'number' && Number.isFinite(partial.panZ);
    if (hasPanX || hasPanZ) {
      const cur = this.coordsFromQuat(this.frameQuat);
      this.setFrameFromCoords(
        hasPanX ? partial.panX! : cur.panX,
        hasPanZ ? partial.panZ! : cur.panZ,
        this.frameQuat,
      );
    }
    if (typeof partial.height === 'number' && Number.isFinite(partial.height)) {
      this.targetHeight = THREE.MathUtils.clamp(partial.height, this.minZoom, this.maxZoom);
      this.height = this.targetHeight;
    }
    if (typeof partial.yaw === 'number' && Number.isFinite(partial.yaw)) {
      this.yaw = wrapAngleDelta(partial.yaw);
    }
    if (typeof partial.pitch === 'number' && Number.isFinite(partial.pitch)) {
      this.pitch = THREE.MathUtils.clamp(partial.pitch, this.minPitch, this.maxPitch);
    }
    this.stopCoasting();
    this.releaseHeldGround();
    this.transitionProgress = 1;
    this.apply(true);
  }

  /** True while a finger, wheel, or scripted pan is driving the globe. */
  isDrivenPan(now = typeof performance !== 'undefined' ? performance.now() : 0): boolean {
    return this.activeInputCount() > 0 || now - this.lastDrivenPanMs < 250;
  }

  /** Rotate `frameQuat` along an exact great-circle geodesic by local tangent `(moveEast, moveNorth)` units. */
  panByTangentDelta(moveEast: number, moveNorth: number): void {
    this.lastDrivenPanMs = typeof performance !== 'undefined' ? performance.now() : 0;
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

  private viewRect(): { left: number; top: number; width: number; height: number } {
    const dom = this.dom as { getBoundingClientRect?: () => DOMRect };
    if (typeof dom.getBoundingClientRect === 'function') {
      const r = dom.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) {
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      }
    }
    return {
      left: 0,
      top: 0,
      width: Math.max(this.dom.clientWidth || 390, 1),
      height: Math.max(this.dom.clientHeight || 844, 1),
    };
  }

  /**
   * Ground, in render units, that one CSS pixel covers at the middle of the screen:
   * `across` the view and `along` it (the tilted view stretches the ground along the view).
   */
  getScreenCentreGroundPerPx(): { across: number; along: number } {
    const { height } = this.viewRect();
    const pxAngle = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) * 0.5)) / height;
    const across = this.camera.position.distanceTo(this.lookTarget) * pxAngle;
    return { across, along: across / Math.max(0.2, Math.sin(this.pitch)) };
  }

  /**
   * Pan as if the ground at the middle of the screen were dragged by `(screenDx, screenDy)`
   * CSS pixels. Used by the wheel, by scripted pans, and by a drag whose finger is over the sky.
   */
  panByScreenDelta(screenDx: number, screenDy: number): { moveEast: number; moveNorth: number } {
    if (!Number.isFinite(screenDx) || !Number.isFinite(screenDy)) {
      return { moveEast: 0, moveNorth: 0 };
    }
    const rate = this.getScreenCentreGroundPerPx();
    // Tangent moves are measured on the base sphere; the look target can sit above it.
    const toSphere =
      (this.sphereRadius / Math.max(1, this.lookTarget.length())) * CAMERA_TUNING.drag.groundGain;

    const moveRight = -screenDx * rate.across * toSphere;
    const moveForward = screenDy * rate.along * toSphere;

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);

    const moveEast = moveRight * cosY - moveForward * sinY;
    const moveNorth = moveRight * sinY + moveForward * cosY;

    this.panByTangentDelta(moveEast, moveNorth);
    return { moveEast, moveNorth };
  }

  /**
   * Unit direction, from the globe centre, of the point where the camera's ray through a client
   * point meets the sphere of `radius`. Null when the ray misses it (the finger is over the sky).
   */
  private rayHitDirection(
    clientX: number,
    clientY: number,
    radius: number,
    out: THREE.Vector3,
  ): THREE.Vector3 | null {
    const rect = this.viewRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.camera.updateMatrixWorld();
    const origin = this.rayOrigin.setFromMatrixPosition(this.camera.matrixWorld);
    const dir = this.rayDir.set(ndcX, ndcY, 0.5).unproject(this.camera).sub(origin).normalize();
    const b = origin.dot(dir);
    const disc = b * b - (origin.lengthSq() - radius * radius);
    if (!(disc > 0)) return null;
    const root = Math.sqrt(disc);
    let t = -b - root;
    if (t <= 1e-6) t = -b + root;
    if (!(t > 1e-6)) return null;
    return out.copy(origin).addScaledVector(dir, t).normalize();
  }

  /**
   * Ground drawn at a client point: its unit direction from the globe centre and the radius
   * it sits at (terrain or water level there). Null over the sky.
   */
  groundAtClientPoint(
    clientX: number,
    clientY: number,
  ): { direction: [number, number, number]; radius: number } | null {
    const held = emptyHold();
    this.grabGround(held, clientX, clientY);
    if (!held.hasAnchor) return null;
    return { direction: [held.anchor.x, held.anchor.y, held.anchor.z], radius: held.anchorRadius };
  }

  /** Client point at which a ground point from `groundAtClientPoint` is drawn now. */
  clientPointOfGround(
    direction: readonly [number, number, number],
    radius: number,
  ): { x: number; y: number } {
    const rect = this.viewRect();
    this.camera.updateMatrixWorld();
    const p = this.hitDir
      .set(direction[0], direction[1], direction[2])
      .normalize()
      .multiplyScalar(radius)
      .project(this.camera);
    return {
      x: rect.left + (p.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-p.y * 0.5 + 0.5) * rect.height,
    };
  }

  /** Take hold of the ground under a client point: the terrain there, not the mid-screen level. */
  private grabGround(held: HeldGround, clientX: number, clientY: number): void {
    const lookRadius = this.lookTarget.length();
    let radius = lookRadius;
    if (!this.rayHitDirection(clientX, clientY, radius, held.anchor)) {
      held.hasAnchor = false;
      return;
    }
    // Stay well below the eye so a peak taller than the camera cannot be grabbed from inside.
    const maxRadius = lookRadius + 0.6 * Math.max(0, this.camera.position.length() - lookRadius);
    for (let i = 0; i < 2; i += 1) {
      const ground = Math.max(this.waterLevel, this.sampleGroundAtWorldNormal(held.anchor));
      const next = Math.min(this.sphereRadius + ground, maxRadius);
      if (Math.abs(next - radius) < 1e-3) break;
      if (!this.rayHitDirection(clientX, clientY, next, this.hitDir)) break;
      held.anchor.copy(this.hitDir);
      radius = next;
    }
    held.anchorRadius = radius;
    held.hasAnchor = true;
  }

  /** Largest turn, in radians, a finger step of `px` CSS pixels may ask for at a gain of 1. */
  private maxDragArc(px: number): number {
    const perPx = this.getScreenCentreGroundPerPx().along * CAMERA_TUNING.drag.maxGainVsScreenCentre;
    return (perPx * px) / Math.max(1, this.lookTarget.length());
  }

  /** Turn the globe by `angle` along the great circle that carries direction `from` towards `to`. */
  private turnGlobe(from: THREE.Vector3, to: THREE.Vector3, angle: number, easeGround = true): void {
    this.solveAxis.crossVectors(from, to);
    if (!(angle > 0) || this.solveAxis.lengthSq() < 1e-24) return;
    this.deltaQuat.setFromAxisAngle(this.solveAxis.normalize(), angle);
    this.frameQuat.premultiply(this.deltaQuat).normalize();
    this.greatCircleArcRad += angle;
    this.lastDrivenPanMs = typeof performance !== 'undefined' ? performance.now() : 0;
    this.apply(false, easeGround);
  }

  /**
   * Turn the globe so the held ground point is drawn under a client point again, by at most
   * `maxArcRad`. `held` when it is there, `trailing` when the limit left it short, `miss` when
   * the client point is over the sky.
   */
  private bringHeldGroundUnder(
    held: HeldGround,
    clientX: number,
    clientY: number,
    maxArcRad: number,
    easeGround = true,
  ): 'held' | 'trailing' | 'miss' {
    const hit = this.rayHitDirection(clientX, clientY, held.anchorRadius, this.hitDir);
    if (!hit) return 'miss';
    const wanted = hit.angleTo(held.anchor);
    if (!(wanted > 1e-9)) return 'held';
    this.turnGlobe(hit, held.anchor, Math.min(wanted, maxArcRad), easeGround);
    return wanted > maxArcRad ? 'trailing' : 'held';
  }

  /**
   * Move the ground with a finger that went by `(dx, dy)` to `(x, y)`.
   *
   * The step the finger asks for is read off the camera as it stands, so a finger that does not
   * move never moves the globe. The camera also rises and falls over the terrain, which shifts
   * the picture under the finger; each step may go a little further or shorter than the finger
   * to bring the held ground back under it, never more than `terrainCatchUp` of the step.
   */
  private dragGroundTo(held: HeldGround, x: number, y: number, dx: number, dy: number): void {
    const tune = CAMERA_TUNING.drag;
    if (held.hasAnchor) {
      const from = this.rayHitDirection(x - dx, y - dy, held.anchorRadius, this.stepFrom);
      const to = from && this.rayHitDirection(x, y, held.anchorRadius, this.stepTo);
      if (from && to) {
        const asked = to.angleTo(from);
        const step = Math.min(asked, this.maxDragArc(Math.hypot(dx, dy)));
        if (tune.groundGain === 1 && step === asked) {
          this.turnGlobe(to, from, step);
          this.bringHeldGroundUnder(held, x, y, step * tune.terrainCatchUp, false);
          return;
        }
        // Near the horizon, or at another gain, the held ground is let go and taken up again.
        this.turnGlobe(to, from, step * tune.groundGain);
        this.grabGround(held, x, y);
        return;
      }
    }
    this.panByScreenDelta(dx, dy);
    this.grabGround(held, x, y);
  }

  /** Any change in which fingers are down starts over from where they are now: no jump. */
  private beginGesture(contacts: readonly Contact[], orbit = false): void {
    this.stopCoasting();
    this.dragSamples.length = 0;
    this.drag = null;
    this.pinch = null;
    if (contacts.length === 1) {
      const c = contacts[0]!;
      this.drag = {
        id: c.id,
        startX: c.x,
        startY: c.y,
        lastX: c.x,
        lastY: c.y,
        engaged: false,
        orbit,
        ...emptyHold(),
      };
    } else if (contacts.length >= 2) {
      const a = contacts[0]!;
      const b = contacts[1]!;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5;
      this.pinch = {
        idA: a.id,
        idB: b.id,
        startDist: dist,
        startAngle: angle,
        startMidX: midX,
        startMidY: midY,
        lastDist: dist,
        lastAngle: angle,
        lastMidX: midX,
        lastMidY: midY,
        engaged: false,
        twistEngaged: false,
        ...emptyHold(),
      };
    }
  }

  private moveGesture(contacts: readonly Contact[], prevMs: number, nowMs: number): void {
    if (contacts.length === 1) {
      const c = contacts[0]!;
      if (!this.drag || this.drag.id !== c.id) {
        this.beginGesture(contacts);
        return;
      }
      this.stepDrag(this.drag, c.x, c.y, prevMs, nowMs);
      return;
    }
    if (contacts.length >= 2) {
      const a = contacts[0]!;
      const b = contacts[1]!;
      if (!this.pinch || this.pinch.idA !== a.id || this.pinch.idB !== b.id) {
        this.beginGesture(contacts);
        return;
      }
      this.stepPinch(this.pinch, a, b);
    }
  }

  private endGesture(remaining: readonly Contact[], nowMs: number, cancelled: boolean): void {
    if (remaining.length > 0) {
      this.beginGesture(remaining);
      return;
    }
    const drag = this.drag;
    this.drag = null;
    this.pinch = null;
    if (!cancelled && drag && drag.engaged && !drag.orbit) this.startGlide(nowMs);
    this.dragSamples.length = 0;
  }

  private stepDrag(drag: DragGesture, x: number, y: number, prevMs: number, nowMs: number): void {
    let fromMs = prevMs;
    if (!drag.engaged) {
      const slop = CAMERA_TUNING.tapSlopPx;
      if (Math.hypot(x - drag.startX, y - drag.startY) < slop) {
        drag.lastX = x;
        drag.lastY = y;
        return;
      }
      // The drag starts where the finger left the tap slop, so nothing before that is replayed.
      const px = drag.lastX - drag.startX;
      const py = drag.lastY - drag.startY;
      const dx = x - drag.lastX;
      const dy = y - drag.lastY;
      const dd = dx * dx + dy * dy;
      const pd = px * dx + py * dy;
      const k =
        dd > 1e-12
          ? THREE.MathUtils.clamp(
              (-pd + Math.sqrt(Math.max(0, pd * pd - dd * (px * px + py * py - slop * slop)))) / dd,
              0,
              1,
            )
          : 1;
      drag.engaged = true;
      drag.lastX += dx * k;
      drag.lastY += dy * k;
      fromMs = prevMs + (nowMs - prevMs) * k;
      this.lastDragMoveMs = fromMs;
      this.transitionProgress = 1;
      this.apply();
      if (!drag.orbit) this.grabGround(drag, drag.lastX, drag.lastY);
    }

    const dx = x - drag.lastX;
    const dy = y - drag.lastY;
    if (dx === 0 && dy === 0) return;
    drag.lastX = x;
    drag.lastY = y;
    this.lastDragMoveMs = nowMs;

    if (drag.orbit) {
      this.orbitBy(-dx * 0.0055, dy * 0.0045);
      return;
    }

    const normal = this.beforeNormal.copy(this.homeNormal).applyQuaternion(this.frameQuat);
    const east = this.beforeEast.copy(this.homeEast).applyQuaternion(this.frameQuat);
    const north = this.beforeNorth.copy(this.homeNorth).applyQuaternion(this.frameQuat);
    this.dragGroundTo(drag, x, y, dx, dy);
    const moved = this.afterNormal.copy(this.homeNormal).applyQuaternion(this.frameQuat).sub(normal);

    const samples = this.dragSamples;
    samples.push({
      fromMs,
      toMs: nowMs,
      dxPx: dx,
      dyPx: dy,
      east: moved.dot(east) * this.sphereRadius,
      north: moved.dot(north) * this.sphereRadius,
    });
    while (samples.length > 1 && samples[0]!.toMs < nowMs - 400) samples.shift();
  }

  private stepPinch(pinch: PinchGesture, a: Contact, b: Contact): void {
    const tune = CAMERA_TUNING.pinch;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const midX = (a.x + b.x) * 0.5;
    const midY = (a.y + b.y) * 0.5;
    const twisted = Math.abs(wrapAngleDelta(angle - pinch.startAngle)) >= tune.twistSlopRad;

    if (!pinch.engaged) {
      const spread = Math.abs(dist - pinch.startDist);
      const travel = Math.hypot(midX - pinch.startMidX, midY - pinch.startMidY);
      if (spread < tune.zoomSlopPx && travel < CAMERA_TUNING.tapSlopPx && !twisted) return;
      pinch.engaged = true;
      pinch.twistEngaged = twisted;
      pinch.lastDist = dist;
      pinch.lastAngle = angle;
      pinch.lastMidX = midX;
      pinch.lastMidY = midY;
      this.transitionProgress = 1;
      // A zoom still easing from a HUD button stops where it is: the fingers own the zoom now.
      this.targetHeight = this.height;
      this.apply();
      this.grabGround(pinch, midX, midY);
      return;
    }

    let zoomed = 0;
    if (pinch.lastDist > 4 && dist > 4) {
      const logRatio = THREE.MathUtils.clamp(Math.log(pinch.lastDist / dist), -0.38, 0.38);
      const before = this.targetHeight;
      this.targetHeight = THREE.MathUtils.clamp(
        this.targetHeight * Math.exp(logRatio),
        this.minZoom,
        this.maxZoom,
      );
      this.height = this.targetHeight;
      zoomed = Math.abs(Math.log(this.targetHeight / before));
    }

    let turned = 0;
    if (pinch.twistEngaged) {
      const dAngle = THREE.MathUtils.clamp(wrapAngleDelta(angle - pinch.lastAngle), -0.35, 0.35);
      this.yaw += dAngle * tune.twistGain;
      turned = Math.abs(dAngle);
    } else if (twisted) {
      pinch.twistEngaged = true;
    }

    const dMidX = midX - pinch.lastMidX;
    const dMidY = midY - pinch.lastMidY;
    pinch.lastDist = dist;
    pinch.lastAngle = angle;
    pinch.lastMidX = midX;
    pinch.lastMidY = midY;
    this.apply();

    if (pinch.hasAnchor) {
      // Zooming or turning about fingers away from mid-screen has to move the globe as well.
      const reach = pinch.anchor.angleTo(
        this.afterNormal.copy(this.homeNormal).applyQuaternion(this.frameQuat),
      );
      const maxArc =
        this.maxDragArc(Math.hypot(dMidX, dMidY)) * (1 + CAMERA_TUNING.drag.terrainCatchUp) +
        (zoomed + turned) * reach * 1.5;
      const outcome = this.bringHeldGroundUnder(pinch, midX, midY, maxArc, false);
      if (outcome === 'held') return;
      if (outcome === 'miss') this.panByScreenDelta(dMidX, dMidY);
    } else {
      this.panByScreenDelta(dMidX, dMidY);
    }
    this.grabGround(pinch, midX, midY);
  }

  /** A finger that lifts while still moving leaves a short glide at its own release speed. */
  private startGlide(releaseMs: number): void {
    const tune = CAMERA_TUNING.glide;
    const samples = this.dragSamples;
    if (samples.length === 0) return;
    if (releaseMs - this.lastDragMoveMs > tune.stillBeforeLiftMs) return;

    const windowStart = releaseMs - tune.velocityWindowMs;
    let dxPx = 0;
    let dyPx = 0;
    let east = 0;
    let north = 0;
    let fromMs = releaseMs;
    for (let i = samples.length - 1; i >= 0; i -= 1) {
      const s = samples[i]!;
      if (s.toMs <= windowStart) break;
      dxPx += s.dxPx;
      dyPx += s.dyPx;
      east += s.east;
      north += s.north;
      fromMs = s.fromMs;
    }
    // Never shorter than one 60 Hz frame, so a lone sample cannot read as a fast flick.
    const spanSec = Math.max(releaseMs - fromMs, 16) / 1000;
    const fingerSpeed = Math.hypot(dxPx, dyPx) / spanSec;
    const groundSpeed = Math.hypot(east, north) / spanSec;
    if (!(fingerSpeed >= tune.minReleaseSpeedPxPerSec) || !(groundSpeed > 1e-6)) return;

    const carry = tune.carry * Math.min(1, tune.maxReleaseSpeedPxPerSec / fingerSpeed);
    this.glideEast = (east / spanSec) * carry;
    this.glideNorth = (north / spanSec) * carry;
    this.glideStopSpeed = tune.stopSpeedPxPerSec * (groundSpeed / fingerSpeed);
    this.glideElapsedSec = 0;
    this.gliding = true;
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
    if (!Number.isFinite(deltaYaw) || !Number.isFinite(deltaPitch)) return;
    this.yaw = wrapAngleDelta(this.yaw + deltaYaw);
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + deltaPitch,
      this.minPitch,
      this.maxPitch,
    );
    this.apply();
  }

  /** Advance smooth great-circle pan inertia, damped pinch-zoom, preview scenic orbit, or transitions. */
  update(dt: number, reduceMotion = false): void {
    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(0, dt), 0.1) : 0;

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

    if (reduceMotion) {
      if (Math.abs(this.height - this.targetHeight) > 1e-5) {
        this.height = this.targetHeight;
        dirty = true;
      }
      this.stopCoasting();
    } else {
      const handsOff = this.activeInputCount() === 0;
      if (handsOff && Math.abs(this.velLogZoom) > 0.005) {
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
      if (handsOff && Math.abs(this.velYaw) > 0.003) {
        this.yaw += this.velYaw * safeDt;
        this.velYaw *= Math.exp(-9.0 * safeDt);
        dirty = true;
      }
      if (this.gliding) {
        const tune = CAMERA_TUNING.glide;
        if (!handsOff) {
          this.stopGlide();
        } else {
          // Exact distance of an exponentially slowing glide over this frame, at any frame rate.
          const decay = Math.exp(-tune.decayPerSec * safeDt);
          const travel = (1 - decay) / tune.decayPerSec;
          this.panByTangentDelta(this.glideEast * travel, this.glideNorth * travel);
          this.glideEast *= decay;
          this.glideNorth *= decay;
          this.glideElapsedSec += safeDt;
          if (
            Math.hypot(this.glideEast, this.glideNorth) < this.glideStopSpeed ||
            this.glideElapsedSec * 1000 >= tune.maxDurationMs
          ) {
            this.stopGlide();
          }
        }
      }
    }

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
    this.dom.removeEventListener('touchcancel', this.onTouchCancel);
    this.dom.removeEventListener('gesturestart', this.onGestureStart as EventListener);
    this.dom.removeEventListener('gesturechange', this.onGestureChange as EventListener);
    this.dom.removeEventListener('gestureend', this.onGestureEnd as EventListener);

    this.dom.removeEventListener('pointerdown', this.onPointerDown);
    this.dom.removeEventListener('pointermove', this.onPointerMove);
    this.dom.removeEventListener('pointerup', this.onPointerUp);
    this.dom.removeEventListener('pointercancel', this.onPointerUp);
    this.dom.removeEventListener('lostpointercapture', this.onPointerUp as EventListener);
    this.dom.removeEventListener('wheel', this.onWheel);
    this.dom.removeEventListener('contextmenu', this.onContextMenu);

    if (this.hostWin) {
      this.hostWin.removeEventListener('pointermove', this.onPointerMove);
      this.hostWin.removeEventListener('pointerup', this.onPointerUp);
      this.hostWin.removeEventListener('pointercancel', this.onPointerUp);
      this.hostWin.removeEventListener('blur', this.onInputLost);
    }
    this.hostDoc?.removeEventListener('visibilitychange', this.onInputLost);

    this.dropGestures();
  }

  /**
   * Recompute camera transform on the 360° sphere with mountain-peak clearance. `easeGround`
   * false leaves the camera's height over the terrain as it is, bar the floor that keeps it
   * out of the ground.
   */
  apply(snapGround = false, easeGround = true): void {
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
      this.smoothedGroundElev = Math.max(
        rawSurfaceElev - 0.35,
        easeGround
          ? THREE.MathUtils.lerp(this.smoothedGroundElev, rawSurfaceElev, 0.38)
          : this.smoothedGroundElev,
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

    const eyeUp = this.scratchAxis.copy(this.camera.position).normalize();
    this.camera.up.copy(eyeUp);
    this.camera.lookAt(this.lookTarget);
  }

  private isInteractive(): boolean {
    return this.enabled && this.mode === 'play';
  }

  private onGestureStart(event: WebKitGestureEvent): void {
    if (event.cancelable) event.preventDefault();
    this.lastGestureScale = typeof event.scale === 'number' && event.scale > 0 ? event.scale : 1;
    this.lastGestureRotation = typeof event.rotation === 'number' ? event.rotation : 0;
  }

  private onGestureChange(event: WebKitGestureEvent): void {
    if (event.cancelable) event.preventDefault();
    // On a touch screen the touch events carry the pinch; these are for the desktop trackpad.
    if (!this.isInteractive() || this.hasSeenTouchEvent) return;

    const scale = typeof event.scale === 'number' && event.scale > 0 ? event.scale : 1;
    if (this.lastGestureScale > 0 && Math.abs(scale - this.lastGestureScale) > 1e-4) {
      this.transitionProgress = 1;
      const logRatio = THREE.MathUtils.clamp(Math.log(this.lastGestureScale / scale), -0.35, 0.35);
      this.velLogZoom = logRatio * 5.0;
      this.zoomByScale(Math.exp(logRatio), false);
      this.lastGestureScale = scale;
    }

    if (typeof event.rotation === 'number' && Number.isFinite(event.rotation)) {
      const dDeg = event.rotation - this.lastGestureRotation;
      this.lastGestureRotation = event.rotation;
      if (Math.abs(dDeg) > 0.05 && Math.abs(dDeg) < 45) {
        this.yaw += THREE.MathUtils.degToRad(dDeg) * 0.85;
        this.apply();
      }
    }
  }

  private onGestureEnd(event: WebKitGestureEvent): void {
    if (event.cancelable) event.preventDefault();
    this.lastGestureScale = 1;
    this.lastGestureRotation = 0;
  }

  private onContextMenu(event: Event): void {
    event.preventDefault();
  }

  /** Event time on the page clock. Falls back to now when the browser stamps events otherwise. */
  private eventTimeMs(event: Event): number {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const stamp = event.timeStamp;
    return typeof stamp === 'number' && Number.isFinite(stamp) && stamp > 0 && Math.abs(now - stamp) < 2000
      ? stamp
      : now;
  }

  /** Mirror the fingers the browser reports. Sorted by id so their order never matters. */
  private syncFromTouches(touches: TouchList): Contact[] {
    this.touchPoints.clear();
    const contacts: Contact[] = [];
    for (let i = 0; i < touches.length; i += 1) {
      const t = touches[i]!;
      if (!Number.isFinite(t.clientX) || !Number.isFinite(t.clientY)) continue;
      this.touchPoints.set(t.identifier, { x: t.clientX, y: t.clientY });
      contacts.push({ id: t.identifier, x: t.clientX, y: t.clientY });
    }
    return contacts.sort((p, q) => p.id - q.id);
  }

  private pointerContacts(): Contact[] {
    const contacts: Contact[] = [];
    for (const [id, p] of this.mousePointers) contacts.push({ id, x: p.x, y: p.y });
    return contacts;
  }

  private onTouchStart(event: TouchEvent): void {
    this.hasSeenTouchEvent = true;
    this.mousePointers.clear();
    if (!this.isInteractive()) return;
    if (event.cancelable) event.preventDefault();

    this.lastInputMs = this.eventTimeMs(event);
    this.beginGesture(this.syncFromTouches(event.touches));
  }

  private onTouchMove(event: TouchEvent): void {
    this.hasSeenTouchEvent = true;
    if (!this.isInteractive()) return;
    if (event.cancelable) event.preventDefault();

    const nowMs = this.eventTimeMs(event);
    this.moveGesture(this.syncFromTouches(event.touches), this.lastInputMs, nowMs);
    this.lastInputMs = nowMs;
  }

  private onTouchEnd(event: TouchEvent): void {
    this.releaseTouches(event, false);
  }

  /** The system took the touch away (a sheet, a system gesture): it leaves no glide. */
  private onTouchCancel(event: TouchEvent): void {
    this.releaseTouches(event, true);
  }

  private releaseTouches(event: TouchEvent, cancelled: boolean): void {
    this.hasSeenTouchEvent = true;
    if (!this.isInteractive()) {
      this.dropGestures();
      return;
    }
    const nowMs = this.eventTimeMs(event);
    this.endGesture(this.syncFromTouches(event.touches), nowMs, cancelled);
    this.lastInputMs = nowMs;
  }

  /** The page lost focus or was hidden, so a lift may never arrive: let go of everything. */
  private onInputLost(event: Event): void {
    if (event.type === 'visibilitychange' && this.hostDoc?.visibilityState !== 'hidden') return;
    this.dropGestures();
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'touch' && this.hasSeenTouchEvent) {
      return;
    }
    if (!this.isInteractive()) return;

    if (event.pointerType !== 'touch') {
      try {
        this.dom.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic PointerEvents or WebKit edge cases may not own active pointerId.
      }
    }

    const orbitModifier =
      event.button === 2 ||
      event.button === 1 ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey;

    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) {
      return;
    }

    this.mousePointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      button: event.button,
      orbitModifier,
    });

    this.lastInputMs = this.eventTimeMs(event);
    this.beginGesture(this.pointerContacts(), orbitModifier);
  }

  private onPointerMove(event: PointerEvent): void {
    if (this.lastHandledPointerEvent === event) return;
    this.lastHandledPointerEvent = event;

    if (event.pointerType === 'touch' && this.hasSeenTouchEvent) {
      return;
    }
    if (!this.isInteractive()) return;

    const prev = this.mousePointers.get(event.pointerId);
    if (!prev) return;
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) {
      return;
    }

    const orbitModifier = Boolean(
      prev.orbitModifier || event.shiftKey || event.altKey || event.ctrlKey,
    );
    this.mousePointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      button: prev.button,
      orbitModifier,
    });
    if (this.drag && this.drag.id === event.pointerId) this.drag.orbit = orbitModifier;

    const nowMs = this.eventTimeMs(event);
    this.moveGesture(this.pointerContacts(), this.lastInputMs, nowMs);
    this.lastInputMs = nowMs;
  }

  private onPointerUp(event: PointerEvent): void {
    if (this.lastHandledPointerEvent === event) return;
    this.lastHandledPointerEvent = event;

    if (event.pointerType === 'touch' && this.hasSeenTouchEvent) {
      return;
    }
    const hadPointer = this.mousePointers.delete(event.pointerId);
    if (!hadPointer) return;

    const nowMs = this.eventTimeMs(event);
    this.endGesture(this.pointerContacts(), nowMs, event.type !== 'pointerup');
    this.lastInputMs = nowMs;
  }

  private onWheel(event: WheelEvent): void {
    if (!this.isInteractive()) return;
    if (event.cancelable) event.preventDefault();

    const modeScale =
      event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? 240 : 1;
    const rawDeltaX = (Number.isFinite(event.deltaX) ? event.deltaX : 0) * modeScale;
    const rawDeltaY = (Number.isFinite(event.deltaY) ? event.deltaY : 0) * modeScale;

    this.transitionProgress = 1;

    // Trackpad pinch-zoom (`ctrlKey === true`) or modifier+wheel (`metaKey` / `altKey`) zooms altitude.
    if (event.ctrlKey || event.metaKey || event.altKey) {
      if (Math.abs(rawDeltaY) < 1e-4) return;
      const zoomStep = THREE.MathUtils.clamp(
        event.ctrlKey ? rawDeltaY * 0.0085 : rawDeltaY * 0.0028,
        -0.35,
        0.35,
      );
      const factor = Math.exp(zoomStep);
      this.velLogZoom = THREE.MathUtils.clamp(zoomStep * 4.0, -2.8, 2.8);
      this.zoomByScale(factor, false);
      return;
    }

    // Trackpad scroll and the mouse wheel pan the ground at mid-screen by the scroll distance.
    const effDx = event.shiftKey && Math.abs(rawDeltaX) < 1e-3 ? rawDeltaY : rawDeltaX;
    const effDy = event.shiftKey && Math.abs(rawDeltaX) < 1e-3 ? 0 : rawDeltaY;
    if (Math.abs(effDx) < 1e-4 && Math.abs(effDy) < 1e-4) return;

    this.stopGlide();
    this.panByScreenDelta(-effDx, -effDy);
  }
}

/** Documented camera/sphere ratios for QA & diagnostics. */
export function describeCameraGreybox(
  radius = WORLD.sphereRadius,
  height = WORLD.cameraHeight,
): string {
  return `sphere r=${radius}, camera h=${height}, ratio=${(radius / height).toFixed(1)}:1, FOV=${WORLD.fov}°`;
}
