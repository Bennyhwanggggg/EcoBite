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
const { buildManualMealDraft } = await import('../../meals/foodCatalog');
const { createMealRecord, deriveEnvironmentAttributes, MEAL_HISTORY_LIMIT } = await import(
  '../../meals/mealModel'
);

const FUZZ_MEAL_TEXTS = [
  'lentil soup',
  'steak and fries',
  'sushi',
  'mystery special',
  '🥗🌱🔥',
  'pizza'.repeat(40),
] as const;

function fuzzMeal(text: string, at: number) {
  const draft = buildManualMealDraft({ text }) ?? buildManualMealDraft({ pickedFoodIds: ['salad'] })!;
  return createMealRecord(draft, at);
}

function assertValidShellSaveInvariants(
  save: Awaited<ReturnType<typeof loadShellSave>>,
  nowMs: number,
): void {
  if (save === null) return;
  expect(save.version).toBe(3);
  expect(typeof save.onboardingComplete).toBe('boolean');
  expect(Number.isInteger(save.tourStep)).toBe(true);
  expect(save.tourStep).toBeGreaterThanOrEqual(0);
  expect(save.tourStep).toBeLessThanOrEqual(10);
  expect(typeof save.settings.audioEnabled).toBe('boolean');
  expect(typeof save.settings.reduceMotion).toBe('boolean');
  expect(Number.isFinite(save.savedAt)).toBe(true);
  expect(save.savedAt).toBeGreaterThanOrEqual(0);
  expect(save.savedAt).toBeLessThanOrEqual(nowMs);

  expect(save).not.toHaveProperty('diet');
  expect(Array.isArray(save.meals)).toBe(true);
  expect(save.meals.length).toBeLessThanOrEqual(MEAL_HISTORY_LIMIT);
  const mealIds = new Set<string>();
  for (const meal of save.meals) {
    expect(typeof meal.id).toBe('string');
    expect(mealIds.has(meal.id)).toBe(false);
    mealIds.add(meal.id);
    expect(Number.isFinite(meal.at)).toBe(true);
    expect(meal.at).toBeGreaterThanOrEqual(0);
    expect(meal.at).toBeLessThanOrEqual(nowMs);
    expect(['photo', 'manual']).toContain(meal.source);
    expect(['model', 'picked', 'text', 'neutral']).toContain(meal.match);
    expect(meal.name.length).toBeGreaterThan(0);
    expect(Array.from(meal.name).length).toBeLessThanOrEqual(80);
    for (const val of Object.values(meal.attrs)) {
      expect(Number.isFinite(val)).toBe(true);
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThanOrEqual(1);
    }
  }
  if (save.legacyBaseline) {
    expect(save.legacyBaseline.migratedAt).toBeLessThanOrEqual(nowMs);
    for (const val of Object.values(save.legacyBaseline.attributes)) {
      expect(Number.isFinite(val)).toBe(true);
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThanOrEqual(1);
    }
  }
  // Whatever was on disk, the environment the shell derives from it is always usable.
  for (const val of Object.values(
    deriveEnvironmentAttributes(save.meals, nowMs, save.legacyBaseline),
  )) {
    expect(Number.isFinite(val)).toBe(true);
    expect(val).toBeGreaterThanOrEqual(0);
    expect(val).toBeLessThanOrEqual(1);
  }

  expect(Array.isArray(save.callouts)).toBe(true);
  expect(save.callouts.length).toBeLessThanOrEqual(20);
  expect(Array.isArray(save.insightsHistory)).toBe(true);
  expect(save.insightsHistory.length).toBeLessThanOrEqual(120);

  expect(Array.isArray(save.eventLog.events)).toBe(true);
  expect(save.eventLog.events.length).toBeLessThanOrEqual(120);
  expect(save.eventLog.readSeq).toBeLessThanOrEqual(save.eventLog.seq);
  for (const event of save.eventLog.events) {
    expect(event.text.length).toBeGreaterThan(0);
    expect(Number.isFinite(event.at)).toBe(true);
    expect(event.at).toBeLessThanOrEqual(nowMs);
    expect(event.firstAt).toBeLessThanOrEqual(event.at);
    expect(event.count).toBeGreaterThanOrEqual(1);
    expect(event.seq).toBeLessThanOrEqual(save.eventLog.seq);
  }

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
    initial.meals = [fuzzMeal('lentil soup', Date.now() - 5_000)];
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
      meals: [...initial.meals, fuzzMeal('steak and fries', Date.now() - 4_000)],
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
      meals: [...nextSave.meals, fuzzMeal('sushi', Date.now() - 3_000)],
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
      meals: [...nextSave.meals, fuzzMeal('pizza', Date.now() - 2_000)],
    };
    const recovered = await saveShellSave(recoveredSave);
    expect(recovered.ok).toBe(true);
    expect(getAutosaveStatus().storageDegraded).toBe(false);
    expect(getAutosaveStatus().consecutiveFailures).toBe(0);

    const loaded = await loadShellSave();
    expect(loaded?.meals.map((meal) => meal.name)).toEqual([
      'lentil soup',
      'steak and fries',
      'pizza',
    ]);
  });

  it('coalesces concurrent overlapping writes into single-flight execution and respects clearShellSave epoch cancellation', async () => {
    storage.writeDelayMs = 15;

    // Fire 25 overlapping saves simultaneously while first setItem is in flight.
    const promises = Array.from({ length: 25 }, (_, idx) => {
      const s = createEmptyShellSave();
      s.onboardingComplete = true;
      s.tourStep = idx % 4;
      s.meals = Array.from({ length: idx + 1 }, (_unused, mealIdx) =>
        fuzzMeal('lentil soup', Date.now() - (idx + 1 - mealIdx) * 1_000),
      );
      return saveShellSave(s);
    });

    await Promise.all(promises);
    // Single-flight coalescing: only the initial write + the final coalesced write hit AsyncStorage!
    expect(storage.setItemCalls).toBeLessThanOrEqual(2);
    const finalLoaded = await loadShellSave();
    expect(finalLoaded?.meals).toHaveLength(25);

    // Mid-write clearShellSave cancels queued stale writes so old world cannot resurrect.
    storage.writeDelayMs = 25;
    const staleSave = createEmptyShellSave();
    staleSave.onboardingComplete = true;
    staleSave.meals = [fuzzMeal('steak and fries', Date.now() - 1_000)];
    const inFlightWrite = saveShellSave(staleSave, { force: true });
    const cleared = await clearShellSave();
    expect(cleared).toBe(true);
    await inFlightWrite;
    storage.writeDelayMs = 0;

    // Fresh reset save immediately after clear succeeds cleanly.
    const freshSave = createEmptyShellSave();
    freshSave.onboardingComplete = true;
    await saveShellSave(freshSave, { force: true });
    const postReset = await loadShellSave();
    expect(postReset?.meals).toEqual([]);
    expect(postReset?.legacyBaseline).toBeNull();
  });

  it('recovers safely from truncated mid-write JSON, __proto__ payloads, NaN/Infinity, clock rollbacks, and multi-year jumps', async () => {
    const nowMs = 1_796_025_000_000;

    // Build a realistic rich save and test 60 random mid-write byte truncations.
    const richSave = createEmptyShellSave(nowMs - 60_000);
    richSave.onboardingComplete = true;
    richSave.meals = FUZZ_MEAL_TEXTS.map((text, idx) => fuzzMeal(text, nowMs - (idx + 1) * 3_600_000));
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
        eventLog: {
          version: 'two',
          seq: -7,
          readSeq: Number.POSITIVE_INFINITY,
          events: [
            null,
            'toast',
            { id: 7, category: '__proto__', text: 'Polluted', at: nowMs },
            { id: 'evt-1', category: 'meal', text: 'A'.repeat(50_000), at: nowMs + 86_400_000 * 30, count: 1e12, seq: 4.5 },
            { id: 'evt-1', category: 'land', text: 'Twin id', at: nowMs - 1000, firstAt: nowMs + 5000, count: -3, seq: 'x' },
            { id: 'evt-9', category: 'water', text: 'Ancient', at: 1, seq: 9 },
          ],
        },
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
      // Meal-history envelope with hostile meal records and a hostile carried-over baseline
      JSON.stringify({
        version: 3,
        onboardingComplete: true,
        tourStep: 3,
        savedAt: nowMs - 1000,
        settings: { audioEnabled: true, reduceMotion: false },
        legacyBaseline: {
          attributes: { landIntensity: 'max', waterDemand: -9, recovery: Number.MAX_VALUE },
          migratedAt: nowMs + 86_400_000 * 400,
        },
        meals: [
          null,
          7,
          'steak',
          [],
          { at: 'noon' },
          { id: 'dup', at: nowMs - 10, name: 'A', source: 'photo', match: 'model', attrs: {} },
          { id: 'dup', at: nowMs - 9, name: 'B', source: 'manual', match: 'picked', attrs: null },
          { id: '__proto__', at: nowMs + 86_400_000 * 9, name: { toString: 1 }, attrs: [] },
          {
            id: 'x'.repeat(5000),
            at: -5,
            name: 'neg',
            foods: 'steak',
            chips: [null, 4, 'ok'],
            attrs: { landIntensity: 1e308, pollution: -1e308 },
          },
          {
            id: 'long',
            at: nowMs - 5,
            name: '🌿'.repeat(4000),
            note: 'n'.repeat(9000),
            foods: Array.from({ length: 500 }, (_unused, i) => `food-${i}`),
            chips: Array.from({ length: 500 }, (_unused, i) => `chip-${i}`),
            source: 'telepathy',
            match: '__proto__',
            confidence: -3,
            attrs: { landIntensity: '0.5', energy: null },
          },
          ...Array.from({ length: 400 }, (_unused, i) => ({
            id: `bulk-${i}`,
            at: nowMs - 100_000 + i,
            name: `Bulk ${i}`,
            source: 'manual',
            match: 'text',
            attrs: { recovery: i / 400 },
          })),
        ],
      }),
      // Meal-history envelope where `meals` is not even an array
      JSON.stringify({
        version: 3,
        onboardingComplete: true,
        meals: { length: 3, 0: 'a' },
        legacyBaseline: 'none',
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
          const mealCount = Math.floor(rng() * 70);
          save.meals = Array.from({ length: mealCount }, (_unused, mealIdx) =>
            fuzzMeal(
              FUZZ_MEAL_TEXTS[Math.floor(rng() * FUZZ_MEAL_TEXTS.length)]!,
              baseNow + step * 1000 - (mealCount - mealIdx) * 60_000,
            ),
          );
          if (rng() > 0.7) {
            save.legacyBaseline = {
              attributes: {
                landIntensity: rng(),
                waterDemand: rng(),
                trophicPressure: rng(),
                pollution: rng(),
                recovery: rng(),
                energy: rng(),
              },
              migratedAt: baseNow + step * 1000 - Math.floor(rng() * 30 * 86_400_000),
            };
          }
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
