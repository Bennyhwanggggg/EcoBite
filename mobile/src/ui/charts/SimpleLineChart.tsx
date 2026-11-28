import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Polyline, Line as SvgLine } from 'react-native-svg';

import { colors, fonts } from '../../theme/tokens';

type Series = {
  id: string;
  color: string;
  /** Dash pattern for non-color cue (a11y). */
  dash?: string;
  values: number[];
};

type Props = {
  series: Series[];
  height?: number;
  label?: string;
};

/** Lightweight multi-series line chart — labels + dash patterns, not color-only. */
export function SimpleLineChart({ series, height = 140, label }: Props) {
  const width = 320;
  const pad = 12;
  const all = series.flatMap((s) => s.values);
  const min = Math.min(...all, 0);
  const max = Math.max(...all, 1);
  const span = max - min || 1;

  const toPoints = (values: number[]) =>
    values
      .map((v, i) => {
        const x =
          pad + (values.length <= 1 ? 0 : (i / (values.length - 1)) * (width - pad * 2));
        const y = height - pad - ((v - min) / span) * (height - pad * 2);
        return `${x},${y}`;
      })
      .join(' ');

  return (
    <View style={styles.wrap} accessibilityRole="image" accessibilityLabel={label}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <SvgLine
          x1={pad}
          y1={height - pad}
          x2={width - pad}
          y2={height - pad}
          stroke={colors.ash}
          strokeWidth={1}
          opacity={0.35}
        />
        {series.map((s) => (
          <Polyline
            key={s.id}
            points={toPoints(s.values)}
            fill="none"
            stroke={s.color}
            strokeWidth={2.5}
            strokeDasharray={s.dash}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {series.map((s) => {
          const last = s.values[s.values.length - 1];
          if (last == null || s.values.length === 0) return null;
          const x =
            pad +
            (s.values.length <= 1
              ? 0
              : ((s.values.length - 1) / (s.values.length - 1)) * (width - pad * 2));
          const y = height - pad - ((last - min) / span) * (height - pad * 2);
          return <Circle key={`${s.id}-dot`} cx={x} cy={y} r={3.5} fill={s.color} />;
        })}
      </Svg>
      <View style={styles.legend}>
        {series.map((s) => (
          <View key={s.id} style={styles.legendItem}>
            <View
              style={[
                styles.swatch,
                { backgroundColor: s.color, opacity: s.dash ? 0.85 : 1 },
              ]}
            />
            <Text style={styles.legendText}>{s.id}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  label: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    color: colors.ink,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  swatch: {
    width: 12,
    height: 12,
    borderRadius: 2,
  },
  legendText: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.ink,
  },
});
