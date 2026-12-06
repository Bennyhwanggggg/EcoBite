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

const ENVIRONMENT_KEY = 'ecobite:environment-seed';

/**
 * Seed of the environment this WebView last showed. Only a start-up hint: the
 * shell's autosave is the record of truth and corrects it on load.
 */
export function readEnvironmentHint(): number | null {
  try {
    const raw = localStorage.getItem(ENVIRONMENT_KEY);
    if (!raw) return null;
    const seed = Number(raw);
    return Number.isFinite(seed) ? Math.floor(seed) >>> 0 : null;
  } catch {
    return null;
  }
}

export function writeEnvironmentHint(seed: number): void {
  try {
    localStorage.setItem(ENVIRONMENT_KEY, String(seed >>> 0));
  } catch {
    // Storage is optional here; the shell names the seed on every load.
  }
}
