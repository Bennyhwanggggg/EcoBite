import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, radii, spacing, touch } from '../theme/tokens';
import { ArrowRightIcon, SproutCrestIcon } from './Icons';

const STEPS = [
  {
    title: 'Explore the living surface',
    body: 'Drag to explore mountains & lakes, pinch to zoom — you stay grounded on the living patch.',
  },
  {
    title: 'Log what you eat',
    body: 'Open Meals to scan a meal photo or type it in. Forests, lakes, and wildlife follow your meal history, shifting gradually.',
  },
  {
    title: 'Read food-web cascades',
    body: 'Open Insights for exact species counts across land, water, shore, and sky alongside terrain growth charts.',
  },
] as const;

type Props = {
  visible: boolean;
  step: number;
  onNext: () => void;
  onSkip: () => void;
};

/**
 * Floating glass coachmark over the live 3D world — deliberately avoids a blocking
 * native `<Modal>` so players can drag & pinch the sphere live while reading!
 */
export function OnboardingTour({ visible, step, onNext, onSkip }: Props) {
  const insets = useSafeAreaInsets();
  if (!visible) return null;

  const safeStep =
    typeof step === 'number' && Number.isFinite(step)
      ? Math.max(0, Math.min(STEPS.length - 1, Math.floor(step)))
      : 0;
  const current = STEPS[safeStep]!;
  const isLast = safeStep >= STEPS.length - 1;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.overlay,
        { paddingBottom: Math.max(insets.bottom, spacing.sm) + 96 },
      ]}
    >
      <View
        style={styles.card}
        accessibilityLabel={`Onboarding step ${safeStep + 1} of ${STEPS.length}`}
      >
        <View style={styles.topRow}>
          <View style={styles.kickerPill}>
            <SproutCrestIcon size={14} color={colors.meadow} />
            <Text style={styles.kicker}>
              FIELD GUIDE · {safeStep + 1}/{STEPS.length}
            </Text>
          </View>
          <View style={styles.dots}>
            {STEPS.map((s, idx) => (
              <View
                key={s.title}
                style={[styles.dot, idx === safeStep && styles.dotActive]}
              />
            ))}
          </View>
        </View>

        <Text style={styles.title}>{current.title}</Text>
        <Text style={styles.body}>{current.body}</Text>

        <View style={styles.actions}>
          <Pressable
            onPress={onSkip}
            accessibilityRole="button"
            accessibilityLabel="Skip tour"
            style={({ pressed }) => [styles.skipBtn, pressed && styles.pressed]}
          >
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>

          <Pressable
            onPress={onNext}
            accessibilityRole="button"
            accessibilityLabel={isLast ? 'Start playing' : 'Next tip'}
            style={({ pressed }) => [styles.nextBtn, pressed && styles.pressed]}
          >
            <Text style={styles.nextText}>
              {isLast ? 'Start Exploring' : 'Next'}
            </Text>
            <ArrowRightIcon size={16} color={colors.ink} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export const ONBOARDING_STEP_COUNT = STEPS.length;

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.md,
    zIndex: 15,
  },
  card: {
    backgroundColor: colors.glassDarkStrong,
    borderRadius: radii.xl,
    borderWidth: 1.2,
    borderColor: colors.glassBorder,
    padding: spacing.md + 2,
    gap: 10,
    shadowColor: '#08130D',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.34,
    shadowRadius: 16,
    elevation: 8,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  kickerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kicker: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    color: colors.meadow,
    letterSpacing: 0.9,
  },
  dots: {
    flexDirection: 'row',
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(242, 246, 243, 0.28)',
  },
  dotActive: {
    width: 18,
    backgroundColor: colors.meadow,
  },
  title: {
    fontFamily: fonts.displaySoft,
    fontSize: 20,
    color: colors.mist,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 14.5,
    lineHeight: 21,
    color: 'rgba(242, 246, 243, 0.88)',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    gap: spacing.sm,
  },
  skipBtn: {
    minHeight: touch.min,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    color: 'rgba(242, 246, 243, 0.72)',
  },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: touch.min,
    paddingHorizontal: 18,
    borderRadius: radii.md,
    backgroundColor: colors.meadow,
  },
  nextText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14.5,
    color: colors.ink,
  },
  pressed: {
    opacity: 0.88,
    transform: [{ scale: 0.98 }],
  },
});
