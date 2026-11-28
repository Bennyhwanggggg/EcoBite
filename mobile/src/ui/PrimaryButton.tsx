import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { colors, fonts, radii, touch } from '../theme/tokens';

type Props = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'water' | 'secondary' | 'locked' | 'danger';
  disabled?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  style?: ViewStyle;
  accessibilityHint?: string;
};

export function PrimaryButton({
  label,
  onPress,
  variant = 'primary',
  disabled,
  leadingIcon,
  trailingIcon,
  style,
  accessibilityHint,
}: Props) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [
        styles.base,
        variant === 'primary' && styles.primary,
        variant === 'water' && styles.water,
        variant === 'secondary' && styles.secondary,
        variant === 'locked' && styles.locked,
        variant === 'danger' && styles.danger,
        pressed && !disabled && styles.pressed,
        disabled && variant !== 'locked' && styles.disabled,
        style,
      ]}
    >
      <View style={styles.inner}>
        {leadingIcon}
        <Text
          style={[
            styles.label,
            variant === 'secondary' && styles.secondaryLabel,
            variant === 'locked' && styles.lockedLabel,
            variant === 'danger' && styles.dangerLabel,
          ]}
        >
          {label}
        </Text>
        {trailingIcon}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: touch.min + 6,
    borderRadius: radii.md,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primary: {
    backgroundColor: colors.moss,
    borderWidth: 1,
    borderColor: 'rgba(168, 201, 107, 0.35)',
  },
  water: {
    backgroundColor: colors.water,
    borderWidth: 1,
    borderColor: 'rgba(215, 232, 242, 0.45)',
  },
  secondary: {
    backgroundColor: 'rgba(47, 107, 79, 0.08)',
    borderWidth: 1.5,
    borderColor: colors.moss,
  },
  locked: {
    backgroundColor: 'rgba(92, 83, 76, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(92, 83, 76, 0.24)',
  },
  danger: {
    backgroundColor: 'rgba(224, 122, 95, 0.14)',
    borderWidth: 1.2,
    borderColor: colors.coral,
  },
  pressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.92,
  },
  disabled: {
    opacity: 0.48,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    color: colors.mist,
  },
  secondaryLabel: {
    color: colors.moss,
  },
  lockedLabel: {
    color: colors.ash,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
  },
  dangerLabel: {
    color: colors.coral,
  },
});
