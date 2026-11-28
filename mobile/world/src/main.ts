import type { AttributeVector } from './attributes/types';
import { cacheSessionLocally } from './persistence/autosave';
import { createWorld } from './render/createWorld';
import { sessionToVisualSnapshot } from './render/simAdapter';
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
  }
}

type InsightCallout = {
  id: string;
  at: number;
  text: string;
};

function postToShell(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  window.ReactNativeWebView?.postMessage(serialized);
}

function start(): void {
  const root = document.getElementById('app');
  if (!root) {
    postToShell({ type: 'world:error', message: 'Missing #app root' });
    return;
  }

  const world = createWorld(root);
  let session: GameSession = createSession();
  world.applySnapshot(sessionToVisualSnapshot(session));

  let lastSave = 0;
  let lastInsights = 0;
  let lastVisualBucket = -1;
  let prevAttrs: AttributeVector | null = null;
  const callouts: InsightCallout[] = [];

  const syncVisual = () => {
    world.applySnapshot(sessionToVisualSnapshot(session));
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

  const emitInsights = () => {
    if (prevAttrs) {
      const pollutionDelta = session.attributes.pollution - prevAttrs.pollution;
      const landDelta = session.attributes.landIntensity - prevAttrs.landIntensity;
      const last = callouts[callouts.length - 1];
      const cooled = !last || session.simTime - last.at >= 12;
      if (cooled && Math.abs(pollutionDelta) >= 0.12) {
        callouts.push({
          id: `pollution-${Math.floor(session.simTime * 10)}`,
          at: session.simTime,
          text:
            pollutionDelta > 0
              ? 'Pollution rose — flowers fade and lava scars can expand.'
              : 'Pollution dropped — clearer water and denser blooms follow.',
        });
      } else if (cooled && Math.abs(landDelta) >= 0.12) {
        callouts.push({
          id: `land-${Math.floor(session.simTime * 10)}`,
          at: session.simTime,
          text:
            landDelta > 0
              ? 'Pasture and cropland demand rose — forest cover is likely to shrink.'
              : 'Land pressure eased — forests and meadows can reclaim ground.',
        });
      }
      if (callouts.length > 20) callouts.shift();
    }
    prevAttrs = { ...session.attributes };

    postToShell({
      type: 'world:insights',
      snapshot: {
        simTime: session.simTime,
        populations: session.state.populations.map((p) => ({
          speciesId: p.speciesId,
          count: p.count,
        })),
        landCover: { ...session.state.landCover },
        timeSeries: session.samples.map((s) => ({
          t: s.simTime,
          populations: s.populations,
          land: {
            treeArea: s.landCover.treeArea,
            waterArea: s.landCover.waterArea,
            lavaArea: s.landCover.lavaArea,
          },
        })),
        callouts: [...callouts],
      },
    });
  };

  const onShellMessage = (event: MessageEvent) => {
    let data: unknown = event.data;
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

    if (message.type === 'shell:pause') world.setPaused(true);
    if (message.type === 'shell:resume') world.setPaused(false);
  };

  window.addEventListener('message', onShellMessage);

  const loop = () => {
    requestAnimationFrame(loop);

    session = tick(session, 1 / 60);

    const visualBucket = Math.floor(session.simTime * 10);
    if (visualBucket !== lastVisualBucket) {
      lastVisualBucket = visualBucket;
      world.applySnapshot(sessionToVisualSnapshot(session));
    }

    const counts = populationCounts(session.state);
    const rabbits = Math.round(counts.rabbit ?? 0);
    setHudText(
      `${world.greyboxLabel} · t ${session.simTime.toFixed(0)}s · rabbits ${rabbits}`,
    );

    const now = performance.now();
    if (now - lastInsights > 1000) {
      lastInsights = now;
      emitInsights();
    }
    if (now - lastSave > 5000) {
      lastSave = now;
      emitAutosave();
    }
  };
  loop();

  postToShell({ type: 'world:ready' });
}

start();
