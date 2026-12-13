import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';

import { createSeededRng } from '../../attributes/providers';
import { CAMERA_TUNING } from '../../render/cameraTuning';
import { WORLD } from '../../render/palette';
import { createTerrainField } from '../../render/terrain';
import { createTouchRig, PHONE_SCREENS, samePose, type Finger, type TouchRig } from '../helpers/touchRig';

const SEEDS = [20261213, 7, 991];
const SCREENS = Object.values(PHONE_SCREENS);

let rig: TouchRig | null = null;
afterEach(() => {
  rig?.dispose();
  rig = null;
});

function finite(r: TouchRig): boolean {
  const p = r.pose();
  return [p.anchor.x, p.anchor.y, p.anchor.z, p.eye.x, p.eye.y, p.eye.z, p.height, p.yaw, p.pitch].every(
    Number.isFinite,
  );
}

/** The ground-side pose: what a gesture may change. The eye also eases over terrain by itself. */
function groundPose(r: TouchRig) {
  const p = r.pose();
  return { anchor: p.anchor, height: p.height, yaw: p.yaw };
}

function sameGroundPose(a: ReturnType<typeof groundPose>, b: ReturnType<typeof groundPose>): boolean {
  return a.anchor.distanceTo(b.anchor) <= 1e-12 && a.height === b.height && a.yaw === b.yaw;
}

describe('Fuzz: camera gestures on phone screens', () => {
  it('touches that stay inside the tap slop never move the camera, in any order and at any zoom', () => {
    const terrain = createTerrainField(20261128);
    for (const seed of SEEDS) {
      const rng = createSeededRng(seed);
      for (const screen of SCREENS) {
        const r = createTouchRig({
          ...screen,
          controls: { getGroundHeightAtLocalDir: (ux, uy, uz) => terrain.heightAtDirection(ux, uy, uz) },
        });
        rig = r;
        for (let round = 0; round < 60; round += 1) {
          r.controls.setPose({
            panX: (rng() - 0.5) * 1600,
            panZ: (rng() - 0.5) * 800,
            yaw: (rng() - 0.5) * 6,
            pitch: 0.54,
            height: WORLD.minZoom + rng() * (WORLD.maxZoom - WORLD.minZoom),
          });
          // Let the camera finish easing over the terrain it was put down on.
          for (let i = 0; i < 90; i += 1) r.controls.update(1 / 60);
          const rest = r.pose();

          const x = rng() * screen.width;
          const y = rng() * screen.height;
          const reach = rng() * (CAMERA_TUNING.tapSlopPx - 0.05);
          r.down([{ id: 1, x, y }]);
          const moves = Math.floor(rng() * 8);
          for (let m = 0; m < moves; m += 1) {
            const a = rng() * Math.PI * 2;
            const d = rng() * reach;
            r.move([{ id: 1, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d }], 1 + rng() * 30);
            if (rng() < 0.3) r.controls.update(1 / 60);
          }
          if (rng() < 0.2) r.cancel([], rng() * 40);
          else r.up([], rng() * 40);
          expect(samePose(rest, r.pose()), `seed ${seed} round ${round}`).toBe(true);
          r.frames(20);
          expect(samePose(rest, r.pose()), `seed ${seed} round ${round} after`).toBe(true);
        }
        r.dispose();
        rig = null;
      }
    }
  });

  it('random drags, pinches, lifts and cancels: no jump, bounded steps, and the camera comes to rest', () => {
    const terrain = createTerrainField(20261128);
    const tune = CAMERA_TUNING.glide;
    for (const seed of SEEDS) {
      const rng = createSeededRng(seed * 31 + 1);
      for (const screen of SCREENS) {
        const r = createTouchRig({
          ...screen,
          controls: { getGroundHeightAtLocalDir: (ux, uy, uz) => terrain.heightAtDirection(ux, uy, uz) },
        });
        rig = r;
        r.controls.setPose({ panX: 0, panZ: 0, yaw: 0, pitch: 0.54, height: WORLD.cameraHeight });

        for (let episode = 0; episode < 120; episode += 1) {
          if (rng() < 0.08) {
            r.controls.setPose({
              panX: (rng() - 0.5) * 1600,
              panZ: (rng() - 0.5) * 800,
              height: WORLD.minZoom + rng() * (WORLD.maxZoom - WORLD.minZoom),
            });
          }
          let fingers: Finger[] = [];
          let nextId = 1;
          const land = () => {
            fingers = [...fingers, { id: nextId, x: rng() * screen.width, y: rng() * screen.height }];
            nextId += 1;
            const before = groundPose(r);
            r.wait(rng() * 30);
            r.down(fingers);
            // A finger landing never moves anything by itself.
            expect(sameGroundPose(before, groundPose(r)), `land seed ${seed} ep ${episode}`).toBe(true);
          };
          land();
          let fastestPxPerSec = 0;
          const steps = 4 + Math.floor(rng() * 30);
          for (let s = 0; s < steps; s += 1) {
            const roll = rng();
            if (roll < 0.06 && fingers.length < 3) {
              land();
            } else if (roll < 0.12 && fingers.length > 1) {
              const before = groundPose(r);
              const lifted = Math.floor(rng() * fingers.length);
              fingers = fingers.filter((_, i) => i !== lifted);
              r.up(fingers, rng() * 20);
              // Lifting one finger of several never moves anything.
              expect(sameGroundPose(before, groundPose(r)), `lift-one seed ${seed} ep ${episode}`).toBe(true);
            } else if (roll < 0.2) {
              // Fingers down and still while frames pass: the globe stays where it is.
              const before = groundPose(r);
              for (let f = 0; f < 6; f += 1) {
                r.wait(16);
                r.controls.update(1 / 60);
              }
              expect(sameGroundPose(before, groundPose(r)), `rest seed ${seed} ep ${episode}`).toBe(true);
            } else if (roll < 0.23) {
              r.move([{ id: fingers[0]!.id, x: Number.NaN, y: Number.POSITIVE_INFINITY }], 8);
            } else {
              const dtMs = 4 + rng() * 28;
              const stride = rng() < 0.15 ? 400 : 40;
              const next = fingers.map((f) => ({
                id: f.id,
                x: f.x + (rng() - 0.5) * stride,
                y: f.y + (rng() - 0.5) * stride,
              }));
              const travelled = Math.hypot(next[0]!.x - fingers[0]!.x, next[0]!.y - fingers[0]!.y);
              const before = r.anchor();
              const reach = r.controls.getScreenCentreGroundPerPx().along;
              r.move(next, dtMs);
              if (fingers.length === 1) {
                fastestPxPerSec = Math.max(fastestPxPerSec, (travelled / dtMs) * 1000);
                // One finger cannot move the ground faster than the capped drag rate, plus the
                // share of a step that may be spent catching up with the terrain.
                const allowed =
                  travelled *
                    reach *
                    CAMERA_TUNING.drag.maxGainVsScreenCentre *
                    (1 + CAMERA_TUNING.drag.terrainCatchUp) *
                    1.05 +
                  1e-6;
                expect(r.groundBetween(before, r.anchor()), `step seed ${seed} ep ${episode}`).toBeLessThanOrEqual(
                  allowed,
                );
              }
              fingers = next;
            }
            expect(finite(r)).toBe(true);
          }

          const single = fingers.length === 1;
          const atLift = r.anchor();
          const reachAtLift = r.controls.getScreenCentreGroundPerPx().along;
          const cancelled = rng() < 0.2;
          const lostWindow = !cancelled && rng() < 0.1;
          if (cancelled) r.cancel([], rng() * 30);
          else if (lostWindow) r.hostWindow.emit('blur');
          else r.up([], rng() * 30);
          if (cancelled || lostWindow || !single) expect(r.controls.isGliding()).toBe(false);

          // Whatever was left running is modest and over within the glide limit.
          const frames = Math.ceil(((tune.maxDurationMs + 50) / 1000) * 60);
          r.frames(frames);
          expect(r.controls.isGliding()).toBe(false);
          const glideCeiling =
            ((tune.carry * tune.maxReleaseSpeedPxPerSec) / tune.decayPerSec) *
            reachAtLift *
            CAMERA_TUNING.drag.maxGainVsScreenCentre;
          expect(r.groundBetween(atLift, r.anchor())).toBeLessThanOrEqual(glideCeiling * 1.05);

          // From here on only the eye may still be easing over the terrain, and not for long.
          const settled = groundPose(r);
          r.frames(180);
          expect(sameGroundPose(settled, groundPose(r)), `rest seed ${seed} ep ${episode}`).toBe(true);
          const still = r.pose();
          expect(r.frames(30).movedForMs).toBe(0);
          expect(samePose(still, r.pose())).toBe(true);
          expect(finite(r)).toBe(true);
          expect(new THREE.Vector3(...r.controls.getState().anchorNormal).length()).toBeCloseTo(1, 6);
        }
        r.dispose();
        rig = null;
      }
    }
  });
});
