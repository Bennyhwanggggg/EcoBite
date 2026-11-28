import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  formatAttributeLabel,
  RandomAttributeProvider,
  randomFoodChips,
} from '../../attributes/random';
import type { AttributeVector } from '../../attributes/types';
import { colors, fonts, spacing } from '../../theme/tokens';
import { PrimaryButton } from '../PrimaryButton';
import { BottomSheet } from './BottomSheet';

type Phase = 'idle' | 'analyzing' | 'result';

type Props = {
  visible: boolean;
  onClose: () => void;
  onApply: (attrs: AttributeVector, chips: string[]) => void;
};

export function FoodSheet({ visible, onClose, onApply }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [chips, setChips] = useState<string[]>([]);
  const [attrs, setAttrs] = useState<AttributeVector | null>(null);

  const runMockAnalyze = () => {
    setPhase('analyzing');
    const seed = Date.now();
    setTimeout(() => {
      const provider = new RandomAttributeProvider('food', seed);
      setChips(randomFoodChips(seed));
      setAttrs(provider.reroll());
      setPhase('result');
    }, 700);
  };

  return (
    <BottomSheet
      visible={visible}
      title="Food photo"
      subtitle="Capture or skip — MVP uses simulated attributes, not a real food model."
      onClose={onClose}
      disclaimer="Attributes are simulated until the on-device food model ships."
      footer={
        phase === 'result' && attrs ? (
          <PrimaryButton
            label="Apply to world"
            onPress={() => {
              onApply(attrs, chips);
              onClose();
            }}
          />
        ) : null
      }
    >
      {phase === 'idle' ? (
        <View style={styles.actions}>
          <View style={styles.preview}>
            <Text style={styles.previewText}>Photo preview</Text>
            <Text style={styles.previewHint}>Optional — skip straight to analyze</Text>
          </View>
          <PrimaryButton
            label="Use sample / skip to analyze"
            onPress={runMockAnalyze}
            accessibilityHint="Runs mock food analysis with RandomAttributeProvider"
          />
          <PrimaryButton
            label="Pick photo (optional)"
            variant="secondary"
            onPress={runMockAnalyze}
            accessibilityHint="MVP mock — same as skip; no camera permission required"
          />
        </View>
      ) : null}

      {phase === 'analyzing' ? (
        <View style={styles.center}>
          <Text style={styles.analyzing}>Analyzing…</Text>
          <Text style={styles.hint}>Generating simulated food attributes</Text>
        </View>
      ) : null}

      {phase === 'result' && attrs ? (
        <View style={styles.result}>
          <Text style={styles.section}>Detected (simulated)</Text>
          <View style={styles.chips}>
            {chips.map((chip) => (
              <View key={chip} style={styles.chip}>
                <Text style={styles.chipText}>{chip}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.section}>Attribute numbers</Text>
          {(Object.keys(attrs) as (keyof AttributeVector)[]).map((key) => (
            <View key={key} style={styles.attrRow}>
              <Text style={styles.attrLabel}>{formatAttributeLabel(key)}</Text>
              <Text style={styles.attrValue}>{attrs[key].toFixed(2)}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  actions: {
    gap: spacing.md,
  },
  preview: {
    minHeight: 120,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(47, 107, 79, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(168, 201, 107, 0.12)',
    gap: 4,
  },
  previewText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 15,
    color: colors.moss,
  },
  previewHint: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.ash,
  },
  center: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    gap: 8,
  },
  analyzing: {
    fontFamily: fonts.displaySoft,
    fontSize: 20,
    color: colors.ink,
  },
  hint: {
    fontFamily: fonts.body,
    fontSize: 13,
    color: colors.deep,
  },
  result: {
    gap: spacing.sm,
  },
  section: {
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    color: colors.ink,
    marginTop: spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(58, 139, 184, 0.15)',
  },
  chipText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    color: colors.deep,
  },
  attrRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  attrLabel: {
    fontFamily: fonts.body,
    fontSize: 14,
    color: colors.ink,
  },
  attrValue: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    color: colors.moss,
    fontVariant: ['tabular-nums'],
  },
});
