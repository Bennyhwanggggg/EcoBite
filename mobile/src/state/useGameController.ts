import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { dietToAttributes } from '../attributes/diet';
import { mergeAttributes } from '../attributes/merge';
import type { AttributeVector, DietShares } from '../attributes/types';
import {
  DEFAULT_ATTRIBUTES,
  DEFAULT_DIET,
  PREVIEW_SHOWCASE_ATTRIBUTES,
} from '../attributes/types';
import type { WorldBridgeHandle } from '../bridge/WorldWebView';
import type {
  AttributeInputSource,
  BiomeFocusId,
  CameraAction,
  GameSessionSnapshot,
  InsightCallout,
  InsightsSnapshot,
  WorldToShellMessage,
} from '../bridge/messages';
import { maybeBuildCallout } from '../insights/callouts';
import {
  countLivingWildlife,
  isLegacyExtinctSave,
  reconcileWorldInsightsSnapshot,
  shouldHydrateSavedInsights,
} from '../insights/insightsModel';
import {
  AUTOSAVE_INTERVAL_MS,
  clearShellSave,
  createEmptyShellSave,
  loadShellSave,
  saveShellSave,
} from '../persistence/autosave';
import type { AppSettings, ShellSave } from '../persistence/types';
import { DEFAULT_SETTINGS } from '../persistence/types';
import type { SheetId } from '../ui/HudChrome';
import { ONBOARDING_STEP_COUNT } from '../ui/OnboardingTour';

export { isLegacyExtinctSave, shouldHydrateSavedInsights };

export type GamePhase = 'loading' | 'title' | 'tour' | 'play';

type Options = {
  bridgeRef: RefObject<WorldBridgeHandle | null>;
};

export function useGameController({ bridgeRef }: Options) {
  const saveRef = useRef<ShellSave>(createEmptyShellSave());
  const phaseRef = useRef<GamePhase>('loading');
  const worldReadyRef = useRef(false);
  const attrsRef = useRef<AttributeVector>({ ...DEFAULT_ATTRIBUTES });
  const lastInsightsPersistRef = useRef(0);
  const lastSeenCalloutIdRef = useRef<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [phase, setPhaseState] = useState<GamePhase>('loading');
  const [hasSavedWorld, setHasSavedWorld] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [diet, setDiet] = useState<DietShares>({ ...DEFAULT_DIET });
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_SETTINGS });
  const [sheet, setSheet] = useState<SheetId | null>(null);
  const [insights, setInsights] = useState<InsightsSnapshot | null>(null);
  const [activeCalloutToast, setActiveCalloutToast] = useState<InsightCallout | null>(
    null,
  );
  const [activeBiome, setActiveBiome] = useState<BiomeFocusId | null>(null);
  const [autosavedWhisper, setAutosavedWhisper] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  const setPhase = useCallback((next: GamePhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const showCalloutToast = useCallback((callout: InsightCallout) => {
    if (lastSeenCalloutIdRef.current === callout.id) return;
    lastSeenCalloutIdRef.current = callout.id;
    setActiveCalloutToast(callout);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setActiveCalloutToast(null);
    }, 6500);
  }, []);

  const dismissCalloutToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setActiveCalloutToast(null);
  }, []);

  const persist = useCallback(
    async (patch?: Partial<ShellSave>, opts?: { whisper?: boolean }) => {
      const next: ShellSave = {
        ...saveRef.current,
        ...patch,
        savedAt: patch?.savedAt ?? Date.now(),
        settings: patch?.settings ?? saveRef.current.settings,
        diet: patch?.diet ?? saveRef.current.diet,
      };
      saveRef.current = next;
      setHasSavedWorld(Boolean(next.session || next.onboardingComplete));
      await saveShellSave(next);
      if (opts?.whisper) {
        setAutosavedWhisper(true);
        setTimeout(() => setAutosavedWhisper(false), 1600);
      }
    },
    [],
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

  /** Activate interactive play mode and ensure the player's real session/diet is active. */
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
      const savedAtMs =
        usableSavedSession.lastSimulatedAtMs ?? saveRef.current.savedAt;
      attrsRef.current = usableSavedSession.attributes;
      bridgeRef.current?.post({
        type: 'shell:load',
        session: usableSavedSession,
        savedAtMs,
        nowMs,
      });
      bridgeRef.current?.post({
        type: 'shell:setAttributes',
        attributes: usableSavedSession.attributes,
      });
    } else {
      const targetAttrs = dietToAttributes(saveRef.current.diet);
      attrsRef.current = targetAttrs;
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
  }, [bridgeRef]);

  const pushAttributes = useCallback(
    (
      attrs: AttributeVector,
      dietShares?: DietShares,
      source?: AttributeInputSource,
      targetOverride?: AttributeVector,
    ) => {
      const prev = attrsRef.current;
      const nextTarget = targetOverride ?? attrs;
      attrsRef.current = nextTarget;
      bridgeRef.current?.post({
        type: 'shell:setAttributes',
        attributes: attrs,
        source,
      });

      const live = saveRef.current.lastInsights;
      if (live) {
        const callout = maybeBuildCallout({
          prevAttrs: prev,
          nextAttrs: nextTarget,
          populations: live.populations,
          landCover: live.landCover,
          simTime: live.simTime,
          recent: saveRef.current.callouts,
        });
        if (callout) {
          const callouts = [...saveRef.current.callouts, callout].slice(-20);
          void persist({ callouts });
          showCalloutToast(callout);
          // Never overwrite live world populations/landCover/timeSeries — only append callout.
          setInsights((curr) => (curr ? { ...curr, callouts } : curr));
        }
      }

      void persist(
        {
          diet: dietShares ?? saveRef.current.diet,
          session: saveRef.current.session
            ? {
                ...saveRef.current.session,
                attributes: nextTarget,
                effectiveAttributes:
                  saveRef.current.session.effectiveAttributes ??
                  saveRef.current.session.attributes,
              }
            : null,
        },
        { whisper: true },
      );
    },
    [bridgeRef, persist, showCalloutToast],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadShellSave();
        if (cancelled) return;
        if (loaded) {
          saveRef.current = loaded;
          setHasSavedWorld(Boolean(loaded.session || loaded.onboardingComplete));
          setDiet(loaded.diet);
          setSettings(loaded.settings);
          setTourStep(loaded.tourStep);
          if (loaded.lastInsights) {
            if (shouldHydrateSavedInsights(loaded.lastInsights)) {
              setInsights((curr) => curr ?? loaded.lastInsights);
            }
            const latestCallout =
              loaded.lastInsights.callouts[loaded.lastInsights.callouts.length - 1];
            if (latestCallout) {
              lastSeenCalloutIdRef.current = latestCallout.id;
            }
          }
          attrsRef.current =
            loaded.session?.attributes ?? dietToAttributes(loaded.diet);
        }
        setPhase('title');
        if (worldReadyRef.current) {
          syncTitlePreview();
        }
      } catch (error) {
        if (!cancelled) {
          setBootError(
            error instanceof Error ? error.message : 'Failed to load save',
          );
          setPhase('title');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setPhase, syncTitlePreview]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      if (phase !== 'play' && phase !== 'tour') return;
      bridgeRef.current?.post({ type: 'shell:requestAutosave' });
      void persist();
    }, AUTOSAVE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [bridgeRef, phase, persist]);

  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      if (next === 'background' || next === 'inactive') {
        bridgeRef.current?.post({ type: 'shell:pause' });
        if (phaseRef.current === 'play' || phaseRef.current === 'tour') {
          bridgeRef.current?.post({ type: 'shell:requestAutosave' });
          void persist(undefined, { whisper: true });
        }
      }
      if (next === 'active') {
        bridgeRef.current?.post({ type: 'shell:resume' });
      }
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [bridgeRef, persist]);

  const onWorldMessage = useCallback(
    (message: WorldToShellMessage) => {
      if (message.type === 'world:ready') {
        worldReadyRef.current = true;
        if (phaseRef.current === 'play' || phaseRef.current === 'tour') {
          syncPlaySession();
        } else {
          syncTitlePreview();
        }
      }

      if (message.type === 'world:autosave') {
        // Never overwrite player's saved session with Homescreen preview ticks.
        if (phaseRef.current !== 'play' && phaseRef.current !== 'tour') {
          return;
        }
        const session = message.session as GameSessionSnapshot;
        attrsRef.current = session.attributes;
        void persist(
          {
            session,
            insightsHistory: (session.samples ?? []).map((s) => ({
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
        );
      }

      if (message.type === 'world:insights') {
        const isPlayOrTour =
          phaseRef.current === 'play' || phaseRef.current === 'tour';
        const snapshot = isPlayOrTour
          ? reconcileWorldInsightsSnapshot(
              saveRef.current.callouts,
              message.snapshot,
            )
          : message.snapshot;

        setInsights(snapshot);

        if (isPlayOrTour) {
          const newest = snapshot.callouts[snapshot.callouts.length - 1];
          if (newest && newest.id !== lastSeenCalloutIdRef.current) {
            showCalloutToast(newest);
          }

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
      }

      if (message.type === 'world:error') {
        setBootError(message.message);
      }
    },
    [persist, showCalloutToast, syncPlaySession, syncTitlePreview],
  );

  const startPlay = useCallback(() => {
    syncPlaySession();
    if (!saveRef.current.onboardingComplete) {
      setPhase('tour');
      setTourStep(0);
      void persist({ tourStep: 0 });
      return;
    }
    setPhase('play');
  }, [persist, setPhase, syncPlaySession]);

  const finishTour = useCallback(() => {
    setPhase('play');
    void persist({ onboardingComplete: true, tourStep: ONBOARDING_STEP_COUNT });
  }, [persist, setPhase]);

  const nextTourStep = useCallback(() => {
    setTourStep((prev) => {
      const next = prev + 1;
      if (next >= ONBOARDING_STEP_COUNT) {
        void persist({ onboardingComplete: true, tourStep: next });
        setPhase('play');
        return next;
      }
      void persist({ tourStep: next });
      return next;
    });
  }, [persist, setPhase]);

  const applyDiet = useCallback(
    (nextDiet: DietShares) => {
      setDiet(nextDiet);
      pushAttributes(dietToAttributes(nextDiet), nextDiet, 'diet');
    },
    [pushAttributes],
  );

  const applyMockAttributes = useCallback(
    (attrs: AttributeVector, source: 'food' | 'health' = 'food') => {
      const merged = mergeAttributes(attrsRef.current, attrs);
      const blendRatio = source === 'health' ? 0.27 : 0.273;
      const targetBlended = { ...attrsRef.current };
      (Object.keys(targetBlended) as (keyof AttributeVector)[]).forEach((k) => {
        targetBlended[k] =
          attrsRef.current[k] * (1 - blendRatio) + merged[k] * blendRatio;
      });
      pushAttributes(merged, undefined, source, targetBlended);
    },
    [pushAttributes],
  );

  const updateSettings = useCallback(
    (next: AppSettings) => {
      setSettings(next);
      bridgeRef.current?.post({
        type: 'shell:reduceMotion',
        reduceMotion: next.reduceMotion,
      });
      void persist({ settings: next });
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
    await clearShellSave();
    const empty = createEmptyShellSave();
    empty.onboardingComplete = true;
    saveRef.current = empty;
    lastSeenCalloutIdRef.current = null;
    setActiveCalloutToast(null);
    setActiveBiome(null);
    setDiet({ ...DEFAULT_DIET });
    setSettings(empty.settings);
    setInsights(null);
    attrsRef.current = { ...DEFAULT_ATTRIBUTES };
    bridgeRef.current?.post({ type: 'shell:mode', mode: 'play' });
    bridgeRef.current?.post({ type: 'shell:reset' });
    await persist(empty);
    setSheet(null);
    setPhase('play');
  }, [bridgeRef, persist, setPhase]);

  return {
    phase,
    hasSavedWorld,
    tourStep,
    diet,
    settings,
    sheet,
    setSheet,
    insights,
    activeCalloutToast,
    dismissCalloutToast,
    activeBiome,
    controlCamera,
    autosavedWhisper,
    bootError,
    onWorldMessage,
    startPlay,
    finishTour,
    nextTourStep,
    applyDiet,
    applyMockAttributes,
    updateSettings,
    resetWorld,
  };
}
