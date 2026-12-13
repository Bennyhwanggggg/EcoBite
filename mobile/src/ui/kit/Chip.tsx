import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  borderWidth,
  motion,
  radii,
  spacing,
  touch,
  type ToneName,
} from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import { AppText } from './AppText';

type Props = {
  label: string;
  /** Makes the chip a control. Without it the chip is a read-only tag. */
  onPress?: () => void;
  selected?: boolean;
  /** Colour of a read-only chip. */
  tone?: ToneName;
  leading?: ReactNode;
  trailing?: ReactNode;
  accessibilityLabel?: string;
};

const CHIP_HEIGHT = 36;
/** Grows the touch area of a 36pt chip to the 44pt minimum. */
const CHIP_HIT_SLOP = (touch.min - CHIP_HEIGHT) / 2;

/**
 * A pill. With `onPress` it is a filter or a removable choice and shows a
 * selected state; without it, it is a tinted tag that carries a value.
 */
export function Chip({
  label,
  onPress,
  selected = false,
  tone = 'neutral',
  leading,
  trailing,
  accessibilityLabel,
}: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  if (!onPress) {
    const tint = colors.tone[tone];
    return (
      <View
        style={[styles.tag, { backgroundColor: tint.bg, borderColor: tint.border }]}
        accessible={Boolean(accessibilityLabel)}
        accessibilityLabel={accessibilityLabel}
      >
        {leading}
        <AppText variant="captionStrong">{label}</AppText>
        {trailing}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel ?? label}
      hitSlop={{ top: CHIP_HIT_SLOP, bottom: CHIP_HIT_SLOP }}
      style={({ pressed }) => [
        styles.control,
        selected && styles.controlSelected,
        pressed && styles.pressed,
      ]}
    >
      {leading}
      <AppText variant="label" tone={selected ? 'inverse' : 'action'}>
        {label}
      </AppText>
      {trailing}
    </Pressable>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    tag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs + 1,
      borderRadius: radii.sm,
      borderWidth: borderWidth.hairline,
    },
    control: {
      minHeight: CHIP_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      paddingHorizontal: spacing.md + 2,
      borderRadius: radii.pill,
      backgroundColor: colors.surface.card,
      borderWidth: borderWidth.regular,
      borderColor: colors.border.strong,
    },
    controlSelected: {
      backgroundColor: colors.selected.face,
      borderColor: colors.selected.border,
    },
    pressed: {
      opacity: motion.press.opacity,
      transform: [{ scale: motion.press.scale }],
    },
  }),
);
