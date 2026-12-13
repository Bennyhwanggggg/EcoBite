import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fontScaleLimit, radii, spacing } from '../theme';
import { themedStyles, useTheme } from '../theme/ThemeContext';
import { ArrowRightIcon, SproutCrestIcon } from './Icons';
import { AppText, Button, Card } from './kit';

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
  {
    title: 'Keep a journal',
    body: 'Open Journal for this week’s goals, your milestones and what your rank has unlocked to place in your world. Nothing you earn is ever taken away.',
  },
] as const;

type Props = {
  visible: boolean;
  step: number;
  onNext: () => void;
  onSkip: () => void;
};

/**
 * Floating paper coachmark over the live 3D world — deliberately avoids a blocking
 * native `<Modal>` so players can drag & pinch the sphere live while reading!
 */
export function OnboardingTour({ visible, step, onNext, onSkip }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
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
      <Card
        variant="floating"
        accessibilityLabel={`Onboarding step ${safeStep + 1} of ${STEPS.length}`}
      >
        <View style={styles.topRow}>
          <View style={styles.kicker}>
            <SproutCrestIcon size={15} color={colors.tone.good.fg} />
            <AppText variant="overline" tone="good" maxFontSizeMultiplier={fontScaleLimit.control}>
              QUICK TOUR · {safeStep + 1}/{STEPS.length}
            </AppText>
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

        <AppText variant="heading" maxFontSizeMultiplier={fontScaleLimit.control}>
          {current.title}
        </AppText>
        <AppText variant="bodyLarge" maxFontSizeMultiplier={fontScaleLimit.control}>
          {current.body}
        </AppText>

        <View style={styles.actions}>
          <Button
            label="Skip"
            accessibilityLabel="Skip tour"
            variant="ghost"
            size="sm"
            onPress={onSkip}
          />
          <Button
            label={isLast ? 'Start Exploring' : 'Next'}
            accessibilityLabel={isLast ? 'Start playing' : 'Next tip'}
            size="sm"
            trailingIcon={ArrowRightIcon}
            onPress={onNext}
          />
        </View>
      </Card>
    </View>
  );
}

export const ONBOARDING_STEP_COUNT = STEPS.length;

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    overlay: {
      ...StyleSheet.absoluteFill,
      justifyContent: 'flex-end',
      paddingHorizontal: spacing.md,
      zIndex: 15,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    kicker: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
    },
    dots: {
      flexDirection: 'row',
      gap: spacing.xs + 1,
    },
    dot: {
      width: 7,
      height: 7,
      borderRadius: radii.pill,
      backgroundColor: colors.border.strong,
    },
    dotActive: {
      width: 20,
      backgroundColor: colors.tone.good.solid,
    },
    actions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.xs,
      gap: spacing.sm,
    },
  }),
);
