import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import {
  borderWidth,
  fontScaleLimit,
  motion,
  radii,
  spacing,
  touch,
  type ActionName,
} from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import { AppText } from './AppText';

export type ButtonVariant = ActionName;

export type IconComponent = (props: { size?: number; color: string }) => ReactNode;

type Props = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: 'lg' | 'md' | 'sm';
  disabled?: boolean;
  expanded?: boolean;
  leadingIcon?: IconComponent;
  trailingIcon?: IconComponent;
  style?: StyleProp<ViewStyle>;
  /** Defaults to `label`. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

/**
 * The app's button. A darker bottom lip makes it read as a pressable game
 * control; holding it down sinks the face onto the lip.
 */
export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled,
  expanded,
  leadingIcon: Leading,
  trailingIcon: Trailing,
  style,
  accessibilityLabel,
  accessibilityHint,
}: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const palette = colors.action[variant];
  const flat = variant === 'ghost';
  const iconSize = size === 'sm' ? 16 : size === 'lg' ? 22 : 19;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled), expanded }}
      style={({ pressed }) => [
        styles.base,
        size === 'sm' ? styles.small : size === 'lg' ? styles.large : styles.medium,
        flat
          ? styles.flat
          : {
              backgroundColor: palette.face,
              borderColor: palette.border,
              borderBottomColor: palette.lip,
            },
        pressed && !disabled && (flat ? styles.flatPressed : styles.pressed),
        disabled && styles.disabled,
        style,
      ]}
    >
      <View style={styles.inner}>
        {Leading ? <Leading size={iconSize} color={palette.label} /> : null}
        <AppText
          variant={size === 'sm' ? 'buttonSmall' : size === 'lg' ? 'buttonLarge' : 'button'}
          color={palette.label}
          align="center"
          maxFontSizeMultiplier={fontScaleLimit.control}
          style={styles.label}
        >
          {label}
        </AppText>
        {Trailing ? <Trailing size={iconSize} color={palette.label} /> : null}
      </View>
    </Pressable>
  );
}

const LIP_TRAVEL = borderWidth.lip - borderWidth.regular;

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    base: {
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.md,
      borderWidth: borderWidth.regular,
      borderBottomWidth: borderWidth.lip,
    },
    large: {
      minHeight: touch.min + 18,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.md,
      borderRadius: radii.lg,
    },
    medium: {
      minHeight: touch.min + 8,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
    },
    small: {
      minHeight: touch.min,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
    },
    flat: {
      borderWidth: 0,
      borderBottomWidth: 0,
      backgroundColor: 'transparent',
    },
    inner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    label: {
      flexShrink: 1,
    },
    // The face drops onto the lip: the lip shrinks and the same distance is added above.
    pressed: {
      borderBottomWidth: borderWidth.regular,
      marginTop: LIP_TRAVEL,
      opacity: motion.press.opacity,
    },
    flatPressed: {
      opacity: motion.press.opacity,
      transform: [{ scale: motion.press.scale }],
    },
    disabled: {
      opacity: 0.5,
    },
  }),
);
