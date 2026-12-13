import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { InsightsSnapshot } from '../../bridge/messages';
import {
  buildInsightsViewModel,
  extractTimeSeriesLandPercent,
  HABITAT_DOMAINS,
  toExactCount,
  WILDLIFE_ROSTER,
  type HabitatDomainId,
} from '../../insights/insightsModel';
import { borderWidth, radii, spacing, speciesColor, type ToneName } from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import {
  DomainHabitatIcon,
  MountainIcon,
  SproutCrestIcon,
  WaterDropIcon,
} from '../Icons';
import { SimpleLineChart, type ChartSeries } from '../charts/SimpleLineChart';
import {
  AppText,
  Badge,
  Card,
  Chip,
  EmptyState,
  Gem,
  ProgressBar,
  SectionHeading,
  SectionLabel,
  StatTile,
} from '../kit';
import { balanceTone } from '../statusTone';
import { BotanicalPondSection } from './BotanicalPondSection';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  snapshot: InsightsSnapshot | null;
  onClose: () => void;
};

type ChartFilter = 'all' | HabitatDomainId;

const HABITAT_TONE: Record<HabitatDomainId, ToneName> = {
  land: 'good',
  water: 'info',
  amphibious: 'warn',
  sky: 'neutral',
};

export function InsightsSheet({ visible, snapshot, onClose }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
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
      color: speciesColor(colors, meta.id),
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
  }, [chartFilter, colors, vm.timeSeries]);

  const landChartSeries: ChartSeries[] = useMemo(() => {
    if (vm.timeSeries.length === 0) return [];
    const baseChannels: {
      id: 'forest' | 'meadow' | 'water' | 'mountain' | 'dirt' | 'lava';
      label: string;
      dash?: string;
    }[] = [
      { id: 'forest', label: 'Forest' },
      { id: 'meadow', label: 'Meadow', dash: '6 3' },
      { id: 'water', label: 'Water', dash: '4 3' },
      { id: 'mountain', label: 'Mountain', dash: '8 3' },
      { id: 'dirt', label: 'Dirt', dash: '3 3' },
      { id: 'lava', label: 'Lava', dash: '2 3' },
    ];

    return baseChannels
      .map((ch) => ({
        id: ch.id,
        label: ch.label,
        color: colors.data.terrain[ch.id],
        dash: ch.dash,
        values: vm.timeSeries.map((s) =>
          extractTimeSeriesLandPercent(s.land, ch.id),
        ),
      }))
      .filter((s) => s.id !== 'mountain' || s.values.some((v) => v > 0));
  }, [colors, vm.timeSeries]);

  const healthTone = balanceTone(vm.health.status);

  return (
    <BottomSheet
      visible={visible}
      title="Insights"
      subtitle="Live wildlife counts across 4 habitats, terrain cover, and ecological cascades."
      onClose={onClose}
      disclaimer="Illustrative food-web simulation — world state is the single source of truth; not a personal carbon or clinical advisor."
    >
      {!vm.hasWorldData ? (
        <EmptyState
          icon={SproutCrestIcon}
          title="Syncing live biosphere…"
          body="Exact counts appear as soon as the 3D world emits its first tick."
        />
      ) : (
        <>
          {/* Summary Wildlife & Habitat Overview Card */}
          <Card>
            <View style={styles.heroHeaderRow}>
              <View style={styles.heroTitleCol}>
                <SectionLabel>WILDLIFE SUMMARY</SectionLabel>
                <AppText variant="display">
                  {vm.totalWildlife}{' '}
                  <AppText variant="label" tone="secondary">
                    Total Animals
                  </AppText>
                </AppText>
              </View>
              <Card variant="inset" tone={healthTone} style={styles.healthBadge}>
                <AppText variant="numeric" tone={healthTone}>
                  {vm.health.status} · {vm.health.score}%
                </AppText>
                <AppText variant="caption">
                  {vm.health.season} · Day {vm.health.day}
                </AppText>
              </Card>
            </View>

            <View style={styles.domainSummaryGrid}>
              {vm.domains.map((d) => (
                <StatTile
                  key={d.id}
                  align="center"
                  compact
                  style={styles.domainSummaryCell}
                  leading={<DomainHabitatIcon domain={d.id} size={18} color={colors.data.habitat[d.id]} />}
                  value={d.totalCount}
                  label={d.label}
                />
              ))}
            </View>
          </Card>

          {/* 14-Species Roster Grouped by Habitat Domain */}
          <SectionHeading>Wildlife by Habitat (14 Species)</SectionHeading>
          <View style={styles.stack}>
            {vm.domains.map((domain) => (
              <Card key={domain.id}>
                <View style={styles.domainCardHeader}>
                  <Gem tone={HABITAT_TONE[domain.id]} size={40}>
                    {(color) => <DomainHabitatIcon domain={domain.id} size={18} color={color} />}
                  </Gem>
                  <View style={styles.domainTitleCol}>
                    <AppText variant="subheading">{domain.label}</AppText>
                    <AppText variant="caption" tone="secondary">
                      {domain.subtitle}
                    </AppText>
                  </View>
                  <AppText variant="numericLarge">{domain.totalCount}</AppText>
                </View>

                <View style={styles.speciesList}>
                  {domain.species.map((sp) => {
                    const barPct =
                      sp.count > 0
                        ? Math.max(6, Math.round((sp.count / maxSpeciesCount) * 100))
                        : 0;
                    return (
                      <View key={sp.id} style={styles.speciesRow}>
                        <View style={[styles.swatch, { backgroundColor: speciesColor(colors, sp.id) }]} />
                        <View style={styles.speciesInfo}>
                          <View style={styles.speciesTopLine}>
                            <AppText variant="label">{sp.label}</AppText>
                            <AppText variant="caption" tone="secondary" style={styles.speciesRole}>
                              {sp.reportedByWorld ? sp.role : `${sp.role} · 0 in patch`}
                            </AppText>
                          </View>
                          <ProgressBar value={barPct} color={speciesColor(colors, sp.id)} size="sm" />
                        </View>
                        <AppText
                          variant="numeric"
                          tone={sp.count === 0 ? 'secondary' : 'primary'}
                          align="right"
                          style={styles.speciesCount}
                        >
                          {sp.count}
                        </AppText>
                      </View>
                    );
                  })}
                </View>
              </Card>
            ))}
          </View>

          {/* Land & Water Cover Breakdown (Forest, Meadow/Grass, Water, Mountain, Dirt, Lava) */}
          <SectionHeading>Land & Water Breakdown</SectionHeading>
          <Card>
            <View style={styles.terrainHeader}>
              <MountainIcon size={16} color={colors.data.habitat.land} />
              <WaterDropIcon size={15} color={colors.data.habitat.water} />
              <SectionLabel>SURFACE COVER SHARES</SectionLabel>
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
                      backgroundColor: colors.data.terrain[t.id],
                      height: '100%',
                    }}
                  />
                ))}
            </View>

            <View style={styles.terrainGrid}>
              {vm.terrain.map((t) => (
                <Card key={t.id} variant="inset" style={styles.terrainCell}>
                  <View style={styles.terrainCellTop}>
                    <View style={[styles.swatch, { backgroundColor: colors.data.terrain[t.id] }]} />
                    <AppText variant="captionStrong" numberOfLines={1} style={styles.terrainLabel}>
                      {t.label}
                    </AppText>
                  </View>
                  <AppText variant="numericLarge">{t.percent}%</AppText>
                </Card>
              ))}
            </View>
          </Card>

          {/* Botanical Diversity (45 Catalog Species) & Pond Oxygen Health */}
          <BotanicalPondSection
            botanical={vm.botanical}
            pond={vm.pond}
            flora={vm.flora}
          />

          {/* Impact Over Time — Multi-Series Growth Charts */}
          <View style={styles.chartsHeaderRow}>
            <SectionHeading>Impact Over Time</SectionHeading>
            <Badge tone="neutral" label={`t = ${Math.round(vm.simTime)}s`} />
          </View>

          <View style={styles.filterRow}>
            {(
              [
                { id: 'all', label: 'Top Active' },
                ...HABITAT_DOMAINS.map((d) => ({ id: d.id, label: d.label })),
              ] as { id: ChartFilter; label: string }[]
            ).map((tab) => (
              <Chip
                key={tab.id}
                label={tab.label}
                selected={chartFilter === tab.id}
                onPress={() => setChartFilter(tab.id)}
                accessibilityLabel={`Filter population chart by ${tab.label}`}
              />
            ))}
          </View>

          {vm.timeSeries.length > 1 ? (
            <View style={styles.stack}>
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
            <Card>
              <AppText variant="body" tone="secondary" align="center">
                Growth charts populate after the first few simulation samples.
              </AppText>
            </Card>
          )}

          {/* Recent Causes Cascade Card */}
          <SectionHeading>Recent Causes</SectionHeading>
          <Card>
            {vm.callouts.length === 0 ? (
              <View style={styles.causeRow}>
                <SproutCrestIcon size={18} color={colors.tone.good.fg} />
                <AppText variant="body" tone="secondary" style={styles.causeEmpty}>
                  Adjust your diet or apply meal/exercise attributes to watch
                  ecological cascades unfold here.
                </AppText>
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
                      <SproutCrestIcon size={14} color={colors.tone.good.fg} />
                      <AppText variant="captionStrong" tone="info">
                        t = {Math.round(c.at)}s
                      </AppText>
                    </View>
                    <AppText variant="body">{c.text}</AppText>
                  </View>
                ))
            )}
          </Card>
        </>
      )}
    </BottomSheet>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    stack: {
      gap: spacing.md,
    },
    heroHeaderRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    heroTitleCol: {
      flexShrink: 1,
    },
    healthBadge: {
      alignItems: 'flex-end',
      paddingVertical: spacing.sm,
    },
    domainSummaryGrid: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.xs + 2,
    },
    domainSummaryCell: {
      flex: 1,
      paddingHorizontal: spacing.xxs,
    },
    domainCardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    domainTitleCol: {
      flex: 1,
      gap: spacing.xxs,
    },
    speciesList: {
      gap: spacing.sm + 2,
    },
    speciesRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
    },
    swatch: {
      width: 10,
      height: 10,
      borderRadius: 3,
      borderWidth: borderWidth.hairline,
      borderColor: colors.border.strong,
    },
    speciesInfo: {
      flex: 1,
      gap: spacing.xs,
    },
    speciesTopLine: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: spacing.sm,
    },
    speciesRole: {
      flexShrink: 1,
    },
    speciesCount: {
      minWidth: 32,
    },
    terrainHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    stackedBar: {
      height: 14,
      borderRadius: radii.pill,
      flexDirection: 'row',
      overflow: 'hidden',
      backgroundColor: colors.surface.track,
    },
    terrainGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    terrainCell: {
      width: '30%',
      minWidth: 92,
      flexGrow: 1,
    },
    terrainCellTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 1,
    },
    terrainLabel: {
      flexShrink: 1,
    },
    chartsHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    filterRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    causeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    causeEmpty: {
      flex: 1,
    },
    causeItem: {
      gap: spacing.xs,
      paddingVertical: spacing.xs,
    },
    causeItemBorder: {
      paddingTop: spacing.md,
      borderTopWidth: borderWidth.hairline,
      borderTopColor: colors.border.subtle,
    },
    causeBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 1,
    },
  }),
);
