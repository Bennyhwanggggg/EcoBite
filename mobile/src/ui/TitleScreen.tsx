import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { InsightsSnapshot } from '../bridge/messages';
import { buildInsightsViewModel } from '../insights/insightsModel';
import {
  borderWidth,
  elevation,
  fontScaleLimit,
  radii,
  spacing,
} from '../theme';
import { themedStyles, useTheme } from '../theme/ThemeContext';
import { LeafPairIcon, PawIcon, SproutCrestIcon } from './Icons';
import { AppText, Button } from './kit';
import { balanceTone } from './statusTone';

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
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const vm = buildInsightsViewModel(insights);
  const ctaLabel = hasSavedWorld ? 'Continue World' : 'Enter Ecosystem';
  const statusTone = balanceTone(vm.health.status);

  return (
    <View
      pointerEvents="box-none"
      style={styles.root}
      accessibilityLabel="EcoBite title screen"
    >
      {/* Paper wash behind the wordmark, fading into the world; never blocks touches */}
      <View pointerEvents="none" style={styles.topVeil}>
        <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 1 1">
          <Defs>
            <LinearGradient id="titleVeil" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.surface.sheet} stopOpacity={0.94} />
              <Stop offset="0.62" stopColor={colors.surface.sheet} stopOpacity={0.8} />
              <Stop offset="1" stopColor={colors.surface.sheet} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="1" height="1" fill="url(#titleVeil)" />
        </Svg>
      </View>

      <View
        pointerEvents="box-none"
        style={[
          styles.content,
          {
            paddingTop: insets.top + spacing.xl,
            paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.lg,
          },
        ]}
      >
        {/* Wordmark, tagline and live ecosystem status pill */}
        <View pointerEvents="none" style={styles.headerBlock}>
          <View style={styles.wordmarkRow}>
            <AppText
              variant="wordmark"
              color={colors.brand.eco}
              maxFontSizeMultiplier={fontScaleLimit.wordmark}
              style={styles.wordmark}
            >
              Eco
            </AppText>
            <AppText
              variant="wordmark"
              color={colors.brand.bite}
              maxFontSizeMultiplier={fontScaleLimit.wordmark}
              style={styles.wordmark}
            >
              Bite
            </AppText>
            <View style={styles.wordmarkSprout}>
              <SproutCrestIcon size={24} color={colors.tone.good.solid} />
            </View>
          </View>

          <AppText variant="heading" align="center" style={styles.tagline}>
            Watch your bites reshape a living world.
          </AppText>

          <View style={styles.livePill}>
            <View style={[styles.liveDot, { backgroundColor: colors.tone[statusTone].solid }]} />
            <PawIcon size={14} color={colors.tone.good.fg} />
            <AppText variant="numeric" maxFontSizeMultiplier={fontScaleLimit.hud}>
              {vm.hasWorldData
                ? `${vm.totalWildlife} Wildlife`
                : 'Live Diorama'}
            </AppText>
            <AppText variant="numeric" tone="secondary">
              ·
            </AppText>
            <AppText
              variant="numeric"
              tone={vm.hasWorldData ? statusTone : 'secondary'}
              maxFontSizeMultiplier={fontScaleLimit.hud}
            >
              {vm.hasWorldData
                ? `${vm.health.status} ${vm.health.score}%`
                : 'Awakening…'}
            </AppText>
          </View>
        </View>

        {/* Center viewport stays completely open so terrestrial, aquatic, amphibious & sky wildlife shine */}
        <View pointerEvents="none" style={styles.spacer} />

        <View pointerEvents="box-none" style={styles.bottomCluster}>
          <Button
            label={ctaLabel}
            size="lg"
            leadingIcon={LeafPairIcon}
            trailingIcon={LeafPairIcon}
            onPress={onPlay}
            accessibilityHint="Enters the interactive 3D biosphere"
            style={styles.playButton}
          />
        </View>
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    root: {
      ...StyleSheet.absoluteFill,
      zIndex: 20,
    },
    topVeil: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: '40%',
    },
    content: {
      flex: 1,
      paddingHorizontal: spacing.xl,
      justifyContent: 'space-between',
    },
    headerBlock: {
      alignItems: 'center',
      gap: spacing.sm,
    },
    wordmarkRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'center',
    },
    wordmark: {
      textShadowColor: colors.brand.outline,
      textShadowOffset: { width: 0, height: 2 },
      textShadowRadius: 0,
    },
    wordmarkSprout: {
      marginLeft: spacing.xxs,
      transform: [{ translateY: -22 }],
    },
    tagline: {
      maxWidth: 300,
    },
    livePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm - 1,
      marginTop: spacing.xs + 2,
      paddingHorizontal: spacing.lg - 2,
      paddingVertical: spacing.sm,
      borderRadius: radii.pill,
      backgroundColor: colors.surface.hud,
      borderWidth: borderWidth.regular,
      borderColor: colors.border.hud,
      ...elevation.floating,
    },
    liveDot: {
      width: 9,
      height: 9,
      borderRadius: 4.5,
      borderWidth: borderWidth.hairline,
      borderColor: colors.border.strong,
    },
    spacer: {
      flex: 1,
    },
    bottomCluster: {
      alignItems: 'center',
    },
    playButton: {
      alignSelf: 'stretch',
      ...elevation.floating,
    },
  }),
);
