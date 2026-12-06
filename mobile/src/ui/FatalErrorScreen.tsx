import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { describeFatalError, type FatalError } from '../state/fatalError';
import { colors, fonts, radii, spacing } from '../theme/tokens';
import { PrimaryButton } from './PrimaryButton';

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
      <View style={styles.card} accessibilityRole="alert">
        <View style={styles.mark}>
          <Text style={styles.markText}>!</Text>
        </View>
        <Text style={styles.title} accessibilityRole="header">
          {view.title}
        </Text>
        <Text style={styles.body}>{view.body}</Text>
        {view.detail ? (
          <Text style={styles.detail} numberOfLines={3}>
            Details: {view.detail}
          </Text>
        ) : null}
        <View style={styles.actions}>
          {view.actions.map((action, index) => (
            <PrimaryButton
              key={action.id}
              label={action.label}
              variant={index === 0 ? 'primary' : 'secondary'}
              accessibilityHint={action.hint}
              onPress={action.id === 'retry' ? onRetry : onStartNew}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    // Above the title screen (20) and the tour (15), and above Android's elevated
    // dock and cards, which would otherwise draw and take touches over this screen.
    zIndex: 100,
    elevation: 24,
    paddingHorizontal: spacing.lg,
    alignItems: 'stretch',
    justifyContent: 'center',
    backgroundColor: 'rgba(14, 26, 20, 0.88)',
  },
  card: {
    backgroundColor: colors.mist,
    borderRadius: radii.xl,
    padding: spacing.lg,
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(224, 122, 95, 0.4)',
  },
  mark: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(224, 122, 95, 0.16)',
  },
  markText: {
    fontFamily: fonts.bodyBold,
    fontSize: 22,
    lineHeight: 26,
    color: '#B4553D',
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 27,
    color: colors.ink,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 14.5,
    lineHeight: 21,
    color: colors.ink,
  },
  detail: {
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: colors.ash,
  },
  actions: {
    marginTop: 6,
    gap: 10,
  },
});
