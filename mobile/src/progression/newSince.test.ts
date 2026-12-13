import { describe, expect, it } from 'vitest';

import { GOAL_RINGS, MILESTONES, RANKS, unlocksAtRank } from './catalog';
import { buildNewSinceModel, buildRankModel } from './journalViewModel';
import { createProgression } from './progressionModel';

const NOW = new Date(2026, 11, 9, 9).getTime();

describe('what is new since the Journal was last opened', () => {
  it('is nothing when nothing was earned, or when the ids mean nothing to this build', () => {
    expect(buildNewSinceModel([])).toBeNull();
    expect(buildNewSinceModel(['a-milestone-from-another-build', 'goal:2026-12-07:not-a-goal', 'rank:99', 'rank:x'])).toBeNull();
  });

  it('leads with the rank reached and what it unlocked to place', () => {
    const model = buildNewSinceModel(['first-meal', 'rank:1'])!;
    expect(model.title).toBe(`You are now a ${RANKS[1]!.name}`);
    expect(model.rankReached).toBe(1);
    expect(model.rings).toBe(MILESTONES.find((m) => m.id === 'first-meal')!.rings);
    expect(model.lines[0]).toBe(
      `New to place: ${unlocksAtRank(1)
        .map((u) => u.name)
        .join(' and ')}.`,
    );
    expect(model.lines[1]).toBe('Milestone: First meal.');
    expect(model.accessibilityLabel).toMatch(/^Since you last looked: You are now a /);
    expect(model.accessibilityLabel).toMatch(/2 rings earned\.$/);
  });

  it('takes the highest rank when more than one was passed', () => {
    const model = buildNewSinceModel(['rank:2', 'rank:4', 'rank:3'])!;
    expect(model.rankReached).toBe(4);
    expect(model.title).toContain(RANKS[4]!.name);
    expect(model.rings).toBe(0);
  });

  it('counts the rings of milestones and weekly goals, and names them', () => {
    const model = buildNewSinceModel(['goal:2026-12-07:steady-week', 'first-place', 'visitors'])!;
    expect(model.rankReached).toBeNull();
    expect(model.rings).toBe(GOAL_RINGS + 2);
    expect(model.title).toBe('3 new rings');
    expect(model.lines).toEqual(['Milestones: First place and Visitors.', 'Weekly goal done: Steady week.']);
    expect(buildNewSinceModel(['first-place'])!.title).toBe('1 new ring');
  });

  it('uses "an" before a rank that starts with a vowel', () => {
    for (const [index, rank] of RANKS.entries()) {
      if (index === 0) continue;
      const title = buildNewSinceModel([`rank:${index}`])!.title;
      expect(title).toBe(`You are now ${/^[aeiou]/i.test(rank.name) ? 'an' : 'a'} ${rank.name}`);
    }
  });
});

describe('the span of a rank', () => {
  it('is the rings between this rank and the next, for the bar to count across', () => {
    const state = { ...createProgression({ seed: 1, createdAt: NOW }, NOW), weeklyRings: RANKS[2]!.rings + 1 };
    const rank = buildRankModel(state);
    expect(rank.next!.span).toBe(RANKS[3]!.rings - RANKS[2]!.rings);
    expect(rank.next!.percent).toBe(Math.round((1 / rank.next!.span) * 100));
  });
});
