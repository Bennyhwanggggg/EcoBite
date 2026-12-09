import { describe, expect, it } from 'vitest';

import {
  advanceSessionToWallClock,
  createSession,
  deserializeSession,
  MAX_CATCHUP_SUBSTEPS,
  serializeSession,
} from '../../sim';
import { CATCH_UP_PACE_REPEATS, catchUpPaceViolation, type CatchUpPaceSample } from '../../sim/catchUpPace';

const LOCAL_CATCH_UP_CPU_BUDGET_MS = 20;
const CI_CATCH_UP_CPU_BUDGET_MS = 80;
const catchUpCpuBudgetMs = process.env.CI
  ? CI_CATCH_UP_CPU_BUDGET_MS
  : LOCAL_CATCH_UP_CPU_BUDGET_MS;

describe('Journey 2 (World Engine): Legacy M1/M2/M3 & Current v2 Saves + bounded 24h Offline Catch-Up', () => {
  it('migrates M1 world-only, M2 pre-marine, M3 extincted v1, and current v2 saves within the local/CI CPU budget', () => {
    const nowMs = 1_796_025_000_000;
    const saved24hAgoMs = nowMs - 86_400_000;

    // 1. M1 minimal world-only save
    const m1Restored = deserializeSession({
      worldSeed: 101,
      simTime: 45,
      attributes: {
        landIntensity: 0.3,
        waterDemand: 0.35,
        trophicPressure: 0.25,
        pollution: 0.12,
        recovery: 0.55,
        energy: 0.6,
      },
      version: 1,
    });
    expect(m1Restored.state.entities.length).toBeGreaterThan(20);
    expect(m1Restored.state.floraStands.length).toBeGreaterThan(50);

    // 2. M2 pre-marine spatial save (lacks marineState -> backfills marine fauna & flora)
    const fresh = createSession(202);
    const serializedV2 = serializeSession(fresh, { nowMs: saved24hAgoMs });
    const m2Legacy = {
      ...serializedV2,
      state: {
        ...serializedV2.state,
        entities: serializedV2.state.entities?.filter(
          (e) => (e as { speciesId?: string }).speciesId === 'rabbit',
        ),
        marineState: undefined,
      },
    };
    const m2Restored = deserializeSession(m2Legacy);
    expect(
      m2Restored.state.entities.some((e) => e.speciesId === 'dolphin' || e.speciesId === 'clownfish'),
    ).toBe(true);

    // 3. M3 extincted pre-PR-#9 population-only v1 save -> reseeds living biosphere
    const m3Restored = deserializeSession({
      worldSeed: 303,
      simTime: 90,
      attributes: fresh.attributes,
      state: {
        populations: [
          { speciesId: 'rabbit', count: 0 },
          { speciesId: 'deer', count: 0 },
          { speciesId: 'grass', count: 35 },
        ],
        landCover: fresh.state.landCover,
      },
      version: 1,
    });
    expect(m3Restored.state.entities.length).toBeGreaterThan(20);

    // 4. Current v2 full save -> 24h catch-up stays inside the substep cap.
    // Timing is the median of several repeats against the same 20ms local and
    // 80ms CI ceilings. A single sample sits on runner noise.
    const v2Restored = deserializeSession(serializedV2);
    const paceSamples: CatchUpPaceSample[] = [];
    let catchUp!: ReturnType<typeof advanceSessionToWallClock>;
    for (let repeat = 0; repeat < CATCH_UP_PACE_REPEATS; repeat += 1) {
      catchUp = advanceSessionToWallClock(v2Restored, {
        lastSimulatedAtMs: saved24hAgoMs,
        nowMs,
        maxBudgetMs: 18,
      });
      paceSamples.push({
        cpuDurationMs: catchUp.cpuDurationMs,
        integratedSubsteps: catchUp.integratedSubsteps,
      });
    }
    expect(catchUp.elapsedWallSec).toBe(86_400);
    expect(catchUp.integratedSubsteps).toBeLessThanOrEqual(MAX_CATCHUP_SUBSTEPS);
    expect(catchUpPaceViolation(paceSamples, { medianCpuMs: catchUpCpuBudgetMs })).toBeNull();
    expect(catchUp.session.simTime).toBeCloseTo(fresh.simTime + 86_400, 1);
    expect(catchUp.session.state.entities.length).toBeGreaterThan(15);
  });
});
