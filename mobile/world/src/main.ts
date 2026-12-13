import {
  ATTRIBUTE_KEYS,
  clampAttributeVector,
  DEFAULT_ATTRIBUTES,
  type AttributeVector,
} from './attributes/types';
import {
  buildWorldInsightsSnapshot,
  type InsightCallout,
} from './insights/snapshot';
import {
  cacheSessionLocally,
  readEnvironmentHint,
  writeEnvironmentHint,
} from './persistence/autosave';
import {
  AWAY_NOTICE_ID_PREFIX,
  AWAY_NOTICE_TEXT,
  isReportableAbsence,
} from './insights/awayNotice';
import {
  NO_STANDING_CONDITIONS,
  STANDING_NOTICE_ID_PREFIX,
  STANDING_NOTICE_TEXT,
  nextStandingNotice,
  type StandingConditions,
} from './insights/standingNotices';
import { createPlacing, type Placing } from './placing';
import type { CameraMode } from './render/cameraControls';
import { createWorld } from './render/createWorld';
import { RENDER_HORIZONTAL_SCALE } from './render/palette';
import type { BiomeFocusTarget } from './render/terrain';
import {
  MIN_OFFLINE_CATCHUP_SEC,
  RealTimeSimClock,
  serializeSession,
  stageForaging,
  stageHunt,
  terrainEnvironmentIdentity,
  type StagedForaging,
  type StagedHunt,
  type DayCycleState,
  type EnvironmentIdentity,
  type GameSession,
  type PlaceVerdict,
  type PlacedItem,
  type SerializedGameSession,
} from './sim';
import { createSimHost } from './sim/simHost';
import type { CatchUpStats } from './sim/simThread';
import { applyWorldScheme, installWorldTheme } from './ui/fontFaces';
import { setHudText } from './ui/overlay';
import { normalizeScheme, type ColorScheme } from './ui/worldTheme';

const PREVIEW_SHOWCASE_ATTRIBUTES: AttributeVector = {
  landIntensity: 0.18,
  waterDemand: 0.28,
  trophicPressure: 0.2,
  pollution: 0.06,
  recovery: 0.82,
  energy: 0.72,
};

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (message: string) => void };
    /** Set by the shell before this script runs: the theme to draw the overlays in first. */
    __ecobiteTheme?: string;
    __ecobiteSimMs?: number;
    __ecobiteSnapMs?: number;
    __ecobitePerf?: {
      read: () => ReturnType<ReturnType<typeof createWorld>['readPerfSamples']>;
      setEnabled: (enabled: boolean) => void;
    };
    __ecobiteHandlesCamera?: boolean;
    /** `worker` when the sim step runs off the main thread. */
    __ecobiteSimThread?: 'worker' | 'main';
    __ecobiteSimThreadReason?: string;
    __ecobiteDebug?: {
      getSession: () => GameSession;
      /**
       * Seed, generator version and landform fingerprint of the current environment, how many
       * times this page has started a new game instance, and how many worlds it has generated
       * from a seed rather than restored.
       */
      getEnvironment: () => EnvironmentIdentity & {
        instanceEpoch: number;
        worldsGenerated: number;
      };
      getDayCycle: () => DayCycleState;
      /** Resolves when shell messages and sim commands already queued have finished. */
      idle: () => Promise<void>;
      setLocalHourOverride: (hour: number | null) => Promise<void>;
      /**
       * Install a session built on this thread (a staged hunt or forage) into the worker.
       * Resolves with the session the worker is now running.
       */
      replaceSession: (session: GameSession) => Promise<GameSession>;
      simulateOfflineSeconds: (seconds: number) => Promise<CatchUpStats>;
      applyDiet: (attrs: AttributeVector) => Promise<void>;
      applyFood: (attrs: Partial<AttributeVector>) => Promise<void>;
      applyHealth: (attrs: Partial<AttributeVector>) => Promise<void>;
      advanceSeconds: (seconds: number) => Promise<void>;
      /**
       * Sets up a hunt from animals already in the world and points the camera at it.
       * Resolves once the sim thread is running the staged world, or with null if no hunt
       * could be staged.
       */
      stageHunt: (
        options?: Parameters<typeof stageHunt>[1],
      ) => Promise<Omit<StagedHunt, 'session'> | null>;
      /** Sets up a plant eater beside a plant in fruit and points the camera at it. */
      stageForaging: (
        options?: Parameters<typeof stageForaging>[1],
      ) => Promise<Omit<StagedForaging, 'session'> | null>;
      /** Place an item on a home-patch tile as if everything were unlocked. The worker checks the spot. */
      placeItem: (kind: string, gridX: number, gridY: number) => Promise<PlaceVerdict>;
      /** Place each kind on the first tile that takes it. Resolves with everything placed. */
      furnish: (kinds: readonly string[]) => Promise<PlacedItem[]>;
    };
  }
}

function postToShell(payload: unknown): void {
  try {
    const serialized = JSON.stringify(payload);
    window.ReactNativeWebView?.postMessage(serialized);
  } catch {
    // Never allow bridge serialization/transport issues to interrupt the world loop.
  }
}

/** Seed of the first environment on a device. A reset draws a new one. */
const DEFAULT_WORLD_SEED = 20261128;

function sanitizeSeed(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) >>> 0 : undefined;
}

function startingAttributes(raw: unknown): AttributeVector | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  return clampAttributeVector({ ...DEFAULT_ATTRIBUTES, ...(raw as Partial<AttributeVector>) });
}

function sameAttributes(a: AttributeVector, b: AttributeVector): boolean {
  return ATTRIBUTE_KEYS.every((key) => Math.abs(a[key] - b[key]) < 1e-9);
}

/** A seed for a new game instance that differs from the one being left. */
function pickFreshSeed(previous: number, nowMs: number): number {
  const drawn = (Math.floor(Math.random() * 0xffff_ffff) ^ (nowMs >>> 0)) >>> 0;
  return drawn === previous >>> 0 ? (drawn + 1) >>> 0 : drawn;
}

function parseInitialParams(): { mode: CameraMode; debug: boolean; perf: boolean } {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawMode = params.get('mode');
    const mode: CameraMode = rawMode === 'preview' ? 'preview' : 'play';
    const debug = params.get('debug') === '1';
    const perf = debug || params.get('perf') === '1';
    return { mode, debug, perf };
  } catch {
    return { mode: 'play', debug: false, perf: false };
  }
}

function start(): void {
  // Signal RN `WorldWebView` immediately so `shell:camera` defers to native Three.js camera controls.
  window.__ecobiteHandlesCamera = true;

  const root = document.getElementById('app');
  if (!root) {
    postToShell({ type: 'world:error', message: 'Missing #app root' });
    return;
  }

  // Light or dark for the DOM overlays only. The scene's day and night follow the clock.
  let themeScheme: ColorScheme = normalizeScheme(window.__ecobiteTheme);
  installWorldTheme(document, themeScheme);

  const { mode: initialMode, debug, perf } = parseInitialParams();
  if (debug) {
    document.body.classList.add('show-debug');
  }

  // The environment is generated once per game instance. Start from the seed this device
  // last played so a returning player's planet is built once, not built and then replaced.
  let world = createWorld(root, { initialMode, seed: readEnvironmentHint() ?? DEFAULT_WORLD_SEED });
  world.setThemeScheme(themeScheme);
  let perfLogging = perf;
  let reduceMotion = false;
  let hourOverride: number | null = null;
  if (perf) world.setPerfLogging(true);
  window.__ecobitePerf = {
    read: () => world.readPerfSamples(),
    setEnabled: (enabled: boolean) => {
      perfLogging = enabled;
      world.setPerfLogging(enabled);
    },
  };

  /**
   * Show the planet that belongs to `seed`. The same seed is a no-op; a
   * different one (a loaded save from another instance, or a reset) rebuilds
   * the scene around it.
   */
  const ensureWorldForSeed = (seed: number, paused: boolean): void => {
    writeEnvironmentHint(seed);
    if (world.seed === seed >>> 0) return;
    const mode = world.getMode();
    world.dispose();
    world = createWorld(root, { initialMode: mode, seed });
    world.setReduceMotion(reduceMotion);
    world.setThemeScheme(themeScheme);
    world.setPerfLogging(perfLogging);
    world.setLocalHourOverride(hourOverride);
    world.setPaused(paused);
  };
  const simClock = new RealTimeSimClock(Date.now());
  let loadedFromSavedSession = false;

  /** Counts resets. Nothing else may start a new game instance. */
  let instanceEpoch = 0;
  /** Counts worlds generated from a seed since boot, as opposed to restored from a save. */
  let worldsGenerated = 0;
  let lastSave = 0;
  let lastInsights = 0;
  let prevAttrs: AttributeVector | null = null;
  /** When true, sim tick + interval autosave/insights stop (PRD: pause when backgrounded). */
  let simPaused = false;
  let lastHandledRaw: unknown = null;
  const callouts: InsightCallout[] = [];
  /** Shell messages and debug commands hold the live step so a diet is still frame-0 when it is read. */
  let shellChain: Promise<unknown> = Promise.resolve();

  const currentStamp = (nowMs: number) => {
    const cycle = simClock.getDayCycle({
      nowMs,
      previewShowcase:
        world.getMode() === 'preview' && simClock.getOverrideLocalHour() === null,
    });
    return { nowMs, localHour: cycle.localHour };
  };

  let placing: Placing | null = null;

  // The worker keeps the session. A frame sends dt and gets a picture back only when the
  // 10 Hz visual bucket changes, not a copy of the session.
  const host = createSimHost({
    onSnapshot: (snapshot) => {
      const snapStart = performance.now();
      world.applySnapshot(snapshot);
      window.__ecobiteSnapMs = performance.now() - snapStart;
      placing?.onLayer(snapshot.playerLayer);
    },
    onStep: (tickMs) => {
      window.__ecobiteSimMs = tickMs;
    },
    onThread: (mode, reason) => {
      window.__ecobiteSimThread = mode;
      window.__ecobiteSimThreadReason = reason;
      console.info(`EcoBitePerf sim thread=${mode} reason=${reason}`);
      postToShell({ type: 'world:simThread', simThread: mode, reason });
    },
  });

  const sessionNow = (): GameSession => host.getSession();

  const generateOwned = async (seed: number, attrs: AttributeVector | undefined, nowMs: number) => {
    worldsGenerated += 1;
    const reply = await host.dispatch({
      op: 'create',
      seed,
      attrs,
      stamp: currentStamp(nowMs),
      includeSession: true,
    });
    return reply.session ?? sessionNow();
  };

  const emitAutosave = async (nowMs = Date.now()) => {
    const reply = await host.dispatch({
      op: 'stamp',
      stamp: currentStamp(nowMs),
      includeSession: true,
    });
    // The stamp runs after any step already in flight and returns that session.
    // Never serialize the picture of the world, which has dropped the animals' timers.
    const session = reply.session;
    if (!session) return;
    const blob = serializeSession(session, { nowMs });
    cacheSessionLocally(session);
    postToShell({
      type: 'world:autosave',
      session: blob,
    });
  };

  placing = createPlacing({
    world: () => world,
    session: sessionNow,
    dispatch: (command) => host.dispatch(command),
    post: postToShell,
    autosave: () => emitAutosave(),
  });

  const maybePushCallout = (id: string, text: string, simTime: number): boolean => {
    const last = callouts[callouts.length - 1];
    const cooled = !last || simTime - last.at >= 12;
    if (!cooled) return false;
    callouts.push({ id, at: simTime, text });
    if (callouts.length > 20) callouts.shift();
    return true;
  };

  /**
   * Report a caught-up gap as time away when it was long enough to be one. It is raised
   * once per return, so the spacing between ecology notices does not apply to it.
   */
  const noteTimeAway = (elapsedSec: number) => {
    if (!isReportableAbsence(elapsedSec)) return;
    const simTime = sessionNow().simTime;
    callouts.push({
      id: `${AWAY_NOTICE_ID_PREFIX}-${Math.floor(simTime)}`,
      at: simTime,
      text: AWAY_NOTICE_TEXT,
    });
    if (callouts.length > 20) callouts.shift();
  };

  /** State notices already raised. They are raised again only after the state has ended. */
  let announced: StandingConditions = { ...NO_STANDING_CONDITIONS };

  const emitInsights = async (known?: GameSession) => {
    const session =
      known ??
      (await host.dispatch({ op: 'pull', includeSession: true })).session ??
      sessionNow();
    const baseline = prevAttrs;
    if (baseline) {
      const deltas: { key: keyof AttributeVector; delta: number }[] = (
        Object.keys(session.attributes) as (keyof AttributeVector)[]
      ).map((key) => ({
        key,
        delta: session.attributes[key] - baseline[key],
      }));
      deltas.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
      const top = deltas[0];

      if (top && Math.abs(top.delta) >= 0.12) {
        const up = top.delta > 0;
        const textByKey: Record<keyof AttributeVector, string> = {
          landIntensity: up
            ? 'Pasture and cropland demand rose — forest cover is likely to shrink.'
            : 'Land pressure eased — forests and meadows can reclaim ground.',
          waterDemand: up
            ? 'Water demand climbed — lakes may shrink under stress.'
            : 'Water demand fell — shorelines and fish habitat can recover.',
          trophicPressure: up
            ? 'Hunting and livestock pressure increased — predator–prey balance is shifting.'
            : 'Trophic pressure eased — food-web links can restabilize.',
          pollution: up
            ? 'Pollution rose — flowers fade and lava scars can expand.'
            : 'Pollution dropped — clearer water and denser blooms follow.',
          recovery: up
            ? 'Recovery bias rose — plants and canopy are primed to rebound.'
            : 'Recovery slowed — the biosphere needs more plant-forward choices.',
          energy: up
            ? 'Activity energy rose — wellness framing nudges recovery upward.'
            : 'Energy dipped — the world responds more slowly for now.',
        };
        maybePushCallout(
          `${top.key}-${Math.floor(session.simTime * 10)}`,
          textByKey[top.key],
          session.simTime,
        );
      } else {
        const notice = nextStandingNotice(session, announced);
        if (
          notice &&
          maybePushCallout(
            `${STANDING_NOTICE_ID_PREFIX[notice]}-${Math.floor(session.simTime)}`,
            STANDING_NOTICE_TEXT[notice],
            session.simTime,
          )
        ) {
          announced[notice] = true;
        }
      }
    }
    prevAttrs = { ...session.attributes };

    postToShell({
      type: 'world:insights',
      snapshot: buildWorldInsightsSnapshot(session, callouts, {
        nowMs: Date.now(),
        overrideHour: simClock.getOverrideLocalHour(),
      }),
    });
  };

  const onShellMessage = async (event: Event) => {
    try {
      const msgEvent = event as MessageEvent;
      if (
        msgEvent.data === undefined ||
        (msgEvent.data === lastHandledRaw && typeof msgEvent.data === 'object')
      ) {
        return;
      }
      lastHandledRaw = msgEvent.data;

      let data: unknown = msgEvent.data;
      if (typeof data === 'string') {
        if (data.length === 0 || data.length > 8_000_000) return;
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data || typeof data !== 'object' || Array.isArray(data) || !('type' in data)) {
        return;
      }
      const message = data as {
        type: unknown;
        session?: SerializedGameSession | null;
        environment?: { seed?: unknown } | null;
        seed?: unknown;
        savedAtMs?: number;
        nowMs?: number;
        attributes?: AttributeVector;
        source?: 'diet' | 'food' | 'health';
        immediate?: boolean;
        reduceMotion?: boolean;
        enabled?: boolean;
        mode?: string;
        scheme?: unknown;
        action?: unknown;
        preset?: unknown;
        target?: unknown;
        biome?: BiomeFocusTarget;
        kind?: unknown;
        allowance?: unknown;
        id?: unknown;
      };
      if (typeof message.type !== 'string') return;
      if (await placing?.onShellMessage({ ...message, type: message.type })) return;

      if (message.type === 'shell:load') {
        const nowMs =
          typeof message.nowMs === 'number' && Number.isFinite(message.nowMs) && message.nowMs > 0
            ? message.nowMs
            : Date.now();
        let caughtUpSec = 0;

        // With no saved session the shell still names the instance's environment, so a
        // session that was lost or discarded comes back on the same planet.
        const environmentSeed = sanitizeSeed(message.environment?.seed) ?? sessionNow().worldSeed;
        let loaded: GameSession;
        if (message.session == null) {
          loadedFromSavedSession = false;
          announced = { ...NO_STANDING_CONDITIONS };
          ensureWorldForSeed(environmentSeed, simPaused);
          loaded = await generateOwned(
            environmentSeed,
            startingAttributes(message.attributes) ??
              (world.getMode() === 'preview' ? PREVIEW_SHOWCASE_ATTRIBUTES : undefined),
            nowMs,
          );
        } else {
          loadedFromSavedSession = true;
          const savedAnchorMs =
            message.session.lastSimulatedAtMs ??
            (typeof message.savedAtMs === 'number' && Number.isFinite(message.savedAtMs)
              ? message.savedAtMs
              : undefined);
          ensureWorldForSeed(message.session.worldSeed, simPaused);
          const reply = await host.dispatch({
            op: 'restore',
            serialized: message.session,
            catchUp: world.getMode() === 'play' && savedAnchorMs !== undefined,
            savedAnchorMs,
            stamp: currentStamp(nowMs),
            includeSession: true,
          });
          // Conditions already true in the save were reported before the catch-up.
          if (reply.announced) announced = reply.announced;
          caughtUpSec = reply.catchUp?.elapsedWallSec ?? 0;
          loaded = reply.session ?? sessionNow();
        }

        simClock.syncAnchor(nowMs);
        prevAttrs = { ...loaded.attributes };
        noteTimeAway(caughtUpSec);
        placing?.announce(loaded.playerLayer);
        await emitInsights(loaded);
        if (world.getMode() === 'play' && caughtUpSec >= 10) {
          await emitAutosave(nowMs);
        }
      }

      if (
        message.type === 'shell:setAttributes' &&
        message.attributes &&
        typeof message.attributes === 'object' &&
        !Array.isArray(message.attributes)
      ) {
        const current = sessionNow();
        const safeAttrs = clampAttributeVector({
          ...current.attributes,
          ...message.attributes,
        });
        const immediate =
          Boolean(message.immediate) ||
          (world.getMode() === 'preview' && !loadedFromSavedSession && !message.source);

        let next = current;
        if (immediate && !loadedFromSavedSession && current.simTime < 0.25) {
          // A world that has not started yet opens already settled on its first diet. The seed
          // is kept, so this is the same environment, and it is skipped when nothing differs.
          if (!sameAttributes(current.attributes, safeAttrs)) {
            next = await generateOwned(current.worldSeed, safeAttrs, Date.now());
            prevAttrs = { ...next.attributes };
          }
        } else if (message.source === 'food') {
          const reply = await host.dispatch({
            op: 'applyFood',
            attrs: safeAttrs,
            immediate,
            includeSession: true,
          });
          next = reply.session ?? sessionNow();
        } else if (message.source === 'health') {
          const reply = await host.dispatch({
            op: 'applyHealth',
            attrs: safeAttrs,
            immediate,
            includeSession: true,
          });
          next = reply.session ?? sessionNow();
        } else if (message.source === 'diet') {
          const reply = await host.dispatch({
            op: 'applyDiet',
            attrs: safeAttrs,
            immediate,
            includeSession: true,
          });
          next = reply.session ?? sessionNow();
        } else {
          const reply = await host.dispatch({
            op: 'setAttributes',
            attrs: safeAttrs,
            immediate,
            includeSession: true,
          });
          next = reply.session ?? sessionNow();
        }

        await emitInsights(next);
        if (world.getMode() === 'play') {
          await emitAutosave();
        }
      }

      if (message.type === 'shell:requestAutosave') {
        await emitAutosave();
      }

      if (message.type === 'shell:reset') {
        // A reset starts a new game instance, the only event that generates a new environment.
        const nowMs = Date.now();
        loadedFromSavedSession = false;
        announced = { ...NO_STANDING_CONDITIONS };
        const nextSeed = sanitizeSeed(message.seed) ?? pickFreshSeed(sessionNow().worldSeed, nowMs);
        ensureWorldForSeed(nextSeed, simPaused);
        const created = await generateOwned(nextSeed, startingAttributes(message.attributes), nowMs);
        instanceEpoch += 1;
        simClock.syncAnchor(nowMs);
        callouts.length = 0;
        prevAttrs = { ...created.attributes };
        placing?.announce(created.playerLayer);
        await emitInsights(created);
        await emitAutosave(nowMs);
      }

      if (
        message.type === 'shell:reduceMotion' ||
        message.type === 'shell:setReduceMotion'
      ) {
        const value =
          typeof message.reduceMotion === 'boolean'
            ? message.reduceMotion
            : !!message.enabled;
        reduceMotion = value;
        world.setReduceMotion(value);
      }

      if (message.type === 'shell:theme') {
        themeScheme = normalizeScheme(message.scheme);
        applyWorldScheme(document, themeScheme);
        world.setThemeScheme(themeScheme);
      }

      if (message.type === 'shell:mode' || message.type === 'shell:setMode') {
        const nextMode: CameraMode = message.mode === 'preview' ? 'preview' : 'play';
        world.setMode(nextMode);
      }

      if (message.type === 'shell:preview') {
        world.setMode(message.enabled ? 'preview' : 'play');
      }

      const camAction = message.action ?? message.preset ?? message.target;
      if (message.type === 'shell:camera' && typeof camAction === 'string' && camAction.trim().length > 0) {
        const safeBiome = typeof message.biome === 'string' ? message.biome : undefined;
        world.handleCameraCommand(camAction, safeBiome);
      }

      if (message.type === 'shell:pause') {
        simPaused = true;
        simClock.pause(Date.now());
        world.setPaused(true);
      }
      if (message.type === 'shell:resume') {
        const nowMs = Date.now();
        const { elapsedOfflineSec } = simClock.resume(nowMs, {
          catchUpBackgroundTime: world.getMode() === 'play',
        });
        if (world.getMode() === 'play' && elapsedOfflineSec >= MIN_OFFLINE_CATCHUP_SEC) {
          const reply = await host.dispatch({
            op: 'catchUp',
            lastSimulatedAtMs: simClock.getLastSimulatedAtMs(),
            stamp: currentStamp(nowMs),
            includeSession: true,
          });
          simClock.syncAnchor(nowMs);
          noteTimeAway(reply.catchUp?.elapsedWallSec ?? 0);
          await emitInsights(reply.session);
          await emitAutosave(nowMs);
        } else {
          simClock.syncAnchor(nowMs);
        }
        simPaused = false;
        world.setPaused(false);
      }
    } catch {
      // Never allow malformed bridge payloads to interrupt simulation or WebGL rendering.
    }
  };

  const enqueueShell = (event: Event) => {
    shellChain = shellChain.then(() => host.holdDuring(() => onShellMessage(event))).catch(() => {});
  };

  const loop = () => {
    requestAnimationFrame(loop);
    if (simPaused) return;

    const wallNowMs = Date.now();
    if (host.framesHeld()) {
      const held = simClock.consumeFrameDelta(wallNowMs);
      if (held.needsCatchUp) simClock.syncAnchor(wallNowMs);
      return;
    }

    const frameDelta = simClock.consumeFrameDelta(wallNowMs);
    if (frameDelta.needsCatchUp) {
      if (world.getMode() === 'play') {
        void host
          .dispatch({
            op: 'catchUp',
            lastSimulatedAtMs: frameDelta.previousSimulatedAtMs,
            stamp: currentStamp(wallNowMs),
            includeSession: true,
          })
          .then((reply) => {
            noteTimeAway(reply.catchUp?.elapsedWallSec ?? 0);
          })
          .catch(() => {});
      } else {
        void host
          .dispatch({ op: 'stamp', stamp: currentStamp(wallNowMs), includeSession: false })
          .catch(() => {});
      }
      simClock.syncAnchor(wallNowMs);
    } else if (frameDelta.liveDtSec > 0) {
      void host
        .dispatch({
          op: 'tick',
          dt: frameDelta.liveDtSec,
          stamp: currentStamp(wallNowMs),
          includeSession: false,
        })
        .catch(() => {});
    }

    placing?.onFrame(performance.now());

    const view = host.getView();
    const cycle = world.getDayCycleState();
    if (view) {
      setHudText(
        `${world.greyboxLabel} · ${world.getMode()} · ${cycle.formattedClock} (${cycle.phaseLabel}) · t ${view.simTime.toFixed(0)}s · entities ${view.entityCount} · flora ${view.floraCount} · rabbits ${view.rabbitCount}`,
      );
    }

    const now = performance.now();
    if (now - lastInsights > 1000) {
      lastInsights = now;
      void emitInsights().catch(() => {});
    }
    if (now - lastSave > 5000 && world.getMode() === 'play') {
      lastSave = now;
      void emitAutosave(wallNowMs).catch(() => {});
    }
  };

  const replaceSession = (session: GameSession): Promise<GameSession> =>
    host.holdDuring(async () => {
      const reply = await host.dispatch({
        op: 'replace',
        session,
        includeSession: true,
        forceSnapshot: true,
        visualImmediate: true,
      });
      const installed = reply.session ?? sessionNow();
      await emitInsights(installed);
      return installed;
    });

  /**
   * Builds a staged scene from the session the sim thread is running, hands it back to
   * that thread, and centres the camera on it. The build reads the sim thread's own copy,
   * taken after any step in flight: this thread's copy carries the animals' timers and
   * target ids only as of the last full reply.
   */
  const stageScene = <T extends { session: GameSession; x: number; z: number }>(
    build: (session: GameSession) => T | null,
  ): Promise<Omit<T, 'session'> | null> =>
    host.holdDuring(async () => {
      const pulled = await host.dispatch({ op: 'pull', includeSession: true });
      const staged = build(pulled.session ?? sessionNow());
      if (!staged) return null;
      await replaceSession(staged.session);
      world.controls.setPose({
        panX: staged.x * RENDER_HORIZONTAL_SCALE,
        panZ: staged.z * RENDER_HORIZONTAL_SCALE,
      });
      const { session: _unused, ...where } = staged;
      void _unused;
      return where;
    });

  const boot = host
    .dispatch({
      op: 'create',
      seed: world.seed,
      attrs: initialMode === 'preview' ? PREVIEW_SHOWCASE_ATTRIBUTES : undefined,
      stamp: currentStamp(simClock.getLastSimulatedAtMs()),
      includeSession: true,
    })
    .then((reply) => {
      prevAttrs = { ...(reply.session ?? sessionNow()).attributes };
      window.__ecobiteSimThread = host.thread();
      window.__ecobiteDebug = {
        getSession: () => sessionNow(),
        getEnvironment: () => {
          const session = sessionNow();
          return {
            ...terrainEnvironmentIdentity(session.worldSeed, session.state.terrain),
            instanceEpoch,
            worldsGenerated,
          };
        },
        getDayCycle: () => world.getDayCycleState(),
        idle: () => shellChain.then(() => host.idle()),
        setLocalHourOverride: (hour) =>
          host.holdDuring(async () => {
            hourOverride = hour;
            simClock.setOverrideLocalHour(hour);
            world.setLocalHourOverride(hour);
            const reply = await host.dispatch({
              op: 'stamp',
              stamp: currentStamp(Date.now()),
              includeSession: true,
              forceSnapshot: true,
              visualImmediate: true,
            });
            await emitInsights(reply.session);
          }),
        simulateOfflineSeconds: (seconds) =>
          host.holdDuring(async () => {
            const nowMs = Date.now();
            const reply = await host.dispatch({
              op: 'offline',
              seconds,
              stamp: currentStamp(nowMs),
              includeSession: true,
            });
            simClock.syncAnchor(Date.now());
            await emitInsights(reply.session);
            return (
              reply.catchUp ?? { elapsedWallSec: 0, cpuDurationMs: 0, integratedSubsteps: 0 }
            );
          }),
        applyDiet: (attrs) =>
          host.holdDuring(async () => {
            const reply = await host.dispatch({
              op: 'applyDiet',
              attrs: clampAttributeVector({ ...sessionNow().attributes, ...attrs }),
              includeSession: true,
            });
            await emitInsights(reply.session);
          }),
        applyFood: (attrs) =>
          host.holdDuring(async () => {
            const reply = await host.dispatch({
              op: 'applyFood',
              attrs,
              includeSession: true,
            });
            await emitInsights(reply.session);
          }),
        applyHealth: (attrs) =>
          host.holdDuring(async () => {
            const reply = await host.dispatch({
              op: 'applyHealth',
              attrs,
              includeSession: true,
            });
            await emitInsights(reply.session);
          }),
        advanceSeconds: (seconds) =>
          host.holdDuring(async () => {
            const reply = await host.dispatch({ op: 'advance', seconds, includeSession: true });
            await emitInsights(reply.session);
          }),
        replaceSession,
        stageHunt: (options) => stageScene((session) => stageHunt(session, options)),
        stageForaging: (options) => stageScene((session) => stageForaging(session, options)),
        placeItem: (kind, gridX, gridY) =>
          host.holdDuring(() => placing!.debugPlace(kind, gridX, gridY)),
        furnish: (kinds) => host.holdDuring(() => placing!.debugFurnish(kinds)),
      };
      postToShell({
        type: 'world:ready',
        simThread: host.thread(),
        simThreadReason: host.reason() ?? undefined,
      });
      loop();
    });
  shellChain = boot.then(
    () => undefined,
    (err: unknown) => {
      postToShell({
        type: 'world:error',
        message: err instanceof Error ? err.message : 'sim failed to start',
      });
    },
  );
  window.addEventListener('message', enqueueShell);
  document.addEventListener('message', enqueueShell);
}

start();
