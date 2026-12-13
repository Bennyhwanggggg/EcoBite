import { StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Polygon,
  Polyline,
  Line as SvgLine,
  Text as SvgText,
} from 'react-native-svg';

import { borderWidth, fontFamily, spacing, typeScale } from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import { AppText, Card } from '../kit';

/** In chart units, which draw at about one point each on a phone. */
const AXIS_LABEL_SIZE = typeScale.micro.fontSize;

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
  const { colors } = useTheme();
  const styles = useStyles();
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
    <Card accessibilityRole="image" accessibilityLabel={label}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          {label ? <AppText variant="subheading">{label}</AppText> : null}
          {subtitle ? (
            <AppText variant="caption" tone="secondary">
              {subtitle}
            </AppText>
          ) : null}
        </View>
        {primaryLatest != null ? (
          <View style={styles.latestPill}>
            <View style={[styles.swatch, { backgroundColor: primary!.color }]} />
            <AppText variant="numeric">
              {Math.round(primaryLatest)}
              {unit}
            </AppText>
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
              stroke={colors.chart.grid}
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
              y={y + 4}
              fontSize={AXIS_LABEL_SIZE}
              fontFamily={fontFamily.bodyBold}
              fill={colors.chart.axisLabel}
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
              stroke={colors.chart.pointStroke}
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
              <AppText variant="caption">
                {s.label ?? s.id}
                {latest != null ? ` (${Math.round(latest)}${unit})` : ''}
              </AppText>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    headerText: {
      flex: 1,
      gap: spacing.xxs,
    },
    latestPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 1,
    },
    legend: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm + 2,
    },
    legendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 1,
    },
    swatch: {
      width: 10,
      height: 10,
      borderRadius: 3,
      borderWidth: borderWidth.hairline,
      borderColor: colors.border.strong,
    },
  }),
);
