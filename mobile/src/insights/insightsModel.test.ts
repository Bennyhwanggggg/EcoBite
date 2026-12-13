import { describe, expect, it } from 'vitest';

import { buildWorldInsightsSnapshot } from '../../world/src/insights/snapshot';
import { createSession, populationCounts, tick } from '../../world/src/sim';
import type { InsightsSnapshot } from '../bridge/messages';
import {
  buildInsightsViewModel,
  computeSeasonAndDay,
  SECONDS_PER_WORLD_DAY,
  countLivingWildlife,
  extractTimeSeriesLandPercent,
  reconcileWorldInsightsSnapshot,
  toExactCount,
  WILDLIFE_ROSTER,
} from './insightsModel';

const full14Snapshot: InsightsSnapshot = {
  simTime: 46,
  populations: [
    // Flora (must NOT inflate wildlife counts)
    { speciesId: 'grass', count: 118 },
    { speciesId: 'shrubs', count: 64 },
    { speciesId: 'trees', count: 49 },
    { speciesId: 'flowers', count: 52 },
    // Land (5) -> 14 + 8 + 5 + 4 + 2 = 33
    { speciesId: 'rabbit', count: 14 },
    { speciesId: 'deer', count: 8 },
    { speciesId: 'fox', count: 5 },
    { speciesId: 'wolf', count: 4 },
    { speciesId: 'bear', count: 2 },
    // Water (3) -> 21 + 3 + 1 = 25
    { speciesId: 'fish', count: 21 },
    { speciesId: 'dolphin', count: 3 },
    { speciesId: 'shark', count: 1 },
    // Amphibious (3) -> 6 + 2 + 9 = 17
    { speciesId: 'turtle', count: 6 },
    { speciesId: 'crocodile', count: 2 },
    { speciesId: 'frog', count: 9 },
    // Sky (3) -> 12 + 3 + 7 = 22
    { speciesId: 'bird', count: 12 },
    { speciesId: 'falcon', count: 3 },
    { speciesId: 'seagull', count: 7 },
  ],
  landCover: {
    forestArea: 0.3,
    treeArea: 0.26,
    meadowArea: 0.2,
    waterArea: 0.18,
    mountainArea: 0.14,
    dirtArea: 0.12,
    lavaArea: 0.06,
    flowerArea: 0.2,
  },
  timeSeries: [
    {
      t: 30,
      populations: { rabbit: 12, fish: 18, frog: 7, falcon: 2 },
      land: {
        forestArea: 0.28,
        treeArea: 0.24,
        meadowArea: 0.19,
        waterArea: 0.18,
        mountainArea: 0.14,
        dirtArea: 0.14,
        lavaArea: 0.07,
      },
    },
    {
      t: 46,
      populations: { rabbit: 14, fish: 21, frog: 9, falcon: 3 },
      land: {
        forestArea: 0.3,
        treeArea: 0.26,
        meadowArea: 0.2,
        waterArea: 0.18,
        mountainArea: 0.14,
        dirtArea: 0.12,
        lavaArea: 0.06,
      },
    },
  ],
  callouts: [{ id: 'w-1', at: 40, text: 'Canopy rebounded.' }],
};

describe('Insights 23-species count fidelity', () => {
  it('defines every wildlife species across the 4 habitat domains', () => {
    expect(WILDLIFE_ROSTER).toHaveLength(36);
    expect(WILDLIFE_ROSTER.filter((s) => s.domain === 'land').map((s) => s.id)).toEqual([
      'rabbit',
      'deer',
      'fox',
      'wolf',
      'bear',
      'mouse',
      'squirrel',
      'marmot',
      'hedgehog',
      'stoat',
      'badger',
      'wolverine',
      'lynx',
      'boar',
      'ibex',
      'bison',
      'tortoise',
      'adder',
    ]);
    expect(WILDLIFE_ROSTER.filter((s) => s.domain === 'water').map((s) => s.id)).toEqual([
      'fish',
      'clownfish',
      'sardine',
      'moon_jellyfish',
      'common_octopus',
      'manta_ray',
      'dolphin',
      'shark',
      'humpback_whale',
    ]);
    expect(
      WILDLIFE_ROSTER.filter((s) => s.domain === 'amphibious').map((s) => s.id),
    ).toEqual(['turtle', 'crocodile', 'frog', 'shore_crab', 'sea_turtle', 'sea_otter']);
    expect(WILDLIFE_ROSTER.filter((s) => s.domain === 'sky').map((s) => s.id)).toEqual([
      'bird',
      'falcon',
      'seagull',
    ]);
  });

  it('preserves 100% exact integer counts for all 14 species and excludes flora from wildlife totals', () => {
    const vm = buildInsightsViewModel(full14Snapshot);
    expect(vm.hasWorldData).toBe(true);
    expect(vm.reportedWildlifeSpeciesCount).toBe(14);
    expect(vm.activeSpeciesCount).toBe(14);

    // 33 (land) + 25 (water) + 17 (amphibious) + 22 (sky) = 97 (flora 283 excluded!)
    expect(vm.totalWildlife).toBe(97);

    const byDomain = Object.fromEntries(vm.domains.map((d) => [d.id, d]));
    expect(byDomain.land?.totalCount).toBe(33);
    expect(byDomain.water?.totalCount).toBe(25);
    expect(byDomain.amphibious?.totalCount).toBe(17);
    expect(byDomain.sky?.totalCount).toBe(22);

    const speciesCounts = Object.fromEntries(
      vm.domains.flatMap((d) => d.species.map((s) => [s.id, s.count])),
    );
    expect(speciesCounts).toEqual({
      rabbit: 14,
      deer: 8,
      fox: 5,
      wolf: 4,
      bear: 2,
      // An older world reports none of the newer land animals: they read as zero, not as missing.
      mouse: 0,
      squirrel: 0,
      marmot: 0,
      hedgehog: 0,
      stoat: 0,
      badger: 0,
      wolverine: 0,
      lynx: 0,
      boar: 0,
      ibex: 0,
      bison: 0,
      tortoise: 0,
      adder: 0,
      fish: 21,
      clownfish: 0,
      sardine: 0,
      moon_jellyfish: 0,
      common_octopus: 0,
      manta_ray: 0,
      dolphin: 3,
      shark: 1,
      humpback_whale: 0,
      turtle: 6,
      crocodile: 2,
      frog: 9,
      shore_crab: 0,
      sea_turtle: 0,
      sea_otter: 0,
      bird: 12,
      falcon: 3,
      seagull: 7,
    });

    // Flora remains separately accessible with exact counts.
    expect(vm.flora.map((f) => [f.id, f.count])).toEqual([
      ['grass', 118],
      ['shrubs', 64],
      ['trees', 49],
      ['flowers', 52],
    ]);
  });

  it('gracefully handles subsets without inventing fake fallback numbers', () => {
    const subsetSnapshot: InsightsSnapshot = {
      simTime: 12,
      populations: [
        { speciesId: 'rabbit', count: 9.4 },
        { speciesId: 'deer', count: 4.6 },
        { speciesId: 'fish', count: 11.2 },
        { speciesId: 'bird', count: 6.1 },
      ],
      landCover: {
        forestArea: 0.34,
        treeArea: 0.29,
        waterArea: 0.2,
        dirtArea: 0.22,
        lavaArea: 0.06,
        flowerArea: 0.18,
      },
      timeSeries: [],
      callouts: [],
    };

    const vm = buildInsightsViewModel(subsetSnapshot);
    // 9 + 5 + 11 + 6 = 31
    expect(vm.totalWildlife).toBe(31);
    expect(vm.reportedWildlifeSpeciesCount).toBe(4);

    const amphi = vm.domains.find((d) => d.id === 'amphibious')!;
    expect(amphi.totalCount).toBe(0);
    expect(amphi.species.every((s) => s.count === 0 && !s.reportedByWorld)).toBe(
      true,
    );

    const mountain = vm.terrain.find((t) => t.id === 'mountain')!;
    expect(mountain.percent).toBe(0);
    expect(mountain.reportedByWorld).toBe(false);

    const meadow = vm.terrain.find((t) => t.id === 'meadow')!;
    expect(meadow.percent).toBe(18);
  });

  it('returns zeroed non-fabricated state when snapshot is null', () => {
    const vm = buildInsightsViewModel(null);
    expect(vm.hasWorldData).toBe(false);
    expect(vm.totalWildlife).toBe(0);
    expect(vm.domains.every((d) => d.totalCount === 0)).toBe(true);
    expect(vm.terrain.every((t) => t.percent === 0)).toBe(true);
  });

  it('reconcileWorldInsightsSnapshot never mutates world populations, landCover, or timeSeries', () => {
    const reconciled = reconcileWorldInsightsSnapshot(
      [{ id: 'shell-1', at: 15, text: 'Diet shifted toward plants.' }],
      full14Snapshot,
    );

    expect(reconciled.populations).toBe(full14Snapshot.populations);
    expect(reconciled.landCover).toBe(full14Snapshot.landCover);
    expect(reconciled.timeSeries).toBe(full14Snapshot.timeSeries);
    expect(reconciled.simTime).toBe(full14Snapshot.simTime);
    expect(reconciled.callouts.map((c) => c.id)).toEqual(['shell-1', 'w-1']);
  });

  it('toExactCount rounds safely and clamps non-finite/negative values to 0', () => {
    expect(toExactCount(17)).toBe(17);
    expect(toExactCount(17.49)).toBe(17);
    expect(toExactCount(17.5)).toBe(18);
    expect(toExactCount(-4)).toBe(0);
    expect(toExactCount(Number.NaN)).toBe(0);
    expect(toExactCount(undefined)).toBe(0);
  });

  it('extracts terrain percentages and time-series samples accurately', () => {
    const vm = buildInsightsViewModel(full14Snapshot);
    expect(vm.terrain.map((t) => [t.id, t.percent])).toEqual([
      ['forest', 30],
      ['meadow', 20],
      ['water', 18],
      ['mountain', 14],
      ['dirt', 12],
      ['lava', 6],
    ]);

    const last = full14Snapshot.timeSeries[1]!.land;
    expect(extractTimeSeriesLandPercent(last, 'forest')).toBeCloseTo(30, 5);
    expect(extractTimeSeriesLandPercent(last, 'mountain')).toBeCloseTo(14, 5);
    expect(extractTimeSeriesLandPercent(last, 'lava')).toBeCloseTo(6, 5);
  });

  it('computes season/day progression and counts living wildlife without flora', () => {
    const DAY = SECONDS_PER_WORLD_DAY;
    expect(DAY).toBe(86_400);
    // Days are whole real days since the world began; a season lasts 15 of them.
    expect(computeSeasonAndDay(0)).toEqual({ season: 'Spring', day: 0 });
    expect(computeSeasonAndDay(240)).toEqual({ season: 'Spring', day: 0 });
    expect(computeSeasonAndDay(DAY)).toEqual({ season: 'Spring', day: 1 });
    expect(computeSeasonAndDay(15 * DAY - 1)).toEqual({ season: 'Spring', day: 14 });
    expect(computeSeasonAndDay(15 * DAY)).toEqual({ season: 'Summer', day: 15 });
    expect(computeSeasonAndDay(30 * DAY)).toEqual({ season: 'Autumn', day: 30 });
    expect(computeSeasonAndDay(45 * DAY)).toEqual({ season: 'Winter', day: 45 });
    expect(computeSeasonAndDay(60 * DAY)).toEqual({ season: 'Spring', day: 60 });
    expect(computeSeasonAndDay(Number.NaN)).toEqual({ season: 'Spring', day: 0 });
    expect(computeSeasonAndDay(-DAY)).toEqual({ season: 'Spring', day: 0 });
    expect(countLivingWildlife(full14Snapshot.populations)).toBe(97);
    expect(
      countLivingWildlife([
        { speciesId: 'grass', count: 90 },
        { speciesId: 'trees', count: 40 },
      ]),
    ).toBe(0);
  });

  it('matches live Ecosystem-2 world simulation 1:1 across all 14 species and 6 terrain channels', () => {
    let session = createSession(20261129);
    for (let i = 0; i < 30; i += 1) {
      session = tick(session, 0.1);
    }

    const worldCounts = populationCounts(session);
    const worldSnap = buildWorldInsightsSnapshot(session, []);
    const shellSnap = reconcileWorldInsightsSnapshot([], worldSnap);
    const vm = buildInsightsViewModel(shellSnap);

    // Total wildlife in shell Insights must equal exact live AnimalEntity count in world.
    expect(vm.totalWildlife).toBe(session.state.entities.length);

    for (const domain of vm.domains) {
      for (const sp of domain.species) {
        const expected = worldCounts[sp.id as keyof typeof worldCounts] ?? 0;
        expect(sp.count).toBe(expected);
      }
    }

    // All 6 terrain channels reported from live Ecosystem-2 LandCover.
    expect(vm.terrain.every((t) => t.reportedByWorld)).toBe(true);
    const pctSum = vm.terrain.reduce((sum, t) => sum + t.fraction, 0);
    expect(pctSum).toBeCloseTo(1, 3);

    // Botanical & pond telemetry flows end-to-end with the 51-species catalog breakdown.
    expect(vm.botanical.reported).toBe(true);
    expect(vm.botanical.catalogSpeciesTotal).toBe(51);
    expect(vm.botanical.totalStands).toBe(session.state.floraStands.length);
    expect(vm.botanical.activeSpeciesCount).toBeGreaterThan(10);
    expect(vm.botanical.groups).toHaveLength(7);
    expect(vm.pond.reported).toBe(true);
    expect(vm.pond.dissolvedOxygenPercent).toBeGreaterThan(0);

    // Hypoxia risk classification surfaces low dissolved oxygen while legacy snapshots default cleanly.
    const hypoxicVm = buildInsightsViewModel({
      ...shellSnap,
      pond: {
        dissolvedOxygen: 0.24,
        floatingCover: 0.86,
        underwaterLight: 0.18,
      },
    });
    expect(hypoxicVm.pond.hypoxiaRisk).toBe('severe');
    expect(hypoxicVm.pond.statusLabel).toBe('Hypoxia Risk');
    expect(buildInsightsViewModel(full14Snapshot).botanical.reported).toBe(false);
    expect(buildInsightsViewModel(full14Snapshot).pond.reported).toBe(false);
  });
});
