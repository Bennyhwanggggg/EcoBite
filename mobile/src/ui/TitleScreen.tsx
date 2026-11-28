import { LinearGradientish } from './LinearGradientish';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, spacing, touch } from '../theme/tokens';

type Props = {
  onPlay: () => void;
};

/** Brand-first title — EcoBite hero, one line, one CTA. */
export function TitleScreen({ onPlay }: Props) {
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.root} accessibilityLabel="EcoBite title">
      <LinearGradientish
        colors={[colors.skyTop, colors.skyBottom, colors.deep]}
        style={StyleSheet.absoluteFill}
      />
      <View style={[styles.content, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 32 }]}>
        <View style={styles.hero}>
          <Text style={styles.brand}>EcoBite</Text>
          <Text style={styles.tagline}>Watch your bites reshape a living world.</Text>
        </View>
        <Pressable
          onPress={onPlay}
          accessibilityRole="button"
          accessibilityLabel="Play"
          style={({ pressed }) => [styles.play, pressed && styles.playPressed]}
        >
          <Text style={styles.playLabel}>Play</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    zIndex: 20,
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    justifyContent: 'space-between',
  },
  hero: {
    gap: spacing.md,
    marginTop: 48,
  },
  brand: {
    fontFamily: fonts.display,
    fontSize: 56,
    lineHeight: 62,
    color: colors.ink,
    letterSpacing: -0.5,
  },
  tagline: {
    fontFamily: fonts.body,
    fontSize: 18,
    lineHeight: 26,
    color: colors.deep,
    maxWidth: 280,
  },
  play: {
    alignSelf: 'stretch',
    minHeight: touch.min + 8,
    borderRadius: 16,
    backgroundColor: colors.moss,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPressed: {
    transform: [{ scale: 0.98 }],
    opacity: 0.92,
  },
  playLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 18,
    color: colors.mist,
  },
});
