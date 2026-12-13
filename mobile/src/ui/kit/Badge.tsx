import { StyleSheet, View } from 'react-native';

import { borderWidth, fontScaleLimit, radii, spacing, type ToneName } from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import { AppText } from './AppText';

type BadgeProps = {
  label: string;
  tone?: ToneName;
};

/** A small status word, e.g. "New" or "Manual entry". Never the only cue for a state. */
export function Badge({ label, tone = 'good' }: BadgeProps) {
  const { colors } = useTheme();
  const styles = useStyles();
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
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.count} pointerEvents="none">
      <AppText
        variant="micro"
        color={colors.countBadge.label}
        maxFontSizeMultiplier={fontScaleLimit.hud}
      >
        {label}
      </AppText>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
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
      backgroundColor: colors.countBadge.face,
      borderWidth: borderWidth.regular,
      borderColor: colors.countBadge.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
