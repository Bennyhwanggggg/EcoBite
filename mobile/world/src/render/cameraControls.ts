import * as THREE from 'three';

import { WORLD } from './palette';

export type PatchCameraOptions = {
  sphereRadius: number;
  /** Surface point that defines the playable patch (world space). */
  patchOrigin: THREE.Vector3;
  /** Initial eye height above surface. */
  height?: number;
  minZoom?: number;
  maxZoom?: number;
  minPitch?: number;
  maxPitch?: number;
  maxPan?: number;
};

/**
 * Touch orbit / pan / zoom constrained to a surface patch so the sphere
 * reads nearly flat and the player never sees the whole planet.
 */
export class PatchCameraControls {
  readonly camera: THREE.PerspectiveCamera;

  private readonly sphereRadius: number;
  private readonly patchOrigin: THREE.Vector3;
  private readonly patchNormal: THREE.Vector3;
  private readonly tangentEast: THREE.Vector3;
  private readonly tangentNorth: THREE.Vector3;

  private height: number;
  private readonly minZoom: number;
  private readonly maxZoom: number;
  private readonly minPitch: number;
  private readonly maxPitch: number;
  private readonly maxPan: number;

  /** Look-at on sphere surface, expressed in local tangent (x=east, z=-north). */
  private panX = 0;
  private panZ = 0;
  private yaw = 0;
  private pitch = 0.55;

  private pointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private enabled = true;
  private readonly dom: HTMLElement;
  private readonly lookTarget = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLElement, options: PatchCameraOptions) {
    this.camera = camera;
    this.dom = dom;
    this.sphereRadius = options.sphereRadius;
    this.patchOrigin = options.patchOrigin.clone();
    this.patchNormal = this.patchOrigin.clone().normalize();
    this.height = options.height ?? WORLD.cameraHeight;
    this.minZoom = options.minZoom ?? WORLD.minZoom;
    this.maxZoom = options.maxZoom ?? WORLD.maxZoom;
    this.minPitch = options.minPitch ?? WORLD.minPitch;
    this.maxPitch = options.maxPitch ?? WORLD.maxPitch;
    this.maxPan = options.maxPan ?? WORLD.maxPan;

    // Build a stable tangent frame at the patch (east / north).
    const worldUp = Math.abs(this.patchNormal.y) > 0.9
      ? new THREE.Vector3(1, 0, 0)
      : new THREE.Vector3(0, 1, 0);
    this.tangentEast = new THREE.Vector3()
      .crossVectors(worldUp, this.patchNormal)
      .normalize();
    this.tangentNorth = new THREE.Vector3()
      .crossVectors(this.patchNormal, this.tangentEast)
      .normalize();

    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onWheel = this.onWheel.bind(this);

    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });

    this.apply();
  }

  setEnabled(value: boolean): void {
    this.enabled = value;
  }

  dispose(): void {
    this.dom.removeEventListener('pointerdown', this.onPointerDown);
    this.dom.removeEventListener('pointermove', this.onPointerMove);
    this.dom.removeEventListener('pointerup', this.onPointerUp);
    this.dom.removeEventListener('pointercancel', this.onPointerUp);
    this.dom.removeEventListener('wheel', this.onWheel);
    this.pointers.clear();
  }

  /** Recompute camera from yaw / pitch / height / pan. */
  apply(): void {
    // Project pan onto sphere surface near patch origin.
    this.tmp
      .copy(this.patchOrigin)
      .addScaledVector(this.tangentEast, this.panX)
      .addScaledVector(this.tangentNorth, -this.panZ);
    this.tmp.setLength(this.sphereRadius);
    this.lookTarget.copy(this.tmp);

    const normal = this.tmp2.copy(this.lookTarget).normalize();
    // Local orbit frame at look target.
    const east = new THREE.Vector3()
      .crossVectors(
        Math.abs(normal.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0),
        normal,
      )
      .normalize();
    const north = new THREE.Vector3().crossVectors(normal, east).normalize();

    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);
    const offset = new THREE.Vector3()
      .addScaledVector(east, Math.sin(this.yaw) * cosP * this.height)
      .addScaledVector(north, -Math.cos(this.yaw) * cosP * this.height)
      .addScaledVector(normal, sinP * this.height);

    this.camera.position.copy(this.lookTarget).add(offset);
    this.camera.up.copy(normal);
    this.camera.lookAt(this.lookTarget);
  }

  private onPointerDown(event: PointerEvent): void {
    if (!this.enabled) return;
    this.dom.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pointers.size === 2) {
      this.lastPinchDist = this.pinchDistance();
    }
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.enabled) return;
    const prev = this.pointers.get(event.pointerId);
    if (!prev) return;

    const next = { x: event.clientX, y: event.clientY };
    if (this.pointers.size === 1) {
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      // One-finger: orbit yaw + soft pitch.
      this.yaw -= dx * 0.005;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch + dy * 0.004,
        this.minPitch,
        this.maxPitch,
      );
      this.apply();
    } else if (this.pointers.size === 2) {
      this.pointers.set(event.pointerId, next);
      const dist = this.pinchDistance();
      if (this.lastPinchDist > 0) {
        const delta = dist - this.lastPinchDist;
        this.height = THREE.MathUtils.clamp(
          this.height - delta * 0.04,
          this.minZoom,
          this.maxZoom,
        );
        this.apply();
      }
      this.lastPinchDist = dist;

      // Two-finger average motion → pan along tangent.
      const points = [...this.pointers.values()];
      if (points.length === 2) {
        // Use primary pointer delta only for pan to avoid double-count.
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        const panScale = this.height * 0.0025;
        this.panX = THREE.MathUtils.clamp(
          this.panX - dx * panScale,
          -this.maxPan,
          this.maxPan,
        );
        this.panZ = THREE.MathUtils.clamp(
          this.panZ - dy * panScale,
          -this.maxPan,
          this.maxPan,
        );
        this.apply();
      }
      return;
    }
    this.pointers.set(event.pointerId, next);
  }

  private onPointerUp(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) this.lastPinchDist = 0;
  }

  private onWheel(event: WheelEvent): void {
    if (!this.enabled) return;
    event.preventDefault();
    this.height = THREE.MathUtils.clamp(
      this.height + event.deltaY * 0.02,
      this.minZoom,
      this.maxZoom,
    );
    this.apply();
  }

  private pinchDistance(): number {
    const pts = [...this.pointers.values()];
    if (pts.length < 2) return 0;
    const [a, b] = pts;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
}

/** Documented greybox camera/sphere ratios for playtests. */
export function describeCameraGreybox(radius = WORLD.sphereRadius, height = WORLD.cameraHeight): string {
  return `sphere r=${radius}, camera h=${height}, ratio=${(radius / height).toFixed(1)}:1, FOV=${WORLD.fov}°`;
}
