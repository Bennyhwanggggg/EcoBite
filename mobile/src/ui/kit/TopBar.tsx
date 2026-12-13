import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { borderWidth, colors, elevation, motion, radii, spacing, touch } from '../../theme';
import { CountBadge } from './Badge';
import type { IconComponent } from './Button';
import { IconButton } from './IconButton';

type PillProps = {
  onPress: () => void;
  accessibilityLabel: string;
  children: ReactNode;
};

/** The status pill at the left of the top bar. Its children are the status segments. */
export function TopBarPill({ onPress, accessibilityLabel, children }: PillProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

/** One group inside the status pill. `shrink` lets the last group give way on narrow phones. */
export function TopBarSegment({ shrink = false, children }: { shrink?: boolean; children: ReactNode }) {
  return <View style={[styles.segment, shrink && styles.segmentShrink]}>{children}</View>;
}

export function TopBarDivider() {
  return <View style={styles.divider} />;
}

type ButtonProps = {
  icon: IconComponent;
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
};

/** A round button at the right of the top bar. */
export function TopBarButton(props: ButtonProps) {
  return <IconButton variant="hud" {...props} />;
}

/** The notification bell. `badgeLabel` is the unread count, or null when all is read. */
export function BellButton({
  badgeLabel,
  ...button
}: ButtonProps & { badgeLabel: string | null }) {
  return (
    <IconButton variant="hud" {...button}>
      {badgeLabel ? <CountBadge label={badgeLabel} /> : null}
    </IconButton>
  );
}

const styles = StyleSheet.create({
  pill: {
    flex: 1,
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs + 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.surface.hud,
    borderWidth: borderWidth.regular,
    borderColor: colors.border.hud,
    ...elevation.floating,
  },
  segment: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 1,
  },
  segmentShrink: {
    flexShrink: 1,
  },
  divider: {
    width: borderWidth.hairline,
    height: 16,
    backgroundColor: colors.border.strong,
  },
  pressed: {
    opacity: motion.press.opacity,
    transform: [{ scale: motion.press.scale }],
  },
});
