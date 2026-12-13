import { StyleSheet, View } from 'react-native';

import { borderWidth, colors, fontScaleLimit, radii, spacing, type ToneName } from '../../theme';
import { AppText } from './AppText';

type BadgeProps = {
  label: string;
  tone?: ToneName;
};

/** A small status word, e.g. "New" or "Manual entry". Never the only cue for a state. */
export function Badge({ label, tone = 'good' }: BadgeProps) {
  const tint = colors.tone[tone];
  return (
    <View style={[styles.badge, { backgroundColor: tint.bg, borderColor: tint.border }]}>
      <AppText variant="micro" tone={tone}>
        {label}
      </AppText>
    </View>
  );
}

/** The unread count on the bell. Sits on its button and never takes the tap. */
export function CountBadge({ label }: { label: string }) {
  return (
    <View style={styles.count} pointerEvents="none">
      <AppText variant="micro" tone="inverse" maxFontSizeMultiplier={fontScaleLimit.hud}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.pill,
    borderWidth: borderWidth.hairline,
  },
  count: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    paddingHorizontal: spacing.xs,
    borderRadius: 10,
    backgroundColor: colors.tone.bad.fg,
    borderWidth: borderWidth.regular,
    borderColor: colors.surface.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
