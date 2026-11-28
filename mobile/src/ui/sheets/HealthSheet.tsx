import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { formatAttributeLabel, RandomAttributeProvider } from '../../attributes/random';
import type { AttributeVector } from '../../attributes/types';
import { colors, fonts, spacing } from '../../theme/tokens';
import { PrimaryButton } from '../PrimaryButton';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  onClose: () => void;
  onApply: (attrs: AttributeVector) => void;
};

export function HealthSheet({ visible, onClose, onApply }: Props) {
  const [attrs, setAttrs] = useState<AttributeVector | null>(null);

  const generate = () => {
    setAttrs(new RandomAttributeProvider('health', Date.now()).reroll());
  };

  return (
    <BottomSheet
      visible={visible}
      title="Health & exercise"
      subtitle="Exercise influence on the biosphere — simulated until Health connects."
      onClose={onClose}
      disclaimer="Values are simulated until Apple Health / Health Connect ships. Not medical advice."
      footer={
        attrs ? (
          <PrimaryButton
            label="Apply to world"
            onPress={() => {
              onApply(attrs);
              onClose();
            }}
          />
        ) : null
      }
    >
      <View style={styles.glyphs}>
        <View style={styles.glyphCard}>
          <View style={[styles.glyphMark, { backgroundColor: colors.water }]} />
          <Text style={styles.glyphLabel}>Activity</Text>
        </View>
        <View style={styles.glyphCard}>
          <View style={[styles.glyphMark, { backgroundColor: colors.leaf }]} />
          <Text style={styles.glyphLabel}>Recovery</Text>
        </View>
      </View>

      <PrimaryButton
        label="Generate exercise attributes"
        onPress={generate}
        accessibilityHint="Creates random exercise-derived attributes via RandomAttributeProvider"
      />

      <PrimaryButton
        label="Connect Health — Coming later"
        variant="secondary"
        disabled
        onPress={() => undefined}
      />

      {attrs ? (
        <View style={styles.result}>
          <Text style={styles.section}>Simulated readout</Text>
          {(Object.keys(attrs) as (keyof AttributeVector)[]).map((key) => (
            <View key={key} style={styles.attrRow}>
              <Text style={styles.attrLabel}>{formatAttributeLabel(key)}</Text>
              <Text style={styles.attrValue}>{attrs[key].toFixed(2)}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.idle}>
          Generate a mock activity vector to nudge energy and recovery in the world.
        </Text>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  glyphs: {
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  glyphCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  glyphMark: {
    width: 14,
    height: 14,
    borderRadius: 4,
  },
  glyphLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    color: colors.deep,
  },
  result: {
    gap: 4,
    marginTop: spacing.sm,
  },
  section: {
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    color: colors.ink,
    marginBottom: 4,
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
  idle: {
    fontFamily: fonts.body,
    fontSize: 13,
    color: colors.ash,
    lineHeight: 18,
  },
});
