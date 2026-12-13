import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { borderWidth, motion, radii, spacing, touch } from '../../theme';
import { themedStyles } from '../../theme/ThemeContext';
import { AppText } from './AppText';

type Props = {
  title?: string;
  subtitle?: string;
  /** Replaces `title` and `subtitle` when a row needs its own content. */
  children?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** Makes the whole row a button. */
  onPress?: () => void;
  selected?: boolean;
  disabled?: boolean;
  /**
   * - `plain`: a line inside a card, optionally with a divider above it.
   * - `boxed`: a stand-alone row with its own border, for pick lists and menus.
   */
  variant?: 'plain' | 'boxed';
  divider?: boolean;
  align?: 'center' | 'top';
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

/** A menu or list row: leading art, text, and a trailing control or value. */
export function ListRow({
  title,
  subtitle,
  children,
  leading,
  trailing,
  onPress,
  selected = false,
  disabled = false,
  variant = 'plain',
  divider = false,
  align = 'center',
  style,
  accessibilityLabel,
  accessibilityHint,
}: Props) {
  const styles = useStyles();
  const content = (
    <>
      {leading}
      <View style={styles.text}>
        {children ?? (
          <>
            {title ? (
              <AppText variant="bodyLargeStrong" tone={selected ? 'inverse' : 'primary'}>
                {title}
              </AppText>
            ) : null}
            {subtitle ? (
              <AppText variant="caption" tone={selected ? 'inverse' : 'secondary'}>
                {subtitle}
              </AppText>
            ) : null}
          </>
        )}
      </View>
      {trailing}
    </>
  );

  const rowStyle = [
    styles.row,
    align === 'top' && styles.alignTop,
    variant === 'boxed' && styles.boxed,
    divider && styles.divider,
    selected && styles.selected,
    disabled && styles.disabled,
    style,
  ];

  if (!onPress) {
    return (
      <View style={rowStyle} accessible={Boolean(accessibilityLabel)} accessibilityLabel={accessibilityLabel}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [...rowStyle, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    row: {
      minHeight: touch.min,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.sm,
    },
    alignTop: {
      alignItems: 'flex-start',
    },
    boxed: {
      paddingHorizontal: spacing.md,
      borderRadius: radii.md,
      backgroundColor: colors.surface.card,
      borderWidth: borderWidth.regular,
      borderColor: colors.border.subtle,
    },
    divider: {
      borderTopWidth: borderWidth.hairline,
      borderTopColor: colors.border.subtle,
    },
    selected: {
      backgroundColor: colors.selected.face,
      borderColor: colors.selected.border,
    },
    disabled: {
      opacity: 0.45,
    },
    text: {
      flex: 1,
      gap: spacing.xxs,
    },
    pressed: {
      opacity: motion.press.opacity,
      transform: [{ scale: 0.985 }],
    },
  }),
);
