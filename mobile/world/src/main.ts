import { createWorld } from './render/createWorld';
import { cacheSessionLocally } from './persistence/autosave';
import { createSession, tick } from './sim/engine';
import type { GameSession } from './sim/types';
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
  let lastSave = 0;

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
    const message = data as { type: string; session?: GameSession | null };

    if (message.type === 'shell:load' && message.session) {
      session = {
        ...createSession(message.session.worldSeed),
        ...message.session,
        state: session.state,
      };
    }
    if (message.type === 'shell:pause') world.setPaused(true);
    if (message.type === 'shell:resume') world.setPaused(false);
  };

  window.addEventListener('message', onShellMessage);

  const loop = () => {
    requestAnimationFrame(loop);
    session = tick(session, 1 / 60);
    setHudText(
      `sim ${session.simTime.toFixed(1)}s · rabbits ${Math.round(
        session.state.populations[0]?.count ?? 0,
      )}`,
    );

    const now = performance.now();
    if (now - lastSave > 5000) {
      lastSave = now;
      cacheSessionLocally(session);
      postToShell({
        type: 'world:autosave',
        session: {
          worldSeed: session.worldSeed,
          simTime: session.simTime,
          attributes: session.attributes,
          version: 1,
        },
      });
    }
  };
  loop();

  postToShell({ type: 'world:ready' });
}

start();
