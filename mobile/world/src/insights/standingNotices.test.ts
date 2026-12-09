import { describe, expect, it } from 'vitest';

import { createSession, type GameSession } from '../sim';
import {
  NO_STANDING_CONDITIONS,
  nextStandingNotice,
  readStandingConditions,
  type StandingConditions,
} from './standingNotices';

function withPond(session: GameSession, dissolvedOxygen: number, lavaArea = 0.02): GameSession {
  return {
    ...session,
    state: {
      ...session.state,
      pondState: { ...session.state.pondState, dissolvedOxygen },
      landCover: { ...session.state.landCover, lavaArea },
    },
  };
}

/** What `main.ts` does once a second: raise the next notice and remember it was raised. */
function poll(session: GameSession, announced: StandingConditions): string | null {
  const notice = nextStandingNotice(session, announced);
  if (notice) announced[notice] = true;
  return notice;
}

describe('notices about a standing state of the world', () => {
  const base = createSession(20261128);

  it('raises the pond notice once when oxygen drops, not for as long as it stays low', () => {
    const announced = { ...NO_STANDING_CONDITIONS };
    expect(poll(withPond(base, 0.8), announced)).toBeNull();

    const raised: (string | null)[] = [];
    // Five minutes of a pond with no oxygen, polled every second. This used to raise
    // the same notice every 12 seconds: 24 times.
    for (let second = 0; second < 300; second += 1) raised.push(poll(withPond(base, 0), announced));
    expect(raised.filter(Boolean)).toEqual(['hypoxia']);
  });

  it('raises it again only after the pond has recovered and then dropped again', () => {
    const announced = { ...NO_STANDING_CONDITIONS };
    expect(poll(withPond(base, 0.2), announced)).toBe('hypoxia');
    // Hovering just above the line is not a recovery.
    expect(poll(withPond(base, 0.4), announced)).toBeNull();
    expect(poll(withPond(base, 0.37), announced)).toBeNull();
    // Clear of it is.
    expect(poll(withPond(base, 0.6), announced)).toBeNull();
    expect(announced.hypoxia).toBe(false);
    expect(poll(withPond(base, 0.3), announced)).toBe('hypoxia');
  });

  it('does not repeat a state the world was already in when it was saved', () => {
    const saved = withPond(base, 0);
    // On load the conditions that already hold are taken as announced.
    const announced = readStandingConditions(saved);
    expect(announced.hypoxia).toBe(true);
    for (let second = 0; second < 60; second += 1) expect(poll(saved, announced)).toBeNull();
  });

  it('keeps a notice that could not be delivered for the next pass, and reports each state once', () => {
    const announced = { ...NO_STANDING_CONDITIONS };
    const both = withPond(base, 0.1, 0.4);
    // Lava first. If the caller cannot deliver it (cooldown), it is offered again.
    expect(nextStandingNotice(both, announced)).toBe('lava');
    expect(nextStandingNotice(both, announced)).toBe('lava');
    announced.lava = true;
    // Spreading lava no longer hides the pond.
    expect(poll(both, announced)).toBe('hypoxia');
    expect(poll(both, announced)).toBeNull();
  });
});
