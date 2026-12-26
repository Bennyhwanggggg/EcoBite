import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import {
  defaultFoodScanAdapter,
  runFoodScanSafely,
  type FoodScanAdapter,
  type FoodScanOutcome,
  type FoodScanSource,
} from '../adapters/foodScanAdapter';
import { activeMinutesToday, sanitizeWorkouts, type Workout, type WorkoutSource } from '../activity/workouts';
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
  type PlacedItemSnapshot,
  type PlacingSpot,
  type WorldToShellMessage,
} from '../bridge/messages';
import {
  adoptEvents,
  appendEvent,
  appendRefEvent,
  categorizeCallout,
  createEmptyEventLog,
  markEventLogRead,
  type EventLog,
  type WorldEventInput,
} from '../events/eventLog';
import { recordMealLogged, removeMealEvent, syncMealEvents } from '../events/mealEvents';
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
import { sanitizeMealNutrition, type MealNutrition } from '../meals/nutrition';
import type { LegacyBaseline, MealDraft, MealRecord } from '../meals/types';
import {
  AUTOSAVE_INTERVAL_MS,
  clearShellSave,
  createEmptyShellSave,
  pickNewEnvironmentSeed,
  readShellSave,
  saveShellSave,
  type PersistenceWriteResult,
} from '../persistence/autosave';
import { readProgression, saveProgression } from '../persistence/progressionStore';
import type { AppSettings, ShellSave } from '../persistence/types';
import { DEFAULT_SETTINGS, DEFAULT_WORLD_SEED } from '../persistence/types';
import { creditFromHistory } from '../progression/credit';
import {
  describeCredit,
  describeEarned,
  describeEarnedNotice,
  JOURNAL_REBUILT_EVENT,
  type JournalEvent,
} from '../progression/journalEvents';
import { observeWorld } from '../progression/observe';
import { describeSpot, findPlaceable, placeAllowance } from '../progression/places';
import {
  advance,
  createProgression,
  itemPlaced,
  markSeen,
  mealCorrected,
  mealLogged,
  mealRemoved,
  placesObserved,
  speciesSpotted,
  worldObserved,
  worldReset,
} from '../progression/progressionModel';
import type { ProgressContext, ProgressionState, ProgressResult } from '../progression/types';
import type { SheetId } from '../ui/HudChrome';
import { ONBOARDING_STEP_COUNT } from '../ui/OnboardingTour';
import { describeFatalError, type FatalError } from './fatalError';

export { isLegacyExtinctSave, shouldHydrateSavedInsights };

export type GamePhase = 'loading' | 'title' | 'tour' | 'play';

/** The Journal and the sheets that open from it. */
const JOURNAL_SHEETS: readonly SheetId[] = ['journal', 'milestones', 'field-guide', 'places'];

/** The item the player is choosing a spot for, and what the world last said about the spot. */
type PlacingState = {
  kind: string;
  spot: PlacingSpot | null;
  /** The world has been asked to place it and has not answered. */
  busy: boolean;
};

/** The journal held until the stored one has been read. Nothing is earned or written from it. */
function blankProgression(): ProgressionState {
  return createProgression({ seed: DEFAULT_WORLD_SEED, createdAt: 0 });
}

export type JournalNotice = {
  title: string;
  body: string;
};

/** Meal weights decay with real time, so an open session re-derives this often. */
export const ENVIRONMENT_REFRESH_INTERVAL_MS = 10 * 60_000;

/** Smallest change in any attribute worth sending to the world. */
const ENVIRONMENT_EPSILON = 0.002;

/** How far a health event's described effect leans toward the exercise attributes. */
const HEALTH_BOOST_BLEND = 0.27;

export type GameControllerOptions = {
  bridgeRef: RefObject<WorldBridgeHandle | null>;
  foodScanAdapter?: FoodScanAdapter;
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
  /**
   * False while the log in memory holds only what was logged before the save was
   * read. True once it is this game's history, so a later read of the save in the
   * same session does not add the saved history to it again.
   */
  const eventLogIsHistoryRef = useRef(false);
  const seenWorldCalloutsRef = useRef<string[]>([]);
  const lastShellCalloutRef = useRef<{ text: string; atMs: number } | null>(null);
  const fatalErrorsRef = useRef<{ save: FatalError | null; world: FatalError | null }>({
    save: null,
    world: null,
  });
  const whisperTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressionRef = useRef<ProgressionState>(blankProgression());
  /** False until the stored journal has been read, or built from the save's history. */
  const progressionReadyRef = useRef(false);
  /** False when the journal could not be read from the device: it is not written over this session. */
  const progressionWritableRef = useRef(true);
  const placingRef = useRef<PlacingState | null>(null);

  const [phase, setPhaseState] = useState<GamePhase>('loading');
  const [hasSavedWorld, setHasSavedWorld] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [meals, setMeals] = useState<MealRecord[]>([]);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [legacyBaseline, setLegacyBaseline] = useState<LegacyBaseline | null>(null);
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_SETTINGS });
  const [sheet, setSheetState] = useState<SheetId | null>(null);
  const [insights, setInsights] = useState<InsightsSnapshot | null>(null);
  const [eventLog, setEventLogState] = useState<EventLog>(() => createEmptyEventLog());
  const [eventsNewSinceSeq, setEventsNewSinceSeq] = useState(0);
  const [fatalError, setFatalErrorState] = useState<FatalError | null>(null);
  const [activeBiome, setActiveBiome] = useState<BiomeFocusId | null>(null);
  const [autosavedWhisper, setAutosavedWhisper] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [progression, setProgressionState] = useState<ProgressionState>(blankProgression);
  const [journalNotice, setJournalNotice] = useState<JournalNotice | null>(null);
  const [journalNewIds, setJournalNewIds] = useState<string[]>([]);
  const [placed, setPlaced] = useState<PlacedItemSnapshot[]>([]);
  const [placingState, setPlacingState] = useState<PlacingState | null>(null);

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

  /** Keep the journal in memory and write it to its own storage key. Never throws. */
  const storeProgression = useCallback((next: ProgressionState) => {
    if (next === progressionRef.current) return;
    progressionRef.current = next;
    if (mountedRef.current) setProgressionState(next);
    if (progressionWritableRef.current) saveProgression(next).catch(() => undefined);
  }, []);

  /** File one Journal row behind the bell. A row already filed under the same name is not added again. */
  const recordJournalEvent = useCallback(
    (event: JournalEvent) => {
      commitEventLog(
        appendRefEvent(
          saveRef.current.eventLog,
          { category: 'journal', text: event.text, ref: event.ref },
          Date.now(),
        ),
      );
    },
    [commitEventLog],
  );

  /**
   * Take what a journal rule returned: keep the new journal, and tell the player
   * once, behind the bell, about whatever it earned. `notice` also shows it in the
   * sheet the player is in, for something their own action just earned.
   */
  const commitProgress = useCallback(
    (result: ProgressResult, options?: { notice?: boolean }) => {
      storeProgression(result.state);
      // The note is about the latest meal: one that earned nothing clears the last one.
      if (options?.notice && mountedRef.current) {
        setJournalNotice(describeEarnedNotice(result.earned));
      }
      if (result.earned.length === 0) return;
      const event = describeEarned(result.earned, result.state, Date.now());
      if (event) recordJournalEvent(event);
    },
    [recordJournalEvent, storeProgression],
  );

  /** What the journal's rules need to know about the game right now. */
  const progressContext = useCallback(
    (meals: readonly MealRecord[] = saveRef.current.meals): ProgressContext => ({
      nowMs: Date.now(),
      meals,
      legacyBaseline: saveRef.current.legacyBaseline,
    }),
    [],
  );

  /** Bring the journal up to the clock. `visit` counts today as a day the world was opened. */
  const advanceProgression = useCallback(
    (visit: boolean) => {
      if (!progressionReadyRef.current) return;
      commitProgress(advance(progressionRef.current, progressContext(), { visit }));
    },
    [commitProgress, progressContext],
  );

  const setPlacing = useCallback((next: PlacingState | null) => {
    placingRef.current = next;
    if (mountedRef.current) setPlacingState(next);
  }, []);

  /** Put the item down without placing it. The world takes its marker away. */
  const cancelPlacing = useCallback(() => {
    if (!placingRef.current) return;
    setPlacing(null);
    bridgeRef.current?.post({ type: 'shell:placing', kind: null });
  }, [bridgeRef, setPlacing]);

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
      // A sheet covers the world, so opening one puts down whatever was being placed.
      if (next !== null) cancelPlacing();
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
      // Opening the Journal marks what was earned as seen, and keeps the list from
      // just before so its sheets can still flag what is new.
      const wasInJournal = prev !== null && JOURNAL_SHEETS.includes(prev);
      if (next !== null && JOURNAL_SHEETS.includes(next) && !wasInJournal) {
        if (mountedRef.current) setJournalNewIds(progressionRef.current.unseen);
        storeProgression(markSeen(progressionRef.current));
      }
      // The note about what a meal earned belongs to the Meals sheet it appeared in.
      if (prev === 'meals' && next !== 'meals' && mountedRef.current) {
        setJournalNotice(null);
      }
      if (mountedRef.current) {
        setSheetState(next);
      }
    },
    [cancelPlacing, commitEventLog, persist, storeProgression],
  );

  /** Close the sheets and let the player choose a spot in the world for an unlocked item. */
  const startPlacing = useCallback(
    (kind: string) => {
      if (phaseRef.current !== 'play' || !findPlaceable(kind)) return;
      setSheet(null);
      setPlacing({ kind, spot: null, busy: false });
      bridgeRef.current?.post({
        type: 'shell:placing',
        kind,
        allowance: placeAllowance(progressionRef.current),
      });
    },
    [bridgeRef, setPlacing, setSheet],
  );

  /** Ask the world to place the held item at the marker. The world checks the spot itself. */
  const confirmPlace = useCallback(() => {
    const holding = placingRef.current;
    if (!holding || holding.busy || !holding.spot?.ok) return;
    setPlacing({ ...holding, busy: true });
    bridgeRef.current?.post({
      type: 'shell:place',
      kind: holding.kind,
      allowance: placeAllowance(progressionRef.current),
    });
  }, [bridgeRef, setPlacing]);

  const removePlaced = useCallback(
    (id: string) => {
      bridgeRef.current?.post({ type: 'shell:removePlaced', id });
    },
    [bridgeRef],
  );

  /**
   * Set or clear one kind of fatal error. A save that cannot be opened is shown
   * first: until the player has dealt with it, there is no world to reload into.
   */
  const setFatalError = useCallback((kind: FatalError['kind'], next: FatalError | null) => {
    fatalErrorsRef.current = { ...fatalErrorsRef.current, [kind]: next };
    if (mountedRef.current) {
      setFatalErrorState(fatalErrorsRef.current.save ?? fatalErrorsRef.current.world);
    }
  }, []);

  /**
   * Stop play for a problem the player cannot play through. It is logged like any
   * other event, and also held on screen until the player acts on it.
   */
  const raiseFatalError = useCallback(
    (error: FatalError) => {
      recordEvent({ category: 'system', text: describeFatalError(error).logText });
      // An open sheet is a native modal and would sit on top of the error screen.
      setSheet(null);
      setFatalError(error.kind, error);
    },
    [recordEvent, setFatalError, setSheet],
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

    // Every load names the instance's environment, so the preview and a world whose
    // session was lost are both built on the planet this player already has.
    const environment = { seed: saveRef.current.environment.seed };
    if (savedHasLife) {
      bridgeRef.current?.post({ type: 'shell:load', session: savedSession, environment });
      bridgeRef.current?.post({
        type: 'shell:setAttributes',
        attributes: savedSession.attributes,
      });
    } else {
      bridgeRef.current?.post({ type: 'shell:load', session: null, environment });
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
        environment: { seed: saveRef.current.environment.seed },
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
      // No usable world yet: build one on this instance's seed, already settled on the target.
      bridgeRef.current?.post({
        type: 'shell:load',
        session: null,
        environment: { seed: saveRef.current.environment.seed },
        attributes: targetAttrs,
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
        // player's own health sync did still belongs in the event history.
        // Standing conditions are left to the world, which reports them itself, and
        // a meal change is covered by that meal's own row.
        const effect = patch?.meals
          ? null
          : (callout ?? maybeBuildCallout({ ...swing, recent: [] }));
        if (effect && categorizeCallout(effect.id) === 'ecology') {
          lastShellCalloutRef.current = { text: effect.text, atMs: Date.now() };
          recordEvent({
            // Without a boost this is the slow drift as older meals lose weight.
            category: opts?.healthBoost ? 'health' : 'ecology',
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

  /**
   * Read the journal, or build it. A player with no stored journal is credited
   * for the meals and the world their save already holds, and told so in one row.
   * A journal that cannot be used is rebuilt the same way: it never blocks the game.
   */
  const loadProgression = useCallback(
    async (isStale: () => boolean) => {
      // A second read in one session (a retried load, a hot update) keeps the journal in memory.
      if (progressionReadyRef.current) return;
      const save = saveRef.current;
      const world = { seed: save.environment.seed, createdAt: save.environment.createdAt };
      const read = await readProgression(world).catch(
        (): Awaited<ReturnType<typeof readProgression>> => ({ status: 'storage' }),
      );
      if (isStale() || progressionReadyRef.current) return;

      let next: ProgressionState;
      if (read.status === 'loaded') {
        next = read.state;
      } else {
        const now = Date.now();
        const insights = saveRef.current.lastInsights;
        const credit = creditFromHistory(
          {
            world,
            meals: saveRef.current.meals,
            legacyBaseline: saveRef.current.legacyBaseline,
            observation: insights ? observeWorld(insights) : null,
            worldDay: Math.floor(Math.max(0, now - world.createdAt) / 86_400_000),
          },
          now,
        );
        next = credit.state;
        // A journal the device could not read may still be there: leave it alone.
        progressionWritableRef.current = read.status !== 'storage';
        if (read.status === 'damaged') recordJournalEvent(JOURNAL_REBUILT_EVENT);
        if (credit.summary) recordJournalEvent(describeCredit(credit.summary));
      }
      progressionReadyRef.current = true;
      storeProgression(next);
      commitProgress(advance(next, progressContext()));
    },
    [commitProgress, progressContext, recordJournalEvent, storeProgression],
  );

  /**
   * Read the saved game and bring the title screen up. A save that exists but
   * cannot be opened raises a fatal error and leaves the game on the loading
   * phase, so nothing is written over it until the player chooses what to do.
   */
  const loadSavedGame = useCallback(
    async (isStale: () => boolean) => {
      const result = await readShellSave().catch(
        (): Awaited<ReturnType<typeof readShellSave>> => ({
          status: 'unreadable',
          reason: 'storage',
        }),
      );
      if (isStale()) return;
      if (result.status === 'unreadable') {
        raiseFatalError({ kind: 'save', reason: result.reason });
        return;
      }

      const logWasHistory = eventLogIsHistoryRef.current;
      eventLogIsHistoryRef.current = true;
      if (result.status === 'loaded') {
        const loaded = result.save;
        // On the first read, anything logged before the save finished loading (a
        // world error at boot) is carried onto the loaded history instead of being
        // dropped. On a later read the log in memory already is that history, with
        // everything since, and is kept as it is.
        const restoredLog = logWasHistory
          ? saveRef.current.eventLog
          : adoptEvents(loaded.eventLog, saveRef.current.eventLog.events);
        saveRef.current = { ...loaded, eventLog: restoredLog };
        setHasSavedWorld(Boolean(loaded.session || loaded.onboardingComplete));
        setEventLogState(restoredLog);
        setMeals(loaded.meals);
        setWorkouts(loaded.workouts ?? []);
        setLegacyBaseline(loaded.legacyBaseline);
        setSettings(loaded.settings);
        setTourStep(loaded.tourStep);
        if (loaded.lastInsights && shouldHydrateSavedInsights(loaded.lastInsights)) {
          setInsights((curr) => curr ?? loaded.lastInsights);
        }
        attrsRef.current = loaded.session?.attributes ?? deriveTarget();
      }
      await loadProgression(isStale);
      if (isStale()) return;
      setPhase('title');
      if (worldReadyRef.current) {
        syncTitlePreview();
      }
    },
    [deriveTarget, loadProgression, raiseFatalError, setPhase, syncTitlePreview],
  );

  useEffect(() => {
    mountedRef.current = true;
    const bootEpoch = resetEpochRef.current;
    let cancelled = false;
    const isStale = () =>
      cancelled || !mountedRef.current || bootEpoch !== resetEpochRef.current;

    loadSavedGame(isStale).catch(() => {
      // The save was read but could not be applied.
      if (!isStale()) raiseFatalError({ kind: 'save', reason: 'damaged' });
    });

    return () => {
      cancelled = true;
      mountedRef.current = false;
      clearTrackedTimers();
    };
  }, [clearTrackedTimers, loadSavedGame, raiseFatalError]);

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
        // A new day or week may have begun while the app was in the background.
        advanceProgression(phaseRef.current === 'play' || phaseRef.current === 'tour');
      }
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [advanceProgression, bridgeRef, persist, refreshEnvironment]);

  const onWorldMessage = useCallback(
    (message: WorldToShellMessage) => {
      if (!message || typeof message !== 'object') return;

      if (message.type === 'world:perf' || message.type === 'world:simThread') return;

      if (message.type === 'world:ready') {
        worldReadyRef.current = true;
        // A world that has restarted has no marker and is not holding anything.
        setPlacing(null);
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
        // A world on any other seed is not this instance's environment and is never saved over it.
        if (sanitized.worldSeed !== saveRef.current.environment.seed) {
          return;
        }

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

        if (isPlayOrTour && progressionReadyRef.current) {
          // The title preview is not the player's world, so only play counts.
          commitProgress(
            worldObserved(progressionRef.current, observeWorld(cleanSnapshot), progressContext()),
          );
        }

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

      const inWorld = phaseRef.current === 'play' || phaseRef.current === 'tour';

      if (message.type === 'world:placing') {
        const holding = placingRef.current;
        if (holding && !holding.busy && message.spot.kind === holding.kind) {
          setPlacing({ ...holding, spot: message.spot });
        }
        return;
      }

      if (message.type === 'world:placed') {
        const holding = placingRef.current;
        if (!message.spot.ok) {
          // The world refused. The bar stays up and says why.
          if (holding) setPlacing({ ...holding, spot: message.spot, busy: false });
          return;
        }
        if (holding) {
          setPlacing(null);
          bridgeRef.current?.post({ type: 'shell:placing', kind: null });
        }
        if (inWorld && progressionReadyRef.current) {
          commitProgress(itemPlaced(progressionRef.current, progressContext()));
        }
        return;
      }

      if (message.type === 'world:playerLayer') {
        // The title preview is not the player's world and holds nothing of theirs.
        if (!inWorld) return;
        if (mountedRef.current) setPlaced(message.items);
        if (progressionReadyRef.current) {
          commitProgress(placesObserved(progressionRef.current, message.items, progressContext()));
        }
        return;
      }

      if (message.type === 'world:spotted') {
        if (inWorld && progressionReadyRef.current) {
          commitProgress(
            speciesSpotted(progressionRef.current, message.speciesId, progressContext()),
          );
        }
        return;
      }

      if (message.type === 'world:error') {
        raiseFatalError({
          kind: 'world',
          detail: typeof message.message === 'string' ? message.message : '',
        });
      }
    },
    [
      bridgeRef,
      commitProgress,
      ingestWorldCallouts,
      persist,
      progressContext,
      raiseFatalError,
      setPlacing,
      syncPlaySession,
      syncTitlePreview,
    ],
  );

  const startPlay = useCallback(() => {
    syncPlaySession();
    advanceProgression(true);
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
  }, [advanceProgression, persist, setPhase, syncPlaySession]);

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

  /**
   * Commit a changed meal history. `mealRows` first adds or drops the event-history
   * row of the meal that changed; the remaining meal rows are then reworded to match
   * the history, so the bell never shows an effect the Meals sheet no longer does.
   */
  const commitMeals = useCallback(
    (
      nextMeals: MealRecord[],
      mealRows: (log: EventLog) => EventLog = (log) => log,
      progress?: (current: ProgressionState, ctx: ProgressContext) => ProgressResult,
    ) => {
      if (mountedRef.current) setMeals(nextMeals);
      commitEventLog(
        syncMealEvents(
          mealRows(saveRef.current.eventLog),
          nextMeals,
          saveRef.current.legacyBaseline,
        ),
      );
      // The journal's row follows the meal's own, and both are in the save written next.
      if (progress && progressionReadyRef.current) {
        commitProgress(progress(progressionRef.current, progressContext(nextMeals)), {
          notice: true,
        });
      }
      applyEnvironment({ meals: nextMeals });
    },
    [applyEnvironment, commitEventLog, commitProgress, progressContext],
  );

  /** Add a meal to the history. The world eases toward the re-derived attributes. */
  const logMeal = useCallback(
    (draft: MealDraft | null | undefined): MealRecord | null => {
      if (!draft || typeof draft !== 'object') return null;
      const record = createMealRecord(draft, Date.now());
      const nextMeals = appendMeal(saveRef.current.meals, record);
      commitMeals(
        nextMeals,
        (log) =>
          recordMealLogged(log, nextMeals, saveRef.current.legacyBaseline, record.id, record.at),
        (current, ctx) => mealLogged(current, record, ctx, { visit: true }),
      );
      return record;
    },
    [commitMeals],
  );

  /** Correct what a logged meal was by choosing foods from the list. */
  const correctMeal = useCallback(
    (mealId: string, foodIds: readonly unknown[]): boolean => {
      const food = buildCorrectedFood(Array.isArray(foodIds) ? foodIds : []);
      const before = saveRef.current.meals.find((meal) => meal.id === mealId);
      if (!food || !before) {
        return false;
      }
      const nextMeals = replaceMealFood(saveRef.current.meals, mealId, food);
      const after = nextMeals.find((meal) => meal.id === mealId) ?? before;
      commitMeals(nextMeals, undefined, (current, ctx) => mealCorrected(current, before, after, ctx));
      return true;
    },
    [commitMeals],
  );

  const removeMeal = useCallback(
    (mealId: string): boolean => {
      const removed = saveRef.current.meals.find((meal) => meal.id === mealId);
      if (!removed) return false;
      commitMeals(
        removeMealRecord(saveRef.current.meals, mealId),
        (log) => removeMealEvent(log, mealId),
        (current, ctx) => mealRemoved(current, removed, ctx),
      );
      return true;
    },
    [commitMeals],
  );

  const editMealNutrition = useCallback(
    (mealId: string, nutrition: MealNutrition | undefined) => {
      if (!saveRef.current.meals.some((meal) => meal.id === mealId)) return;
      const clean = sanitizeMealNutrition(nutrition);
      const nextMeals = saveRef.current.meals.map((meal) =>
        meal.id === mealId ? { ...meal, nutrition: clean } : meal,
      );
      if (mountedRef.current) setMeals(nextMeals);
      persist({ meals: nextMeals }).catch(() => undefined);
    },
    [persist],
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

  const logWorkouts = useCallback((entries: readonly Workout[]) => {
    const now = Date.now();
    const previous = saveRef.current.workouts ?? [];
    const next = sanitizeWorkouts([...previous, ...entries], now);
    const minutesGained = Math.min(60, activeMinutesToday(next, now)) -
      Math.min(60, activeMinutesToday(previous, now));
    if (mountedRef.current) setWorkouts(next);
    persist({ workouts: next }).catch(() => undefined);
    if (minutesGained > 0.01) {
      const target = deriveTarget(now);
      applyHealthBoost({ ...target, energy: target.energy + (1 - target.energy) * minutesGained / 60 });
    }
  }, [applyHealthBoost, deriveTarget, persist]);

  const removeWorkout = useCallback((source: WorkoutSource, id: string) => {
    const next = (saveRef.current.workouts ?? []).filter((workout) => workout.source !== source || workout.id !== id);
    if (mountedRef.current) setWorkouts(next);
    persist({ workouts: next }).catch(() => undefined);
  }, [persist]);

  const clearImportedWorkouts = useCallback(() => {
    const next = (saveRef.current.workouts ?? []).filter((workout) => workout.source === 'manual');
    if (mountedRef.current) setWorkouts(next);
    persist({ workouts: next }).catch(() => undefined);
  }, [persist]);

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

  /**
   * The recommended way out of a fatal error: reload the world view, or read the
   * save again. If the problem is still there the error comes back.
   */
  const retryAfterFatalError = useCallback(() => {
    const error = fatalErrorsRef.current.save ?? fatalErrorsRef.current.world;
    if (!error) return;
    setFatalError(error.kind, null);
    if (error.kind === 'world') {
      // The reloaded world announces itself with `world:ready` and is synced then.
      worldReadyRef.current = false;
      bridgeRef.current?.reload?.();
      return;
    }
    const epoch = resetEpochRef.current;
    const isStale = () => !mountedRef.current || epoch !== resetEpochRef.current;
    loadSavedGame(isStale).catch(() => {
      if (!isStale()) raiseFatalError({ kind: 'save', reason: 'damaged' });
    });
  }, [bridgeRef, loadSavedGame, raiseFatalError, setFatalError]);

  /** Give up on a save that cannot be opened and carry on with a new world. */
  const startNewAfterFailedLoad = useCallback(() => {
    if (!fatalErrorsRef.current.save) return;
    eventLogIsHistoryRef.current = true;
    setFatalError('save', null);
    setPhase('title');
    if (worldReadyRef.current) {
      syncTitlePreview();
    }
    // The journal has its own key and may be fine even though the save was not.
    const epoch = resetEpochRef.current;
    loadProgression(() => !mountedRef.current || epoch !== resetEpochRef.current).catch(
      () => undefined,
    );
  }, [loadProgression, setFatalError, setPhase, syncTitlePreview]);

  const resetWorld = useCallback(async () => {
    resetEpochRef.current += 1;
    ignoredPreResetSeedRef.current = saveRef.current.session?.worldSeed ?? null;
    clearTrackedTimers();

    // A reset starts a new game instance: the one place a new environment seed is drawn,
    // and the meal history goes with the world.
    const empty = createEmptyShellSave();
    empty.environment = {
      seed: pickNewEnvironmentSeed(saveRef.current.environment.seed),
      createdAt: empty.savedAt,
    };
    empty.onboardingComplete = true;
    empty.meals = clearMealHistory();
    empty.legacyBaseline = null;
    saveRef.current = empty;
    eventLogIsHistoryRef.current = true;
    attrsRef.current = { ...NEUTRAL_ATTRIBUTES };
    lastEnvironmentSyncRef.current = Date.now();
    clearEventLog();
    // A new world, not a new player: the journal keeps what was earned.
    storeProgression(
      worldReset(progressionRef.current, {
        seed: empty.environment.seed,
        createdAt: empty.environment.createdAt,
      }),
    );
    setFatalError('save', null);
    setFatalError('world', null);

    if (mountedRef.current) {
      setAutosavedWhisper(false);
      setActiveBiome(null);
      setMeals(empty.meals);
      setWorkouts([]);
      setLegacyBaseline(null);
      setSettings(empty.settings);
      setInsights(null);
      setStorageWarning(false);
      setJournalNotice(null);
      setJournalNewIds([]);
      // What was placed belonged to the old world.
      setPlaced([]);
    }
    setPlacing(null);
    setSheet(null);
    setPhase('play');

    bridgeRef.current?.post({ type: 'shell:mode', mode: 'play' });
    // The world generates the new environment once, from this seed, at the neutral baseline.
    bridgeRef.current?.post({
      type: 'shell:reset',
      seed: empty.environment.seed,
      attributes: { ...NEUTRAL_ATTRIBUTES },
    });
    // No meals yet: the new world starts from the neutral baseline, like a first launch.
    // The world is already there, so this confirms the target without rebuilding anything.
    bridgeRef.current?.post({
      type: 'shell:setAttributes',
      attributes: { ...NEUTRAL_ATTRIBUTES },
      immediate: true,
    });

    await clearShellSave();
    // The fresh world may already have reported something while the slot cleared.
    await persist({ ...empty, eventLog: saveRef.current.eventLog }, { force: true });
  }, [
    bridgeRef,
    clearEventLog,
    clearTrackedTimers,
    persist,
    setFatalError,
    setPhase,
    setPlacing,
    setSheet,
    storeProgression,
  ]);

  const placingItem = placingState ? findPlaceable(placingState.kind) : null;
  const placingLine = placingState ? describeSpot(placingState.spot) : null;

  return {
    phase,
    hasSavedWorld,
    tourStep,
    meals,
    workouts,
    legacyBaseline,
    settings,
    sheet,
    setSheet,
    insights,
    eventLog,
    eventsNewSinceSeq,
    clearEventLog,
    progression,
    journalNotice,
    journalNewIds,
    placed,
    /** Set while the player is choosing a spot: what the placing bar shows. */
    placing:
      placingState && placingLine
        ? {
            name: placingItem?.name ?? 'Item',
            line: placingLine.text,
            ok: placingLine.ok,
            busy: placingState.busy,
          }
        : null,
    startPlacing,
    confirmPlace,
    cancelPlacing,
    removePlaced,
    fatalError,
    retryAfterFatalError,
    startNewAfterFailedLoad,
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
    editMealNutrition,
    removeMeal,
    applyHealthBoost,
    logWorkouts,
    removeWorkout,
    clearImportedWorkouts,
    scanFood,
    updateSettings,
    resetWorld,
  };
}
