/**
 * The "while you were away" notice. Simulated time follows the real clock, so every gap
 * is caught up, however short. Only a gap long enough to have changed the world in a way
 * the player would notice is reported.
 */

/** Shortest absence that is reported, in seconds. Shorter gaps are caught up silently. */
export const AWAY_NOTICE_MIN_SEC = 600;

/** Callout id prefix. The shell files events by it. */
export const AWAY_NOTICE_ID_PREFIX = 'catchup';

export const AWAY_NOTICE_TEXT =
  'Ecosystem evolved while you were away — plants, water, and wildlife progressed in real time.';

/**
 * Whether a caught-up gap is reported. The same rule holds however the gap arose: a
 * saved world loaded into play, a return from the background, or a frame that arrives
 * late because the page was suspended without being told.
 */
export function isReportableAbsence(elapsedSec: number): boolean {
  return Number.isFinite(elapsedSec) && elapsedSec >= AWAY_NOTICE_MIN_SEC;
}
