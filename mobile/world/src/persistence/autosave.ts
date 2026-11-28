import type { GameSession } from '../sim/types';

const KEY = 'ecobite:world-autosave-cache';

export function cacheSessionLocally(session: GameSession): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // Private mode / quota — RN shell still receives postMessage saves.
  }
}

export function readLocalCache(): GameSession | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as GameSession) : null;
  } catch {
    return null;
  }
}
