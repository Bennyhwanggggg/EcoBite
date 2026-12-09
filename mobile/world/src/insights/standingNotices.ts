/**
 * Notices about a state of the world (a hypoxic pond, spreading lava, a prey boom), as
 * opposed to a change the player just made. Each is raised when its condition starts and
 * not again while it lasts.
 */
import { populationCounts } from '../sim';
import type { GameSession } from '../sim/types';

export const STANDING_NOTICE_KEYS = ['lava', 'hypoxia', 'preyBoom'] as const;
export type StandingNoticeKey = (typeof STANDING_NOTICE_KEYS)[number];
export type StandingConditions = Record<StandingNoticeKey, boolean>;

export const STANDING_NOTICE_TEXT: Record<StandingNoticeKey, string> = {
  lava: 'Lava scars are spreading — pollution and extractive pressure are stressing habitat.',
  hypoxia:
    'Pond dissolved oxygen dropped under dense surface shading — fish habitat faces hypoxia stress.',
  preyBoom: 'Herbivores are booming while predators stay low — plants may thin next.',
};

/** Callout id prefixes. The shell files events by them. */
export const STANDING_NOTICE_ID_PREFIX: Record<StandingNoticeKey, string> = {
  lava: 'lava',
  hypoxia: 'hypoxia',
  preyBoom: 'prey',
};

export const NO_STANDING_CONDITIONS: StandingConditions = {
  lava: false,
  hypoxia: false,
  preyBoom: false,
};

/**
 * Which conditions hold now. A condition that already held stays on until the world has
 * moved clear of its threshold, so a value hovering at the line does not flicker.
 */
export function readStandingConditions(
  session: GameSession,
  previous: StandingConditions = NO_STANDING_CONDITIONS,
): StandingConditions {
  const lava = session.state.landCover.lavaArea;
  const oxygen = session.state.pondState.dissolvedOxygen;
  const counts = populationCounts(session);
  const rabbits = counts.rabbit ?? 0;
  const wolves = counts.wolf ?? 0;
  return {
    lava: previous.lava ? lava > 0.24 : lava > 0.28,
    hypoxia: previous.hypoxia ? oxygen < 0.45 : oxygen < 0.38,
    preyBoom: previous.preyBoom ? rabbits > 12 && wolves < 2 : rabbits > 14 && wolves < 2,
  };
}

/**
 * The next notice to raise, if any: the first condition that holds and has not been
 * announced. `announced` is updated for conditions that have ended; the caller marks the
 * returned key once the notice has actually been delivered.
 */
export function nextStandingNotice(
  session: GameSession,
  announced: StandingConditions,
): StandingNoticeKey | null {
  const now = readStandingConditions(session, announced);
  let next: StandingNoticeKey | null = null;
  for (const key of STANDING_NOTICE_KEYS) {
    if (!now[key]) announced[key] = false;
    else if (!announced[key] && next === null) next = key;
  }
  return next;
}
