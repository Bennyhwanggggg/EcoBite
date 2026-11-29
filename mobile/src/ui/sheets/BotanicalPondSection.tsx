import { StyleSheet, Text, View } from 'react-native';

import type {
  BotanicalViewModel,
  FloraStockEntry,
  PondViewModel,
} from '../../insights/insightsModel';
import { colors, fonts, radii } from '../../theme/tokens';
import { SproutCrestIcon, WaterDropIcon } from '../Icons';

type Props = {
  botanical: BotanicalViewModel;
  pond: PondViewModel;
  flora: FloraStockEntry[];
};

export function BotanicalPondSection({ botanical, pond, flora }: Props) {
  const showBotanical = botanical.reported || flora.length > 0;
  if (!showBotanical && !pond.reported) return null;

  const oxygenColor =
    pond.hypoxiaRisk === 'severe'
      ? colors.lava
      : pond.hypoxiaRisk === 'moderate'
        ? colors.earth
        : colors.water;

  const pondMetrics = [
    {
      id: 'oxygen',
      label: 'Dissolved O₂',
      percent: pond.dissolvedOxygenPercent,
      color: oxygenColor,
      note:
        pond.hypoxiaRisk === 'severe'
          ? 'Critical — fish & tadpoles face hypoxia'
          : pond.hypoxiaRisk === 'moderate'
            ? 'Low — monitor surface mat shading'
            : 'Healthy reaeration & hornwort output',
    },
    {
      id: 'cover',
      label: 'Floating Cover',
      percent: pond.floatingCoverPercent,
      color: colors.leaf,
      note: 'Lily pads, lotus & duckweed shade share',
    },
    {
      id: 'light',
      label: 'Underwater Light',
      percent: pond.underwaterLightPercent,
      color: colors.waterDark,
      note: 'Light reaching submerged oxygenators',
    },
  ];

  return (
    <View style={styles.stack}>
      <Text style={styles.sectionHeading}>Botanical & Pond Health</Text>

      {botanical.reported ? (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.headerLeft}>
              <SproutCrestIcon size={16} color={colors.moss} />
              <Text style={styles.sectionCaps}>
                BOTANICAL DIVERSITY ({botanical.catalogSpeciesTotal} CATALOG)
              </Text>
            </View>
            <View style={styles.vigorPill}>
              <Text style={styles.vigorPillText}>
                Vigor {botanical.meanHealthPercent}%
              </Text>
            </View>
          </View>

          <View style={styles.kpiRow}>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiNumber}>{botanical.totalStands}</Text>
              <Text style={styles.kpiLabel}>Active Stands</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiNumber}>
                {botanical.activeSpeciesCount}
                <Text style={styles.kpiSlash}>
                  /{botanical.catalogSpeciesTotal}
                </Text>
              </Text>
              <Text style={styles.kpiLabel}>Active Species</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiNumber}>
                {botanical.floweringCount} · {botanical.fruitingCount}
              </Text>
              <Text style={styles.kpiLabel}>Bloom · Fruit</Text>
            </View>
          </View>

          {botanical.groups.length > 0 ? (
            <View style={styles.groupGrid}>
              {botanical.groups.map((grp) => (
                <View key={grp.id} style={styles.groupCell}>
                  <View style={styles.groupTopRow}>
                    <Text style={styles.groupCount}>{grp.standCount}</Text>
                    <Text style={styles.groupSpp}>
                      {grp.catalogCount
                        ? `${grp.speciesCount}/${grp.catalogCount} spp.`
                        : `${grp.speciesCount} spp.`}
                    </Text>
                  </View>
                  <Text style={styles.groupLabel} numberOfLines={1}>
                    {grp.label}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : flora.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.sectionCaps}>FLORA & CANOPY BIOMASS</Text>
          <View style={styles.groupGrid}>
            {flora.map((fl) => (
              <View key={fl.id} style={styles.groupCell}>
                <Text style={styles.groupCount}>{fl.count}</Text>
                <Text style={styles.groupLabel}>{fl.label}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {pond.reported ? (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.headerLeft}>
              <WaterDropIcon size={15} color={colors.water} />
              <Text style={styles.sectionCaps}>POND OXYGEN & WETLAND LIGHT</Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: `${oxygenColor}18` },
              ]}
            >
              <Text style={[styles.statusBadgeText, { color: oxygenColor }]}>
                {pond.statusLabel}
              </Text>
            </View>
          </View>

          {pond.hypoxiaRisk !== 'none' ? (
            <View
              accessibilityRole="alert"
              style={[
                styles.hypoxiaBanner,
                pond.hypoxiaRisk === 'severe' && styles.hypoxiaBannerSevere,
              ]}
            >
              <Text style={styles.hypoxiaTitle}>
                {pond.hypoxiaRisk === 'severe'
                  ? 'Hypoxia Risk — Dissolved Oxygen Critically Low'
                  : 'Low Dissolved Oxygen Watch'}
              </Text>
              <Text style={styles.hypoxiaBody}>
                Dense surface mats or runoff detritus are shading submerged oxygenators and stressing freshwater fish.
              </Text>
            </View>
          ) : null}

          <View style={styles.metricStack}>
            {pondMetrics.map((m) => (
              <View key={m.id} style={styles.metricRow}>
                <View style={styles.metricHeader}>
                  <Text style={styles.metricLabel}>{m.label}</Text>
                  <Text style={[styles.metricPct, { color: m.color }]}>
                    {m.percent}%
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      {
                        width: `${Math.max(3, m.percent)}%`,
                        backgroundColor: m.color,
                      },
                    ]}
                  />
                </View>
                <Text style={styles.metricNote}>{m.note}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 10,
  },
  sectionHeading: {
    fontFamily: fonts.displaySoft,
    fontSize: 18,
    color: colors.ink,
    marginTop: 4,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 13,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  sectionCaps: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    letterSpacing: 1.1,
    color: colors.ash,
  },
  vigorPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(47, 107, 79, 0.12)',
  },
  vigorPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    color: colors.moss,
    fontVariant: ['tabular-nums'],
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiCell: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: radii.sm,
    backgroundColor: colors.mist,
    alignItems: 'center',
    gap: 2,
  },
  kpiNumber: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  kpiSlash: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12.5,
    color: colors.ash,
  },
  kpiLabel: {
    fontFamily: fonts.body,
    fontSize: 11,
    color: colors.ash,
  },
  groupGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  groupCell: {
    width: '47%',
    flexGrow: 1,
    padding: 9,
    borderRadius: radii.sm,
    backgroundColor: colors.mist,
    gap: 2,
  },
  groupTopRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 4,
  },
  groupCount: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: colors.moss,
    fontVariant: ['tabular-nums'],
  },
  groupSpp: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    color: colors.ash,
    fontVariant: ['tabular-nums'],
  },
  groupLabel: {
    fontFamily: fonts.body,
    fontSize: 11.5,
    color: colors.ink,
  },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  statusBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
  hypoxiaBanner: {
    padding: 10,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(139, 106, 74, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(139, 106, 74, 0.32)',
    gap: 3,
  },
  hypoxiaBannerSevere: {
    backgroundColor: 'rgba(196, 90, 42, 0.12)',
    borderColor: 'rgba(196, 90, 42, 0.38)',
  },
  hypoxiaTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    color: colors.lava,
  },
  hypoxiaBody: {
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: colors.ink,
  },
  metricStack: {
    gap: 9,
  },
  metricRow: {
    gap: 3,
  },
  metricHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  metricLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    color: colors.ink,
  },
  metricPct: {
    fontFamily: fonts.bodyBold,
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
  },
  barTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(92, 83, 76, 0.12)',
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 3,
  },
  metricNote: {
    fontFamily: fonts.body,
    fontSize: 11,
    color: colors.ash,
  },
});
