import type { AttributeVector } from './attributes/types';
import {
  buildWorldInsightsSnapshot,
  type InsightCallout,
} from './insights/snapshot';
import { cacheSessionLocally } from './persistence/autosave';
import type { CameraMode } from './render/cameraControls';
import { createWorld } from './render/createWorld';
import { gameSessionToVisualSnapshot } from './render/simAdapter';
import type { BiomeFocusTarget } from './render/terrain';
import {
  createSession,
  deserializeSession,
  populationCounts,
  serializeSession,
  setAttributes,
  tick,
  type GameSession,
  type SerializedGameSession,
} from './sim';
import { setHudText } from './ui/overlay';

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (message: string) => void };
    __ecobiteHandlesCamera?: boolean;
  }
}

function postToShell(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  window.ReactNativeWebView?.postMessage(serialized);
}

function parseInitialParams(): { mode: CameraMode; debug: boolean } {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawMode = params.get('mode');
    const mode: CameraMode = rawMode === 'preview' ? 'preview' : 'play';
    const debug = params.get('debug') === '1';
    return { mode, debug };
  } catch {
    return { mode: 'play', debug: false };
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

  const { mode: initialMode, debug } = parseInitialParams();
  if (debug) {
    document.body.classList.add('show-debug');
  }

  const world = createWorld(root, { initialMode });
  let session: GameSession = createSession();
  if (initialMode === 'preview') {
    session = setAttributes(session, {
      landIntensity: 0.18,
      waterDemand: 0.28,
      trophicPressure: 0.2,
      pollution: 0.06,
      recovery: 0.82,
      energy: 0.72,
    });
  }
  world.applySnapshot(gameSessionToVisualSnapshot(session));

  let lastSave = 0;
  let lastInsights = 0;
  let lastVisualBucket = -1;
  let prevAttrs: AttributeVector | null = null;
  /** When true, sim tick + interval autosave/insights stop (PRD: pause when backgrounded). */
  let simPaused = false;
  let lastHandledRaw: unknown = null;
  const callouts: InsightCallout[] = [];

  const syncVisual = () => {
    world.applySnapshot(gameSessionToVisualSnapshot(session));
    lastVisualBucket = Math.floor(session.simTime * 10);
  };

  const emitAutosave = () => {
    const blob = serializeSession(session);
    cacheSessionLocally(session);
    postToShell({
      type: 'world:autosave',
      session: blob,
    });
  };

  const maybePushCallout = (id: string, text: string) => {
    const last = callouts[callouts.length - 1];
    const cooled = !last || session.simTime - last.at >= 12;
    if (!cooled) return;
    callouts.push({ id, at: session.simTime, text });
    if (callouts.length > 20) callouts.shift();
  };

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
      } else if (session.state.landCover.lavaArea > 0.28) {
        maybePushCallout(
          `lava-${Math.floor(session.simTime)}`,
          'Lava scars are spreading — pollution and extractive pressure are stressing habitat.',
        );
      } else if (session.state.pondState.dissolvedOxygen < 0.38) {
        maybePushCallout(
          `hypoxia-${Math.floor(session.simTime)}`,
          'Pond dissolved oxygen dropped under dense surface shading — fish habitat faces hypoxia stress.',
        );
      } else {
        const counts = populationCounts(session);
        const rabbits = counts.rabbit ?? 0;
        const wolves = counts.wolf ?? 0;
        if (rabbits > 14 && wolves < 2) {
          maybePushCallout(
            `prey-${Math.floor(session.simTime)}`,
            'Herbivores are booming while predators stay low — plants may thin next.',
          );
        }
      }
    }
    prevAttrs = { ...session.attributes };

    postToShell({
      type: 'world:insights',
      snapshot: buildWorldInsightsSnapshot(session, callouts),
    });
  };

  const onShellMessage = (event: Event) => {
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
      try {
        data = JSON.parse(data);
      } catch {
        return;
      }
    }
    if (!data || typeof data !== 'object' || !('type' in data)) return;
    const message = data as {
      type: string;
      session?: SerializedGameSession | null;
      attributes?: AttributeVector;
      reduceMotion?: boolean;
      enabled?: boolean;
      mode?: string;
      action?: string;
      biome?: BiomeFocusTarget;
    };

    if (message.type === 'shell:load') {
      session = deserializeSession(message.session ?? null);
      prevAttrs = { ...session.attributes };
      syncVisual();
      emitInsights();
    }

    if (message.type === 'shell:setAttributes' && message.attributes) {
      session = setAttributes(session, message.attributes);
      syncVisual();
      emitInsights();
      emitAutosave();
    }

    if (message.type === 'shell:requestAutosave') {
      emitAutosave();
    }

    if (message.type === 'shell:reset') {
      session = createSession(Date.now() % 1_000_000);
      callouts.length = 0;
      prevAttrs = null;
      syncVisual();
      emitInsights();
      emitAutosave();
    }

    if (
      message.type === 'shell:reduceMotion' ||
      message.type === 'shell:setReduceMotion'
    ) {
      const value =
        typeof message.reduceMotion === 'boolean'
          ? message.reduceMotion
          : !!message.enabled;
      world.setReduceMotion(value);
    }

    if (message.type === 'shell:mode' || message.type === 'shell:setMode') {
      const nextMode: CameraMode = message.mode === 'preview' ? 'preview' : 'play';
      world.setMode(nextMode);
    }

    if (message.type === 'shell:preview') {
      world.setMode(message.enabled ? 'preview' : 'play');
    }

    if (message.type === 'shell:camera' && message.action) {
      world.handleCameraCommand(message.action, message.biome);
    }

    if (message.type === 'shell:pause') {
      simPaused = true;
      world.setPaused(true);
    }
    if (message.type === 'shell:resume') {
      simPaused = false;
      world.setPaused(false);
    }
  };

  window.addEventListener('message', onShellMessage);
  document.addEventListener('message', onShellMessage);

  const loop = () => {
    requestAnimationFrame(loop);

    if (simPaused) return;

    session = tick(session, 1 / 60);

    const visualBucket = Math.floor(session.simTime * 10);
    if (visualBucket !== lastVisualBucket) {
      lastVisualBucket = visualBucket;
      world.applySnapshot(gameSessionToVisualSnapshot(session));
    }

    const counts = populationCounts(session);
    const rabbits = counts.rabbit ?? 0;
    setHudText(
      `${world.greyboxLabel} · ${world.getMode()} · t ${session.simTime.toFixed(0)}s · entities ${session.state.entities.length} · flora ${session.state.floraStands.length} · rabbits ${rabbits}`,
    );

    const now = performance.now();
    if (now - lastInsights > 1000) {
      lastInsights = now;
      emitInsights();
    }
    if (now - lastSave > 5000 && world.getMode() === 'play') {
      lastSave = now;
      emitAutosave();
    }
  };
  loop();

  postToShell({ type: 'world:ready' });
}

start();
