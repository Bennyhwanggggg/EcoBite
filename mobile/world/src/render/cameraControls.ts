import * as THREE from 'three';

import { WORLD } from './palette';
import type { BiomeFocusTarget } from './terrain';

export type CameraMode = 'preview' | 'play';

export type ShellCameraCommand =
  | 'reset'
  | 'zoomIn'
  | 'zoom_in'
  | 'zoomOut'
  | 'zoom_out'
  | 'focusBiome'
  | 'focus_biome';

export type PatchCameraOptions = {
  sphereRadius: number;
  /** Surface point that defines the playable patch pole (world space). */
  patchOrigin: THREE.Vector3;
  /** Initial eye distance above look target. */
  height?: number;
  minZoom?: number;
  maxZoom?: number;
  minPitch?: number;
  maxPitch?: number;
  maxPan?: number;
  mode?: CameraMode;
  /** Optional terrain height query `(x, z) => elevation` so camera glides over mountains without clipping. */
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
  yaw: number;
  pitch: number;
  mode: CameraMode;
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

/**
 * Mobile WebView + desktop camera controls constrained to a wide spherical patch:
 * - 1-finger drag (or primary mouse drag): yaw-aware pan/roam across the sphere surface with inertia
 * - 2-finger pinch: smooth zoom from close-up animal inspection to wide mountain-to-sea vista
 * - 2-finger twist + midpoint drag (or right-drag / Shift+drag): orbit yaw/pitch + pan
 * - `preview` mode: gentle cinematic drift framing mountains + lake + forest + meadow for Homescreen
 * - `handleCameraCommand`: native handling for HUD `+`, `−`, `Reset`, and biome focus chips
 */
export class PatchCameraControls {
  readonly camera: THREE.PerspectiveCamera;

  private readonly sphereRadius: number;
  private readonly patchOrigin: THREE.Vector3;
  private readonly patchNormal: THREE.Vector3;
  private readonly tangentEast: THREE.Vector3;
  private readonly tangentNorth: THREE.Vector3;
  private readonly getGroundHeight?: (x: number, z: number) => number;
  private readonly getBiomeFocusPose?: PatchCameraOptions['getBiomeFocusPose'];
  private readonly waterLevel: number;

  private height: number;
  private readonly defaultHeight: number;
  private readonly minZoom: number;
  private readonly maxZoom: number;
  private readonly minPitch: number;
  private readonly maxPitch: number;
  private readonly maxPan: number;

  /** Look-at coordinates in local patch frame (`+X` = east, `-Z` = north). */
  private panX: number = DEFAULT_PLAY_POSE.panX;
  private panZ: number = DEFAULT_PLAY_POSE.panZ;
  private yaw: number = DEFAULT_PLAY_POSE.yaw;
  private pitch: number = DEFAULT_PLAY_POSE.pitch;

  /** Saved play pose when switching to preview and back. */
  private savedPlayPose: {
    panX: number;
    panZ: number;
    height: number;
    yaw: number;
    pitch: number;
  } = {
    panX: DEFAULT_PLAY_POSE.panX,
    panZ: DEFAULT_PLAY_POSE.panZ,
    height: WORLD.cameraHeight,
    yaw: DEFAULT_PLAY_POSE.yaw,
    pitch: DEFAULT_PLAY_POSE.pitch,
  };

  private mode: CameraMode = 'play';
  private previewTime = 0;
  private transitionProgress = 1;
  private transitionFrom = {
    panX: 0,
    panZ: 0,
    height: WORLD.cameraHeight as number,
    yaw: 0,
    pitch: 0.54,
  };

  /** Glide velocity in patch units / sec after lifting 1-finger pan. */
  private velPanX = 0;
  private velPanZ = 0;

  private pointers = new Map<number, ActivePoint>();
  private lastTouchStamp = -10_000;
  private lastPinchDist = 0;
  private lastPinchAngle = 0;
  private lastMidX = 0;
  private lastMidY = 0;

  private enabled = true;
  private readonly dom: HTMLElement;
  private readonly lookTarget = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly eastVec = new THREE.Vector3();
  private readonly northVec = new THREE.Vector3();
  private readonly offsetVec = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    dom: HTMLElement,
    options: PatchCameraOptions,
  ) {
    this.camera = camera;
    this.dom = dom;
    this.sphereRadius = options.sphereRadius;
    this.patchOrigin = options.patchOrigin.clone();
    this.patchNormal = this.patchOrigin.clone().normalize();
    this.defaultHeight = options.height ?? WORLD.cameraHeight;
    this.height = this.defaultHeight;
    this.savedPlayPose.height = this.defaultHeight;
    this.minZoom = options.minZoom ?? WORLD.minZoom;
    this.maxZoom = options.maxZoom ?? WORLD.maxZoom;
    this.minPitch = options.minPitch ?? WORLD.minPitch;
    this.maxPitch = options.maxPitch ?? WORLD.maxPitch;
    this.maxPan = options.maxPan ?? WORLD.maxPan;
    this.getGroundHeight = options.getGroundHeight;
    this.getBiomeFocusPose = options.getBiomeFocusPose;
    this.waterLevel = options.waterLevel ?? WORLD.waterLevel;

    const worldUp =
      Math.abs(this.patchNormal.y) > 0.9
        ? new THREE.Vector3(1, 0, 0)
        : new THREE.Vector3(0, 1, 0);
    this.tangentEast = new THREE.Vector3()
      .crossVectors(worldUp, this.patchNormal)
      .normalize();
    this.tangentNorth = new THREE.Vector3()
      .crossVectors(this.patchNormal, this.tangentEast)
      .normalize();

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
    dom.addEventListener('gesturestart', this.onGesturePrevent as EventListener, {
      passive: false,
    });
    dom.addEventListener('gesturechange', this.onGesturePrevent as EventListener, {
      passive: false,
    });
    dom.addEventListener('gestureend', this.onGesturePrevent as EventListener, {
      passive: false,
    });

    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);

    if (options.mode === 'preview') {
      this.mode = 'preview';
      this.panX = PREVIEW_POSE.panX;
      this.panZ = PREVIEW_POSE.panZ;
      this.height = PREVIEW_POSE.height;
      this.yaw = PREVIEW_POSE.yaw;
      this.pitch = PREVIEW_POSE.pitch;
    }

    this.apply();
  }

  setEnabled(value: boolean): void {
    this.enabled = value;
    if (!value) {
      this.pointers.clear();
      this.velPanX = 0;
      this.velPanZ = 0;
    }
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(nextMode: CameraMode, immediate = false): void {
    if (this.mode === nextMode) return;
    this.pointers.clear();
    this.velPanX = 0;
    this.velPanZ = 0;
    this.lastPinchDist = 0;

    if (nextMode === 'preview') {
      this.savedPlayPose = {
        panX: this.panX,
        panZ: this.panZ,
        height: this.height,
        yaw: this.yaw,
        pitch: this.pitch,
      };
      this.mode = 'preview';
      this.previewTime = 0;
      this.panX = PREVIEW_POSE.panX;
      this.panZ = PREVIEW_POSE.panZ;
      this.height = PREVIEW_POSE.height;
      this.yaw = PREVIEW_POSE.yaw;
      this.pitch = PREVIEW_POSE.pitch;
      this.transitionProgress = 1;
      this.apply();
      return;
    }

    this.transitionFrom = {
      panX: this.panX,
      panZ: this.panZ,
      height: this.height,
      yaw: this.yaw,
      pitch: this.pitch,
    };
    this.mode = 'play';
    this.panX = this.savedPlayPose.panX;
    this.panZ = this.savedPlayPose.panZ;
    this.height = THREE.MathUtils.clamp(
      this.savedPlayPose.height,
      this.minZoom,
      this.maxZoom,
    );
    this.yaw = this.savedPlayPose.yaw;
    this.pitch = THREE.MathUtils.clamp(
      this.savedPlayPose.pitch,
      this.minPitch,
      this.maxPitch,
    );
    this.transitionProgress = immediate ? 1 : 0;
    this.apply();
  }

  /** Smoothly transition to a target pose (used by `reset` and `focusBiome` HUD controls). */
  transitionToPose(
    target: Partial<Omit<CameraPoseState, 'mode'>>,
    immediate = false,
  ): void {
    this.transitionFrom = {
      panX: this.panX,
      panZ: this.panZ,
      height: this.height,
      yaw: this.yaw,
      pitch: this.pitch,
    };
    if (typeof target.panX === 'number') this.panX = target.panX;
    if (typeof target.panZ === 'number') this.panZ = target.panZ;
    this.clampPan();
    if (typeof target.height === 'number') {
      this.height = THREE.MathUtils.clamp(target.height, this.minZoom, this.maxZoom);
    }
    if (typeof target.yaw === 'number') this.yaw = target.yaw;
    if (typeof target.pitch === 'number') {
      this.pitch = THREE.MathUtils.clamp(target.pitch, this.minPitch, this.maxPitch);
    }
    this.velPanX = 0;
    this.velPanZ = 0;
    this.transitionProgress = immediate ? 1 : 0;
    this.apply();
  }

  /** Execute `shell:camera` commands from RN HUD (`zoomIn`, `zoomOut`, `reset`, `focusBiome`). */
  handleCameraCommand(
    action: string,
    biome?: BiomeFocusTarget,
    immediate = false,
  ): void {
    if (this.mode !== 'play') {
      this.setMode('play', true);
    }
    if (action === 'zoomIn' || action === 'zoom_in') {
      this.transitionProgress = 1;
      this.zoomByScale(0.76);
      return;
    }
    if (action === 'zoomOut' || action === 'zoom_out') {
      this.transitionProgress = 1;
      this.zoomByScale(1.32);
      return;
    }
    if (action === 'reset') {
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
    if (action === 'focusBiome' || action === 'focus_biome') {
      const normalized = typeof biome === 'string' ? biome.toLowerCase() : 'forest';
      const targetBiome: BiomeFocusTarget =
        normalized === 'lake' ||
        normalized === 'ocean' ||
        normalized === 'mountains' ||
        normalized === 'volcano'
          ? normalized
          : 'forest';
      const fallbackPoses: Record<BiomeFocusTarget, Omit<CameraPoseState, 'mode'>> = {
        forest: { panX: -24, panZ: -6, height: 15.5, yaw: 0.18, pitch: 0.5 },
        lake: { panX: 9.2, panZ: -8, height: 15, yaw: -0.28, pitch: 0.48 },
        ocean: { panX: 40, panZ: 2, height: 15, yaw: -0.28, pitch: 0.48 },
        mountains: { panX: -11, panZ: -32, height: 22, yaw: 0.06, pitch: 0.42 },
        volcano: { panX: -32, panZ: 28, height: 16.5, yaw: 0.42, pitch: 0.52 },
      };
      const pose = this.getBiomeFocusPose
        ? this.getBiomeFocusPose(targetBiome)
        : fallbackPoses[targetBiome];
      this.transitionToPose(pose, immediate);
    }
  }

  getState(): CameraPoseState {
    return {
      panX: this.panX,
      panZ: this.panZ,
      height: this.height,
      yaw: this.yaw,
      pitch: this.pitch,
      mode: this.mode,
    };
  }

  setPose(partial: Partial<Omit<CameraPoseState, 'mode'>>): void {
    if (typeof partial.panX === 'number') this.panX = partial.panX;
    if (typeof partial.panZ === 'number') this.panZ = partial.panZ;
    this.clampPan();
    if (typeof partial.height === 'number') {
      this.height = THREE.MathUtils.clamp(partial.height, this.minZoom, this.maxZoom);
    }
    if (typeof partial.yaw === 'number') this.yaw = partial.yaw;
    if (typeof partial.pitch === 'number') {
      this.pitch = THREE.MathUtils.clamp(partial.pitch, this.minPitch, this.maxPitch);
    }
    this.velPanX = 0;
    this.velPanZ = 0;
    this.transitionProgress = 1;
    this.apply();
  }

  /** Pan in screen-aligned camera frame (`screenDx`, `screenDy` in CSS pixels). */
  panByScreenDelta(screenDx: number, screenDy: number): void {
    const viewH = Math.max(this.dom.clientHeight || 640, 240);
    const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const unitsPerPx = (2 * this.height * Math.tan(fovRad * 0.5)) / viewH;
    const pitchScale = 1 / Math.max(0.42, Math.sin(this.pitch));

    const moveRight = -screenDx * unitsPerPx;
    const moveForward = screenDy * unitsPerPx * Math.min(pitchScale, 1.85);

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);

    const dPanX = moveRight * cosY - moveForward * sinY;
    const dPanZ = -moveRight * sinY - moveForward * cosY;

    this.panX += dPanX;
    this.panZ += dPanZ;
    this.clampPan();
    this.apply();
  }

  /** Zoom by a multiplicative scale factor (`< 1` zooms in, `> 1` zooms out). */
  zoomByScale(scale: number): void {
    if (!Number.isFinite(scale) || scale <= 0) return;
    this.height = THREE.MathUtils.clamp(
      this.height * scale,
      this.minZoom,
      this.maxZoom,
    );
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

  /** Advance smooth pan inertia, preview camera drift, or mode/focus transitions. */
  update(dt: number, reduceMotion = false): void {
    if (this.mode === 'preview') {
      if (!reduceMotion) {
        this.previewTime += dt;
        const t = this.previewTime;
        this.panX = PREVIEW_POSE.panX + Math.sin(t * 0.22) * 3.8;
        this.panZ = PREVIEW_POSE.panZ + Math.cos(t * 0.16) * 2.0 - 2.0;
        this.yaw = PREVIEW_POSE.yaw + Math.sin(t * 0.18) * 0.12;
        this.pitch = PREVIEW_POSE.pitch + Math.sin(t * 0.27) * 0.022;
        this.height = PREVIEW_POSE.height + Math.cos(t * 0.2) * 0.7;
      } else {
        this.panX = PREVIEW_POSE.panX;
        this.panZ = PREVIEW_POSE.panZ;
        this.yaw = PREVIEW_POSE.yaw;
        this.pitch = PREVIEW_POSE.pitch;
        this.height = PREVIEW_POSE.height;
      }
      this.apply();
      return;
    }

    if (this.transitionProgress < 1) {
      if (reduceMotion) {
        this.transitionProgress = 1;
      } else {
        this.transitionProgress = Math.min(1, this.transitionProgress + dt * 2.4);
      }
      this.apply();
    }

    if (
      this.pointers.size === 0 &&
      (Math.abs(this.velPanX) > 0.01 || Math.abs(this.velPanZ) > 0.01)
    ) {
      if (reduceMotion) {
        this.velPanX = 0;
        this.velPanZ = 0;
        return;
      }
      this.panX += this.velPanX * dt;
      this.panZ += this.velPanZ * dt;
      this.clampPan();
      const decay = Math.exp(-7.5 * dt);
      this.velPanX *= decay;
      this.velPanZ *= decay;
      this.apply();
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

  /** Recompute camera transform on the curved sphere from current pose. */
  apply(): void {
    const ease =
      this.transitionProgress < 1
        ? 1 - Math.pow(1 - this.transitionProgress, 3)
        : 1;

    const effPanX =
      ease < 1
        ? THREE.MathUtils.lerp(this.transitionFrom.panX, this.panX, ease)
        : this.panX;
    const effPanZ =
      ease < 1
        ? THREE.MathUtils.lerp(this.transitionFrom.panZ, this.panZ, ease)
        : this.panZ;
    const effHeight =
      ease < 1
        ? THREE.MathUtils.lerp(this.transitionFrom.height, this.height, ease)
        : this.height;
    const effYaw =
      ease < 1
        ? THREE.MathUtils.lerp(this.transitionFrom.yaw, this.yaw, ease)
        : this.yaw;
    const effPitch =
      ease < 1
        ? THREE.MathUtils.lerp(this.transitionFrom.pitch, this.pitch, ease)
        : this.pitch;

    const surfaceElev = this.getGroundHeight
      ? Math.max(this.waterLevel, this.getGroundHeight(effPanX, effPanZ))
      : 0;

    this.tmp
      .copy(this.patchOrigin)
      .addScaledVector(this.tangentEast, effPanX)
      .addScaledVector(this.tangentNorth, -effPanZ);
    this.tmp.setLength(this.sphereRadius + surfaceElev);
    this.lookTarget.copy(this.tmp);

    const normal = this.tmp2.copy(this.lookTarget).normalize();
    const refUp =
      Math.abs(normal.y) > 0.9
        ? new THREE.Vector3(1, 0, 0)
        : new THREE.Vector3(0, 1, 0);
    const east = this.eastVec.crossVectors(refUp, normal).normalize();
    const north = this.northVec.crossVectors(normal, east).normalize();

    const cosP = Math.cos(effPitch);
    const sinP = Math.sin(effPitch);
    this.offsetVec
      .set(0, 0, 0)
      .addScaledVector(east, Math.sin(effYaw) * cosP * effHeight)
      .addScaledVector(north, -Math.cos(effYaw) * cosP * effHeight)
      .addScaledVector(normal, sinP * effHeight);

    this.camera.position.copy(this.lookTarget).add(this.offsetVec);

    if (this.getGroundHeight) {
      const horizDist = cosP * effHeight;
      const eyeX = effPanX + Math.sin(effYaw) * horizDist;
      const eyeZ = effPanZ + Math.cos(effYaw) * horizDist;
      const eyeGround = Math.max(this.waterLevel, this.getGroundHeight(eyeX, eyeZ));
      const minEyeRadius = this.sphereRadius + eyeGround + 1.85;
      if (this.camera.position.length() < minEyeRadius) {
        this.camera.position.setLength(minEyeRadius);
      }
    }

    this.camera.up.copy(normal);
    this.camera.lookAt(this.lookTarget);
  }

  private clampPan(): void {
    const r = Math.hypot(this.panX, this.panZ);
    if (r > this.maxPan && r > 0) {
      const scale = this.maxPan / r;
      this.panX *= scale;
      this.panZ *= scale;
    }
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
    this.velPanX = 0;
    this.velPanZ = 0;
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
        const prevPanX = this.panX;
        const prevPanZ = this.panZ;
        this.panByScreenDelta(dx, dy);
        this.velPanX = (this.panX - prevPanX) * 18;
        this.velPanZ = (this.panZ - prevPanZ) * 18;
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
      const ratio = this.lastPinchDist / dist;
      this.height = THREE.MathUtils.clamp(
        this.height * ratio,
        this.minZoom,
        this.maxZoom,
      );

      let dAngle = angle - this.lastPinchAngle;
      if (dAngle > Math.PI) dAngle -= Math.PI * 2;
      if (dAngle < -Math.PI) dAngle += Math.PI * 2;
      this.yaw += dAngle * 0.85;

      const midDx = midX - this.lastMidX;
      const midDy = midY - this.lastMidY;
      this.panByScreenDelta(midDx, midDy);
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
    this.velPanX = 0;
    this.velPanZ = 0;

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
        prev.orbitModifier || event.shiftKey || event.shiftKey || event.altKey || event.ctrlKey,
    };

    if (this.pointers.size === 1) {
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      if (next.orbitModifier) {
        this.orbitBy(-dx * 0.0055, dy * 0.0045);
      } else {
        const prevPanX = this.panX;
        const prevPanZ = this.panZ;
        this.panByScreenDelta(dx, dy);
        this.velPanX = (this.panX - prevPanX) * 18;
        this.velPanZ = (this.panZ - prevPanZ) * 18;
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
    this.transitionProgress = 1;
    const zoomStep = event.ctrlKey ? event.deltaY * 0.008 : event.deltaY * 0.0018;
    const factor = Math.exp(THREE.MathUtils.clamp(zoomStep, -0.35, 0.35));
    this.zoomByScale(factor);
  }
}

/** Documented camera/sphere ratios for QA & diagnostics. */
export function describeCameraGreybox(
  radius = WORLD.sphereRadius,
  height = WORLD.cameraHeight,
): string {
  return `sphere r=${radius}, camera h=${height}, ratio=${(radius / height).toFixed(1)}:1, FOV=${WORLD.fov}°`;
}
