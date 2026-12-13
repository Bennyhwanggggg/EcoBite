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
  readStandingConditions,
  type StandingConditions,
} from './insights/standingNotices';
import type { CameraMode } from './render/cameraControls';
import { createWorld } from './render/createWorld';
import { RENDER_HORIZONTAL_SCALE } from './render/palette';
import { gameSessionToVisualSnapshot } from './render/simAdapter';
import type { BiomeFocusTarget } from './render/terrain';
import {
  advanceSessionToWallClock,
  applyDiet,
  applyFood,
  applyHealth,
  createSession,
  deserializeSession,
  MIN_OFFLINE_CATCHUP_SEC,
  populationCounts,
  RealTimeSimClock,
  serializeSession,
  setAttributes,
  stageForaging,
  stageHunt,
  terrainEnvironmentIdentity,
  tick,
  type StagedForaging,
  type StagedHunt,
  type DayCycleState,
  type EnvironmentIdentity,
  type GameSession,
  type SerializedGameSession,
} from './sim';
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
      setLocalHourOverride: (hour: number | null) => void;
      simulateOfflineSeconds: (seconds: number) => {
        elapsedWallSec: number;
        cpuDurationMs: number;
        integratedSubsteps: number;
      };
      applyDiet: (attrs: AttributeVector) => void;
      applyFood: (attrs: Partial<AttributeVector>) => void;
      applyHealth: (attrs: Partial<AttributeVector>) => void;
      advanceSeconds: (seconds: number) => void;
      /** Sets up a hunt from animals already in the world and points the camera at it. */
      stageHunt: (options?: Parameters<typeof stageHunt>[1]) => Omit<StagedHunt, 'session'> | null;
      /** Sets up a plant eater beside a plant in fruit and points the camera at it. */
      stageForaging: (
        options?: Parameters<typeof stageForaging>[1],
      ) => Omit<StagedForaging, 'session'> | null;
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

  const stampSessionClock = (s: GameSession, nowMs: number): GameSession => {
    const cycle = simClock.getDayCycle({
      nowMs,
      previewShowcase:
        world.getMode() === 'preview' && simClock.getOverrideLocalHour() === null,
    });
    return {
      ...s,
      lastSimulatedAtMs: nowMs,
      localHour: cycle.localHour,
    };
  };

  let session: GameSession = stampSessionClock(
    initialMode === 'preview'
      ? createSession(world.seed, PREVIEW_SHOWCASE_ATTRIBUTES)
      : createSession(world.seed),
    simClock.getLastSimulatedAtMs(),
  );
  world.applySnapshot(gameSessionToVisualSnapshot(session, { immediate: true }));

  /** Counts resets. Nothing else may start a new game instance. */
  let instanceEpoch = 0;
  /** Counts worlds generated from a seed since boot, as opposed to restored from a save. */
  let worldsGenerated = 0;
  const generateSession = (seed: number, attrs?: AttributeVector): GameSession => {
    worldsGenerated += 1;
    return createSession(seed, attrs);
  };
  let lastSave = 0;
  let lastInsights = 0;
  let lastVisualBucket = -1;
  let prevAttrs: AttributeVector | null = { ...session.attributes };
  /** When true, sim tick + interval autosave/insights stop (PRD: pause when backgrounded). */
  let simPaused = false;
  let lastHandledRaw: unknown = null;
  const callouts: InsightCallout[] = [];

  const syncVisual = (opts?: { immediate?: boolean }) => {
    world.applySnapshot(gameSessionToVisualSnapshot(session, opts));
    lastVisualBucket = Math.floor(session.simTime * 10);
  };

  const emitAutosave = (nowMs = Date.now()) => {
    session = stampSessionClock(session, nowMs);
    const blob = serializeSession(session, { nowMs });
    cacheSessionLocally(session);
    postToShell({
      type: 'world:autosave',
      session: blob,
    });
  };

  const maybePushCallout = (id: string, text: string): boolean => {
    const last = callouts[callouts.length - 1];
    const cooled = !last || session.simTime - last.at >= 12;
    if (!cooled) return false;
    callouts.push({ id, at: session.simTime, text });
    if (callouts.length > 20) callouts.shift();
    return true;
  };

  /**
   * Report a caught-up gap as time away when it was long enough to be one. It is raised
   * once per return, so the spacing between ecology notices does not apply to it.
   */
  const noteTimeAway = (elapsedSec: number) => {
    if (!isReportableAbsence(elapsedSec)) return;
    callouts.push({
      id: `${AWAY_NOTICE_ID_PREFIX}-${Math.floor(session.simTime)}`,
      at: session.simTime,
      text: AWAY_NOTICE_TEXT,
    });
    if (callouts.length > 20) callouts.shift();
  };

  /** State notices already raised. They are raised again only after the state has ended. */
  let announced: StandingConditions = { ...NO_STANDING_CONDITIONS };

  const emitInsights = () => {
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
        );
      } else {
        const notice = nextStandingNotice(session, announced);
        if (
          notice &&
          maybePushCallout(
            `${STANDING_NOTICE_ID_PREFIX[notice]}-${Math.floor(session.simTime)}`,
            STANDING_NOTICE_TEXT[notice],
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

  const onShellMessage = (event: Event) => {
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
      };
      if (typeof message.type !== 'string') return;

      if (message.type === 'shell:load') {
        const nowMs =
          typeof message.nowMs === 'number' && Number.isFinite(message.nowMs) && message.nowMs > 0
            ? message.nowMs
            : Date.now();
        let caughtUpSec = 0;

        // With no saved session the shell still names the instance's environment, so a
        // session that was lost or discarded comes back on the same planet.
        const environmentSeed = sanitizeSeed(message.environment?.seed) ?? session.worldSeed;
        if (message.session == null) {
          loadedFromSavedSession = false;
          announced = { ...NO_STANDING_CONDITIONS };
          ensureWorldForSeed(environmentSeed, simPaused);
          session = stampSessionClock(
            generateSession(
              environmentSeed,
              startingAttributes(message.attributes) ??
                (world.getMode() === 'preview' ? PREVIEW_SHOWCASE_ATTRIBUTES : undefined),
            ),
            nowMs,
          );
        } else {
          loadedFromSavedSession = true;
          let restored = deserializeSession(message.session);
          // A state the world was already in when it was saved has been reported before.
          announced = readStandingConditions(restored);
          ensureWorldForSeed(restored.worldSeed, simPaused);
          const savedAnchorMs =
            restored.lastSimulatedAtMs ??
            (typeof message.savedAtMs === 'number' && Number.isFinite(message.savedAtMs)
              ? message.savedAtMs
              : undefined);

          if (world.getMode() === 'play' && savedAnchorMs !== undefined) {
            const catchUp = advanceSessionToWallClock(restored, {
              lastSimulatedAtMs: savedAnchorMs,
              nowMs,
            });
            restored = catchUp.session;
            caughtUpSec = catchUp.elapsedWallSec;
          }
          session = stampSessionClock(restored, nowMs);
        }

        simClock.syncAnchor(nowMs);
        prevAttrs = { ...session.attributes };
        noteTimeAway(caughtUpSec);
        syncVisual({ immediate: true });
        emitInsights();
        if (world.getMode() === 'play' && caughtUpSec >= 10) {
          emitAutosave(nowMs);
        }
      }

      if (
        message.type === 'shell:setAttributes' &&
        message.attributes &&
        typeof message.attributes === 'object' &&
        !Array.isArray(message.attributes)
      ) {
        const safeAttrs = clampAttributeVector({
          ...session.attributes,
          ...message.attributes,
        });
        const immediate =
          Boolean(message.immediate) ||
          (world.getMode() === 'preview' && !loadedFromSavedSession && !message.source);

        if (immediate && !loadedFromSavedSession && session.simTime < 0.25) {
          // A world that has not started yet opens already settled on its first diet. The seed
          // is kept, so this is the same environment, and it is skipped when nothing differs.
          if (!sameAttributes(session.attributes, safeAttrs)) {
            session = generateSession(session.worldSeed, safeAttrs);
            prevAttrs = { ...session.attributes };
            syncVisual({ immediate: true });
          }
        } else if (message.source === 'food') {
          session = applyFood(session, safeAttrs, { immediate });
          syncVisual();
        } else if (message.source === 'health') {
          session = applyHealth(session, safeAttrs, { immediate });
          syncVisual();
        } else if (message.source === 'diet') {
          session = applyDiet(session, safeAttrs, { immediate });
          syncVisual();
        } else {
          session = setAttributes(session, safeAttrs, { immediate });
          syncVisual(immediate ? { immediate: true } : undefined);
        }

        emitInsights();
        if (world.getMode() === 'play') {
          emitAutosave();
        }
      }

      if (message.type === 'shell:requestAutosave') {
        emitAutosave();
      }

      if (message.type === 'shell:reset') {
        // A reset starts a new game instance, the only event that generates a new environment.
        const nowMs = Date.now();
        loadedFromSavedSession = false;
        announced = { ...NO_STANDING_CONDITIONS };
        const nextSeed =
          sanitizeSeed(message.seed) ?? pickFreshSeed(session.worldSeed, nowMs);
        ensureWorldForSeed(nextSeed, simPaused);
        session = stampSessionClock(
          generateSession(nextSeed, startingAttributes(message.attributes)),
          nowMs,
        );
        instanceEpoch += 1;
        simClock.syncAnchor(nowMs);
        callouts.length = 0;
        prevAttrs = { ...session.attributes };
        syncVisual({ immediate: true });
        emitInsights();
        emitAutosave(nowMs);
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
          const catchUp = advanceSessionToWallClock(session, {
            lastSimulatedAtMs: simClock.getLastSimulatedAtMs(),
            nowMs,
          });
          session = stampSessionClock(catchUp.session, nowMs);
          simClock.syncAnchor(nowMs);
          noteTimeAway(catchUp.elapsedWallSec);
          syncVisual({ immediate: elapsedOfflineSec >= 8 });
          emitInsights();
          emitAutosave(nowMs);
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

  window.addEventListener('message', onShellMessage);
  document.addEventListener('message', onShellMessage);

  const loop = () => {
    requestAnimationFrame(loop);

    if (simPaused) return;

    const simStart = performance.now();
    let snapMs = 0;
    const wallNowMs = Date.now();
    const frameDelta = simClock.consumeFrameDelta(wallNowMs);
    if (frameDelta.needsCatchUp) {
      if (world.getMode() === 'play') {
        const catchUp = advanceSessionToWallClock(session, {
          lastSimulatedAtMs: frameDelta.previousSimulatedAtMs,
          nowMs: wallNowMs,
        });
        session = stampSessionClock(catchUp.session, wallNowMs);
        noteTimeAway(catchUp.elapsedWallSec);
      } else {
        session = stampSessionClock(session, wallNowMs);
      }
      simClock.syncAnchor(wallNowMs);
    } else if (frameDelta.liveDtSec > 0) {
      session = tick(stampSessionClock(session, wallNowMs), frameDelta.liveDtSec);
    }

    const tickMs = performance.now() - simStart;
    const visualBucket = Math.floor(session.simTime * 10);
    if (visualBucket !== lastVisualBucket) {
      lastVisualBucket = visualBucket;
      const snapStart = performance.now();
      world.applySnapshot(gameSessionToVisualSnapshot(session));
      snapMs = performance.now() - snapStart;
    }

    const counts = populationCounts(session);
    const rabbits = counts.rabbit ?? 0;
    const cycle = world.getDayCycleState();
    setHudText(
      `${world.greyboxLabel} · ${world.getMode()} · ${cycle.formattedClock} (${cycle.phaseLabel}) · t ${session.simTime.toFixed(0)}s · entities ${session.state.entities.length} · flora ${session.state.floraStands.length} · rabbits ${rabbits}`,
    );

    const now = performance.now();
    if (now - lastInsights > 1000) {
      lastInsights = now;
      emitInsights();
    }
    if (now - lastSave > 5000 && world.getMode() === 'play') {
      lastSave = now;
      emitAutosave(wallNowMs);
    }
    window.__ecobiteSimMs = tickMs;
    window.__ecobiteSnapMs = snapMs;
  };
  loop();

  /** Centres the camera on a point of the home patch, given in simulation units. */
  const lookAtPatchPoint = (x: number, z: number) => {
    world.controls.setPose({ panX: x * RENDER_HORIZONTAL_SCALE, panZ: z * RENDER_HORIZONTAL_SCALE });
  };

  window.__ecobiteDebug = {
    getSession: () => session,
    getEnvironment: () => ({
      ...terrainEnvironmentIdentity(session.worldSeed, session.state.terrain),
      instanceEpoch,
      worldsGenerated,
    }),
    getDayCycle: () => world.getDayCycleState(),
    setLocalHourOverride: (hour) => {
      hourOverride = hour;
      simClock.setOverrideLocalHour(hour);
      world.setLocalHourOverride(hour);
      session = stampSessionClock(session, Date.now());
      syncVisual({ immediate: true });
      emitInsights();
    },
    simulateOfflineSeconds: (seconds) => {
      const safeSec = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
      const anchorMs = Date.now();
      const futureMs = anchorMs + safeSec * 1000;
      const res = advanceSessionToWallClock(session, {
        lastSimulatedAtMs: anchorMs,
        nowMs: futureMs,
      });
      session = stampSessionClock(res.session, Date.now());
      simClock.syncAnchor(Date.now());
      syncVisual({ immediate: true });
      emitInsights();
      return {
        elapsedWallSec: res.elapsedWallSec,
        cpuDurationMs: res.cpuDurationMs,
        integratedSubsteps: res.integratedSubsteps,
      };
    },
    applyDiet: (attrs) => {
      session = applyDiet(session, clampAttributeVector({ ...session.attributes, ...attrs }));
      syncVisual();
      emitInsights();
    },
    applyFood: (attrs) => {
      session = applyFood(session, attrs);
      syncVisual();
      emitInsights();
    },
    applyHealth: (attrs) => {
      session = applyHealth(session, attrs);
      syncVisual();
      emitInsights();
    },
    stageHunt: (options) => {
      const staged = stageHunt(session, options);
      if (!staged) return null;
      session = staged.session;
      lookAtPatchPoint(staged.x, staged.z);
      syncVisual({ immediate: true });
      const { session: _unused, ...where } = staged;
      void _unused;
      return where;
    },
    stageForaging: (options) => {
      const staged = stageForaging(session, options);
      if (!staged) return null;
      session = staged.session;
      lookAtPatchPoint(staged.x, staged.z);
      syncVisual({ immediate: true });
      const { session: _unused, ...where } = staged;
      void _unused;
      return where;
    },
    advanceSeconds: (seconds: number) => {
      const safeSec = Number.isFinite(seconds) ? Math.min(3600, Math.max(0, seconds)) : 0;
      const steps = Math.max(0, Math.round(safeSec / (1 / 30)));
      for (let i = 0; i < steps; i += 1) {
        session = tick(session, 1 / 30);
      }
      syncVisual();
      emitInsights();
    },
  };

  postToShell({ type: 'world:ready' });
}

start();
