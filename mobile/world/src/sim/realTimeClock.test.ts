import { describe, expect, it } from 'vitest';

import {
  CATCH_UP_PACE_REPEATS,
  CATCH_UP_SUBSTEP_CAP,
  catchUpPaceViolation,
  type CatchUpPaceSample,
} from './catchUpPace';
import {
  applyDiet,
  applyFood,
  createSession,
  populationCounts,
  speciesCarryingCapacity,
  sustainableHeadCount,
} from './engine';
import { LOCOMOTION_SPECIES_IDS } from './locomotion';
import {
  advanceSessionToWallClock,
  awayDigestShare,
  classifyDayCyclePhase,
  computeOfflineCatchUpPlan,
  computeRealWorldDayCycle,
  computeSpeciesDielActivityMultiplier,
  DEFAULT_CATCHUP_BUDGET_MS,
  formatLocalClockHour,
  MAX_CATCHUP_SUBSTEPS,
  MAX_ECOLOGICAL_CATCHUP_WINDOW_SEC,
  MIN_MOONLIGHT_HEMI_INTENSITY,
  MIN_MOONLIGHT_KEY_INTENSITY,
  PREVIEW_SHOWCASE_LOCAL_HOUR,
  RealTimeSimClock,
} from './realTimeClock';
import { deserializeSession, serializeSession } from './serialize';
import { ANIMAL_SPECIES, SPECIES_DEFS } from './species';
import { getTileAt, isSafeForDomain } from './terrain';
import type { GameSession } from './types';

/** Animals the session's habitat feeds, summed over every species. */
function fedHeadCount(session: GameSession): number {
  const { state } = session;
  return ANIMAL_SPECIES.reduce(
    (sum, id) =>
      sum +
      sustainableHeadCount(
        speciesCarryingCapacity(
          id,
          state.landCover,
          session.effectiveAttributes,
          state.pondState,
          state.marineState,
          state.floraStands,
          state.terrain,
        ),
      ),
    0,
  );
}

describe('real-world local time-of-day cycle & stylized moonlit night', () => {
  it('classifies all 6 local day-night phases and formats 12-hour clock labels cleanly', () => {
    expect(classifyDayCyclePhase(2.0).phase).toBe('night');
    expect(classifyDayCyclePhase(5.5).phase).toBe('dawn');
    expect(classifyDayCyclePhase(8.25).phase).toBe('morning');
    expect(classifyDayCyclePhase(13.0).phase).toBe('midday');
    expect(classifyDayCyclePhase(17.25).phase).toBe('golden_hour');
    expect(classifyDayCyclePhase(19.5).phase).toBe('twilight');
    expect(classifyDayCyclePhase(22.5).phase).toBe('night');

    expect(formatLocalClockHour(0)).toBe('12:00 AM');
    expect(formatLocalClockHour(5.5)).toBe('5:30 AM');
    expect(formatLocalClockHour(12.084)).toBe('12:05 PM');
    expect(formatLocalClockHour(23.75)).toBe('11:45 PM');
  });

  it('never drops into pitch-black darkness at night and honors previewShowcase morning override', () => {
    // Sweep every 15 minutes across the entire 24-hour clock under both pristine and stressed worlds
    for (let m = 0; m < 24 * 4; m += 1) {
      const hour = m / 4;
      for (const stressMix of [0, 0.5, 1.0]) {
        const cycle = computeRealWorldDayCycle({ overrideHour: hour, stressMix });
        expect(Number.isFinite(cycle.solarElevationDeg)).toBe(true);
        expect(Number.isFinite(cycle.lunarElevationDeg)).toBe(true);
        expect(cycle.lighting.keyIntensity).toBeGreaterThanOrEqual(
          MIN_MOONLIGHT_KEY_INTENSITY,
        );
        expect(cycle.lighting.hemiIntensity).toBeGreaterThanOrEqual(
          MIN_MOONLIGHT_HEMI_INTENSITY,
        );
        expect(cycle.underwaterLightFactor).toBeGreaterThanOrEqual(0.18);
      }
    }

    const midnight = computeRealWorldDayCycle({ overrideHour: 1.0 });
    const midday = computeRealWorldDayCycle({ overrideHour: 12.5 });
    expect(midnight.isNight).toBe(true);
    expect(midday.isNight).toBe(false);
    expect(midday.lighting.keyIntensity).toBeGreaterThan(midnight.lighting.keyIntensity);
    expect(midday.solarElevationDeg).toBeGreaterThan(60);
    expect(midnight.solarElevationDeg).toBeLessThan(0);

    // Homescreen preview mode overrides even 2:00 AM device clock to bright showcase morning
    const midnightEpoch = new Date(2026, 10, 29, 2, 0, 0).getTime();
    const preview = computeRealWorldDayCycle({
      nowMs: midnightEpoch,
      previewShowcase: true,
    });
    expect(preview.localHour).toBeCloseTo(PREVIEW_SHOWCASE_LOCAL_HOUR, 5);
    expect(preview.phase).toBe('morning');
    expect(preview.lighting.keyIntensity).toBeGreaterThan(1.1);
  });

  it('modulates diurnal, crepuscular, nocturnal, and cathemeral rhythms across all 23 species', () => {
    const dawn = computeRealWorldDayCycle({ overrideHour: 5.85 });
    const midday = computeRealWorldDayCycle({ overrideHour: 13.5 });
    const dusk = computeRealWorldDayCycle({ overrideHour: 19.65 });
    const night = computeRealWorldDayCycle({ overrideHour: 1.5 });

    // Diurnal songbird & falcon peak in dawn/daylight and quiet down at night
    expect(computeSpeciesDielActivityMultiplier('bird', dawn)).toBeGreaterThan(
      computeSpeciesDielActivityMultiplier('bird', night),
    );
    expect(computeSpeciesDielActivityMultiplier('falcon', midday)).toBeGreaterThan(
      computeSpeciesDielActivityMultiplier('falcon', night),
    );

    // Crepuscular deer & rabbit peak at dawn/dusk above midday
    expect(computeSpeciesDielActivityMultiplier('deer', dawn)).toBeGreaterThan(
      computeSpeciesDielActivityMultiplier('deer', midday),
    );
    expect(computeSpeciesDielActivityMultiplier('rabbit', dusk)).toBeGreaterThan(
      computeSpeciesDielActivityMultiplier('rabbit', midday),
    );

    // Nocturnal frog, common octopus, shore crab, and crocodile peak at night/twilight
    for (const nocturnalId of ['frog', 'common_octopus', 'shore_crab', 'crocodile'] as const) {
      expect(computeSpeciesDielActivityMultiplier(nocturnalId, night)).toBeGreaterThan(
        computeSpeciesDielActivityMultiplier(nocturnalId, midday),
      );
    }

    // All 23 species stay positive and finite at every phase (no frozen world at night!)
    for (const id of LOCOMOTION_SPECIES_IDS) {
      for (const cycle of [dawn, midday, dusk, night]) {
        const mult = computeSpeciesDielActivityMultiplier(id, cycle);
        expect(mult).toBeGreaterThanOrEqual(0.4);
        expect(mult).toBeLessThanOrEqual(1.25);
      }
    }
  });
});

describe('RealTimeSimClock 1:1 wall-clock pacing & offline elapsed-time catch-up', () => {
  it('advances exact 1:1 real-world seconds across 30 Hz, 60 Hz, and 120 Hz frame rates', () => {
    for (const hz of [30, 60, 120]) {
      const startMs = 1_764_378_000_000;
      const clock = new RealTimeSimClock(startMs);
      let totalDt = 0;
      const stepMs = 1000 / hz;

      for (let i = 1; i <= hz * 3; i += 1) {
        const delta = clock.consumeFrameDelta(startMs + i * stepMs);
        expect(delta.needsCatchUp).toBe(false);
        totalDt += delta.liveDtSec;
      }

      // 3 real-world seconds = 3.000 sim seconds regardless of display Hz!
      expect(totalDt).toBeCloseTo(3.0, 2);
    }

    // Background gap > MIN_OFFLINE_CATCHUP_SEC flags needsCatchUp cleanly
    const clock = new RealTimeSimClock(1_000_000);
    clock.pause(1_000_000);
    expect(clock.consumeFrameDelta(1_010_000).liveDtSec).toBe(0);
    const resumed = clock.resume(1_060_000);
    expect(resumed.elapsedOfflineSec).toBeCloseTo(60, 4);
    expect(clock.consumeFrameDelta(1_060_000).needsCatchUp).toBe(true);
  });

  it('integrates 5s, 5min, 6h, and 3-day offline absences within the substep cap and median CPU budget, with zero NaN, zero lava spawns, and genuine ecological progress', () => {
    const baseNowMs = 1_764_378_000_000;
    const initial = createSession(20261129);

    // Apply a restorative plant-forward diet + meal impulse right before closing the app
    let preClose = applyDiet(initial, {
      plants: 0.68,
      meat: 0.06,
      dairy: 0.08,
      seafood: 0.08,
      processed: 0.1,
    });
    preClose = applyFood(preClose, {
      recovery: 0.9,
      pollution: 0.04,
      landIntensity: 0.14,
    });

    // Frame-0 effectiveAttributes has not snapped yet
    const gapBefore = Math.abs(
      preClose.attributes.recovery - preClose.effectiveAttributes.recovery,
    );
    expect(gapBefore).toBeGreaterThan(0.15);

    expect(MAX_CATCHUP_SUBSTEPS).toBe(CATCH_UP_SUBSTEP_CAP);

    for (const elapsedSec of [5, 300, 21_600, 259_200]) {
      const plan = computeOfflineCatchUpPlan(elapsedSec);
      expect(plan.substeps.length).toBeGreaterThan(0);
      expect(plan.substeps.length).toBeLessThanOrEqual(MAX_CATCHUP_SUBSTEPS);
      expect(plan.integratedEcologySec).toBeLessThanOrEqual(MAX_ECOLOGICAL_CATCHUP_WINDOW_SEC);

      const samples: CatchUpPaceSample[] = [];
      let res!: ReturnType<typeof advanceSessionToWallClock>;
      for (let repeat = 0; repeat < CATCH_UP_PACE_REPEATS; repeat += 1) {
        res = advanceSessionToWallClock(preClose, {
          lastSimulatedAtMs: baseNowMs,
          nowMs: baseNowMs + elapsedSec * 1000,
          maxBudgetMs: DEFAULT_CATCHUP_BUDGET_MS,
        });
        samples.push({
          cpuDurationMs: res.cpuDurationMs,
          integratedSubsteps: res.integratedSubsteps,
        });
      }
      // One GitHub sample of this loop read 51.49ms against the 50ms ceiling.
      // The median of several repeats against that ceiling, plus the hard
      // substep cap, is the check.
      expect(catchUpPaceViolation(samples, { medianCpuMs: 50 })).toBeNull();
      expect(res.elapsedWallSec).toBeCloseTo(elapsedSec, 3);
      expect(res.session.simTime).toBeCloseTo(preClose.simTime + elapsedSec, 2);

      // Verify zero NaN across attributes, terrain, flora, pond, entities, and samples
      for (const v of Object.values(res.session.effectiveAttributes)) {
        expect(Number.isFinite(v)).toBe(true);
      }
      expect(Number.isFinite(res.session.state.pondState.dissolvedOxygen)).toBe(true);
      expect(res.session.state.floraStands.length).toBeGreaterThan(10);

      const counts = populationCounts(res.session);
      const totalAnimals = res.session.state.entities.length;
      // Wildlife survives and reproduces — no Euler mass-starvation or population explosion!
      expect(totalAnimals).toBeGreaterThan(20);
      // No more than the habitat feeds, species by species.
      expect(totalAnimals).toBeLessThanOrEqual(fedHeadCount(res.session) + 4);
      expect(counts.rabbit).toBeGreaterThan(0);

      for (const entity of res.session.state.entities) {
        expect(Number.isFinite(entity.position.x)).toBe(true);
        expect(Number.isFinite(entity.position.z)).toBe(true);
        expect(Number.isFinite(entity.hunger)).toBe(true);
        expect(entity.health).toBeGreaterThan(0);
        const tile = getTileAt(
          res.session.state.terrain,
          entity.position.x,
          entity.position.z,
        );
        expect(tile.biome).not.toBe('lava');
        expect(isSafeForDomain(entity.domain, tile.biome)).toBe(true);
      }

      if (elapsedSec >= 300) {
        // After 5+ minutes away, effectiveAttributes has relaxed fully toward target diet
        // and transient meal pendingImpulse has decayed cleanly toward 0!
        expect(
          Math.abs(
            res.session.effectiveAttributes.recovery - res.session.attributes.recovery,
          ),
        ).toBeLessThan(0.02);
        expect(
          Math.abs(res.session.state.pendingImpulse?.recovery ?? 0),
        ).toBeLessThan(0.05);
        expect(res.session.samples.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('persists lastSimulatedAtMs in autosave and migrates legacy entity speeds on deserialize', () => {
    const stampedNowMs = 1_764_380_123_456;
    const base = createSession(20261129);
    const blob = serializeSession(base, { nowMs: stampedNowMs });
    expect(blob.lastSimulatedAtMs).toBe(stampedNowMs);

    // Inject an uncalibrated pre-ERS-25 entity speed (e.g. turtle speed = 1.35 sim units/s)
    const turtleIdx = blob.state.entities!.findIndex((e) => e.speciesId === 'turtle');
    expect(turtleIdx).toBeGreaterThanOrEqual(0);
    blob.state.entities![turtleIdx] = {
      ...blob.state.entities![turtleIdx]!,
      speed: 1.35,
    };

    const restored = deserializeSession(blob);
    expect(restored.lastSimulatedAtMs).toBe(stampedNowMs);
    const restoredTurtle = restored.state.entities[turtleIdx]!;
    expect(restoredTurtle.speed).toBeLessThanOrEqual(SPECIES_DEFS.turtle.speed * 1.26);
    expect(restoredTurtle.speed).toBeGreaterThanOrEqual(SPECIES_DEFS.turtle.speed * 0.74);
  });
});

describe('the fixed share an animal draws from its id', () => {
  it('spreads the animals of one species over the whole range, and is the same every time', () => {
    // Ids of one species differ only in their last digits. Their shares used to fall within
    // a few hundredths of each other, so a species' hunters came back hungry together.
    for (const species of ['dolphin', 'sea_otter', 'seagull', 'fox']) {
      const shares = Array.from({ length: 40 }, (_, i) => awayDigestShare(`${species}-${40 + i}`));
      for (const share of shares) {
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThan(1);
      }
      for (let quarter = 0; quarter < 4; quarter += 1) {
        const inQuarter = shares.filter((s) => s >= quarter / 4 && s < (quarter + 1) / 4).length;
        expect(inQuarter, `${species}, quarter ${quarter + 1}`).toBeGreaterThanOrEqual(4);
      }
      // Ids next to each other are not next to each other in share: ten in a row span
      // well over a third of the range.
      for (let i = 0; i + 10 <= shares.length; i += 10) {
        const ten = shares.slice(i, i + 10);
        expect(Math.max(...ten) - Math.min(...ten), `${species} ${40 + i}`).toBeGreaterThan(0.4);
      }
    }
    expect(awayDigestShare('dolphin-46')).toBe(awayDigestShare('dolphin-46'));
    expect(awayDigestShare('dolphin-46')).not.toBe(awayDigestShare('dolphin-47'));
  });
});
