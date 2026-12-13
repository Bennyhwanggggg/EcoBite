import { describe, expect, it } from 'vitest';

import {
  MAX_PLACED_ITEMS as WORLD_MAX_PLACED_ITEMS,
  PLACED_KINDS,
  PLACED_SPECS,
  THRIVING_VITALITY,
  WILTING_VITALITY,
  canPlace,
  createSession,
  dietVitality,
} from '../../world/src/sim';
import { dietToAttributes } from '../attributes/diet';
import { DIET_PRESETS } from '../attributes/types';
import { MAX_PLACED_ITEMS, PLACE_REFUSALS, sanitizePlacingSpot } from '../bridge/messages';
import { foodProfile } from '../foodRecognition/classMap';
import { MAX_PLACES, UNLOCKS } from './catalog';
import { describeSpot, isPlaceable } from './places';

/**
 * The app shell and the world name the same things in two places: the items, the
 * reasons a spot is refused, and how many places there are. This holds them together.
 */
describe('what the shell and the world agree on about placing', () => {
  it('gives every item the Journal unlocks the same name and kind in the world', () => {
    const placeable = UNLOCKS.filter(isPlaceable);
    expect(placeable.map((u) => u.id).sort()).toEqual([...PLACED_KINDS].sort());
    for (const unlock of placeable) {
      expect(PLACED_SPECS[unlock.id as (typeof PLACED_KINDS)[number]].type, unlock.id).toBe(unlock.effect.kind);
    }
  });

  it('holds the same number of places on both sides', () => {
    expect(MAX_PLACES).toBe(WORLD_MAX_PLACED_ITEMS);
    expect(MAX_PLACED_ITEMS).toBe(WORLD_MAX_PLACED_ITEMS);
  });

  it('has words for every reason the world gives, on every tile of a home patch', () => {
    const session = createSession(20261128);
    const { width, height } = session.state.terrain;
    const everything = { places: WORLD_MAX_PLACED_ITEMS, kinds: PLACED_KINDS };
    const seen = new Set<string>();
    for (const kind of PLACED_KINDS) {
      for (let gridY = -1; gridY <= height; gridY += 1) {
        for (let gridX = -1; gridX <= width; gridX += 1) {
          const verdict = canPlace(session, kind, gridX, gridY, everything);
          if (verdict.ok) continue;
          seen.add(verdict.reason);
          // What the world posts for this tile reads back as the same refusal, with words for it.
          const spot = sanitizePlacingSpot({
            kind,
            ok: false,
            reason: verdict.reason,
            ground: verdict.site?.ground,
            region: verdict.site?.region,
          });
          expect(spot?.reason, `${kind} at ${gridX},${gridY}`).toBe(verdict.reason);
          expect(describeSpot(spot).text).not.toMatch(/this ground|undefined|is not unlocked/);
        }
      }
    }
    for (const reason of seen) expect(PLACE_REFUSALS).toContain(reason);
    // A real patch turns up most of the reasons: sea, lava, wrong ground, region, wetness, edges.
    expect(seen.size).toBeGreaterThanOrEqual(9);
    for (const reason of ['not-unlocked', 'no-places-left', 'unknown-kind']) {
      expect(canPlace(session, reason === 'unknown-kind' ? 'castle' : 'stone-cairn', 3, 3, {
        places: reason === 'no-places-left' ? 0 : 3,
        kinds: reason === 'not-unlocked' ? [] : PLACED_KINDS,
      })).toMatchObject({ ok: false, reason });
    }
  });

  it('lets a planting thrive on the plates a player is encouraged toward, and wilt on the heaviest', () => {
    const on = (shares: Parameters<typeof dietToAttributes>[0]) => dietVitality(dietToAttributes(shares));
    expect(on(DIET_PRESETS['plant-forward'].shares)).toBeGreaterThanOrEqual(0.85);
    expect(on(DIET_PRESETS.mediterranean.shares)).toBeGreaterThanOrEqual(THRIVING_VITALITY);
    expect(on(DIET_PRESETS.balanced.shares)).toBeGreaterThanOrEqual(THRIVING_VITALITY);
    expect(on(DIET_PRESETS['livestock-heavy'].shares)).toBeLessThanOrEqual(WILTING_VITALITY);
    expect(on(foodProfile('redMeat').shares)).toBeLessThanOrEqual(WILTING_VITALITY);
    // The lighter the plate, the better the planting does, in order.
    const order = [
      on(foodProfile('plant').shares),
      on(DIET_PRESETS['plant-forward'].shares),
      on(DIET_PRESETS.mediterranean.shares),
      on(DIET_PRESETS.balanced.shares),
      on(DIET_PRESETS['livestock-heavy'].shares),
      on(foodProfile('redMeat').shares),
    ];
    expect([...order].sort((a, b) => b - a)).toEqual(order);
  });
});
