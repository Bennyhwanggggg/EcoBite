import * as THREE from 'three';

import {
  classifySatietyBand,
  describeCreatureBehaviorLabel,
  formatCreatureLifespanSummary,
  getSpeciesLifeHistory,
  type SatietyBand,
} from '../sim/lifeHistory';
import { isAnimalSpecies, type AnimalSpeciesId } from '../sim/species';
import type { AnimalAgent, AnimalSystem } from './animals';
import type { CameraMode } from './cameraControls';
import { CAMERA_TUNING } from './cameraTuning';
import {
  fontStack,
  ringColors,
  themeVar,
  worldMetrics,
  type ColorScheme,
} from '../ui/worldTheme';
import { WORLD } from './palette';
import type { WorldVisualSnapshot } from './simAdapter';

/**
 * Maximum pointer travel in CSS pixels for a quick tap. The camera uses the same slop,
 * so a touch that selects a creature is one that did not move the camera.
 */
export const MAX_TAP_TRAVEL_PX = CAMERA_TUNING.tapSlopPx;

/** Maximum tap press-to-release duration in milliseconds. */
export const MAX_TAP_DURATION_MS = 550;

export type TapEvalResult = {
  isTap: boolean;
  clientX: number;
  clientY: number;
  travelPx: number;
  peakPointers: number;
};

/**
 * Pure, deterministic single-pointer tap gesture discriminator:
 * - Accepts quick single-finger / primary-pointer taps with `< 10px` travel.
 * - Rejects camera pan drags (`>= 10px`), 2-finger pinch/twist (`peakPointers >= 2`),
 *   long presses, and secondary mouse buttons.
 */
export class TapGestureTracker {
  private activePointerId: number | null = null;
  private startX = 0;
  private startY = 0;
  private lastX = 0;
  private lastY = 0;
  private startTimeMs = 0;
  private maxTravelPx = 0;
  private peakPointers = 0;
  private primaryButton = true;

  start(
    pointerId: number,
    clientX: number,
    clientY: number,
    timeMs: number,
    activePointerCount: number,
    button = 0,
  ): void {
    if (activePointerCount >= 2 || this.peakPointers >= 2) {
      this.peakPointers = Math.max(this.peakPointers, activePointerCount, 2);
      return;
    }
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      return;
    }
    this.activePointerId = pointerId;
    this.startX = clientX;
    this.startY = clientY;
    this.lastX = clientX;
    this.lastY = clientY;
    this.startTimeMs = Number.isFinite(timeMs) ? timeMs : 0;
    this.maxTravelPx = 0;
    this.peakPointers = Math.max(1, activePointerCount);
    this.primaryButton = button === 0;
  }

  move(
    pointerId: number,
    clientX: number,
    clientY: number,
    activePointerCount: number,
  ): void {
    if (activePointerCount >= 2) {
      this.peakPointers = Math.max(this.peakPointers, activePointerCount);
    }
    if (this.activePointerId !== pointerId) return;
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
    this.lastX = clientX;
    this.lastY = clientY;
    const dist = Math.hypot(clientX - this.startX, clientY - this.startY);
    if (dist > this.maxTravelPx) {
      this.maxTravelPx = dist;
    }
  }

  end(
    pointerId: number,
    clientX: number,
    clientY: number,
    timeMs: number,
    remainingPointers: number,
  ): TapEvalResult {
    const wasTracked = this.activePointerId === pointerId;
    const finalX = Number.isFinite(clientX) ? clientX : this.lastX;
    const finalY = Number.isFinite(clientY) ? clientY : this.lastY;
    const travelPx = wasTracked
      ? Math.max(
          this.maxTravelPx,
          Math.hypot(finalX - this.startX, finalY - this.startY),
        )
      : Infinity;
    const durationMs = Math.max(0, timeMs - this.startTimeMs);
    const peakPointers = this.peakPointers;
    const isTap =
      wasTracked &&
      this.primaryButton &&
      peakPointers === 1 &&
      remainingPointers === 0 &&
      travelPx < MAX_TAP_TRAVEL_PX &&
      durationMs <= MAX_TAP_DURATION_MS;

    if (remainingPointers === 0) {
      this.reset();
    } else if (wasTracked) {
      this.activePointerId = null;
    }

    return {
      isTap,
      clientX: finalX,
      clientY: finalY,
      travelPx,
      peakPointers,
    };
  }

  reset(): void {
    this.activePointerId = null;
    this.maxTravelPx = 0;
    this.peakPointers = 0;
    this.primaryButton = true;
  }
}

export type CreaturePickCandidate = {
  agent: AnimalAgent;
  entityId: string;
  speciesId: AnimalSpeciesId;
  screenX: number;
  screenY: number;
  rayDistanceRu: number;
  screenDistancePx: number;
  normalizedScore: number;
};

export type InspectorCardViewModel = {
  entityId: string;
  speciesId: AnimalSpeciesId;
  displayName: string;
  trophicLabel: string;
  behaviorLabel: string;
  encounterLabel?: string;
  healthPercent: number;
  satietyPercent: number;
  satietyBand: SatietyBand;
  ageDays: number;
  lifeExpectancyDays: number;
  typicalLifespanDays: number;
  lifespanSummary: string;
  lifespanProgressPercent: number;
  lifeStageLabel: 'Juvenile' | 'Adult' | 'Elder';
  screenX: number;
  screenY: number;
  visibleOnScreen: boolean;
  occludedBehindGlobe: boolean;
};

const _worldPos = new THREE.Vector3();
const _radialNormal = new THREE.Vector3();
const _bodyCenter = new THREE.Vector3();
const _headAnchor = new THREE.Vector3();
const _projected = new THREE.Vector3();
const _segVec = new THREE.Vector3();
const _relCam = new THREE.Vector3();
const _closestPt = new THREE.Vector3();
const _sphereCenterScratch = new THREE.Vector3();
const _ndcVec = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

/**
 * Compute planet sphere center in world space from `animalsGroup.matrixWorld`.
 * Works both inside `createWorld` (`localRoot` places planet center at `(0,0,0)`)
 * and in standalone `AnimalSystem` unit tests (planet center at `(0,-sphereRadius,0)`).
 */
export function resolveSphereCenterWorld(
  animalsGroup: THREE.Object3D,
  sphereRadius: number = WORLD.sphereRadius,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  animalsGroup.updateWorldMatrix(true, false);
  return out.set(0, -sphereRadius, 0).applyMatrix4(animalsGroup.matrixWorld);
}

/**
 * Determine whether `pointWorld` lies on the back hemisphere or is occluded by the curved globe
 * along the line of sight from `cameraWorldPos`.
 */
export function isCreatureOccludedByGlobe(
  cameraWorldPos: THREE.Vector3,
  pointWorld: THREE.Vector3,
  sphereCenterWorld: THREE.Vector3,
  sphereRadius: number = WORLD.sphereRadius,
): boolean {
  const relPoint = _radialNormal.subVectors(pointWorld, sphereCenterWorld);
  const pointLen = relPoint.length();
  if (pointLen < 1e-5) return false;
  relPoint.divideScalar(pointLen);

  // Vector from surface point toward camera: if facing away from camera beyond horizon grazing angle, occluded.
  const toCam = _segVec.subVectors(cameraWorldPos, pointWorld);
  const segLen = toCam.length();
  if (segLen < 1e-5) return false;
  const viewCos = relPoint.dot(toCam) / segLen;
  if (viewCos < -0.1) return true;

  // Ray-segment from camera `C` to target `P`: check closest approach to `sphereCenterWorld`.
  const dirFromCam = _segVec.subVectors(pointWorld, cameraWorldPos).divideScalar(segLen);
  const camRelCenter = _relCam.subVectors(cameraWorldPos, sphereCenterWorld);
  const tClosest = THREE.MathUtils.clamp(-camRelCenter.dot(dirFromCam), 0, segLen);

  // Only treat interior segment hits prior to the target's local neighborhood as planet limb occlusion
  // (respecting underwater `pointLen < sphereRadius` so submerged whales/sharks/reef fish stay tappable!).
  if (tClosest > 0.25 && tClosest < segLen - 0.85) {
    _closestPt.copy(camRelCenter).addScaledVector(dirFromCam, tClosest);
    const occRadius = Math.max(1, Math.min(sphereRadius - 0.9, pointLen - 0.55));
    if (_closestPt.lengthSq() < occRadius * occRadius) {
      return true;
    }
  }
  return false;
}

/**
 * Pick the best visible front-facing creature at `(tapX, tapY)` (canvas-relative CSS pixels)
 * using generous species-scaled 3D raycast spheres + mobile fingertip screen touch tolerances.
 */
export function pickCreatureAtScreenPoint(options: {
  tapX: number;
  tapY: number;
  viewportWidth: number;
  viewportHeight: number;
  camera: THREE.PerspectiveCamera;
  agents: readonly AnimalAgent[];
  animalsGroup: THREE.Object3D;
  sphereRadius?: number;
}): CreaturePickCandidate | null {
  const {
    tapX,
    tapY,
    camera,
    agents,
    animalsGroup,
    sphereRadius = WORLD.sphereRadius,
  } = options;
  if (!Number.isFinite(tapX) || !Number.isFinite(tapY)) return null;
  const width = Math.max(1, options.viewportWidth || 1);
  const height = Math.max(1, options.viewportHeight || 1);

  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const sphereCenter = resolveSphereCenterWorld(
    animalsGroup,
    sphereRadius,
    _sphereCenterScratch,
  );

  _ndcVec.set((tapX / width) * 2 - 1, -(tapY / height) * 2 + 1);
  _raycaster.setFromCamera(_ndcVec, camera);
  const pickRay = _raycaster.ray;

  let best: CreaturePickCandidate | null = null;
  let bestComposite = Infinity;

  for (const agent of agents) {
    if (!agent.root.visible) continue;

    agent.root.updateWorldMatrix(true, false);
    agent.root.getWorldPosition(_worldPos);

    const radial = _radialNormal.subVectors(_worldPos, sphereCenter);
    const rLen = radial.length();
    if (rLen > 1e-5) radial.divideScalar(rLen);
    else radial.set(0, 1, 0);

    const bodyLift = 0.34 * agent.rig.spec.scale * agent.displayScaleFactor;
    _bodyCenter.copy(_worldPos).addScaledVector(radial, bodyLift);

    if (isCreatureOccludedByGlobe(camera.position, _bodyCenter, sphereCenter, sphereRadius)) {
      continue;
    }

    _projected.copy(_bodyCenter).project(camera);
    if (_projected.z < -1 || _projected.z > 1) continue;

    const screenX = (_projected.x * 0.5 + 0.5) * width;
    const screenY = (-_projected.y * 0.5 + 0.5) * height;
    const screenDistancePx = Math.hypot(tapX - screenX, tapY - screenY);
    const rayDistanceRu = pickRay.distanceToPoint(_bodyCenter);

    const lifeProfile = getSpeciesLifeHistory(agent.speciesId);
    const scaleBoost = Math.max(0.8, agent.displayScaleFactor);
    const hitRadiusRu = lifeProfile.tapHitRadiusRu * scaleBoost;
    const touchRadiusPx = lifeProfile.tapTouchRadiusPx;

    const normRay = rayDistanceRu / Math.max(0.25, hitRadiusRu);
    const normScreen = screenDistancePx / Math.max(12, touchRadiusPx);
    const normalizedScore = Math.min(normRay, normScreen);

    if (normalizedScore <= 1.0) {
      const camDist = camera.position.distanceTo(_bodyCenter);
      const composite = normalizedScore + camDist * 0.0012;
      if (composite < bestComposite) {
        bestComposite = composite;
        best = {
          agent,
          entityId: agent.id,
          speciesId: agent.speciesId,
          screenX,
          screenY,
          rayDistanceRu,
          screenDistancePx,
          normalizedScore,
        };
      }
    }
  }

  return best;
}

export function buildInspectorViewModel(options: {
  agent: AnimalAgent;
  camera: THREE.PerspectiveCamera;
  animalsGroup: THREE.Object3D;
  viewportWidth: number;
  viewportHeight: number;
  sphereRadius?: number;
  encounterLabel?: string;
}): InspectorCardViewModel {
  const {
    agent,
    camera,
    animalsGroup,
    sphereRadius = WORLD.sphereRadius,
  } = options;
  const width = Math.max(1, options.viewportWidth);
  const height = Math.max(1, options.viewportHeight);

  camera.updateMatrixWorld(true);
  agent.root.updateWorldMatrix(true, false);
  agent.root.getWorldPosition(_worldPos);

  const sphereCenter = resolveSphereCenterWorld(
    animalsGroup,
    sphereRadius,
    _sphereCenterScratch,
  );
  const radial = _radialNormal.subVectors(_worldPos, sphereCenter);
  const rLen = radial.length();
  if (rLen > 1e-5) radial.divideScalar(rLen);
  else radial.set(0, 1, 0);

  const anchorLift = Math.max(
    0.72,
    agent.rig.spec.scale * agent.displayScaleFactor * 0.82,
  );
  _headAnchor.copy(_worldPos).addScaledVector(radial, anchorLift);

  const occludedBehindGlobe = isCreatureOccludedByGlobe(
    camera.position,
    _headAnchor,
    sphereCenter,
    sphereRadius,
  );

  _projected.copy(_headAnchor).project(camera);
  const rawScreenX = (_projected.x * 0.5 + 0.5) * width;
  const rawScreenY = (-_projected.y * 0.5 + 0.5) * height;
  const inFrustum =
    !occludedBehindGlobe &&
    _projected.z >= -1 &&
    _projected.z <= 1 &&
    rawScreenX >= -32 &&
    rawScreenX <= width + 32 &&
    rawScreenY >= -32 &&
    rawScreenY <= height + 48;

  const profile = getSpeciesLifeHistory(agent.speciesId);
  const health = THREE.MathUtils.clamp(agent.bio.health, 0, 1);
  const hunger = THREE.MathUtils.clamp(agent.bio.hunger, 0, 1);
  const satiety = THREE.MathUtils.clamp(agent.bio.satiety, 0, 1);
  const ageDays = Math.max(0, agent.bio.ageDays);
  const lifeExpectancyDays = Math.max(1, agent.bio.lifeExpectancyDays);
  const speedMag = Math.hypot(agent.vx, agent.vz);

  const lifespanRatio = THREE.MathUtils.clamp(ageDays / lifeExpectancyDays, 0, 1);
  const lifeStageLabel: InspectorCardViewModel['lifeStageLabel'] = agent.juvenile
    ? 'Juvenile'
    : lifespanRatio >= 0.78
      ? 'Elder'
      : 'Adult';

  return {
    entityId: agent.id,
    speciesId: agent.speciesId,
    displayName: profile.displayName,
    trophicLabel: profile.trophicLabel,
    behaviorLabel: describeCreatureBehaviorLabel(
      agent.speciesId,
      agent.bio.simState || agent.actionState,
      hunger,
      speedMag,
      agent.bio.activity,
    ),
    encounterLabel: options.encounterLabel,
    healthPercent: Math.round(health * 100),
    satietyPercent: Math.round(satiety * 100),
    satietyBand: classifySatietyBand(hunger),
    ageDays,
    lifeExpectancyDays,
    typicalLifespanDays: profile.typicalLifespanDays,
    lifespanSummary: formatCreatureLifespanSummary(agent.speciesId, ageDays),
    lifespanProgressPercent: Math.round(lifespanRatio * 100),
    lifeStageLabel,
    screenX: rawScreenX,
    screenY: rawScreenY,
    visibleOnScreen: inFrustum,
    occludedBehindGlobe,
  };
}

/** Explain an observed action using the other animal in the same live snapshot. */
export function describeCreatureEncounter(snapshot: WorldVisualSnapshot, id: string): string | undefined {
  const animal = snapshot.entities?.find((entity) => entity.id === id);
  if (!animal) return undefined;

  if (animal.state === 'eat' && animal.activity === 'feeding') {
    const meal = snapshot.carcasses?.find((carcass) => carcass.hunterId === id);
    return meal && isAnimalSpecies(meal.speciesId)
      ? `Eating ${getSpeciesLifeHistory(meal.speciesId).displayName}`
      : undefined;
  }

  const otherId = animal.state === 'hunt' ? animal.targetEntityId : animal.state === 'flee' ? animal.threatId : null;
  const other = otherId ? snapshot.entities?.find((entity) => entity.id === otherId) : undefined;
  if (!other) return undefined;
  const name = getSpeciesLifeHistory(other.speciesId).displayName;
  return animal.state === 'hunt' ? `Hunting ${name}` : `Fleeing from ${name}`;
}

/** Widest the card is drawn, border and padding included. Narrow screens get less. */
export const INSPECTOR_CARD_MAX_WIDTH_PX = 264;

/** Gap kept between the card and the left and right screen edges. */
export const INSPECTOR_CARD_SIDE_MARGIN_PX = 12;

/** Height reserved at the top of the screen for the shell's top bar. */
const INSPECTOR_CARD_TOP_INSET_PX = 74;

/** Height reserved at the bottom of the screen for the shell's dock. */
const INSPECTOR_CARD_BOTTOM_INSET_PX = 108;

/** Gap between the card and the animal it points at. */
const INSPECTOR_CARD_ANCHOR_GAP_PX = 16;

/** Closest the tail may sit to either end of the card. */
const INSPECTOR_TAIL_INSET_PX = 20;

function clampTo(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Where to draw the inspector card for an animal at `(anchorX, anchorY)` on a
 * `viewportWidth` by `viewportHeight` screen, all in CSS pixels.
 *
 * `cardWidth` and `cardHeight` are the card's drawn size, border and padding
 * included. Given that, the whole card is on screen wherever the animal is:
 * centred above it when there is room, and otherwise held inside the side
 * margins, below the top bar and above the dock. A card too tall for the
 * space between the bars stays below the top bar and runs over the dock; one
 * too tall even for that is kept on screen.
 * `tailX` is where the tail leaves the card's bottom edge, measured from the
 * card's left edge, as close to the animal as the card allows.
 */
export function placeInspectorCard(input: {
  anchorX: number;
  anchorY: number;
  viewportWidth: number;
  viewportHeight: number;
  cardWidth: number;
  cardHeight: number;
}): { left: number; top: number; tailX: number } {
  const { anchorX, anchorY, viewportWidth, viewportHeight, cardWidth, cardHeight } = input;

  // A card wider than the space between the margins gives up the margins before the screen.
  const sideMargin = Math.max(
    0,
    Math.min(INSPECTOR_CARD_SIDE_MARGIN_PX, (viewportWidth - cardWidth) / 2),
  );
  const left = clampTo(
    anchorX - cardWidth / 2,
    sideMargin,
    viewportWidth - cardWidth - sideMargin,
  );

  const lowestTop = Math.max(
    viewportHeight - INSPECTOR_CARD_BOTTOM_INSET_PX - cardHeight,
    Math.min(INSPECTOR_CARD_TOP_INSET_PX, viewportHeight - cardHeight),
  );
  const highestTop = Math.max(0, Math.min(INSPECTOR_CARD_TOP_INSET_PX, lowestTop));
  const top = clampTo(anchorY - cardHeight - INSPECTOR_CARD_ANCHOR_GAP_PX, highestTop, lowestTop);

  const tailX = clampTo(
    anchorX - left,
    INSPECTOR_TAIL_INSET_PX,
    cardWidth - INSPECTOR_TAIL_INSET_PX,
  );

  return { left, top, tailX };
}

const INSPECTOR_STYLE_ID = 'eb-creature-inspector-styles';

const { radii: themeRadii, motion: themeMotion } = worldMetrics;

/**
 * Bar and status-dot colours: the shell's tone tokens, as CSS variables, so a
 * drawn card repaints when the theme changes.
 */
const STATUS_FILL = {
  good: themeVar.toneGoodSolid,
  warn: themeVar.toneWarnSolid,
  bad: themeVar.toneBadSolid,
  info: themeVar.toneInfoSolid,
} as const;

type RingBand = { inner: THREE.Color; outer: THREE.Color };

function ringPalette(scheme: ColorScheme): Record<'good' | 'warn' | 'bad', RingBand> {
  const hex = ringColors(scheme);
  const band = (c: { inner: string; outer: string }): RingBand => ({
    inner: new THREE.Color(c.inner),
    outer: new THREE.Color(c.outer),
  });
  return { good: band(hex.good), warn: band(hex.warn), bad: band(hex.bad) };
}

/** Selection ring under the inspected creature, in each theme. Built once. */
const RING_COLOR: Record<ColorScheme, ReturnType<typeof ringPalette>> = {
  light: ringPalette('light'),
  dark: ringPalette('dark'),
};

const INSPECTOR_CSS = `
.eb-inspector-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  z-index: 12;
  font-family: ${fontStack.bodyBold};
}
.eb-creature-inspector {
  position: absolute;
  left: 0;
  top: 0;
  /* Border and padding count towards the width, so this is the size the card is placed with. */
  box-sizing: border-box;
  width: min(${INSPECTOR_CARD_MAX_WIDTH_PX}px, calc(100vw - ${INSPECTOR_CARD_SIDE_MARGIN_PX * 2}px));
  padding: 10px 12px 12px;
  border-radius: ${themeRadii.lg}px;
  background: ${themeVar.surfaceCard};
  border: 1.5px solid ${themeVar.borderHud};
  box-shadow: ${worldMetrics.floatingShadow};
  color: ${themeVar.textPrimary};
  pointer-events: none;
  will-change: transform, opacity;
  transition: opacity ${themeMotion.duration.base}ms ease-out;
}
.eb-creature-inspector[data-hidden="true"] {
  opacity: 0;
  visibility: hidden;
}
.eb-creature-inspector__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 8px;
}
.eb-creature-inspector__titles {
  min-width: 0;
  flex: 1;
}
.eb-creature-inspector__name {
  margin: 0;
  font-family: ${fontStack.heading};
  font-size: 16px;
  font-weight: normal;
  line-height: 1.2;
  color: ${themeVar.textPrimary};
}
.eb-creature-inspector__sub {
  margin: 2px 0 0;
  font-size: 12px;
  font-weight: normal;
  line-height: 1.3;
  color: ${themeVar.toneGoodFg};
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.eb-creature-inspector__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: ${STATUS_FILL.good};
  display: inline-block;
  flex-shrink: 0;
}
.eb-creature-inspector__close {
  pointer-events: auto;
  position: relative;
  z-index: 1;
  width: 44px;
  height: 44px;
  margin: -10px -10px -10px 0;
  border: none;
  background: transparent;
  color: ${themeVar.textSecondary};
  font-family: ${fontStack.heading};
  font-size: 22px;
  font-weight: normal;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-radius: 22px;
  -webkit-tap-highlight-color: transparent;
}
.eb-creature-inspector__close:active {
  background: ${themeVar.toneNeutralBg};
}
.eb-creature-inspector__metrics {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.eb-creature-inspector__row-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-size: 12px;
  line-height: 1.25;
  margin-bottom: 3px;
}
.eb-creature-inspector__label {
  color: ${themeVar.textSecondary};
}
.eb-creature-inspector__val {
  color: ${themeVar.textPrimary};
}
.eb-creature-inspector__track {
  width: 100%;
  height: 8px;
  border-radius: ${themeRadii.pill}px;
  background: ${themeVar.surfaceTrack};
  overflow: hidden;
}
.eb-creature-inspector__fill {
  height: 100%;
  border-radius: ${themeRadii.pill}px;
  transition: width ${themeMotion.duration.fast}ms linear, background-color ${themeMotion.duration.base}ms ease;
}
.eb-creature-inspector__tail {
  position: absolute;
  left: var(--eb-tail-x, 50%);
  bottom: -6px;
  width: 10px;
  height: 10px;
  margin-left: -5px;
  background: ${themeVar.surfaceCard};
  border-right: 1.5px solid ${themeVar.borderHud};
  border-bottom: 1.5px solid ${themeVar.borderHud};
  transform: rotate(45deg);
}
`;

export type CreatureInspectorHandle = {
  /** 3D selection ring group to attach inside `localRoot` alongside `animals.group`. */
  readonly ringGroup: THREE.Group;
  getSelectedEntityId: () => string | null;
  getSelectedViewModel: () => InspectorCardViewModel | null;
  selectEntity: (entityId: string | null) => InspectorCardViewModel | null;
  /** Programmatically evaluate a tap at client `(clientX, clientY)` CSS coordinates. */
  tapAtClientPoint: (clientX: number, clientY: number) => InspectorCardViewModel | null;
  update: (dt: number, reduceMotion: boolean) => void;
  /** Recolours the selection ring for the shell's light or dark theme. The card follows CSS. */
  setScheme: (scheme: ColorScheme) => void;
  /** Colour of the ring's inner band as it is drawn now, `rrggbb`. */
  getRingColorHex: () => string;
  /**
   * Draws the selected creature's card as if the creature were at client point
   * `(clientX, clientY)` and returns the card's box as the browser laid it out, or
   * null when nothing is selected. For checking placement; the next frame puts the
   * card back over the creature.
   */
  layoutCardAt: (
    clientX: number,
    clientY: number,
  ) => { left: number; top: number; right: number; bottom: number } | null;
  dispose: () => void;
};

export function createCreatureInspector(options: {
  container: HTMLElement | null;
  canvas: HTMLElement;
  camera: THREE.PerspectiveCamera;
  animals: AnimalSystem;
  getMode: () => CameraMode;
  describeEncounter?: (entityId: string) => string | undefined;
  sphereRadius?: number;
}): CreatureInspectorHandle {
  const {
    container,
    canvas,
    camera,
    animals,
    getMode,
    sphereRadius = WORLD.sphereRadius,
  } = options;

  // --- 3D selection ring in `localRoot` space ---
  const ringGroup = new THREE.Group();
  ringGroup.name = 'creatureSelectionRing';
  ringGroup.visible = false;

  const innerRingGeo = new THREE.RingGeometry(0.56, 0.72, 32);
  innerRingGeo.rotateX(-Math.PI / 2);
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: RING_COLOR.light.good.inner,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const innerRingMesh = new THREE.Mesh(innerRingGeo, innerRingMat);
  innerRingMesh.renderOrder = 6;
  ringGroup.add(innerRingMesh);

  const outerRingGeo = new THREE.RingGeometry(0.79, 0.86, 32);
  outerRingGeo.rotateX(-Math.PI / 2);
  const outerRingMat = new THREE.MeshBasicMaterial({
    color: RING_COLOR.light.good.outer,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const outerRingMesh = new THREE.Mesh(outerRingGeo, outerRingMat);
  outerRingMesh.renderOrder = 6;
  ringGroup.add(outerRingMesh);

  // --- Optional Floating HTML/CSS Card Overlay (active when DOM document exists) ---
  const doc: Document | null =
    (container && 'ownerDocument' in container && container.ownerDocument) ||
    (typeof document !== 'undefined' ? document : null);

  let layerEl: HTMLElement | null = null;
  let cardEl: HTMLElement | null = null;
  let nameEl: HTMLElement | null = null;
  let dotEl: HTMLElement | null = null;
  let subTextEl: HTMLElement | null = null;
  let closeBtnEl: HTMLButtonElement | null = null;
  let healthValEl: HTMLElement | null = null;
  let healthTrackEl: HTMLElement | null = null;
  let healthFillEl: HTMLElement | null = null;
  let satietyValEl: HTMLElement | null = null;
  let satietyTrackEl: HTMLElement | null = null;
  let satietyFillEl: HTMLElement | null = null;
  let ageValEl: HTMLElement | null = null;
  let ageFillEl: HTMLElement | null = null;

  if (doc && container && typeof container.appendChild === 'function') {
    if (doc.head && !doc.getElementById(INSPECTOR_STYLE_ID)) {
      const styleEl = doc.createElement('style');
      styleEl.id = INSPECTOR_STYLE_ID;
      styleEl.textContent = INSPECTOR_CSS;
      doc.head.appendChild(styleEl);
    }

    layerEl = doc.createElement('div');
    layerEl.className = 'eb-inspector-layer';

    cardEl = doc.createElement('article');
    cardEl.className = 'eb-creature-inspector';
    cardEl.setAttribute('data-hidden', 'true');
    cardEl.setAttribute('aria-label', 'Selected creature inspector');

    const headerEl = doc.createElement('header');
    headerEl.className = 'eb-creature-inspector__header';

    const titlesEl = doc.createElement('div');
    titlesEl.className = 'eb-creature-inspector__titles';

    nameEl = doc.createElement('h3');
    nameEl.className = 'eb-creature-inspector__name';

    const subEl = doc.createElement('p');
    subEl.className = 'eb-creature-inspector__sub';
    dotEl = doc.createElement('span');
    dotEl.className = 'eb-creature-inspector__dot';
    dotEl.setAttribute('aria-hidden', 'true');
    subTextEl = doc.createElement('span');
    subEl.appendChild(dotEl);
    subEl.appendChild(subTextEl);

    titlesEl.appendChild(nameEl);
    titlesEl.appendChild(subEl);

    closeBtnEl = doc.createElement('button');
    closeBtnEl.type = 'button';
    closeBtnEl.className = 'eb-creature-inspector__close';
    closeBtnEl.setAttribute('aria-label', 'Dismiss creature inspector');
    closeBtnEl.textContent = '×';

    headerEl.appendChild(titlesEl);
    headerEl.appendChild(closeBtnEl);

    const metricsEl = doc.createElement('div');
    metricsEl.className = 'eb-creature-inspector__metrics';

    const makeBarRow = (labelText: string) => {
      const wrap = doc.createElement('div');
      const head = doc.createElement('div');
      head.className = 'eb-creature-inspector__row-head';
      const lbl = doc.createElement('span');
      lbl.className = 'eb-creature-inspector__label';
      lbl.textContent = labelText;
      const val = doc.createElement('span');
      val.className = 'eb-creature-inspector__val';
      head.appendChild(lbl);
      head.appendChild(val);

      const track = doc.createElement('div');
      track.className = 'eb-creature-inspector__track';
      track.setAttribute('role', 'progressbar');
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', '100');
      const fill = doc.createElement('div');
      fill.className = 'eb-creature-inspector__fill';
      track.appendChild(fill);

      wrap.appendChild(head);
      wrap.appendChild(track);
      return { wrap, val, track, fill };
    };

    const healthRow = makeBarRow('Health');
    healthValEl = healthRow.val;
    healthTrackEl = healthRow.track;
    healthFillEl = healthRow.fill;

    const satietyRow = makeBarRow('Satiety');
    satietyValEl = satietyRow.val;
    satietyTrackEl = satietyRow.track;
    satietyFillEl = satietyRow.fill;

    const ageRow = makeBarRow('Lifespan');
    ageValEl = ageRow.val;
    ageFillEl = ageRow.fill;

    metricsEl.appendChild(healthRow.wrap);
    metricsEl.appendChild(satietyRow.wrap);
    metricsEl.appendChild(ageRow.wrap);

    const tailEl = doc.createElement('div');
    tailEl.className = 'eb-creature-inspector__tail';
    tailEl.setAttribute('aria-hidden', 'true');

    cardEl.appendChild(headerEl);
    cardEl.appendChild(metricsEl);
    cardEl.appendChild(tailEl);
    layerEl.appendChild(cardEl);
    container.appendChild(layerEl);
  }

  let ring = RING_COLOR.light;
  let selectedEntityId: string | null = null;
  let lastViewModel: InspectorCardViewModel | null = null;
  let pulsePhase = 0;
  let hasSeenTouchEvent = false;
  const tapTracker = new TapGestureTracker();
  const upScratch = new THREE.Vector3();

  const getViewportRect = (): { left: number; top: number; width: number; height: number } => {
    if (typeof canvas.getBoundingClientRect === 'function') {
      const r = canvas.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      }
    }
    const w = Math.max(1, canvas.clientWidth || container?.clientWidth || 390);
    const h = Math.max(1, canvas.clientHeight || container?.clientHeight || 844);
    return { left: 0, top: 0, width: w, height: h };
  };

  const hidePresentation = () => {
    ringGroup.visible = false;
    if (cardEl) {
      cardEl.setAttribute('data-hidden', 'true');
    }
  };

  const renderDomCard = (vm: InspectorCardViewModel, width: number, height: number) => {
    if (!cardEl || !vm.visibleOnScreen) {
      if (cardEl) cardEl.setAttribute('data-hidden', 'true');
      return;
    }

    cardEl.setAttribute('data-hidden', 'false');
    if (nameEl) nameEl.textContent = vm.displayName;
    if (subTextEl) {
      subTextEl.textContent = vm.encounterLabel ?? `${vm.behaviorLabel} · ${vm.trophicLabel}`;
    }

    const healthFill =
      vm.healthPercent >= 70
        ? STATUS_FILL.good
        : vm.healthPercent >= 36
          ? STATUS_FILL.warn
          : STATUS_FILL.bad;
    const satietyFill =
      vm.satietyBand === 'Well-fed'
        ? STATUS_FILL.good
        : vm.satietyBand === 'Hungry'
          ? STATUS_FILL.warn
          : STATUS_FILL.bad;

    if (dotEl) {
      dotEl.style.backgroundColor =
        vm.satietyBand === 'Starving' || vm.healthPercent < 36
          ? STATUS_FILL.bad
          : vm.behaviorLabel === 'Hunting' || vm.behaviorLabel === 'Fleeing'
            ? STATUS_FILL.warn
            : STATUS_FILL.good;
    }

    if (healthValEl) healthValEl.textContent = `${vm.healthPercent}%`;
    if (healthTrackEl) healthTrackEl.setAttribute('aria-valuenow', `${vm.healthPercent}`);
    if (healthFillEl) {
      healthFillEl.style.width = `${vm.healthPercent}%`;
      healthFillEl.style.backgroundColor = healthFill;
    }

    if (satietyValEl) {
      satietyValEl.textContent = `${vm.satietyBand} · ${vm.satietyPercent}%`;
    }
    if (satietyTrackEl) {
      satietyTrackEl.setAttribute('aria-valuenow', `${vm.satietyPercent}`);
    }
    if (satietyFillEl) {
      satietyFillEl.style.width = `${vm.satietyPercent}%`;
      satietyFillEl.style.backgroundColor = satietyFill;
    }

    if (ageValEl) ageValEl.textContent = vm.lifespanSummary;
    if (ageFillEl) {
      ageFillEl.style.width = `${Math.max(3, vm.lifespanProgressPercent)}%`;
      ageFillEl.style.backgroundColor = STATUS_FILL.info;
    }

    // Place the card with the size it is drawn at, rounded up to whole pixels so that
    // rounding the position can never push an edge past its limit. Where layout is not
    // available (no size yet), fall back to the size the style sheet asks for.
    const drawn =
      typeof cardEl.getBoundingClientRect === 'function' ? cardEl.getBoundingClientRect() : null;
    const cardWidth = Math.ceil(
      drawn?.width ||
        cardEl.offsetWidth ||
        Math.min(INSPECTOR_CARD_MAX_WIDTH_PX, Math.max(0, width - INSPECTOR_CARD_SIDE_MARGIN_PX * 2)),
    );
    const cardHeight = Math.ceil(drawn?.height || cardEl.offsetHeight || 134);
    const { left: clampedLeft, top: clampedTop, tailX } = placeInspectorCard({
      anchorX: vm.screenX,
      anchorY: vm.screenY,
      viewportWidth: width,
      viewportHeight: height,
      cardWidth,
      cardHeight,
    });
    cardEl.style.setProperty('--eb-tail-x', `${tailX.toFixed(1)}px`);
    cardEl.style.transform = `translate3d(${clampedLeft.toFixed(1)}px, ${clampedTop.toFixed(1)}px, 0)`;
  };

  const syncSelectionNow = (dt = 0, reduceMotion = false): InspectorCardViewModel | null => {
    if (!selectedEntityId || getMode() !== 'play') {
      lastViewModel = null;
      hidePresentation();
      return null;
    }

    const agent = animals.getAgentById(selectedEntityId);
    if (!agent || !agent.root.visible) {
      selectedEntityId = null;
      lastViewModel = null;
      hidePresentation();
      return null;
    }

    const rect = getViewportRect();
    const vm = buildInspectorViewModel({
      agent,
      camera,
      animalsGroup: animals.group,
      viewportWidth: rect.width,
      viewportHeight: rect.height,
      sphereRadius,
      encounterLabel: options.describeEncounter?.(selectedEntityId),
    });
    lastViewModel = vm;

    // Sync 3D selection ring in `localRoot` coordinates
    if (vm.occludedBehindGlobe) {
      ringGroup.visible = false;
    } else {
      ringGroup.visible = true;
      upScratch.set(0, 1, 0).applyQuaternion(agent.root.quaternion);
      ringGroup.position.copy(agent.root.position).addScaledVector(upScratch, 0.06);
      ringGroup.quaternion.copy(agent.root.quaternion);

      if (!reduceMotion) {
        pulsePhase = (pulsePhase + dt * 3.1) % (Math.PI * 2);
      }
      const pulse = reduceMotion ? 1 : 1 + Math.sin(pulsePhase) * 0.045;
      const baseRingScale =
        Math.max(0.75, agent.rig.spec.scale * agent.displayScaleFactor * 0.72) * pulse;
      ringGroup.scale.setScalar(baseRingScale);

      if (vm.satietyBand === 'Starving' || vm.healthPercent < 36) {
        innerRingMat.color.copy(ring.bad.inner);
        outerRingMat.color.copy(ring.bad.outer);
      } else if (vm.satietyBand === 'Hungry' || vm.healthPercent < 70) {
        innerRingMat.color.copy(ring.warn.inner);
        outerRingMat.color.copy(ring.warn.outer);
      } else {
        innerRingMat.color.copy(ring.good.inner);
        outerRingMat.color.copy(ring.good.outer);
      }
    }

    renderDomCard(vm, rect.width, rect.height);
    return vm;
  };

  const selectEntity = (entityId: string | null): InspectorCardViewModel | null => {
    selectedEntityId = entityId;
    pulsePhase = 0;
    return syncSelectionNow(0, false);
  };

  const tapAtClientPoint = (
    clientX: number,
    clientY: number,
  ): InspectorCardViewModel | null => {
    if (getMode() !== 'play') return null;
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    const rect = getViewportRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;

    const hit = pickCreatureAtScreenPoint({
      tapX: localX,
      tapY: localY,
      viewportWidth: rect.width,
      viewportHeight: rect.height,
      camera,
      agents: animals.agents,
      animalsGroup: animals.group,
      sphereRadius,
    });

    if (!hit) {
      return selectEntity(null);
    }
    return selectEntity(hit.entityId);
  };

  // --- Event wiring (touch + pointer with deduplication) ---
  const onCloseClick = (ev: Event) => {
    ev.stopPropagation();
    if ('preventDefault' in ev && typeof ev.preventDefault === 'function') {
      ev.preventDefault();
    }
    selectEntity(null);
  };
  if (closeBtnEl) {
    closeBtnEl.addEventListener('click', onCloseClick);
    closeBtnEl.addEventListener('touchend', onCloseClick, { passive: false });
  }

  const onTouchStart = (event: TouchEvent) => {
    const now = performance.now();
    if (!hasSeenTouchEvent) {
      hasSeenTouchEvent = true;
      activePointers.clear();
      tapTracker.reset();
    }
    if (getMode() !== 'play') {
      tapTracker.reset();
      return;
    }
    const count = event.touches.length;
    if (count >= 1) {
      const t = event.touches[0]!;
      tapTracker.start(t.identifier, t.clientX, t.clientY, now, count, 0);
    }
  };

  const onTouchMove = (event: TouchEvent) => {
    hasSeenTouchEvent = true;
    const count = event.touches.length;
    for (let i = 0; i < count; i += 1) {
      const t = event.touches[i]!;
      tapTracker.move(t.identifier, t.clientX, t.clientY, count);
    }
  };

  const onTouchEnd = (event: TouchEvent) => {
    const now = performance.now();
    hasSeenTouchEvent = true;
    if (getMode() !== 'play') {
      tapTracker.reset();
      return;
    }
    const changed = event.changedTouches?.[0];
    const res = tapTracker.end(
      changed ? changed.identifier : 0,
      changed ? changed.clientX : NaN,
      changed ? changed.clientY : NaN,
      now,
      event.touches.length,
    );
    if (res.isTap) {
      tapAtClientPoint(res.clientX, res.clientY);
    }
  };

  const onTouchCancel = () => {
    hasSeenTouchEvent = true;
    tapTracker.reset();
  };

  const activePointers = new Set<number>();

  const onPointerDown = (event: PointerEvent) => {
    const now = performance.now();
    if (event.pointerType === 'touch' && hasSeenTouchEvent) return;
    if (getMode() !== 'play') {
      activePointers.clear();
      tapTracker.reset();
      return;
    }
    activePointers.add(event.pointerId);
    tapTracker.start(
      event.pointerId,
      event.clientX,
      event.clientY,
      now,
      activePointers.size,
      event.button ?? 0,
    );
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch' && hasSeenTouchEvent) return;
    if (!activePointers.has(event.pointerId)) return;
    tapTracker.move(event.pointerId, event.clientX, event.clientY, activePointers.size);
  };

  const onPointerUp = (event: PointerEvent) => {
    const now = performance.now();
    if (event.pointerType === 'touch' && hasSeenTouchEvent) return;
    const wasActive = activePointers.delete(event.pointerId);
    if (!wasActive) return;
    if (getMode() !== 'play') {
      tapTracker.reset();
      return;
    }
    const res = tapTracker.end(
      event.pointerId,
      event.clientX,
      event.clientY,
      now,
      activePointers.size,
    );
    if (res.isTap) {
      tapAtClientPoint(res.clientX, res.clientY);
    }
  };

  const onPointerCancel = (event: PointerEvent) => {
    if (event.pointerType === 'touch' && hasSeenTouchEvent) return;
    activePointers.delete(event.pointerId);
    tapTracker.reset();
  };

  canvas.addEventListener('touchstart', onTouchStart as EventListener, { passive: true });
  canvas.addEventListener('touchmove', onTouchMove as EventListener, { passive: true });
  canvas.addEventListener('touchend', onTouchEnd as EventListener, { passive: true });
  canvas.addEventListener('touchcancel', onTouchCancel as EventListener, { passive: true });
  canvas.addEventListener('pointerdown', onPointerDown as EventListener);
  canvas.addEventListener('pointermove', onPointerMove as EventListener);
  canvas.addEventListener('pointerup', onPointerUp as EventListener);
  canvas.addEventListener('pointercancel', onPointerCancel as EventListener);

  return {
    ringGroup,
    getSelectedEntityId: () => selectedEntityId,
    getSelectedViewModel: () => lastViewModel,
    selectEntity,
    tapAtClientPoint,
    update: (dt: number, reduceMotion: boolean) => {
      syncSelectionNow(dt, reduceMotion);
    },
    setScheme: (scheme: ColorScheme) => {
      ring = RING_COLOR[scheme];
      // Repaint a ring that is already showing, without waiting for the next frame.
      syncSelectionNow(0, false);
    },
    getRingColorHex: () => innerRingMat.color.getHexString(),
    layoutCardAt: (clientX: number, clientY: number) => {
      if (!cardEl || !lastViewModel) return null;
      const rect = getViewportRect();
      renderDomCard(
        {
          ...lastViewModel,
          screenX: clientX - rect.left,
          screenY: clientY - rect.top,
          visibleOnScreen: true,
        },
        rect.width,
        rect.height,
      );
      const box = cardEl.getBoundingClientRect();
      return { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
    },
    dispose: () => {
      canvas.removeEventListener('touchstart', onTouchStart as EventListener);
      canvas.removeEventListener('touchmove', onTouchMove as EventListener);
      canvas.removeEventListener('touchend', onTouchEnd as EventListener);
      canvas.removeEventListener('touchcancel', onTouchCancel as EventListener);
      canvas.removeEventListener('pointerdown', onPointerDown as EventListener);
      canvas.removeEventListener('pointermove', onPointerMove as EventListener);
      canvas.removeEventListener('pointerup', onPointerUp as EventListener);
      canvas.removeEventListener('pointercancel', onPointerCancel as EventListener);
      if (closeBtnEl) {
        closeBtnEl.removeEventListener('click', onCloseClick);
        closeBtnEl.removeEventListener('touchend', onCloseClick);
      }
      if (layerEl && layerEl.parentElement) {
        layerEl.parentElement.removeChild(layerEl);
      }
      innerRingGeo.dispose();
      innerRingMat.dispose();
      outerRingGeo.dispose();
      outerRingMat.dispose();
      activePointers.clear();
      tapTracker.reset();
      selectedEntityId = null;
      lastViewModel = null;
    },
  };
}
