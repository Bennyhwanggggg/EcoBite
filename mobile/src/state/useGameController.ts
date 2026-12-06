import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import {
  defaultFoodScanAdapter,
  runFoodScanSafely,
  type FoodScanAdapter,
  type FoodScanOutcome,
  type FoodScanSource,
} from '../adapters/foodScanAdapter';
import {
  defaultHealthSyncAdapter,
  runHealthSyncSafely,
  type HealthActivityCategoryId,
  type HealthSyncAdapter,
  type HealthSyncOutcome,
} from '../adapters/healthSyncAdapter';
import { mergeAttributes } from '../attributes/merge';
import type { AttributeVector } from '../attributes/types';
import { DEFAULT_ATTRIBUTES, PREVIEW_SHOWCASE_ATTRIBUTES } from '../attributes/types';
import type { WorldBridgeHandle } from '../bridge/WorldWebView';
import {
  sanitizeGameSessionSnapshot,
  sanitizeInsightsSnapshot,
  type BiomeFocusId,
  type CameraAction,
  type InsightCallout,
  type InsightsSnapshot,
  type WorldToShellMessage,
} from '../bridge/messages';
import {
  appendEvent,
  categorizeCallout,
  createEmptyEventLog,
  markEventLogRead,
  type EventLog,
  type WorldEventInput,
} from '../events/eventLog';
import { maybeBuildCallout } from '../insights/callouts';
import {
  countLivingWildlife,
  isLegacyExtinctSave,
  reconcileWorldInsightsSnapshot,
  shouldHydrateSavedInsights,
} from '../insights/insightsModel';
import { buildCorrectedFood } from '../meals/foodCatalog';
import {
  appendMeal,
  clearMealHistory,
  createMealRecord,
  deriveEnvironmentAttributes,
  maxAttributeDistance,
  NEUTRAL_ATTRIBUTES,
  removeMeal as removeMealRecord,
  replaceMealFood,
} from '../meals/mealModel';
import { mealDraftFromScan } from '../meals/scanMeal';
import type { LegacyBaseline, MealDraft, MealRecord } from '../meals/types';
import {
  AUTOSAVE_INTERVAL_MS,
  clearShellSave,
  createEmptyShellSave,
  loadShellSave,
  saveShellSave,
  type PersistenceWriteResult,
} from '../persistence/autosave';
import type { AppSettings, ShellSave } from '../persistence/types';
import { DEFAULT_SETTINGS } from '../persistence/types';
import type { SheetId } from '../ui/HudChrome';
import { ONBOARDING_STEP_COUNT } from '../ui/OnboardingTour';

export { isLegacyExtinctSave, shouldHydrateSavedInsights };

export type GamePhase = 'loading' | 'title' | 'tour' | 'play';

/** Meal weights decay with real time, so an open session re-derives this often. */
export const ENVIRONMENT_REFRESH_INTERVAL_MS = 10 * 60_000;

/** Smallest change in any attribute worth sending to the world. */
const ENVIRONMENT_EPSILON = 0.002;

/** How far a health event's described effect leans toward the exercise attributes. */
const HEALTH_BOOST_BLEND = 0.27;

export type GameControllerOptions = {
  bridgeRef: RefObject<WorldBridgeHandle | null>;
  foodScanAdapter?: FoodScanAdapter;
  healthSyncAdapter?: HealthSyncAdapter;
};

/** World callout keys remembered so a snapshot that repeats them is not logged twice. */
const MAX_SEEN_WORLD_CALLOUTS = 64;

/**
 * The shell and the world both describe an attribute swing a meal or health sync
 * causes. The world's copy arrives right behind the shell's and is the same event.
 */
const SHELL_CALLOUT_ECHO_WINDOW_MS = 5_000;

function sanitizeSettingsInput(next: Partial<AppSettings> | null | undefined, fallback: AppSettings): AppSettings {
  if (!next || typeof next !== 'object') return { ...fallback };
  return {
    audioEnabled:
      typeof next.audioEnabled === 'boolean' ? next.audioEnabled : fallback.audioEnabled,
    reduceMotion:
      typeof next.reduceMotion === 'boolean' ? next.reduceMotion : fallback.reduceMotion,
  };
}

export function useGameController({
  bridgeRef,
  foodScanAdapter = defaultFoodScanAdapter,
  healthSyncAdapter = defaultHealthSyncAdapter,
}: GameControllerOptions) {
  const saveRef = useRef<ShellSave>(createEmptyShellSave());
  const phaseRef = useRef<GamePhase>('loading');
  const worldReadyRef = useRef(false);
  const mountedRef = useRef(true);
  const resetEpochRef = useRef(0);
  const ignoredPreResetSeedRef = useRef<number | null>(null);
  const attrsRef = useRef<AttributeVector>({ ...NEUTRAL_ATTRIBUTES });
  const lastEnvironmentSyncRef = useRef(0);
  const lastInsightsPersistRef = useRef(0);
  const sheetRef = useRef<SheetId | null>(null);
  const seenWorldCalloutsRef = useRef<string[]>([]);
  const lastShellCalloutRef = useRef<{ text: string; atMs: number } | null>(null);
  const whisperTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [phase, setPhaseState] = useState<GamePhase>('loading');
  const [hasSavedWorld, setHasSavedWorld] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [meals, setMeals] = useState<MealRecord[]>([]);
  const [legacyBaseline, setLegacyBaseline] = useState<LegacyBaseline | null>(null);
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_SETTINGS });
  const [sheet, setSheetState] = useState<SheetId | null>(null);
  const [insights, setInsights] = useState<InsightsSnapshot | null>(null);
  const [eventLog, setEventLogState] = useState<EventLog>(() => createEmptyEventLog());
  const [eventsNewSinceSeq, setEventsNewSinceSeq] = useState(0);
  const [activeBiome, setActiveBiome] = useState<BiomeFocusId | null>(null);
  const [autosavedWhisper, setAutosavedWhisper] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);

  const clearTrackedTimers = useCallback(() => {
    if (whisperTimerRef.current) {
      clearTimeout(whisperTimerRef.current);
      whisperTimerRef.current = null;
    }
  }, []);

  const setPhase = useCallback((next: GamePhase) => {
    phaseRef.current = next;
    if (mountedRef.current) {
      setPhaseState(next);
    }
  }, []);

  const commitEventLog = useCallback((incoming: EventLog) => {
    // Whatever arrives while the history is on screen is being read right now.
    const next = sheetRef.current === 'events' ? markEventLogRead(incoming) : incoming;
    if (next === saveRef.current.eventLog) return;
    saveRef.current = { ...saveRef.current, eventLog: next };
    if (mountedRef.current) {
      setEventLogState(next);
    }
  }, []);

  /** The single way anything reaches the event history behind the notification bell. */
  const recordEvent = useCallback(
    (input: WorldEventInput) => {
      commitEventLog(appendEvent(saveRef.current.eventLog, input, Date.now()));
    },
    [commitEventLog],
  );

  /**
   * Empty the event history. A game reset must call this (or replace the whole
   * save with `createEmptyShellSave()`, which starts with an empty log).
   */
  const clearEventLog = useCallback(() => {
    lastShellCalloutRef.current = null;
    commitEventLog(createEmptyEventLog());
    if (mountedRef.current) {
      setEventsNewSinceSeq(0);
    }
  }, [commitEventLog]);

  /**
   * Crash-proof persistence helper:
   * - Updates `saveRef` synchronously so gameplay stays 100% live in memory.
   * - Coalesces disk writes via `saveShellSave` and NEVER throws or produces
   *   unhandled promise rejections when device storage is full (`Code=640`).
   */
  const persist = useCallback(
    async (
      patch?: Partial<ShellSave>,
      opts?: { whisper?: boolean; force?: boolean },
    ): Promise<PersistenceWriteResult> => {
      const now = Date.now();
      const next: ShellSave = {
        ...saveRef.current,
        ...patch,
        savedAt:
          typeof patch?.savedAt === 'number' && Number.isFinite(patch.savedAt)
            ? patch.savedAt
            : now,
        settings: patch?.settings ?? saveRef.current.settings,
      };
      saveRef.current = next;
      if (mountedRef.current) {
        setHasSavedWorld(Boolean(next.session || next.onboardingComplete));
      }

      let result: PersistenceWriteResult;
      try {
        result = await saveShellSave(next, { force: opts?.force });
      } catch {
        result = { ok: false, errorCode: 'STORAGE_IO_ERROR' };
      }

      if (!mountedRef.current) return result;

      if (result.ok) {
        setStorageWarning(false);
        if (opts?.whisper) {
          setAutosavedWhisper(true);
          if (whisperTimerRef.current) clearTimeout(whisperTimerRef.current);
          whisperTimerRef.current = setTimeout(() => {
            whisperTimerRef.current = null;
            if (mountedRef.current) {
              setAutosavedWhisper(false);
            }
          }, 1600);
        }
      } else if (result.errorCode) {
        setStorageWarning(true);
      }

      return result;
    },
    [],
  );

  /**
   * Opening the event history marks every event read. The read mark from just
   * before is kept so the sheet can still flag what was new.
   */
  const setSheet = useCallback(
    (next: SheetId | null) => {
      const prev = sheetRef.current;
      sheetRef.current = next;
      if (next === 'events' && prev !== 'events') {
        const before = saveRef.current.eventLog;
        if (mountedRef.current) {
          setEventsNewSinceSeq(before.readSeq);
        }
        commitEventLog(markEventLogRead(before));
      }
      if (next === 'events' || prev === 'events') {
        persist().catch(() => undefined);
      }
      if (mountedRef.current) {
        setSheetState(next);
      }
    },
    [commitEventLog, persist],
  );

  /**
   * Log the world's callouts once each. Every snapshot repeats the world's recent
   * callouts, so remember which were handled. Callouts from the title-screen preview
   * are remembered but never logged: they are not the player's world.
   */
  const ingestWorldCallouts = useCallback(
    (callouts: readonly InsightCallout[], record: boolean) => {
      if (callouts.length === 0) return;
      const seen = seenWorldCalloutsRef.current;
      const now = Date.now();
      let log = saveRef.current.eventLog;
      for (const callout of callouts) {
        const key = `${callout.id}@${callout.at}`;
        if (seen.includes(key)) continue;
        seen.push(key);
        if (!record) continue;
        const shellCopy = lastShellCalloutRef.current;
        if (
          shellCopy &&
          shellCopy.text === callout.text &&
          Math.abs(now - shellCopy.atMs) <= SHELL_CALLOUT_ECHO_WINDOW_MS
        ) {
          continue;
        }
        log = appendEvent(
          log,
          { category: categorizeCallout(callout.id), text: callout.text },
          now,
        );
      }
      if (seen.length > MAX_SEEN_WORLD_CALLOUTS) {
        seen.splice(0, seen.length - MAX_SEEN_WORLD_CALLOUTS);
      }
      commitEventLog(log);
    },
    [commitEventLog],
  );

  /**
   * Sync the embedded Three.js WebView into Homescreen `preview` showcase mode
   * so terrestrial, aquatic, amphibious, and flying wildlife visibly roam
   * mountains, lakes, and forests right on the Title screen.
   */
  const syncTitlePreview = useCallback(() => {
    if (!worldReadyRef.current) return;
    const savedSession = saveRef.current.session;
    const savedHasLife =
      savedSession != null &&
      !isLegacyExtinctSave(savedSession) &&
      countLivingWildlife(savedSession.state?.populations) > 0;

    bridgeRef.current?.post({ type: 'shell:mode', mode: 'preview' });
    bridgeRef.current?.post({
      type: 'shell:reduceMotion',
      reduceMotion: saveRef.current.settings.reduceMotion,
    });

    if (savedHasLife) {
      bridgeRef.current?.post({ type: 'shell:load', session: savedSession });
      bridgeRef.current?.post({
        type: 'shell:setAttributes',
        attributes: savedSession.attributes,
      });
    } else {
      bridgeRef.current?.post({ type: 'shell:load', session: null });
      bridgeRef.current?.post({
        type: 'shell:setAttributes',
        attributes: PREVIEW_SHOWCASE_ATTRIBUTES,
        immediate: true,
      });
    }
    bridgeRef.current?.post({ type: 'shell:resume' });
  }, [bridgeRef]);

  /** Environment attributes for the current meal history. The only source of the world's target. */
  const deriveTarget = useCallback(
    (nowMs = Date.now()) =>
      deriveEnvironmentAttributes(
        saveRef.current.meals,
        nowMs,
        saveRef.current.legacyBaseline,
      ),
    [],
  );

  /** Activate interactive play mode with the saved world and the meal-derived target. */
  const syncPlaySession = useCallback(() => {
    if (!worldReadyRef.current) return;
    const savedSession = saveRef.current.session;
    const usableSavedSession =
      savedSession && !isLegacyExtinctSave(savedSession) ? savedSession : null;

    bridgeRef.current?.post({ type: 'shell:mode', mode: 'play' });
    bridgeRef.current?.post({
      type: 'shell:reduceMotion',
      reduceMotion: saveRef.current.settings.reduceMotion,
    });
    if (usableSavedSession) {
      const nowMs = Date.now();
      const rawAnchorMs =
        usableSavedSession.lastSimulatedAtMs ?? saveRef.current.savedAt;
      const savedAtMs =
        typeof rawAnchorMs === 'number' && Number.isFinite(rawAnchorMs)
          ? Math.min(Math.max(0, rawAnchorMs), nowMs)
          : nowMs;
      // Meal weights decayed while the app was closed. Without `immediate` the
      // world keeps its live drivers and eases toward the new target.
      const targetAttrs = deriveTarget(nowMs);
      attrsRef.current = targetAttrs;
      lastEnvironmentSyncRef.current = nowMs;
      bridgeRef.current?.post({
        type: 'shell:load',
        session: usableSavedSession,
        savedAtMs,
        nowMs,
      });
      bridgeRef.current?.post({
        type: 'shell:setAttributes',
        attributes: targetAttrs,
      });
    } else {
      const targetAttrs = deriveTarget();
      attrsRef.current = targetAttrs;
      lastEnvironmentSyncRef.current = Date.now();
      bridgeRef.current?.post({
        type: 'shell:load',
        session: null,
        nowMs: Date.now(),
      });
      bridgeRef.current?.post({
        type: 'shell:setAttributes',
        attributes: targetAttrs,
        immediate: true,
      });
    }
    bridgeRef.current?.post({ type: 'shell:resume' });
  }, [bridgeRef, deriveTarget]);

  /**
   * Re-derive the environment from the meal history and ease the world toward it.
   * `patch` carries the meal change being committed so the derive and the disk
   * write see the same history. `healthBoost` adds a short-lived exercise lift:
   * the world gets the impulse, then the meal-derived target, so the lift decays
   * and the world settles where the meals put it.
   */
  const applyEnvironment = useCallback(
    (
      patch?: Pick<Partial<ShellSave>, 'meals' | 'legacyBaseline'>,
      opts?: { healthBoost?: AttributeVector },
    ) => {
      if (patch) {
        saveRef.current = { ...saveRef.current, ...patch };
      }
      const nowMs = Date.now();
      const target = deriveTarget(nowMs);
      const prev = attrsRef.current;
      attrsRef.current = target;
      lastEnvironmentSyncRef.current = nowMs;

      let calloutTarget = target;
      if (opts?.healthBoost) {
        const boost = mergeAttributes(target, opts.healthBoost);
        bridgeRef.current?.post({
          type: 'shell:setAttributes',
          attributes: boost,
          source: 'health',
        });
        calloutTarget = { ...target };
        (Object.keys(calloutTarget) as (keyof AttributeVector)[]).forEach((k) => {
          const v = target[k] * (1 - HEALTH_BOOST_BLEND) + boost[k] * HEALTH_BOOST_BLEND;
          calloutTarget[k] = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : target[k];
        });
      }
      bridgeRef.current?.post({
        type: 'shell:setAttributes',
        attributes: target,
        source: 'diet',
      });

      let nextCallouts = saveRef.current.callouts;
      const live = saveRef.current.lastInsights;
      if (live) {
        const swing = {
          prevAttrs: prev,
          nextAttrs: calloutTarget,
          populations: live.populations,
          landCover: live.landCover,
          simTime: live.simTime,
        };
        const callout = maybeBuildCallout({ ...swing, recent: saveRef.current.callouts });
        if (callout) {
          nextCallouts = [...saveRef.current.callouts, callout].slice(-20);
          setInsights((curr) =>
            curr ? { ...curr, callouts: nextCallouts } : curr,
          );
        }

        // The callout rate limit paces the Insights feed, and a standing condition
        // (low pond oxygen, lava) can hold it shut for as long as it lasts. What the
        // player's own meal or health sync did still belongs in the event history.
        // Standing conditions are left to the world, which reports them itself.
        const effect = callout ?? maybeBuildCallout({ ...swing, recent: [] });
        if (effect && categorizeCallout(effect.id) === 'ecology') {
          lastShellCalloutRef.current = { text: effect.text, atMs: Date.now() };
          recordEvent({
            // With neither a boost nor a meal change this is the slow drift as
            // older meals lose weight.
            category: opts?.healthBoost ? 'health' : patch?.meals ? 'meal' : 'ecology',
            text: effect.text,
          });
        }
      }

      persist(
        {
          callouts: nextCallouts,
          session: saveRef.current.session
            ? {
                ...saveRef.current.session,
                attributes: target,
                effectiveAttributes:
                  saveRef.current.session.effectiveAttributes ??
                  saveRef.current.session.attributes,
              }
            : null,
        },
        { whisper: true },
      ).catch(() => undefined);
    },
    [bridgeRef, deriveTarget, persist, recordEvent],
  );

  /** Meal weights decay with time; nudge the world when the derived target has drifted. */
  const refreshEnvironment = useCallback(() => {
    if (phaseRef.current !== 'play' && phaseRef.current !== 'tour') return;
    if (!worldReadyRef.current) return;
    const target = deriveTarget();
    lastEnvironmentSyncRef.current = Date.now();
    if (maxAttributeDistance(target, attrsRef.current) < ENVIRONMENT_EPSILON) return;
    applyEnvironment();
  }, [applyEnvironment, deriveTarget]);

  useEffect(() => {
    mountedRef.current = true;
    const bootEpoch = resetEpochRef.current;
    let cancelled = false;

    (async () => {
      try {
        const loaded = await loadShellSave();
        if (cancelled || !mountedRef.current || bootEpoch !== resetEpochRef.current) {
          return;
        }
        if (loaded) {
          // Anything logged before the save finished loading (a world error at
          // boot) is carried onto the loaded history instead of being dropped.
          let restoredLog = loaded.eventLog;
          for (const early of saveRef.current.eventLog.events) {
            restoredLog = appendEvent(restoredLog, early, early.at);
          }
          saveRef.current = { ...loaded, eventLog: restoredLog };
          setHasSavedWorld(Boolean(loaded.session || loaded.onboardingComplete));
          setEventLogState(restoredLog);
          setMeals(loaded.meals);
          setLegacyBaseline(loaded.legacyBaseline);
          setSettings(loaded.settings);
          setTourStep(loaded.tourStep);
          if (loaded.lastInsights && shouldHydrateSavedInsights(loaded.lastInsights)) {
            setInsights((curr) => curr ?? loaded.lastInsights);
          }
          attrsRef.current = loaded.session?.attributes ?? deriveTarget();
        }
        setPhase('title');
        if (worldReadyRef.current) {
          syncTitlePreview();
        }
      } catch (error) {
        if (!cancelled && mountedRef.current && bootEpoch === resetEpochRef.current) {
          recordEvent({
            category: 'system',
            text: `Could not load your saved world: ${
              error instanceof Error && error.message ? error.message : 'unknown error'
            }`,
          });
          setPhase('title');
        }
      }
    })().catch(() => undefined);

    return () => {
      cancelled = true;
      mountedRef.current = false;
      clearTrackedTimers();
    };
  }, [clearTrackedTimers, deriveTarget, recordEvent, setPhase, syncTitlePreview]);

  useEffect(() => {
    const id = setInterval(() => {
      if (phaseRef.current !== 'play' && phaseRef.current !== 'tour') return;
      if (worldReadyRef.current) {
        if (
          Date.now() - lastEnvironmentSyncRef.current >=
          ENVIRONMENT_REFRESH_INTERVAL_MS
        ) {
          refreshEnvironment();
        }
        // World responds with `world:autosave`, which persists the authoritative snapshot once.
        bridgeRef.current?.post({ type: 'shell:requestAutosave' });
      } else {
        persist().catch(() => undefined);
      }
    }, AUTOSAVE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [bridgeRef, persist, refreshEnvironment]);

  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      if (next === 'background' || next === 'inactive') {
        bridgeRef.current?.post({ type: 'shell:pause' });
        if (phaseRef.current === 'play' || phaseRef.current === 'tour') {
          bridgeRef.current?.post({ type: 'shell:requestAutosave' });
          persist(undefined, { whisper: true }).catch(() => undefined);
        }
      }
      if (next === 'active') {
        bridgeRef.current?.post({ type: 'shell:resume' });
        refreshEnvironment();
      }
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [bridgeRef, persist, refreshEnvironment]);

  const onWorldMessage = useCallback(
    (message: WorldToShellMessage) => {
      if (!message || typeof message !== 'object') return;

      if (message.type === 'world:perf') return;

      if (message.type === 'world:ready') {
        worldReadyRef.current = true;
        if (phaseRef.current === 'play' || phaseRef.current === 'tour') {
          syncPlaySession();
        } else {
          syncTitlePreview();
        }
        return;
      }

      if (message.type === 'world:autosave') {
        // Never overwrite player's saved session with Homescreen preview ticks.
        if (phaseRef.current !== 'play' && phaseRef.current !== 'tour') {
          return;
        }
        const sanitized = sanitizeGameSessionSnapshot(message.session);
        if (!sanitized) return;

        if (
          ignoredPreResetSeedRef.current !== null &&
          sanitized.worldSeed === ignoredPreResetSeedRef.current
        ) {
          return;
        }
        ignoredPreResetSeedRef.current = null;

        attrsRef.current = sanitized.attributes;
        persist(
          {
            session: sanitized,
            insightsHistory: (sanitized.samples ?? []).map((s) => ({
              t: s.simTime,
              populations: s.populations,
              land: {
                ...s.landCover,
                treeArea: s.landCover.treeArea,
                waterArea: s.landCover.waterArea,
                lavaArea: s.landCover.lavaArea,
              },
            })),
          },
          { whisper: true },
        ).catch(() => undefined);
        return;
      }

      if (message.type === 'world:insights') {
        const cleanSnapshot = sanitizeInsightsSnapshot(message.snapshot);
        if (!cleanSnapshot) return;

        const isPlayOrTour =
          phaseRef.current === 'play' || phaseRef.current === 'tour';
        const snapshot = isPlayOrTour
          ? reconcileWorldInsightsSnapshot(
              saveRef.current.callouts,
              cleanSnapshot,
            )
          : cleanSnapshot;

        if (mountedRef.current) {
          setInsights(snapshot);
        }
        ingestWorldCallouts(cleanSnapshot.callouts, isPlayOrTour);

        if (isPlayOrTour) {
          const now = Date.now();
          if (now - lastInsightsPersistRef.current >= AUTOSAVE_INTERVAL_MS) {
            lastInsightsPersistRef.current = now;
            saveRef.current = {
              ...saveRef.current,
              lastInsights: snapshot,
              insightsHistory: snapshot.timeSeries,
              callouts: snapshot.callouts,
            };
          } else {
            saveRef.current = {
              ...saveRef.current,
              lastInsights: snapshot,
              callouts: snapshot.callouts,
            };
          }
        }
        return;
      }

      if (message.type === 'world:error') {
        recordEvent({
          category: 'system',
          text: `World view error: ${
            typeof message.message === 'string' && message.message.trim().length > 0
              ? message.message
              : 'World runtime error'
          }`,
        });
      }
    },
    [ingestWorldCallouts, persist, recordEvent, syncPlaySession, syncTitlePreview],
  );

  const startPlay = useCallback(() => {
    syncPlaySession();
    if (!saveRef.current.onboardingComplete) {
      const clampedStep = Math.max(
        0,
        Math.min(ONBOARDING_STEP_COUNT - 1, saveRef.current.tourStep || 0),
      );
      setPhase('tour');
      setTourStep(clampedStep);
      persist({ tourStep: clampedStep }).catch(() => undefined);
      return;
    }
    setPhase('play');
  }, [persist, setPhase, syncPlaySession]);

  const finishTour = useCallback(() => {
    setPhase('play');
    setTourStep(ONBOARDING_STEP_COUNT);
    persist({
      onboardingComplete: true,
      tourStep: ONBOARDING_STEP_COUNT,
    }).catch(() => undefined);
  }, [persist, setPhase]);

  const nextTourStep = useCallback(() => {
    setTourStep((prev) => {
      const safePrev = Number.isFinite(prev) ? Math.max(0, Math.floor(prev)) : 0;
      const next = safePrev + 1;
      if (next >= ONBOARDING_STEP_COUNT) {
        persist({
          onboardingComplete: true,
          tourStep: ONBOARDING_STEP_COUNT,
        }).catch(() => undefined);
        setPhase('play');
        return ONBOARDING_STEP_COUNT;
      }
      persist({ tourStep: next }).catch(() => undefined);
      return next;
    });
  }, [persist, setPhase]);

  const replayTour = useCallback(() => {
    setSheet(null);
    setTourStep(0);
    setPhase('tour');
    persist({ tourStep: 0 }).catch(() => undefined);
  }, [persist, setPhase, setSheet]);

  const commitMeals = useCallback(
    (nextMeals: MealRecord[]) => {
      if (mountedRef.current) setMeals(nextMeals);
      applyEnvironment({ meals: nextMeals });
    },
    [applyEnvironment],
  );

  /** Add a meal to the history. The world eases toward the re-derived attributes. */
  const logMeal = useCallback(
    (draft: MealDraft | null | undefined): MealRecord | null => {
      if (!draft || typeof draft !== 'object') return null;
      const record = createMealRecord(draft, Date.now());
      commitMeals(appendMeal(saveRef.current.meals, record));
      return record;
    },
    [commitMeals],
  );

  /** Correct what a logged meal was by choosing foods from the list. */
  const correctMeal = useCallback(
    (mealId: string, foodIds: readonly unknown[]): boolean => {
      const food = buildCorrectedFood(Array.isArray(foodIds) ? foodIds : []);
      if (!food || !saveRef.current.meals.some((meal) => meal.id === mealId)) {
        return false;
      }
      commitMeals(replaceMealFood(saveRef.current.meals, mealId, food));
      return true;
    },
    [commitMeals],
  );

  const removeMeal = useCallback(
    (mealId: string): boolean => {
      if (!saveRef.current.meals.some((meal) => meal.id === mealId)) return false;
      commitMeals(removeMealRecord(saveRef.current.meals, mealId));
      return true;
    },
    [commitMeals],
  );

  /** A health event lifts the world for a while; meals still decide where it settles. */
  const applyHealthBoost = useCallback(
    (attrs: AttributeVector) => {
      applyEnvironment(undefined, {
        healthBoost: mergeAttributes(DEFAULT_ATTRIBUTES, attrs),
      });
    },
    [applyEnvironment],
  );

  const scanFood = useCallback(
    async (
      source: FoodScanSource = 'library',
      options?: { seed?: number; uri?: unknown; autoLog?: boolean },
    ): Promise<FoodScanOutcome> => {
      const outcome = await runFoodScanSafely(foodScanAdapter, source, options);
      if (outcome.status === 'ok' && options?.autoLog) {
        logMeal(mealDraftFromScan(outcome));
      }
      return outcome;
    },
    [foodScanAdapter, logMeal],
  );

  const syncHealth = useCallback(
    async (options?: {
      seed?: number;
      category?: HealthActivityCategoryId;
      autoApply?: boolean;
    }): Promise<HealthSyncOutcome> => {
      const outcome = await runHealthSyncSafely(healthSyncAdapter, options);
      if (outcome.status === 'ok' && options?.autoApply) {
        applyHealthBoost(outcome.metrics.attributes);
      }
      return outcome;
    },
    [applyHealthBoost, healthSyncAdapter],
  );

  const updateSettings = useCallback(
    (next: AppSettings) => {
      const sanitized = sanitizeSettingsInput(next, saveRef.current.settings);
      setSettings(sanitized);
      bridgeRef.current?.post({
        type: 'shell:reduceMotion',
        reduceMotion: sanitized.reduceMotion,
      });
      persist({ settings: sanitized }).catch(() => undefined);
    },
    [bridgeRef, persist],
  );

  const controlCamera = useCallback(
    (action: CameraAction, biome?: BiomeFocusId) => {
      if (action === 'reset') {
        setActiveBiome(null);
      } else if (action === 'focusBiome' && biome) {
        setActiveBiome(biome);
      }
      bridgeRef.current?.post({ type: 'shell:camera', action, biome });
    },
    [bridgeRef],
  );

  const resetWorld = useCallback(async () => {
    resetEpochRef.current += 1;
    ignoredPreResetSeedRef.current = saveRef.current.session?.worldSeed ?? null;
    clearTrackedTimers();

    // A reset starts a new game instance, so the meal history goes with the world.
    const empty = createEmptyShellSave();
    empty.onboardingComplete = true;
    empty.meals = clearMealHistory();
    empty.legacyBaseline = null;
    saveRef.current = empty;
    attrsRef.current = { ...NEUTRAL_ATTRIBUTES };
    lastEnvironmentSyncRef.current = Date.now();
    clearEventLog();

    if (mountedRef.current) {
      setAutosavedWhisper(false);
      setActiveBiome(null);
      setMeals(empty.meals);
      setLegacyBaseline(null);
      setSettings(empty.settings);
      setInsights(null);
      setStorageWarning(false);
    }
    setSheet(null);
    setPhase('play');

    bridgeRef.current?.post({ type: 'shell:mode', mode: 'play' });
    bridgeRef.current?.post({ type: 'shell:reset' });
    // No meals yet: the new world starts from the neutral baseline, like a first launch.
    bridgeRef.current?.post({
      type: 'shell:setAttributes',
      attributes: { ...NEUTRAL_ATTRIBUTES },
      immediate: true,
    });

    await clearShellSave();
    // The fresh world may already have reported something while the slot cleared.
    await persist({ ...empty, eventLog: saveRef.current.eventLog }, { force: true });
  }, [bridgeRef, clearEventLog, clearTrackedTimers, persist, setPhase, setSheet]);

  return {
    phase,
    hasSavedWorld,
    tourStep,
    meals,
    legacyBaseline,
    settings,
    sheet,
    setSheet,
    insights,
    eventLog,
    eventsNewSinceSeq,
    clearEventLog,
    activeBiome,
    controlCamera,
    autosavedWhisper,
    storageWarning,
    onWorldMessage,
    startPlay,
    finishTour,
    nextTourStep,
    replayTour,
    logMeal,
    correctMeal,
    removeMeal,
    applyHealthBoost,
    scanFood,
    syncHealth,
    updateSettings,
    resetWorld,
  };
}
