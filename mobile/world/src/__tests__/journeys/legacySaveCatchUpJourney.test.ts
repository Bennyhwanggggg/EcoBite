import { describe, expect, it } from 'vitest';

import {
  advanceSessionToWallClock,
  createSession,
  deserializeSession,
  serializeSession,
} from '../../sim';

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

    // 4. Current v2 full save -> warm V8 JIT once, then verify 24h wall-clock catch-up stays bounded.
    const v2Restored = deserializeSession(serializedV2);
    advanceSessionToWallClock(v2Restored, {
      lastSimulatedAtMs: nowMs - 60_000,
      nowMs,
      maxBudgetMs: 18,
    });
    const catchUp = advanceSessionToWallClock(v2Restored, {
      lastSimulatedAtMs: saved24hAgoMs,
      nowMs,
      maxBudgetMs: 18,
    });
    expect(catchUp.elapsedWallSec).toBe(86_400);
    expect(catchUp.cpuDurationMs).toBeLessThan(catchUpCpuBudgetMs);
    expect(catchUp.session.simTime).toBeCloseTo(fresh.simTime + 86_400, 1);
    expect(catchUp.session.state.entities.length).toBeGreaterThan(15);
  });
});
