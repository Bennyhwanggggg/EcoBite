import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { normalizeDiet } from '../../attributes/diet';
import {
  DIET_PRESETS,
  FOOD_GROUPS,
  type DietPresetId,
  type DietShares,
} from '../../attributes/types';
import { colors, fonts, spacing, touch } from '../../theme/tokens';
import { PrimaryButton } from '../PrimaryButton';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  diet: DietShares;
  onClose: () => void;
  onApply: (diet: DietShares) => void;
};

export function DietSheet({ visible, diet, onClose, onApply }: Props) {
  // Remount via key from parent when opening — local draft starts from props.
  const [draft, setDraft] = useState<DietShares>(() => normalizeDiet(diet));

  const setShare = (key: keyof DietShares, value: number) => {
    setDraft((prev) => normalizeDiet({ ...prev, [key]: Math.max(0.02, value) }));
  };

  const applyPreset = (id: DietPresetId) => {
    setDraft(normalizeDiet(DIET_PRESETS[id].shares));
  };

  return (
    <BottomSheet
      visible={visible}
      title="Diet"
      subtitle="Shift food groups — the living world responds within seconds."
      onClose={onClose}
      footer={
        <PrimaryButton
          label="Apply diet"
          onPress={() => {
            onApply(normalizeDiet(draft));
            onClose();
          }}
        />
      }
    >
      <View style={styles.presets}>
        {(Object.keys(DIET_PRESETS) as DietPresetId[]).map((id) => (
          <Pressable
            key={id}
            onPress={() => applyPreset(id)}
            style={styles.preset}
            accessibilityRole="button"
            accessibilityLabel={`Preset ${DIET_PRESETS[id].label}`}
          >
            <Text style={styles.presetText}>{DIET_PRESETS[id].label}</Text>
          </Pressable>
        ))}
      </View>

      {FOOD_GROUPS.map(({ key, label }) => {
        const value = draft[key];
        return (
          <View key={key} style={styles.row}>
            <View style={styles.rowHeader}>
              <Text style={styles.groupLabel}>{label}</Text>
              <Text style={styles.pct}>{Math.round(value * 100)}%</Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.round(value * 100)}%` }]} />
            </View>
            <View style={styles.stepper}>
              <Pressable
                onPress={() => setShare(key, value - 0.05)}
                style={styles.stepBtn}
                accessibilityRole="button"
                accessibilityLabel={`Decrease ${label}`}
              >
                <Text style={styles.stepText}>−</Text>
              </Pressable>
              <Pressable
                onPress={() => setShare(key, value + 0.05)}
                style={styles.stepBtn}
                accessibilityRole="button"
                accessibilityLabel={`Increase ${label}`}
              >
                <Text style={styles.stepText}>+</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  presets: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  preset: {
    minHeight: touch.min,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: 'rgba(47, 107, 79, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    color: colors.moss,
  },
  row: {
    gap: 8,
  },
  rowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  groupLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 15,
    color: colors.ink,
  },
  pct: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    color: colors.deep,
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 10,
    borderRadius: 5,
    backgroundColor: 'rgba(92, 83, 76, 0.15)',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    backgroundColor: colors.leaf,
    borderRadius: 5,
  },
  stepper: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  stepBtn: {
    minWidth: touch.min,
    minHeight: touch.min,
    borderRadius: 12,
    backgroundColor: colors.mist,
    borderWidth: 1,
    borderColor: 'rgba(47, 107, 79, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: {
    fontFamily: fonts.bodyBold,
    fontSize: 22,
    color: colors.moss,
    lineHeight: 24,
  },
});
