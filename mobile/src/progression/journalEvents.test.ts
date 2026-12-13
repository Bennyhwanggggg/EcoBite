import { describe, expect, it } from 'vitest';

import { MAX_EVENT_TEXT_LENGTH } from '../events/eventLog';
import { MILESTONES, RANKS } from './catalog';
import { describeEarned, describeEarnedNotice, describeRank } from './journalEvents';
import { createProgression } from './progressionModel';
import type { Earned } from './types';

const NOW = new Date(2026, 11, 9, 10).getTime();
const state = createProgression({ seed: 1, createdAt: NOW }, NOW);

describe('Journal rows behind the bell', () => {
  it('tells everything one action earned in one row', () => {
    const earned: Earned[] = [
      { kind: 'goal', id: 'steady-week', rings: 1 },
      { kind: 'milestone', id: 'steady-1', rings: 1 },
      { kind: 'rank', rank: 2 },
    ];
    expect(describeEarned(earned, state, NOW)).toEqual({
      ref: 'journal:goal:2026-12-07:steady-week',
      text:
        'Weekly goal done: Steady week. +1 ring. Milestone: First steady week. +1 ring. ' +
        'You are now a Path Finder. New in your Journal: Birch sapling and Log pile.',
    });
  });

  it('names a first meal, its rings and the rank it brings', () => {
    const event = describeEarned(
      [
        { kind: 'milestone', id: 'first-meal', rings: 2 },
        { kind: 'rank', rank: 1 },
      ],
      state,
      NOW,
    )!;
    expect(event.ref).toBe('journal:milestone:first-meal');
    expect(event.text).toBe(
      'Milestone: First meal. +2 rings. You are now a Seed Sower. ' +
        'New in your Journal: Wildflower patch and Stone cairn.',
    );
  });

  it('stays silent about a week that closed with no goal finished', () => {
    expect(
      describeEarned([{ kind: 'week-closed', week: '2026-11-30', done: 0, offered: 3 }], state, NOW),
    ).toBeNull();
    expect(describeEarned([], state, NOW)).toBeNull();
  });

  it('says how last week went and welcomes a player back, without blame', () => {
    expect(
      describeEarned([{ kind: 'week-closed', week: '2026-11-30', done: 2, offered: 3 }], state, NOW),
    ).toEqual({
      ref: 'journal:week:2026-11-30',
      text: 'Last week you finished 2 of 3 goals. This week’s goals are in your Journal.',
    });
    const back = describeEarned(
      [
        { kind: 'week-closed', week: '2026-11-16', done: 0, offered: 3 },
        { kind: 'welcome-back', daysAway: 16 },
      ],
      state,
      NOW,
    )!;
    expect(back.ref).toBe('journal:back:2026-12-09');
    expect(back.text).toBe(
      'Welcome back. Your journal kept everything while you were away. This week’s goals are in your Journal.',
    );
    expect(back.text).not.toMatch(/missed|lost|broke|fail/i);
  });

  it('never outgrows a history row, whatever is earned at once', () => {
    const everything: Earned[] = [
      { kind: 'welcome-back', daysAway: 30 },
      { kind: 'week-closed', week: '2026-11-30', done: 3, offered: 3 },
      { kind: 'goal', id: 'steady-week', rings: 1 },
      { kind: 'goal', id: 'friendly-plates', rings: 1 },
      { kind: 'goal', id: 'lively-days', rings: 1 },
      ...MILESTONES.map((m): Earned => ({ kind: 'milestone', id: m.id, rings: m.rings })),
      { kind: 'rank', rank: RANKS.length - 1 },
    ];
    const event = describeEarned(everything, state, NOW)!;
    expect(Array.from(event.text).length).toBeLessThanOrEqual(MAX_EVENT_TEXT_LENGTH);
    expect(event.text).toContain('You are now a Planet Elder.');
    expect(event.text).toContain(`${MILESTONES.length} milestones`);
  });

  it('words every rank, with "an" where it reads that way', () => {
    for (let i = 1; i < RANKS.length; i += 1) {
      expect(describeRank(i)).toContain(RANKS[i]!.name);
    }
    expect(describeRank(1)).toMatch(/^You are now a Seed Sower\./);
    expect(describeRank(RANKS.length - 1)).toBe('You are now a Planet Elder.');
    expect(describeRank(99)).toBe('');
  });

  it('gives the Meals sheet a short note for what a meal earned, and none for the rest', () => {
    expect(
      describeEarnedNotice([
        { kind: 'milestone', id: 'first-meal', rings: 2 },
        { kind: 'rank', rank: 1 },
      ]),
    ).toEqual({
      title: 'You are now a Seed Sower',
      body: 'Milestone: First meal. +2 rings. New in your Journal: Wildflower patch and Stone cairn.',
    });
    expect(describeEarnedNotice([{ kind: 'milestone', id: 'meals-10', rings: 1 }])).toEqual({
      title: 'Milestone: 10 meals',
      body: '+1 ring. It is in your Journal.',
    });
    expect(describeEarnedNotice([{ kind: 'goal', id: 'wide-menu', rings: 1 }])).toEqual({
      title: 'Weekly goal done: Wide menu',
      body: '+1 ring. It is in your Journal.',
    });
    expect(
      describeEarnedNotice([
        { kind: 'goal', id: 'steady-week', rings: 1 },
        { kind: 'milestone', id: 'steady-1', rings: 1 },
      ]),
    ).toEqual({
      title: '2 earned in your Journal',
      body: 'Steady week and First steady week. +2 rings.',
    });
    expect(
      describeEarnedNotice([{ kind: 'week-closed', week: '2026-11-30', done: 1, offered: 3 }]),
    ).toBeNull();
  });
});
