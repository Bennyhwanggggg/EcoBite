import { Modal, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, spacing } from '../theme/tokens';
import { PrimaryButton } from './PrimaryButton';

const STEPS = [
  {
    title: 'Move the camera',
    body: 'Drag to look around the living patch. Pinch to zoom — you stay on the surface, not orbiting a marble.',
  },
  {
    title: 'Change your diet',
    body: 'Open Diet and shift food groups. Forests, water, and wildlife respond within seconds.',
  },
  {
    title: 'Open Insights',
    body: 'Charts and callouts explain population and land swings — cause made visible.',
  },
] as const;

type Props = {
  visible: boolean;
  step: number;
  onNext: () => void;
  onSkip: () => void;
};

export function OnboardingTour({ visible, step, onNext, onSkip }: Props) {
  const insets = useSafeAreaInsets();
  const current = STEPS[Math.min(step, STEPS.length - 1)]!;
  const isLast = step >= STEPS.length - 1;

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={[styles.root, { paddingBottom: insets.bottom + spacing.lg }]}>
        <View style={styles.card}>
          <Text style={styles.kicker}>
            Tour {step + 1}/{STEPS.length}
          </Text>
          <Text style={styles.title}>{current.title}</Text>
          <Text style={styles.body}>{current.body}</Text>
          <PrimaryButton label={isLast ? 'Start playing' : 'Next'} onPress={onNext} />
          <PrimaryButton label="Skip tour" variant="secondary" onPress={onSkip} />
        </View>
      </View>
    </Modal>
  );
}

export const ONBOARDING_STEP_COUNT = STEPS.length;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.scrim,
    paddingHorizontal: spacing.lg,
  },
  card: {
    backgroundColor: colors.mist,
    borderRadius: 20,
    padding: spacing.lg,
    gap: spacing.md,
  },
  kicker: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    color: colors.water,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  title: {
    fontFamily: fonts.displaySoft,
    fontSize: 22,
    color: colors.ink,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: colors.deep,
  },
});
