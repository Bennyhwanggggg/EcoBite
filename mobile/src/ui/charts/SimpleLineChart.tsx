import { StyleSheet, Text, View } from 'react-native';
import Svg, {
  Circle,
  Polygon,
  Polyline,
  Line as SvgLine,
  Text as SvgText,
} from 'react-native-svg';

import { colors, fonts, radii } from '../../theme/tokens';

export type ChartSeries = {
  id: string;
  label?: string;
  color: string;
  /** Dash pattern for non-color cue (a11y). */
  dash?: string;
  values: number[];
};

type Props = {
  series: ChartSeries[];
  height?: number;
  label?: string;
  subtitle?: string;
  unit?: string;
  showAreaFill?: boolean;
};

/**
 * Multi-series SVG line & soft-area chart matching `ecobite-diet-insights-mockup.jpg`.
 * Includes Y-axis scale ticks, latest-value highlight pill, and dashed patterns for a11y.
 */
export function SimpleLineChart({
  series,
  height = 152,
  label,
  subtitle,
  unit = '',
  showAreaFill = true,
}: Props) {
  const width = 320;
  const padLeft = 32;
  const padRight = 12;
  const padTop = 12;
  const padBottom = 16;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const all = series.flatMap((s) => s.values).filter((v) => Number.isFinite(v));
  const min = 0;
  const rawMax = Math.max(...all, 1);
  const max = rawMax <= 1 ? 1 : Math.ceil(rawMax * 1.08);
  const span = max - min || 1;

  const xAt = (index: number, len: number) =>
    padLeft + (len <= 1 ? plotW : (index / (len - 1)) * plotW);

  const yAt = (value: number) =>
    padTop + plotH - ((Math.max(min, value) - min) / span) * plotH;

  const toPoints = (values: number[]) =>
    values.map((v, i) => `${xAt(i, values.length)},${yAt(v)}`).join(' ');

  const toAreaPolygon = (values: number[]) => {
    if (values.length === 0) return '';
    const linePts = toPoints(values);
    const firstX = xAt(0, values.length);
    const lastX = xAt(values.length - 1, values.length);
    const baseY = padTop + plotH;
    return `${firstX},${baseY} ${linePts} ${lastX},${baseY}`;
  };

  const primary = series[0];
  const primaryLatest =
    primary && primary.values.length > 0
      ? primary.values[primary.values.length - 1]
      : null;

  const gridLevels = [0, 0.5, 1];

  return (
    <View style={styles.card} accessibilityRole="image" accessibilityLabel={label}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          {label ? <Text style={styles.label}>{label}</Text> : null}
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
        {primaryLatest != null ? (
          <View
            style={[
              styles.latestPill,
              { backgroundColor: `${primary!.color}1C` },
            ]}
          >
            <Text style={[styles.latestPillText, { color: primary!.color }]}>
              {Math.round(primaryLatest)}
              {unit}
            </Text>
          </View>
        ) : null}
      </View>

      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        {/* Horizontal grid lines + Y-axis labels */}
        {gridLevels.map((lvl) => {
          const val = Math.round(min + span * lvl);
          const y = yAt(val);
          return (
            <SvgLine
              key={`grid-${lvl}`}
              x1={padLeft}
              y1={y}
              x2={width - padRight}
              y2={y}
              stroke={colors.ash}
              strokeWidth={1}
              strokeDasharray={lvl === 0 ? undefined : '3 3'}
              opacity={lvl === 0 ? 0.32 : 0.16}
            />
          );
        })}
        {gridLevels.map((lvl) => {
          const val = Math.round(min + span * lvl);
          const y = yAt(val);
          return (
            <SvgText
              key={`ylabel-${lvl}`}
              x={padLeft - 6}
              y={y + 3.5}
              fontSize={9.5}
              fill={colors.ash}
              textAnchor="end"
            >
              {val}
              {unit}
            </SvgText>
          );
        })}

        {/* Soft area wash under primary series */}
        {showAreaFill && primary && primary.values.length > 1 ? (
          <Polygon
            points={toAreaPolygon(primary.values)}
            fill={primary.color}
            fillOpacity={0.14}
          />
        ) : null}

        {/* Multi-series polylines */}
        {series.map((s) =>
          s.values.length > 0 ? (
            <Polyline
              key={s.id}
              points={toPoints(s.values)}
              fill="none"
              stroke={s.color}
              strokeWidth={2.4}
              strokeDasharray={s.dash}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null,
        )}

        {/* Latest point markers */}
        {series.map((s) => {
          const last = s.values[s.values.length - 1];
          if (last == null || s.values.length === 0) return null;
          const x = xAt(s.values.length - 1, s.values.length);
          const y = yAt(last);
          return (
            <Circle
              key={`${s.id}-dot`}
              cx={x}
              cy={y}
              r={3.6}
              fill={s.color}
              stroke="#FFFFFF"
              strokeWidth={1.2}
            />
          );
        })}
      </Svg>

      <View style={styles.legend}>
        {series.map((s) => {
          const latest =
            s.values.length > 0 ? s.values[s.values.length - 1] : null;
          return (
            <View key={s.id} style={styles.legendItem}>
              <View
                style={[
                  styles.swatch,
                  {
                    backgroundColor: s.color,
                    borderStyle: s.dash ? 'dashed' : 'solid',
                  },
                ]}
              />
              <Text style={styles.legendText}>
                {s.label ?? s.id}
                {latest != null ? ` (${Math.round(latest)}${unit})` : ''}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 13,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerText: {
    flex: 1,
    gap: 1,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    color: colors.ink,
  },
  subtitle: {
    fontFamily: fonts.body,
    fontSize: 11.5,
    color: colors.ash,
  },
  latestPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  latestPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  legendText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11.5,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
});
