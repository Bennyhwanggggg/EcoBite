import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { describeFatalError, type FatalError } from '../state/fatalError';
import { spacing } from '../theme';
import { themedStyles } from '../theme/ThemeContext';
import { AlertIcon } from './Icons';
import { AppText, Button, Card, Gem } from './kit';

type Props = {
  error: FatalError;
  onRetry: () => void;
  onStartNew: () => void;
};

/**
 * Blocking screen for a problem the player cannot play through. It covers the
 * world and the HUD on purpose: nothing behind it is usable until the player
 * takes the offered action.
 */
export function FatalErrorScreen({ error, onRetry, onStartNew }: Props) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const view = describeFatalError(error);

  return (
    <View
      style={[
        styles.root,
        {
          paddingTop: insets.top + spacing.lg,
          paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.lg,
        },
      ]}
      accessibilityViewIsModal
    >
      <Card variant="floating" style={styles.card} accessibilityRole="alert">
        <Gem tone="bad" size={48}>
          {(color) => <AlertIcon size={24} color={color} />}
        </Gem>
        <AppText variant="title" accessibilityRole="header">
          {view.title}
        </AppText>
        <AppText variant="bodyLarge">{view.body}</AppText>
        {view.detail ? (
          <AppText variant="caption" tone="secondary" numberOfLines={3}>
            Details: {view.detail}
          </AppText>
        ) : null}
        <View style={styles.actions}>
          {view.actions.map((action, index) => (
            <Button
              key={action.id}
              label={action.label}
              variant={index === 0 ? 'primary' : 'secondary'}
              accessibilityHint={action.hint}
              onPress={action.id === 'retry' ? onRetry : onStartNew}
            />
          ))}
        </View>
      </Card>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    root: {
      ...StyleSheet.absoluteFill,
      // Above the title screen (20) and the tour (15), and above Android's elevated
      // dock and cards, which would otherwise draw and take touches over this screen.
      zIndex: 100,
      elevation: 24,
      paddingHorizontal: spacing.xl,
      alignItems: 'stretch',
      justifyContent: 'center',
      backgroundColor: colors.surface.blocking,
    },
    card: {
      padding: spacing.xl,
      gap: spacing.md,
    },
    actions: {
      marginTop: spacing.xs,
      gap: spacing.md,
    },
  }),
);
