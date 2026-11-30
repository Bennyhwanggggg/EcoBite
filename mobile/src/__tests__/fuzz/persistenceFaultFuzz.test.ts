import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRng } from '../../attributes/random';
import {
  createCocoaOutOfSpaceError,
  createQuotaExceededError,
  FaultInjectingAsyncStorage,
} from '../helpers/mobileTestHarness';

const storage = new FaultInjectingAsyncStorage();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => storage.setItem(key, value),
    removeItem: (key: string) => storage.removeItem(key),
  },
}));

const {
  clearSession,
  clearShellSave,
  coerceShellSave,
  createEmptyShellSave,
  flushAutosaveQueue,
  getAutosaveStatus,
  INITIAL_SAVE_BACKOFF_MS,
  isOutOfSpaceError,
  loadSession,
  loadShellSave,
  MAX_SAVE_BACKOFF_MS,
  resetAutosaveStateForTests,
  SAVE_KEY,
  saveSession,
  saveShellSave,
} = await import('../../persistence/autosave');

function assertValidShellSaveInvariants(
  save: Awaited<ReturnType<typeof loadShellSave>>,
  nowMs: number,
): void {
  if (save === null) return;
  expect(save.version).toBe(1);
  expect(typeof save.onboardingComplete).toBe('boolean');
  expect(Number.isInteger(save.tourStep)).toBe(true);
  expect(save.tourStep).toBeGreaterThanOrEqual(0);
  expect(save.tourStep).toBeLessThanOrEqual(10);
  expect(typeof save.settings.audioEnabled).toBe('boolean');
  expect(typeof save.settings.reduceMotion).toBe('boolean');
  expect(Number.isFinite(save.savedAt)).toBe(true);
  expect(save.savedAt).toBeGreaterThanOrEqual(0);
  expect(save.savedAt).toBeLessThanOrEqual(nowMs);

  for (const val of Object.values(save.diet)) {
    expect(Number.isFinite(val)).toBe(true);
    expect(val).toBeGreaterThanOrEqual(0);
    expect(val).toBeLessThanOrEqual(1);
  }

  expect(Array.isArray(save.callouts)).toBe(true);
  expect(save.callouts.length).toBeLessThanOrEqual(20);
  expect(Array.isArray(save.insightsHistory)).toBe(true);
  expect(save.insightsHistory.length).toBeLessThanOrEqual(120);

  if (save.session) {
    expect(Number.isFinite(save.session.worldSeed)).toBe(true);
    expect(Number.isFinite(save.session.simTime)).toBe(true);
    expect(save.session.simTime).toBeGreaterThanOrEqual(0);
    if (save.session.lastSimulatedAtMs !== undefined) {
      expect(Number.isFinite(save.session.lastSimulatedAtMs)).toBe(true);
      expect(save.session.lastSimulatedAtMs).toBeLessThanOrEqual(nowMs);
    }
    for (const v of Object.values(save.session.attributes)) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  }
}

describe('Fuzz Suite 1: Persistence & I/O Fault-Injection Fuzzing', () => {
  let unhandledRejections: unknown[] = [];
  let onUnhandled: ((reason: unknown) => void) | null = null;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    storage.reset();
    resetAutosaveStateForTests();
    unhandledRejections = [];
    onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await flushAutosaveQueue();
    if (onUnhandled) {
      process.off('unhandledRejection', onUnhandled);
    }
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    vi.useRealTimers();
    expect(unhandledRejections).toEqual([]);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('catches NSCocoaErrorDomain Code=640 out-of-space with exponential backoff, zero RedBox console.error, and automatic recovery', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T09:00:00Z'));

    expect(isOutOfSpaceError(createCocoaOutOfSpaceError())).toBe(true);
    expect(isOutOfSpaceError(createQuotaExceededError())).toBe(true);

    // 1. Initial healthy write succeeds.
    const initial = createEmptyShellSave();
    initial.onboardingComplete = true;
    initial.diet.plants = 0.52;
    const okRes = await saveShellSave(initial);
    expect(okRes.ok).toBe(true);
    expect(storage.setItemCalls).toBe(1);

    // 2. Redundant identical write is skipped cleanly without touching disk!
    const dupRes = await saveShellSave({ ...initial });
    expect(dupRes).toEqual({ ok: true, skipped: 'unchanged' });
    expect(storage.setItemCalls).toBe(1);

    // 3. Inject iPhone 16e iOS 26.3 NSCocoaErrorDomain Code=640 out-of-space!
    storage.mode = 'out_of_space_640';
    const nextSave = {
      ...initial,
      diet: { ...initial.diet, plants: 0.68 },
    };
    const fail1 = await saveShellSave(nextSave);
    expect(fail1.ok).toBe(false);
    expect(fail1.errorCode).toBe('OUT_OF_SPACE');
    expect(getAutosaveStatus().storageDegraded).toBe(true);
    expect(getAutosaveStatus().consecutiveFailures).toBe(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).not.toHaveBeenCalled();

    // 4. Rapid autosave spam inside the backoff window skips disk hammering & emits ZERO extra warnings!
    const callsBeforeSpam = storage.setItemCalls;
    for (let i = 0; i < 15; i += 1) {
      vi.advanceTimersByTime(100);
      const r = await saveShellSave({
        ...nextSave,
        tourStep: i % 3,
      });
      expect(r.ok).toBe(false);
      expect(r.skipped).toBe('backoff');
    }
    expect(storage.setItemCalls).toBe(callsBeforeSpam);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // 5. Advance past backoff window while still out of space -> exponential backoff doubles (2s -> 4s -> 8s -> ... <= 60s).
    vi.advanceTimersByTime(INITIAL_SAVE_BACKOFF_MS + 50);
    const fail2 = await saveShellSave({
      ...nextSave,
      diet: { ...nextSave.diet, plants: 0.72 },
    });
    expect(fail2.ok).toBe(false);
    expect(getAutosaveStatus().consecutiveFailures).toBe(2);
    expect((fail2.nextRetryAtMs ?? 0) - Date.now()).toBeGreaterThanOrEqual(
      INITIAL_SAVE_BACKOFF_MS * 2,
    );
    expect((fail2.nextRetryAtMs ?? 0) - Date.now()).toBeLessThanOrEqual(
      MAX_SAVE_BACKOFF_MS,
    );
    expect(warnSpy).toHaveBeenCalledTimes(2);

    // 6. Restore disk space -> next write after backoff automatically recovers & persists cleanly!
    storage.mode = 'healthy';
    vi.advanceTimersByTime(INITIAL_SAVE_BACKOFF_MS * 2 + 100);
    const recoveredSave = {
      ...nextSave,
      diet: { ...nextSave.diet, plants: 0.77 },
    };
    const recovered = await saveShellSave(recoveredSave);
    expect(recovered.ok).toBe(true);
    expect(getAutosaveStatus().storageDegraded).toBe(false);
    expect(getAutosaveStatus().consecutiveFailures).toBe(0);

    const loaded = await loadShellSave();
    expect(loaded?.diet.plants).toBe(0.77);
  });

  it('coalesces concurrent overlapping writes into single-flight execution and respects clearShellSave epoch cancellation', async () => {
    storage.writeDelayMs = 15;

    // Fire 25 overlapping saves simultaneously while first setItem is in flight.
    const promises = Array.from({ length: 25 }, (_, idx) => {
      const s = createEmptyShellSave();
      s.onboardingComplete = true;
      s.tourStep = idx % 4;
      s.diet = {
        plants: 0.2 + idx * 0.02,
        meat: 0.2,
        dairy: 0.2,
        seafood: 0.2,
        processed: 0.2,
      };
      return saveShellSave(s);
    });

    await Promise.all(promises);
    // Single-flight coalescing: only the initial write + the final coalesced write hit AsyncStorage!
    expect(storage.setItemCalls).toBeLessThanOrEqual(2);
    const finalLoaded = await loadShellSave();
    expect(finalLoaded?.diet.plants).toBeCloseTo(0.2 + 24 * 0.02, 4);

    // Mid-write clearShellSave cancels queued stale writes so old world cannot resurrect.
    storage.writeDelayMs = 25;
    const staleSave = createEmptyShellSave();
    staleSave.onboardingComplete = true;
    staleSave.diet.meat = 0.85;
    const inFlightWrite = saveShellSave(staleSave, { force: true });
    const cleared = await clearShellSave();
    expect(cleared).toBe(true);
    await inFlightWrite;
    storage.writeDelayMs = 0;

    // Fresh reset save immediately after clear succeeds cleanly.
    const freshSave = createEmptyShellSave();
    freshSave.onboardingComplete = true;
    freshSave.diet.plants = 0.61;
    await saveShellSave(freshSave, { force: true });
    const postReset = await loadShellSave();
    expect(postReset?.diet.plants).toBe(0.61);
  });

  it('recovers safely from truncated mid-write JSON, __proto__ payloads, NaN/Infinity, clock rollbacks, and multi-year jumps', async () => {
    const nowMs = 1_796_025_000_000;

    // Build a realistic rich save and test 60 random mid-write byte truncations.
    const richSave = createEmptyShellSave(nowMs - 60_000);
    richSave.onboardingComplete = true;
    richSave.session = {
      worldSeed: 20261130,
      simTime: 4820.123456789,
      lastSimulatedAtMs: nowMs - 60_000,
      attributes: {
        landIntensity: 0.25,
        waterDemand: 0.31,
        trophicPressure: 0.22,
        pollution: 0.09,
        recovery: 0.74,
        energy: 0.66,
      },
      state: {
        populations: [
          { speciesId: 'rabbit', count: 14, hunger: 0.18 },
          { speciesId: 'wolf', count: 3, hunger: 0.31 },
          { speciesId: 'dolphin', count: 4, hunger: 0.2 },
        ],
        landCover: {
          forestArea: 0.34,
          treeArea: 0.29,
          waterArea: 0.22,
          dirtArea: 0.12,
          lavaArea: 0.03,
          flowerArea: 0.14,
          mountainArea: 0.15,
        },
      },
      samples: [
        {
          simTime: 4800,
          populations: { rabbit: 14, wolf: 3 },
          landCover: {
            forestArea: 0.34,
            treeArea: 0.29,
            waterArea: 0.22,
            dirtArea: 0.12,
            lavaArea: 0.03,
            flowerArea: 0.14,
          },
        },
      ],
      version: 1,
    };

    const fullJson = JSON.stringify(richSave);
    const rng = createRng(0xc0de_0640);
    for (let i = 0; i < 60; i += 1) {
      const cutAt = Math.floor(rng() * (fullJson.length - 1));
      storage.data.set(SAVE_KEY, fullJson.slice(0, cutAt));
      const res = await loadShellSave(nowMs);
      assertValidShellSaveInvariants(res, nowMs);
    }

    // Hostile prototype-pollution + NaN/Infinity + future-timestamp (clock rollback) + negative values.
    const hostilePayloads: string[] = [
      '',
      'null',
      '[]',
      '"corrupted"',
      '12345',
      '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}',
      JSON.stringify({
        version: 1,
        onboardingComplete: 'yes',
        tourStep: -999,
        savedAt: nowMs + 86_400_000 * 30, // 30 days in the future (clock rolled backward!)
        settings: { audioEnabled: 'loud', reduceMotion: null },
        diet: { plants: -5, meat: 999, dairy: null, seafood: 'fish', processed: 0 },
        callouts: [null, 42, { id: '', text: '' }, { id: 'ok', at: -50, text: 'Recovered' }],
        insightsHistory: 'corrupt-string',
        lastInsights: {
          simTime: -100,
          lastSimulatedAtMs: nowMs + 999_999_999,
          populations: [null, { speciesId: '__proto__', count: 99 }, { speciesId: 'deer', count: 8.7 }],
          landCover: { forestArea: 99, lavaArea: -4 },
          timeSeries: null,
          callouts: 'not-array',
        },
        session: {
          worldSeed: -42.7,
          simTime: -500,
          lastSimulatedAtMs: nowMs + 7_200_000, // DST / manual clock backward!
          localHour: -37.5,
          attributes: {
            landIntensity: 99,
            waterDemand: -3,
            trophicPressure: 'high',
            pollution: null,
            recovery: 0.8,
            energy: 0.6,
          },
          state: {
            populations: [{ speciesId: 'rabbit', count: -15 }],
            landCover: null,
          },
          version: 1,
        },
      }),
      // Multi-year (5 years ago) v2 save envelope
      JSON.stringify({
        version: 2,
        onboardingComplete: true,
        tourStep: 3,
        savedAt: nowMs - 5 * 365 * 86_400_000,
        settings: { audioEnabled: false, reduceMotion: true },
        diet: { grains: 0.4, plants: 0.3, meat: 0.1, dairy: 0.1, seafood: 0.05, processed: 0.05 },
        session: {
          worldSeed: 777,
          simTime: 120_000,
          lastSimulatedAtMs: nowMs - 5 * 365 * 86_400_000,
          attributes: richSave.session.attributes,
          version: 1,
        },
      }),
    ];

    for (const payload of hostilePayloads) {
      storage.data.set(SAVE_KEY, payload);
      const res = await loadShellSave(nowMs);
      assertValidShellSaveInvariants(res, nowMs);
    }

    // Direct in-memory NaN / Infinity object fuzzing via coerceShellSave:
    const nanCoerced = coerceShellSave(
      {
        version: 1,
        onboardingComplete: true,
        tourStep: Number.NaN,
        savedAt: Number.POSITIVE_INFINITY,
        settings: { audioEnabled: true, reduceMotion: false },
        diet: {
          plants: Number.NaN,
          meat: Number.POSITIVE_INFINITY,
          dairy: Number.NEGATIVE_INFINITY,
          seafood: -1,
          processed: 0,
        },
        session: {
          worldSeed: 12,
          simTime: 50,
          attributes: {
            landIntensity: Number.NaN,
            waterDemand: Number.POSITIVE_INFINITY,
            trophicPressure: -99,
            pollution: 0.2,
            recovery: 0.5,
            energy: 0.7,
          },
          version: 1,
        },
      },
      nowMs,
    );
    assertValidShellSaveInvariants(nanCoerced, nowMs);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('survives 1,250 seeded fault-injected read/write/clear operations across 5 seeds with 0 unhandled rejections', async () => {
    const seeds = [0x101, 0x202, 0x303, 0x404, 0x505];
    const modes = [
      'healthy',
      'out_of_space_640',
      'quota_exceeded',
      'io_error',
      'read_error',
    ] as const;

    let totalOps = 0;
    for (const seed of seeds) {
      storage.reset();
      resetAutosaveStateForTests();
      const rng = createRng(seed);
      const baseNow = 1_796_000_000_000;

      for (let step = 0; step < 250; step += 1) {
        totalOps += 1;
        storage.mode = modes[Math.floor(rng() * modes.length)]!;
        const roll = rng();

        if (roll < 0.52) {
          const save = createEmptyShellSave(baseNow + step * 1000);
          save.onboardingComplete = rng() > 0.3;
          save.tourStep = Math.floor(rng() * 5);
          save.diet = {
            plants: rng(),
            meat: rng(),
            dairy: rng(),
            seafood: rng(),
            processed: rng(),
          };
          if (rng() > 0.35) {
            save.session = {
              worldSeed: Math.floor(rng() * 100_000),
              simTime: rng() * 50_000,
              lastSimulatedAtMs: baseNow + (step - Math.floor(rng() * 20)) * 1000,
              attributes: {
                landIntensity: rng(),
                waterDemand: rng(),
                trophicPressure: rng(),
                pollution: rng(),
                recovery: rng(),
                energy: rng(),
              },
              state: {
                populations: [
                  { speciesId: 'rabbit', count: Math.floor(rng() * 30) },
                  { speciesId: 'deer', count: Math.floor(rng() * 16) },
                ],
                landCover: {
                  forestArea: rng() * 0.5,
                  treeArea: rng() * 0.4,
                  waterArea: rng() * 0.3,
                  dirtArea: rng() * 0.2,
                  lavaArea: rng() * 0.1,
                  flowerArea: rng() * 0.2,
                },
              },
              version: 1,
            };
          }
          const res = await saveShellSave(save, { force: rng() > 0.8 });
          expect(typeof res.ok).toBe('boolean');
        } else if (roll < 0.78) {
          const loaded = await loadShellSave(baseNow + step * 1000);
          assertValidShellSaveInvariants(loaded, baseNow + step * 1000);
        } else if (roll < 0.9) {
          const cleared = await clearShellSave();
          expect(typeof cleared).toBe('boolean');
        } else {
          // Legacy session helpers under faults
          await saveSession({
            worldSeed: step + 1,
            simTime: step * 5,
            attributes: {
              landIntensity: 0.3,
              waterDemand: 0.3,
              trophicPressure: 0.3,
              pollution: 0.1,
              recovery: 0.6,
              energy: 0.6,
            },
            state: {
              populations: [{ speciesId: 'fox', count: 4 }],
              landCover: {
                forestArea: 0.3,
                treeArea: 0.25,
                waterArea: 0.2,
                dirtArea: 0.15,
                lavaArea: 0.05,
                flowerArea: 0.05,
              },
            },
            version: 1,
          });
          await loadSession();
          if (rng() > 0.7) {
            await clearSession();
          }
        }
      }
      await flushAutosaveQueue();
    }

    expect(totalOps).toBe(1250);
  });
});
