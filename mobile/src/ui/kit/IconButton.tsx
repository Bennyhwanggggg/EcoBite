import type { ReactNode } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { borderWidth, elevation, motion, touch } from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import type { IconComponent } from './Button';

type Variant = 'hud' | 'primary';

type Props = {
  icon: IconComponent;
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress: () => void;
  variant?: Variant;
  /** Diameter in points; never below the 44pt touch minimum. */
  size?: number;
  iconSize?: number;
  style?: StyleProp<ViewStyle>;
  /** Overlay drawn on the button, e.g. a count badge. */
  children?: ReactNode;
};

/** A round icon-only control. Always needs an accessibility label. */
export function IconButton({
  icon: Icon,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  variant = 'hud',
  size = touch.min,
  iconSize = 20,
  style,
  children,
}: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const diameter = Math.max(size, touch.min);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [
        styles.base,
        { width: diameter, height: diameter, borderRadius: diameter / 2 },
        variant === 'hud' && styles.hud,
        variant === 'primary' && styles.primary,
        pressed && styles.pressed,
        style,
      ]}
    >
      <Icon
        size={iconSize}
        color={variant === 'primary' ? colors.action.primary.label : colors.text.primary}
      />
      {children}
    </Pressable>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    base: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    hud: {
      backgroundColor: colors.surface.hud,
      borderWidth: borderWidth.regular,
      borderColor: colors.border.hud,
      ...elevation.floating,
    },
    primary: {
      backgroundColor: colors.action.primary.face,
      borderWidth: borderWidth.regular,
      borderColor: colors.action.primary.border,
      ...elevation.card,
    },
    pressed: {
      opacity: motion.press.opacity,
      transform: [{ scale: motion.press.scale }],
    },
  }),
);
