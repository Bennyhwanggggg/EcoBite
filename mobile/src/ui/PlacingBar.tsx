import { StyleSheet, View } from 'react-native';

import { borderWidth, elevation, fontScaleLimit, radii, spacing } from '../theme';
import { themedStyles } from '../theme/ThemeContext';
import { AppText, Button } from './kit';

export type PlacingBarModel = {
  /** Name of the item being placed. */
  name: string;
  /** What the world says about the spot under the marker. */
  line: string;
  /** The spot will take the item. */
  ok: boolean;
  /** The world has been asked to place it and has not answered yet. */
  busy: boolean;
};

type Props = PlacingBarModel & {
  onCancel: () => void;
  onConfirm: () => void;
};

/**
 * Stands in for the dock while the player chooses a spot. The world draws the marker
 * at the middle of the screen; this says whether the spot works, and why not.
 */
export function PlacingBar({ name, line, ok, busy, onCancel, onConfirm }: Props) {
  const styles = useStyles();
  return (
    <View style={styles.bar} accessibilityLabel={`Placing ${name}`}>
      <AppText variant="subheading" numberOfLines={1} maxFontSizeMultiplier={fontScaleLimit.hud}>
        Placing: {name}
      </AppText>
      <AppText
        variant="caption"
        tone={ok ? 'good' : 'secondary'}
        accessibilityLiveRegion="polite"
        maxFontSizeMultiplier={fontScaleLimit.hud}
      >
        {line}
      </AppText>
      <AppText variant="caption" tone="secondary" maxFontSizeMultiplier={fontScaleLimit.hud}>
        Pan your world to move the marker.
      </AppText>
      <View style={styles.actions}>
        <Button label="Cancel" variant="ghost" size="sm" onPress={onCancel} style={styles.action} />
        <Button
          label="Place here"
          accessibilityLabel={`Place ${name} here`}
          accessibilityHint={ok ? undefined : line}
          size="sm"
          disabled={!ok || busy}
          onPress={onConfirm}
          style={styles.action}
        />
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    bar: {
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      borderRadius: radii.xl,
      backgroundColor: colors.surface.hud,
      borderWidth: borderWidth.regular,
      borderColor: colors.border.hud,
      ...elevation.floating,
    },
    actions: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    action: {
      flex: 1,
    },
  }),
);
