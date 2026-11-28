import { createWorld } from './render/createWorld';
import { sessionToVisualSnapshot } from './render/simAdapter';
import { cacheSessionLocally } from './persistence/autosave';
import {
  createSession,
  deserializeSession,
  populationCounts,
  serializeSession,
  tick,
  type GameSession,
} from './sim';
import { setHudText } from './ui/overlay';

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (message: string) => void };
  }
}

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
  let lastVisualBucket = -1;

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
      session?: unknown;
      reduceMotion?: boolean;
    };

    if (message.type === 'shell:load') {
      session = deserializeSession(message.session ?? null);
      world.applySnapshot(sessionToVisualSnapshot(session));
      lastVisualBucket = -1;
    }
    if (message.type === 'shell:pause') world.setPaused(true);
    if (message.type === 'shell:resume') world.setPaused(false);
    if (message.type === 'shell:reduceMotion' && typeof message.reduceMotion === 'boolean') {
      world.setReduceMotion(message.reduceMotion);
    }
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
    if (now - lastSave > 5000) {
      lastSave = now;
      const blob = serializeSession(session);
      cacheSessionLocally(session);
      postToShell({
        type: 'world:autosave',
        session: {
          worldSeed: blob.worldSeed,
          simTime: blob.simTime,
          attributes: blob.attributes,
          version: 1 as const,
        },
      });
    }
  };
  loop();

  postToShell({ type: 'world:ready' });
}

start();
