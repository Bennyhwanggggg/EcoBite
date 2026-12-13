import { StyleSheet, View } from 'react-native';

import type {
  BotanicalViewModel,
  FloraStockEntry,
  PondViewModel,
} from '../../insights/insightsModel';
import { spacing, type ToneName } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { SproutCrestIcon, WaterDropIcon } from '../Icons';
import {
  AppText,
  Badge,
  Card,
  Meter,
  Notice,
  SectionHeading,
  SectionLabel,
  StatTile,
} from '../kit';

type Props = {
  botanical: BotanicalViewModel;
  pond: PondViewModel;
  flora: FloraStockEntry[];
};

export function BotanicalPondSection({ botanical, pond, flora }: Props) {
  const { colors } = useTheme();
  const showBotanical = botanical.reported || flora.length > 0;
  if (!showBotanical && !pond.reported) return null;

  const oxygenTone: ToneName =
    pond.hypoxiaRisk === 'severe' ? 'bad' : pond.hypoxiaRisk === 'moderate' ? 'warn' : 'info';

  const pondMetrics: {
    id: string;
    label: string;
    percent: number;
    tone: ToneName;
    note: string;
  }[] = [
    {
      id: 'oxygen',
      label: 'Dissolved O₂',
      percent: pond.dissolvedOxygenPercent,
      tone: oxygenTone,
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
      tone: 'good',
      note: 'Lily pads, lotus & duckweed shade share',
    },
    {
      id: 'light',
      label: 'Underwater Light',
      percent: pond.underwaterLightPercent,
      tone: 'info',
      note: 'Light reaching submerged oxygenators',
    },
  ];

  return (
    <View style={styles.stack}>
      <SectionHeading>Botanical & Pond Health</SectionHeading>

      {botanical.reported ? (
        <Card>
          <View style={styles.cardHeader}>
            <View style={styles.headerLeft}>
              <SproutCrestIcon size={16} color={colors.tone.good.fg} />
              <SectionLabel>
                BOTANICAL DIVERSITY ({botanical.catalogSpeciesTotal} CATALOG)
              </SectionLabel>
            </View>
            <Badge tone="good" label={`Vigor ${botanical.meanHealthPercent}%`} />
          </View>

          <View style={styles.kpiRow}>
            <StatTile
              align="center"
              compact
              style={styles.kpiCell}
              value={botanical.totalStands}
              label="Active Stands"
            />
            <StatTile
              align="center"
              compact
              style={styles.kpiCell}
              value={`${botanical.activeSpeciesCount}/${botanical.catalogSpeciesTotal}`}
              label="Active Species"
            />
            <StatTile
              align="center"
              compact
              style={styles.kpiCell}
              value={`${botanical.floweringCount} · ${botanical.fruitingCount}`}
              label="Bloom · Fruit"
            />
          </View>

          {botanical.groups.length > 0 ? (
            <View style={styles.groupGrid}>
              {botanical.groups.map((grp) => (
                <Card key={grp.id} variant="inset" style={styles.groupCell}>
                  <View style={styles.groupTopRow}>
                    <AppText variant="numericLarge">{grp.standCount}</AppText>
                    <AppText variant="caption" tone="secondary">
                      {grp.catalogCount
                        ? `${grp.speciesCount}/${grp.catalogCount} spp.`
                        : `${grp.speciesCount} spp.`}
                    </AppText>
                  </View>
                  <AppText variant="caption" numberOfLines={1}>
                    {grp.label}
                  </AppText>
                </Card>
              ))}
            </View>
          ) : null}
        </Card>
      ) : flora.length > 0 ? (
        <Card>
          <SectionLabel>FLORA & CANOPY BIOMASS</SectionLabel>
          <View style={styles.groupGrid}>
            {flora.map((fl) => (
              <StatTile key={fl.id} style={styles.groupCell} value={fl.count} label={fl.label} />
            ))}
          </View>
        </Card>
      ) : null}

      {pond.reported ? (
        <Card>
          <View style={styles.cardHeader}>
            <View style={styles.headerLeft}>
              <WaterDropIcon size={15} color={colors.tone.info.fg} />
              <SectionLabel>POND OXYGEN & WETLAND LIGHT</SectionLabel>
            </View>
            <Badge tone={oxygenTone} label={pond.statusLabel} />
          </View>

          {pond.hypoxiaRisk !== 'none' ? (
            <Notice
              alert
              tone={pond.hypoxiaRisk === 'severe' ? 'bad' : 'warn'}
              title={
                pond.hypoxiaRisk === 'severe'
                  ? 'Hypoxia Risk — Dissolved Oxygen Critically Low'
                  : 'Low Dissolved Oxygen Watch'
              }
              body="Dense surface mats or runoff detritus are shading submerged oxygenators and stressing freshwater fish."
            />
          ) : null}

          <View style={styles.metricStack}>
            {pondMetrics.map((m) => (
              <Meter
                key={m.id}
                label={m.label}
                valueLabel={`${m.percent}%`}
                value={m.percent}
                minVisible={3}
                tone={m.tone}
                note={m.note}
              />
            ))}
          </View>
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    flex: 1,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  kpiCell: {
    flex: 1,
    paddingHorizontal: spacing.xs,
  },
  groupGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  groupCell: {
    width: '47%',
    flexGrow: 1,
  },
  groupTopRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  metricStack: {
    gap: spacing.md,
  },
});
