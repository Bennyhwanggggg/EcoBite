import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { InsightsSnapshot } from '../../bridge/messages';
import {
  buildInsightsViewModel,
  extractTimeSeriesLandPercent,
  HABITAT_DOMAINS,
  toExactCount,
  WILDLIFE_ROSTER,
  type HabitatDomainId,
} from '../../insights/insightsModel';
import { colors, fonts, radii } from '../../theme/tokens';
import {
  DomainHabitatIcon,
  MountainIcon,
  SproutCrestIcon,
  WaterDropIcon,
} from '../Icons';
import { SimpleLineChart, type ChartSeries } from '../charts/SimpleLineChart';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  snapshot: InsightsSnapshot | null;
  onClose: () => void;
};

type ChartFilter = 'all' | HabitatDomainId;

export function InsightsSheet({ visible, snapshot, onClose }: Props) {
  const [chartFilter, setChartFilter] = useState<ChartFilter>('all');
  const vm = useMemo(() => buildInsightsViewModel(snapshot), [snapshot]);

  const maxSpeciesCount = useMemo(() => {
    let max = 1;
    for (const domain of vm.domains) {
      for (const s of domain.species) {
        if (s.count > max) max = s.count;
      }
    }
    return max;
  }, [vm.domains]);

  const populationChartSeries: ChartSeries[] = useMemo(() => {
    if (vm.timeSeries.length === 0) return [];
    const rosterPool =
      chartFilter === 'all'
        ? WILDLIFE_ROSTER
        : WILDLIFE_ROSTER.filter((s) => s.domain === chartFilter);

    const built = rosterPool.map((meta) => ({
      id: meta.id,
      label: meta.label,
      color: meta.color,
      dash: meta.dash,
      values: vm.timeSeries.map((sample) =>
        toExactCount(sample.populations[meta.id]),
      ),
    }));

    const nonZero = built.filter((s) => s.values.some((v) => v > 0));
    if (nonZero.length > 0) {
      return chartFilter === 'all' ? nonZero.slice(0, 6) : nonZero;
    }
    return built.slice(0, 4);
  }, [chartFilter, vm.timeSeries]);

  const landChartSeries: ChartSeries[] = useMemo(() => {
    if (vm.timeSeries.length === 0) return [];
    const baseChannels: {
      id: 'forest' | 'meadow' | 'water' | 'mountain' | 'dirt' | 'lava';
      label: string;
      color: string;
      dash?: string;
    }[] = [
      { id: 'forest', label: 'Forest', color: colors.moss },
      { id: 'meadow', label: 'Meadow', color: colors.meadow, dash: '6 3' },
      { id: 'water', label: 'Water', color: colors.water, dash: '4 3' },
      { id: 'mountain', label: 'Mountain', color: '#6E675F', dash: '8 3' },
      { id: 'dirt', label: 'Dirt', color: colors.earth, dash: '3 3' },
      { id: 'lava', label: 'Lava', color: colors.lava, dash: '2 3' },
    ];

    return baseChannels
      .map((ch) => ({
        id: ch.id,
        label: ch.label,
        color: ch.color,
        dash: ch.dash,
        values: vm.timeSeries.map((s) =>
          extractTimeSeriesLandPercent(s.land, ch.id),
        ),
      }))
      .filter((s) => s.id !== 'mountain' || s.values.some((v) => v > 0));
  }, [vm.timeSeries]);

  const healthColor =
    vm.health.status === 'Thriving'
      ? colors.moss
      : vm.health.status === 'Balanced'
        ? colors.earth
        : colors.lava;

  return (
    <BottomSheet
      visible={visible}
      title="Insights"
      subtitle="Live wildlife counts across 4 habitats, terrain cover, and ecological cascades."
      onClose={onClose}
      disclaimer="Illustrative food-web simulation — world state is the single source of truth; not a personal carbon or clinical advisor."
    >
      {!vm.hasWorldData ? (
        <View style={styles.waitingCard}>
          <SproutCrestIcon size={22} color={colors.moss} />
          <Text style={styles.waitingTitle}>Syncing live biosphere…</Text>
          <Text style={styles.waitingSub}>
            Exact counts appear as soon as the 3D world emits its first tick.
          </Text>
        </View>
      ) : (
        <>
          {/* Summary Wildlife & Habitat Overview Card */}
          <View style={styles.heroCard}>
            <View style={styles.heroHeaderRow}>
              <View>
                <Text style={styles.sectionCaps}>WILDLIFE SUMMARY</Text>
                <Text style={styles.heroBigNumber}>
                  {vm.totalWildlife}{' '}
                  <Text style={styles.heroBigUnit}>Total Animals</Text>
                </Text>
              </View>
              <View
                style={[
                  styles.healthBadge,
                  { backgroundColor: `${healthColor}18` },
                ]}
              >
                <Text style={[styles.healthBadgeText, { color: healthColor }]}>
                  {vm.health.status} · {vm.health.score}%
                </Text>
                <Text style={styles.seasonMeta}>
                  {vm.health.season} · Day {vm.health.day}
                </Text>
              </View>
            </View>

            <View style={styles.domainSummaryGrid}>
              {vm.domains.map((d) => (
                <View key={d.id} style={styles.domainSummaryCell}>
                  <DomainHabitatIcon
                    domain={d.id}
                    size={16}
                    color={d.accent}
                  />
                  <Text style={styles.domainSummaryCount}>{d.totalCount}</Text>
                  <Text style={styles.domainSummaryLabel}>{d.label}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* 14-Species Roster Grouped by Habitat Domain */}
          <Text style={styles.sectionHeading}>Wildlife by Habitat (14 Species)</Text>
          <View style={styles.domainsStack}>
            {vm.domains.map((domain) => (
              <View key={domain.id} style={styles.domainCard}>
                <View style={styles.domainCardHeader}>
                  <View
                    style={[
                      styles.domainIconOrb,
                      { backgroundColor: `${domain.accent}16` },
                    ]}
                  >
                    <DomainHabitatIcon
                      domain={domain.id}
                      size={17}
                      color={domain.accent}
                    />
                  </View>
                  <View style={styles.domainTitleCol}>
                    <Text style={styles.domainTitle}>{domain.label}</Text>
                    <Text style={styles.domainSubtitle}>{domain.subtitle}</Text>
                  </View>
                  <View style={styles.domainTotalPill}>
                    <Text
                      style={[styles.domainTotalText, { color: domain.accent }]}
                    >
                      {domain.totalCount}
                    </Text>
                  </View>
                </View>

                <View style={styles.speciesList}>
                  {domain.species.map((sp) => {
                    const barPct =
                      sp.count > 0
                        ? Math.max(6, Math.round((sp.count / maxSpeciesCount) * 100))
                        : 0;
                    return (
                      <View key={sp.id} style={styles.speciesRow}>
                        <View
                          style={[
                            styles.speciesDot,
                            { backgroundColor: sp.color },
                          ]}
                        />
                        <View style={styles.speciesInfo}>
                          <View style={styles.speciesTopLine}>
                            <Text style={styles.speciesName}>{sp.label}</Text>
                            <Text style={styles.speciesRole}>
                              {sp.reportedByWorld ? sp.role : `${sp.role} · 0 in patch`}
                            </Text>
                          </View>
                          <View style={styles.speciesBarTrack}>
                            <View
                              style={[
                                styles.speciesBarFill,
                                {
                                  width: `${barPct}%`,
                                  backgroundColor: sp.color,
                                },
                              ]}
                            />
                          </View>
                        </View>
                        <Text
                          style={[
                            styles.speciesCount,
                            sp.count === 0 && styles.speciesCountZero,
                          ]}
                        >
                          {sp.count}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </View>

          {/* Land & Water Cover Breakdown (Forest, Meadow/Grass, Water, Mountain, Dirt, Lava) */}
          <Text style={styles.sectionHeading}>Land & Water Breakdown</Text>
          <View style={styles.terrainCard}>
            <View style={styles.terrainHeader}>
              <View style={styles.terrainHeaderIcons}>
                <MountainIcon size={16} color={colors.moss} />
                <WaterDropIcon size={15} color={colors.water} />
              </View>
              <Text style={styles.sectionCaps}>SURFACE COVER SHARES</Text>
            </View>

            {/* Stacked proportional bar */}
            <View style={styles.stackedBar}>
              {vm.terrain
                .filter((t) => t.fraction > 0.005)
                .map((t) => (
                  <View
                    key={`bar-${t.id}`}
                    style={{
                      flex: t.fraction,
                      backgroundColor: t.color,
                      height: '100%',
                    }}
                  />
                ))}
            </View>

            <View style={styles.terrainGrid}>
              {vm.terrain.map((t) => (
                <View key={t.id} style={styles.terrainCell}>
                  <View style={styles.terrainCellTop}>
                    <View
                      style={[
                        styles.terrainSwatch,
                        { backgroundColor: t.color },
                      ]}
                    />
                    <Text style={styles.terrainLabel}>{t.label}</Text>
                  </View>
                  <Text style={[styles.terrainPct, { color: t.color }]}>
                    {t.percent}%
                  </Text>
                </View>
              ))}
            </View>
          </View>

          {/* Flora Biomass Stocks (kept distinct from animal counts) */}
          {vm.flora.length > 0 ? (
            <View style={styles.floraCard}>
              <Text style={styles.sectionCaps}>FLORA & CANOPY BIOMASS</Text>
              <View style={styles.floraGrid}>
                {vm.flora.map((fl) => (
                  <View key={fl.id} style={styles.floraCell}>
                    <Text style={styles.floraVal}>{fl.count}</Text>
                    <Text style={styles.floraLabel}>{fl.label}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* Impact Over Time — Multi-Series Growth Charts */}
          <View style={styles.chartsHeaderRow}>
            <Text style={styles.sectionHeading}>Impact Over Time</Text>
            <View style={styles.timePill}>
              <Text style={styles.timePillText}>
                t = {Math.round(vm.simTime)}s
              </Text>
            </View>
          </View>

          <View style={styles.filterRow}>
            {(
              [
                { id: 'all', label: 'Top Active' },
                ...HABITAT_DOMAINS.map((d) => ({ id: d.id, label: d.label })),
              ] as { id: ChartFilter; label: string }[]
            ).map((tab) => {
              const selected = chartFilter === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setChartFilter(tab.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Filter population chart by ${tab.label}`}
                  style={[
                    styles.filterChip,
                    selected && styles.filterChipActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      selected && styles.filterChipTextActive,
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {vm.timeSeries.length > 1 ? (
            <View style={styles.chartsStack}>
              <SimpleLineChart
                label="Wildlife Populations"
                subtitle="Exact headcount trajectory over simulation time"
                series={populationChartSeries}
              />
              <SimpleLineChart
                label="Land & Water Cover (%)"
                subtitle="Forest, meadow, water, mountain, dirt & lava shifts"
                unit="%"
                series={landChartSeries}
              />
            </View>
          ) : (
            <View style={styles.waitingCard}>
              <Text style={styles.waitingSub}>
                Growth charts populate after the first few simulation samples.
              </Text>
            </View>
          )}

          {/* Recent Causes Cascade Card */}
          <Text style={styles.sectionHeading}>Recent Causes</Text>
          <View style={styles.causesCard}>
            {vm.callouts.length === 0 ? (
              <View style={styles.causeRow}>
                <SproutCrestIcon size={18} color={colors.leaf} />
                <Text style={styles.causeEmpty}>
                  Adjust your diet or apply meal/exercise attributes to watch
                  ecological cascades unfold here.
                </Text>
              </View>
            ) : (
              [...vm.callouts]
                .reverse()
                .slice(0, 6)
                .map((c, idx) => (
                  <View
                    key={c.id}
                    style={[
                      styles.causeItem,
                      idx > 0 && styles.causeItemBorder,
                    ]}
                  >
                    <View style={styles.causeBadgeRow}>
                      <SproutCrestIcon size={14} color={colors.moss} />
                      <Text style={styles.causeTime}>
                        t = {Math.round(c.at)}s
                      </Text>
                    </View>
                    <Text style={styles.causeText}>{c.text}</Text>
                  </View>
                ))
            )}
          </View>
        </>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  waitingCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    alignItems: 'center',
    gap: 6,
  },
  waitingTitle: {
    fontFamily: fonts.displaySoft,
    fontSize: 17,
    color: colors.ink,
  },
  waitingSub: {
    fontFamily: fonts.body,
    fontSize: 13,
    color: colors.ash,
    textAlign: 'center',
  },
  heroCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 12,
  },
  heroHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionCaps: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    letterSpacing: 1.1,
    color: colors.ash,
  },
  heroBigNumber: {
    fontFamily: fonts.display,
    fontSize: 30,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  heroBigUnit: {
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    color: colors.ash,
  },
  healthBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.md,
    alignItems: 'flex-end',
    gap: 2,
  },
  healthBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  seasonMeta: {
    fontFamily: fonts.body,
    fontSize: 11,
    color: colors.ash,
  },
  domainSummaryGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  domainSummaryCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: radii.md,
    backgroundColor: colors.mist,
    gap: 2,
  },
  domainSummaryCount: {
    fontFamily: fonts.bodyBold,
    fontSize: 17,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  domainSummaryLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    color: colors.ash,
  },
  sectionHeading: {
    fontFamily: fonts.displaySoft,
    fontSize: 18,
    color: colors.ink,
    marginTop: 4,
  },
  domainsStack: {
    gap: 10,
  },
  domainCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 13,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 10,
  },
  domainCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  domainIconOrb: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  domainTitleCol: {
    flex: 1,
    gap: 1,
  },
  domainTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: colors.ink,
  },
  domainSubtitle: {
    fontFamily: fonts.body,
    fontSize: 11.5,
    color: colors.ash,
  },
  domainTotalPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.mist,
  },
  domainTotalText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  speciesList: {
    gap: 8,
  },
  speciesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  speciesDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  speciesInfo: {
    flex: 1,
    gap: 4,
  },
  speciesTopLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  speciesName: {
    fontFamily: fonts.bodyBold,
    fontSize: 13.5,
    color: colors.ink,
  },
  speciesRole: {
    fontFamily: fonts.body,
    fontSize: 11,
    color: colors.ash,
  },
  speciesBarTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(92, 83, 76, 0.12)',
    overflow: 'hidden',
  },
  speciesBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  speciesCount: {
    minWidth: 30,
    textAlign: 'right',
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: colors.deep,
    fontVariant: ['tabular-nums'],
  },
  speciesCountZero: {
    color: colors.ash,
    opacity: 0.65,
  },
  terrainCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 13,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 10,
  },
  terrainHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  terrainHeaderIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  stackedBar: {
    height: 12,
    borderRadius: 6,
    flexDirection: 'row',
    overflow: 'hidden',
    backgroundColor: 'rgba(92, 83, 76, 0.14)',
  },
  terrainGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  terrainCell: {
    width: '30%',
    minWidth: 92,
    flexGrow: 1,
    padding: 9,
    borderRadius: radii.sm,
    backgroundColor: colors.mist,
    gap: 3,
  },
  terrainCellTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  terrainSwatch: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  terrainLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11.5,
    color: colors.ink,
  },
  terrainPct: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    fontVariant: ['tabular-nums'],
  },
  floraCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 13,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
  },
  floraGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  floraCell: {
    width: '46%',
    flexGrow: 1,
    padding: 9,
    borderRadius: radii.sm,
    backgroundColor: colors.mist,
    gap: 1,
  },
  floraVal: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: colors.moss,
    fontVariant: ['tabular-nums'],
  },
  floraLabel: {
    fontFamily: fonts.body,
    fontSize: 11.5,
    color: colors.ash,
  },
  chartsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(47, 107, 79, 0.12)',
  },
  timePillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11.5,
    color: colors.moss,
    fontVariant: ['tabular-nums'],
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  filterChipActive: {
    backgroundColor: colors.moss,
    borderColor: colors.moss,
  },
  filterChipText: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    color: colors.moss,
  },
  filterChipTextActive: {
    color: colors.mist,
  },
  chartsStack: {
    gap: 10,
  },
  causesCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 13,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
  },
  causeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  causeEmpty: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: colors.ash,
  },
  causeItem: {
    gap: 4,
    paddingVertical: 4,
  },
  causeItemBorder: {
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(47, 107, 79, 0.16)',
  },
  causeBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  causeTime: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    color: colors.water,
    fontVariant: ['tabular-nums'],
  },
  causeText: {
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 19.5,
    color: colors.ink,
  },
});
