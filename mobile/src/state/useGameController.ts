import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { dietToAttributes } from '../attributes/diet';
import { mergeAttributes } from '../attributes/merge';
import type { AttributeVector, DietShares } from '../attributes/types';
import { DEFAULT_ATTRIBUTES, DEFAULT_DIET } from '../attributes/types';
import type { WorldBridgeHandle } from '../bridge/WorldWebView';
import type {
  GameSessionSnapshot,
  InsightsSnapshot,
  WorldToShellMessage,
} from '../bridge/messages';
import { maybeBuildCallout, mergeCallouts } from '../insights/callouts';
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

export type GamePhase = 'loading' | 'title' | 'tour' | 'play';

type Options = {
  bridgeRef: RefObject<WorldBridgeHandle | null>;
};

export function useGameController({ bridgeRef }: Options) {
  const saveRef = useRef<ShellSave>(createEmptyShellSave());
  const attrsRef = useRef<AttributeVector>({ ...DEFAULT_ATTRIBUTES });
  const lastInsightsPersistRef = useRef(0);

  const [phase, setPhase] = useState<GamePhase>('loading');
  const [tourStep, setTourStep] = useState(0);
  const [diet, setDiet] = useState<DietShares>({ ...DEFAULT_DIET });
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_SETTINGS });
  const [sheet, setSheet] = useState<SheetId | null>(null);
  const [insights, setInsights] = useState<InsightsSnapshot | null>(null);
  const [autosavedWhisper, setAutosavedWhisper] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  const persist = useCallback(
    async (patch?: Partial<ShellSave>, opts?: { whisper?: boolean }) => {
      const next: ShellSave = {
        ...saveRef.current,
        ...patch,
        settings: patch?.settings ?? saveRef.current.settings,
        diet: patch?.diet ?? saveRef.current.diet,
      };
      saveRef.current = next;
      await saveShellSave(next);
      if (opts?.whisper) {
        setAutosavedWhisper(true);
        setTimeout(() => setAutosavedWhisper(false), 1600);
      }
    },
    [],
  );

  const pushAttributes = useCallback(
    (attrs: AttributeVector, dietShares?: DietShares) => {
      const prev = attrsRef.current;
      attrsRef.current = attrs;
      bridgeRef.current?.post({ type: 'shell:setAttributes', attributes: attrs });

      const live = saveRef.current.lastInsights;
      if (live) {
        const callout = maybeBuildCallout({
          prevAttrs: prev,
          nextAttrs: attrs,
          populations: live.populations,
          landCover: live.landCover,
          simTime: live.simTime,
          recent: saveRef.current.callouts,
        });
        if (callout) {
          const callouts = [...saveRef.current.callouts, callout].slice(-20);
          void persist({ callouts });
          setInsights({ ...live, callouts });
        }
      }

      void persist(
        {
          diet: dietShares ?? saveRef.current.diet,
          session: saveRef.current.session
            ? { ...saveRef.current.session, attributes: attrs }
            : null,
        },
        { whisper: true },
      );
    },
    [bridgeRef, persist],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadShellSave();
        if (cancelled) return;
        if (loaded) {
          saveRef.current = loaded;
          setDiet(loaded.diet);
          setSettings(loaded.settings);
          setTourStep(loaded.tourStep);
          setInsights(loaded.lastInsights);
          attrsRef.current = loaded.session?.attributes ?? dietToAttributes(loaded.diet);
        }
        setPhase('title');
      } catch (error) {
        if (!cancelled) {
          setBootError(error instanceof Error ? error.message : 'Failed to load save');
          setPhase('title');
        }
      }
    })();
    return () => {
      cancelled = true;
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
        bridgeRef.current?.post({ type: 'shell:requestAutosave' });
        void persist(undefined, { whisper: true });
      }
      if (next === 'active' && (phase === 'play' || phase === 'tour')) {
        bridgeRef.current?.post({ type: 'shell:resume' });
      }
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [bridgeRef, phase, persist]);

  const onWorldMessage = useCallback(
    (message: WorldToShellMessage) => {
      if (message.type === 'world:ready') {
        const session = saveRef.current.session;
        bridgeRef.current?.post({ type: 'shell:load', session });
        bridgeRef.current?.post({
          type: 'shell:reduceMotion',
          reduceMotion: saveRef.current.settings.reduceMotion,
        });
        if (session?.attributes) {
          bridgeRef.current?.post({
            type: 'shell:setAttributes',
            attributes: session.attributes,
          });
        } else {
          const attrs = dietToAttributes(saveRef.current.diet);
          bridgeRef.current?.post({ type: 'shell:setAttributes', attributes: attrs });
        }
      }

      if (message.type === 'world:autosave') {
        const session = message.session as GameSessionSnapshot;
        attrsRef.current = session.attributes;
        void persist(
          {
            session,
            insightsHistory: (session.samples ?? []).map((s) => ({
              t: s.simTime,
              populations: s.populations,
              land: {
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
        // Preserve shell-side callouts that world hasn't echoed yet (P0-9).
        const callouts = mergeCallouts(
          saveRef.current.callouts,
          message.snapshot.callouts,
        );
        const snapshot = { ...message.snapshot, callouts };
        setInsights(snapshot);
        const now = Date.now();
        if (now - lastInsightsPersistRef.current >= AUTOSAVE_INTERVAL_MS) {
          lastInsightsPersistRef.current = now;
          saveRef.current = {
            ...saveRef.current,
            lastInsights: snapshot,
            insightsHistory: snapshot.timeSeries,
            callouts,
          };
        } else {
          saveRef.current = {
            ...saveRef.current,
            lastInsights: snapshot,
            callouts,
          };
        }
      }

      if (message.type === 'world:error') {
        setBootError(message.message);
      }
    },
    [bridgeRef, persist],
  );

  const startPlay = useCallback(() => {
    if (!saveRef.current.onboardingComplete) {
      setPhase('tour');
      setTourStep(0);
      void persist({ tourStep: 0 });
      return;
    }
    setPhase('play');
  }, [persist]);

  const finishTour = useCallback(() => {
    setPhase('play');
    void persist({ onboardingComplete: true, tourStep: ONBOARDING_STEP_COUNT });
  }, [persist]);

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
  }, [persist]);

  const applyDiet = useCallback(
    (nextDiet: DietShares) => {
      setDiet(nextDiet);
      pushAttributes(dietToAttributes(nextDiet), nextDiet);
    },
    [pushAttributes],
  );

  const applyMockAttributes = useCallback(
    (attrs: AttributeVector) => {
      const merged = mergeAttributes(attrsRef.current, attrs);
      pushAttributes(merged);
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

  const resetWorld = useCallback(async () => {
    await clearShellSave();
    const empty = createEmptyShellSave();
    empty.onboardingComplete = true;
    saveRef.current = empty;
    setDiet({ ...DEFAULT_DIET });
    setSettings(empty.settings);
    setInsights(null);
    attrsRef.current = { ...DEFAULT_ATTRIBUTES };
    bridgeRef.current?.post({ type: 'shell:reset' });
    await persist(empty);
    setSheet(null);
    setPhase('play');
  }, [bridgeRef, persist]);

  return {
    phase,
    tourStep,
    diet,
    settings,
    sheet,
    setSheet,
    insights,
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
