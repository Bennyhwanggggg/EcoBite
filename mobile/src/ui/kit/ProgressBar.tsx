import { StyleSheet, View } from 'react-native';

import { radii, spacing, type ToneName } from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import { AppText } from './AppText';

type BarProps = {
  /** 0 to 100. */
  value: number;
  tone?: ToneName;
  /** A data colour from `theme/dataViz`, for bars that identify a thing rather than a state. */
  color?: string;
  size?: 'sm' | 'md';
  /** Smallest drawn width in percent, so a tiny value still shows. */
  minVisible?: number;
  accessibilityLabel?: string;
};

function clampPercent(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

/** A horizontal progress or health bar. */
export function ProgressBar({
  value,
  tone = 'good',
  color,
  size = 'md',
  minVisible = 0,
  accessibilityLabel,
}: BarProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const percent = clampPercent(value);
  const drawn = percent > 0 ? Math.max(minVisible, percent) : 0;
  return (
    <View
      style={[styles.track, size === 'sm' && styles.trackSmall]}
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}
    >
      <View
        style={[
          styles.fill,
          { width: `${drawn}%`, backgroundColor: color ?? colors.tone[tone].solid },
        ]}
      />
    </View>
  );
}

type MeterProps = BarProps & {
  label: string;
  /** Shown at the right of the label, e.g. "64%". */
  valueLabel: string;
  note?: string;
};

/** A labelled bar: name on the left, value on the right, bar below. */
export function Meter({ label, valueLabel, note, ...bar }: MeterProps) {
  const styles = useStyles();
  return (
    <View style={styles.meter}>
      <View style={styles.meterHead}>
        <AppText variant="label" style={styles.meterLabel}>
          {label}
        </AppText>
        <AppText variant="numeric">{valueLabel}</AppText>
      </View>
      <ProgressBar {...bar} />
      {note ? (
        <AppText variant="caption" tone="secondary">
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    track: {
      height: 10,
      borderRadius: radii.pill,
      backgroundColor: colors.surface.track,
      overflow: 'hidden',
    },
    trackSmall: {
      height: 7,
    },
    fill: {
      height: '100%',
      borderRadius: radii.pill,
    },
    meter: {
      gap: spacing.xs,
    },
    meterHead: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    meterLabel: {
      flexShrink: 1,
    },
  }),
);
