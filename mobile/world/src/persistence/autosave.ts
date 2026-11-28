import { deserializeSession, serializeSessionToJson } from '../sim';
import type { GameSession } from '../sim/types';

const KEY = 'ecobite:world-autosave-cache';

export function cacheSessionLocally(session: GameSession): void {
  try {
    localStorage.setItem(KEY, serializeSessionToJson(session));
  } catch {
    // Private mode / quota — RN shell still receives postMessage saves.
  }
}

export function readLocalCache(): GameSession | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return deserializeSession(raw);
  } catch {
    return null;
  }
}
