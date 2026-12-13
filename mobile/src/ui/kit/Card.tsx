import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { borderWidth, elevation, radii, spacing, type ToneName } from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import { AppText } from './AppText';

type CardProps = Pick<ViewProps, 'accessible' | 'accessibilityLabel' | 'accessibilityRole'> & {
  /**
   * - `raised`: the default paper card on a sheet.
   * - `inset`: a tile or well inside a card.
   * - `floating`: a card over the 3D world, with a strong shadow.
   */
  variant?: 'raised' | 'inset' | 'floating';
  /** Tints the card for a status, e.g. a warning. */
  tone?: ToneName;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

export function Card({ variant = 'raised', tone, style, children, ...rest }: CardProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const tint = tone ? colors.tone[tone] : null;
  return (
    <View
      {...rest}
      style={[
        variant === 'inset' ? styles.inset : styles.raised,
        variant === 'floating' && styles.floating,
        tint && { backgroundColor: tint.bg, borderColor: tint.border },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** The small caps label that opens a card or a group. */
export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <AppText variant="overline" tone="secondary" accessibilityRole="header">
      {children}
    </AppText>
  );
}

/** A heading between groups of cards on a sheet. */
export function SectionHeading({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <AppText variant="heading" accessibilityRole="header" style={styles.heading}>
      {children}
    </AppText>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    raised: {
      backgroundColor: colors.surface.card,
      borderRadius: radii.lg,
      borderWidth: borderWidth.regular,
      borderColor: colors.border.subtle,
      padding: spacing.lg,
      gap: spacing.sm,
      ...elevation.card,
    },
    floating: {
      borderColor: colors.border.hud,
      ...elevation.overlay,
    },
    inset: {
      backgroundColor: colors.surface.inset,
      borderRadius: radii.md,
      borderWidth: borderWidth.hairline,
      borderColor: colors.border.subtle,
      padding: spacing.md,
      gap: spacing.xxs,
    },
    heading: {
      marginTop: spacing.xs,
    },
  }),
);
