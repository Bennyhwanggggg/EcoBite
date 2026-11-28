import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { InsightsSnapshot } from '../bridge/messages';
import { buildInsightsViewModel } from '../insights/insightsModel';
import { colors, fonts, radii, spacing, touch } from '../theme/tokens';
import { LeafPairIcon, PawIcon, SproutCrestIcon } from './Icons';

type Props = {
  onPlay: () => void;
  hasSavedWorld: boolean;
  insights: InsightsSnapshot | null;
};

/**
 * Brand-first Homescreen overlaid on the live Three.js diorama preview.
 * Uses `pointerEvents="box-none"` on full-screen wrappers so single-finger orbit
 * drag and two-finger pinch-zoom reach the live sphere right on the Title screen.
 */
export function TitleScreen({ onPlay, hasSavedWorld, insights }: Props) {
  const insets = useSafeAreaInsets();
  const vm = buildInsightsViewModel(insights);
  const ctaLabel = hasSavedWorld ? 'Continue World' : 'Enter Ecosystem';

  const statusTone =
    vm.health.status === 'Thriving'
      ? colors.meadow
      : vm.health.status === 'Balanced'
        ? colors.sand
        : colors.coral;

  return (
    <View
      pointerEvents="box-none"
      style={styles.root}
      accessibilityLabel="EcoBite title screen"
    >
      {/* Subtle atmospheric top sky mist + bottom earthy vignette — never blocks touches */}
      <View pointerEvents="none" style={styles.topAtmosphere} />
      <View pointerEvents="none" style={styles.topAtmosphereSoft} />
      <View pointerEvents="none" style={styles.bottomVignette} />

      <View
        pointerEvents="box-none"
        style={[
          styles.content,
          {
            paddingTop: insets.top + spacing.lg,
            paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.md,
          },
        ]}
      >
        {/* Top expressive brand block + live ecosystem status pill */}
        <View pointerEvents="none" style={styles.headerBlock}>
          <View style={styles.crestBadge}>
            <SproutCrestIcon size={20} color={colors.moss} />
            <Text style={styles.crestLabel}>LIVING BIOSPHERE</Text>
          </View>

          <View style={styles.wordmarkRow}>
            <Text style={styles.brandEco}>Eco</Text>
            <Text style={styles.brandBite}>Bite</Text>
            <View style={styles.wordmarkSprout}>
              <SproutCrestIcon size={22} color={colors.leaf} />
            </View>
          </View>

          <Text style={styles.tagline}>
            Watch your bites reshape a living world.
          </Text>

          {/* Refined live ecosystem telemetry pill */}
          <View style={styles.livePill}>
            <View style={[styles.liveDot, { backgroundColor: statusTone }]} />
            <PawIcon size={13} color={colors.meadow} />
            <Text style={styles.livePillPrimary}>
              {vm.hasWorldData
                ? `${vm.totalWildlife} Wildlife`
                : 'Live Diorama'}
            </Text>
            <Text style={styles.liveDivider}>·</Text>
            <Text style={[styles.liveHealthBadge, { color: statusTone }]}>
              {vm.hasWorldData
                ? `${vm.health.status} ${vm.health.score}%`
                : 'Awakening…'}
            </Text>
          </View>
        </View>

        {/* Center viewport stays completely open so terrestrial, aquatic, amphibious & sky wildlife shine */}
        <View pointerEvents="none" style={styles.spacer} />

        {/* Bottom tactile CTA panel */}
        <View pointerEvents="box-none" style={styles.bottomCluster}>
          <Pressable
            onPress={onPlay}
            accessibilityRole="button"
            accessibilityLabel={ctaLabel}
            accessibilityHint="Enters the interactive 3D biosphere"
            style={({ pressed }) => [
              styles.playButton,
              pressed && styles.playButtonPressed,
            ]}
          >
            <View style={styles.playInnerGlow}>
              <LeafPairIcon size={20} color={colors.meadow} />
              <Text style={styles.playLabel}>{ctaLabel}</Text>
              <LeafPairIcon size={20} color={colors.meadow} />
            </View>
          </Pressable>

          <Text pointerEvents="none" style={styles.touchHint}>
            Drag & pinch the live world · Single autosave active
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    zIndex: 20,
  },
  topAtmosphere: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '34%',
    backgroundColor: 'rgba(215, 232, 242, 0.78)',
  },
  topAtmosphereSoft: {
    position: 'absolute',
    top: '24%',
    left: 0,
    right: 0,
    height: '16%',
    backgroundColor: 'rgba(215, 232, 242, 0.34)',
  },
  bottomVignette: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '24%',
    backgroundColor: 'rgba(22, 39, 30, 0.48)',
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    justifyContent: 'space-between',
  },
  headerBlock: {
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.xs,
  },
  crestBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(242, 246, 243, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(47, 107, 79, 0.24)',
  },
  crestLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    letterSpacing: 1.4,
    color: colors.moss,
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    marginTop: 2,
  },
  brandEco: {
    fontFamily: fonts.display,
    fontSize: 54,
    lineHeight: 60,
    color: colors.mossDark,
    letterSpacing: -0.8,
    textShadowColor: 'rgba(242, 246, 243, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  brandBite: {
    fontFamily: fonts.display,
    fontSize: 54,
    lineHeight: 60,
    color: colors.earth,
    letterSpacing: -0.8,
    textShadowColor: 'rgba(242, 246, 243, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  wordmarkSprout: {
    marginLeft: 2,
    transform: [{ translateY: -18 }],
  },
  tagline: {
    fontFamily: fonts.displaySoft,
    fontSize: 16.5,
    lineHeight: 23,
    color: colors.ink,
    textAlign: 'center',
    maxWidth: 295,
    textShadowColor: 'rgba(242, 246, 243, 0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.glassDark,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  livePillPrimary: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    color: colors.mist,
    fontVariant: ['tabular-nums'],
  },
  liveDivider: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    color: 'rgba(242, 246, 243, 0.45)',
  },
  liveHealthBadge: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  spacer: {
    flex: 1,
  },
  bottomCluster: {
    alignItems: 'center',
    gap: 10,
  },
  playButton: {
    alignSelf: 'stretch',
    minHeight: touch.min + 14,
    borderRadius: radii.lg,
    backgroundColor: colors.mossOlive,
    borderWidth: 2,
    borderColor: colors.goldBorder,
    shadowColor: '#0C1A12',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.32,
    shadowRadius: 12,
    elevation: 6,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  playButtonPressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.93,
  },
  playInnerGlow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  playLabel: {
    fontFamily: fonts.display,
    fontSize: 21,
    color: colors.mist,
    letterSpacing: 0.3,
  },
  touchHint: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    color: 'rgba(242, 246, 243, 0.88)',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
});
