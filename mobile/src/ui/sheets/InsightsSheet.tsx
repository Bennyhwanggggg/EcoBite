import { StyleSheet, Text, View } from 'react-native';

import type { InsightsSnapshot } from '../../bridge/messages';
import { colors, fonts, spacing } from '../../theme/tokens';
import { SimpleLineChart } from '../charts/SimpleLineChart';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  snapshot: InsightsSnapshot | null;
  onClose: () => void;
};

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

export function InsightsSheet({ visible, snapshot, onClose }: Props) {
  const populations = snapshot?.populations ?? [];
  const land = snapshot?.landCover;
  const series = snapshot?.timeSeries ?? [];
  const callouts = snapshot?.callouts ?? [];

  const popSeries = ['rabbit', 'deer', 'wolf', 'falcon', 'fish', 'bird'].map(
    (id, index) => ({
      id,
      color: [colors.earth, colors.leaf, colors.ash, colors.lava, colors.water, colors.meadow][
        index
      ]!,
      dash: index % 2 === 1 ? '6 4' : undefined,
      values: series.map((s) => s.populations[id] ?? 0),
    }),
  );

  const landSeries = [
    {
      id: 'trees',
      color: colors.moss,
      values: series.map((s) => s.land.treeArea * 100),
    },
    {
      id: 'water',
      color: colors.water,
      dash: '5 4',
      values: series.map((s) => s.land.waterArea * 100),
    },
    {
      id: 'lava',
      color: colors.lava,
      dash: '2 3',
      values: series.map((s) => s.land.lavaArea * 100),
    },
  ];

  return (
    <BottomSheet
      visible={visible}
      title="Insights"
      subtitle="Counts, land metrics, growth charts, and recent causes."
      onClose={onClose}
      disclaimer="Illustrative model — not a personal carbon or medical advisor."
    >
      <Text style={styles.section}>Populations</Text>
      {populations.length === 0 ? (
        <Text style={styles.empty}>Waiting for world data…</Text>
      ) : (
        populations.map((stock) => (
          <View key={stock.speciesId} style={styles.row}>
            <Text style={styles.rowLabel}>{stock.speciesId}</Text>
            <Text style={styles.rowValue}>{Math.round(stock.count)}</Text>
          </View>
        ))
      )}

      <Text style={styles.section}>Land & water</Text>
      {land ? (
        <View style={styles.landGrid}>
          <Metric label="Tree area" value={pct(land.treeArea)} />
          <Metric label="Forest" value={pct(land.forestArea)} />
          <Metric label="Water" value={pct(land.waterArea)} />
          <Metric label="Dirt" value={pct(land.dirtArea)} />
          <Metric label="Lava" value={pct(land.lavaArea)} />
          <Metric label="Flowers" value={pct(land.flowerArea)} />
        </View>
      ) : (
        <Text style={styles.empty}>No land metrics yet</Text>
      )}

      <Text style={styles.section}>Growth charts</Text>
      {series.length > 1 ? (
        <>
          <SimpleLineChart
            label="Animal counts over sim time"
            series={popSeries.filter((s) => s.values.some((v) => v > 0))}
          />
          <SimpleLineChart label="Land cover % over time" series={landSeries} />
        </>
      ) : (
        <Text style={styles.empty}>Charts fill as the simulation runs</Text>
      )}

      <Text style={styles.section}>Recent causes</Text>
      {callouts.length === 0 ? (
        <Text style={styles.empty}>Major swings will appear here</Text>
      ) : (
        [...callouts].reverse().slice(0, 6).map((c) => (
          <View key={c.id} style={styles.callout}>
            <Text style={styles.calloutTime}>t={c.at.toFixed(0)}s</Text>
            <Text style={styles.calloutText}>{c.text}</Text>
          </View>
        ))
      )}
    </BottomSheet>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    fontFamily: fonts.displaySoft,
    fontSize: 17,
    color: colors.ink,
    marginTop: spacing.sm,
  },
  empty: {
    fontFamily: fonts.body,
    fontSize: 13,
    color: colors.ash,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  rowLabel: {
    fontFamily: fonts.body,
    fontSize: 14,
    color: colors.ink,
    textTransform: 'capitalize',
  },
  rowValue: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    color: colors.deep,
    fontVariant: ['tabular-nums'],
  },
  landGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  metric: {
    width: '30%',
    minWidth: 96,
    paddingVertical: 8,
  },
  metricValue: {
    fontFamily: fonts.bodyBold,
    fontSize: 18,
    color: colors.moss,
    fontVariant: ['tabular-nums'],
  },
  metricLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.ash,
  },
  callout: {
    gap: 2,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(92, 83, 76, 0.25)',
  },
  calloutTime: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    color: colors.water,
    fontVariant: ['tabular-nums'],
  },
  calloutText: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: colors.ink,
  },
});
