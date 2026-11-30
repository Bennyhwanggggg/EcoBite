import { useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
} from 'react-native';

import {
  buildDietImpactPreview,
  findMatchingPreset,
  normalizeDiet,
  sanitizeMealLabel,
  setFoodGroupShare,
} from '../../attributes/diet';
import {
  DIET_PRESETS,
  DIET_PRESET_ORDER,
  FOOD_GROUPS,
  type DietPresetId,
  type DietShares,
} from '../../attributes/types';
import { colors, fonts, radii, touch } from '../../theme/tokens';
import {
  FoodGroupGlyph,
  LeafPairIcon,
  SproutCrestIcon,
  VolcanoIcon,
  WaterDropIcon,
} from '../Icons';
import { PrimaryButton } from '../PrimaryButton';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  diet: DietShares;
  initialMealNote?: string;
  onClose: () => void;
  onApply: (diet: DietShares, mealNote?: string) => void;
};

type TrackSliderProps = {
  value: number;
  accent: string;
  label: string;
  onChange: (share: number) => void;
};

function DietTrackSlider({ value, accent, label, onChange }: TrackSliderProps) {
  const widthRef = useRef(240);
  const safeVal = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.2;
  const pct = Math.round(safeVal * 100);

  const handleTouch = (evt: GestureResponderEvent) => {
    const x = evt?.nativeEvent?.locationX;
    if (typeof x !== 'number' || !Number.isFinite(x)) return;
    const w = Math.max(widthRef.current, 1);
    const ratio = Math.min(0.92, Math.max(0.02, x / w));
    onChange(ratio);
  };

  return (
    <View style={styles.sliderRow}>
      <Pressable
        onPress={() => onChange(safeVal - 0.05)}
        style={({ pressed }) => [styles.stepBtn, pressed && styles.stepPressed]}
        accessibilityRole="button"
        accessibilityLabel={`Decrease ${label}`}
      >
        <Text style={styles.stepText}>−</Text>
      </Pressable>

      <View
        style={styles.trackTouchArea}
        onLayout={(e) => {
          const layoutW = e?.nativeEvent?.layout?.width;
          widthRef.current =
            typeof layoutW === 'number' && Number.isFinite(layoutW) && layoutW > 0
              ? layoutW
              : 240;
        }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={handleTouch}
        onResponderMove={handleTouch}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${label} slider, ${pct} percent`}
      >
        <View style={styles.trackBg}>
          <View
            style={[
              styles.trackFill,
              { width: `${pct}%`, backgroundColor: accent },
            ]}
          />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              left: `${Math.min(96, Math.max(4, pct))}%`,
              borderColor: accent,
            },
          ]}
        >
          <View style={[styles.thumbCore, { backgroundColor: accent }]} />
        </View>
      </View>

      <Pressable
        onPress={() => onChange(safeVal + 0.05)}
        style={({ pressed }) => [styles.stepBtn, pressed && styles.stepPressed]}
        accessibilityRole="button"
        accessibilityLabel={`Increase ${label}`}
      >
        <Text style={styles.stepText}>+</Text>
      </Pressable>
    </View>
  );
}

export function DietSheet({
  visible,
  diet,
  initialMealNote = '',
  onClose,
  onApply,
}: Props) {
  const [draft, setDraft] = useState<DietShares>(() => normalizeDiet(diet));
  const [mealNote, setMealNote] = useState<string>(() =>
    sanitizeMealLabel(initialMealNote),
  );
  const appliedRef = useRef(false);

  const activePreset = findMatchingPreset(draft);
  const impactBadges = buildDietImpactPreview(draft);

  const updateGroup = (key: keyof DietShares, nextValue: number) => {
    setDraft((prev) => setFoodGroupShare(prev, key, nextValue));
  };

  const selectPreset = (id: DietPresetId) => {
    setDraft(normalizeDiet(DIET_PRESETS[id].shares));
  };

  return (
    <BottomSheet
      visible={visible}
      title="Diet"
      subtitle="Move the sliders or tap a preset to set how much of each food group shapes your diet."
      onClose={onClose}
      footer={
        <PrimaryButton
          label="Apply Diet"
          leadingIcon={<LeafPairIcon size={18} color={colors.mist} />}
          onPress={() => {
            if (appliedRef.current) return;
            appliedRef.current = true;
            onApply(normalizeDiet(draft), sanitizeMealLabel(mealNote));
            onClose();
          }}
        />
      }
    >
      {/* Presets section */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionCaps}>PRESETS</Text>
        <View style={styles.presetsWrap}>
          {DIET_PRESET_ORDER.map((id) => {
            const selected = activePreset === id;
            return (
              <Pressable
                key={id}
                onPress={() => selectPreset(id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Preset ${DIET_PRESETS[id].label}`}
                style={({ pressed }) => [
                  styles.presetPill,
                  selected && styles.presetPillActive,
                  pressed && styles.stepPressed,
                ]}
              >
                <SproutCrestIcon
                  size={14}
                  color={selected ? colors.mist : colors.moss}
                />
                <Text
                  style={[
                    styles.presetText,
                    selected && styles.presetTextActive,
                  ]}
                >
                  {DIET_PRESETS[id].label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Immediate ecological impact preview badges */}
      <View style={styles.impactCard}>
        <Text style={styles.sectionCaps}>ECOLOGICAL IMPACT PREVIEW</Text>
        <View style={styles.impactGrid}>
          {impactBadges.map((b) => {
            const toneColor = b.favorable ? colors.moss : colors.lava;
            const toneBg = b.favorable
              ? 'rgba(95, 168, 107, 0.14)'
              : 'rgba(196, 90, 42, 0.13)';
            return (
              <View
                key={b.id}
                style={[styles.impactBadge, { backgroundColor: toneBg }]}
              >
                <View style={styles.impactTop}>
                  {b.id === 'water' ? (
                    <WaterDropIcon size={13} color={colors.water} />
                  ) : b.id === 'lava' ? (
                    <VolcanoIcon size={13} color={toneColor} />
                  ) : (
                    <SproutCrestIcon size={13} color={toneColor} />
                  )}
                  <Text style={styles.impactLabel}>{b.label}</Text>
                </View>
                <Text style={[styles.impactValue, { color: toneColor }]}>
                  {b.level} · {b.scorePct}%
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* Five food-group track slider cards */}
      <View style={styles.groupsStack}>
        {FOOD_GROUPS.map(({ key, label, subtitle, accent }) => {
          const val = draft[key];
          const pct = Math.round(val * 100);
          return (
            <View key={key} style={styles.groupCard}>
              <View style={styles.groupHeader}>
                <View
                  style={[
                    styles.groupIconCircle,
                    { backgroundColor: `${accent}18`, borderColor: `${accent}36` },
                  ]}
                >
                  <FoodGroupGlyph group={key} size={18} color={accent} />
                </View>

                <View style={styles.groupTitleCol}>
                  <Text style={styles.groupLabel}>{label}</Text>
                  <Text style={styles.groupSubtitle}>{subtitle}</Text>
                </View>

                <View style={styles.groupMetricsCol}>
                  <Text style={[styles.pctText, { color: accent }]}>{pct}%</Text>
                  <Text style={styles.fractionText}>{pct} / 100</Text>
                </View>
              </View>

              <DietTrackSlider
                value={val}
                accent={accent}
                label={label}
                onChange={(nextShare) => updateGroup(key, nextShare)}
              />
            </View>
          );
        })}
      </View>

      {/* Optional custom meal note */}
      <View style={styles.noteCard}>
        <Text style={styles.sectionCaps}>CUSTOM MEAL NOTE (OPTIONAL)</Text>
        <TextInput
          value={mealNote}
          onChangeText={(txt) => setMealNote(txt.slice(0, 200))}
          placeholder="e.g. Roasted chickpea & greens bowl"
          placeholderTextColor={colors.ash}
          maxLength={200}
          accessibilityLabel="Custom meal note"
          style={styles.noteInput}
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  noteCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 6,
  },
  noteInput: {
    minHeight: touch.min,
    borderRadius: radii.sm,
    backgroundColor: colors.mist,
    borderWidth: 1,
    borderColor: 'rgba(47, 107, 79, 0.2)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: fonts.body,
    fontSize: 14,
    color: colors.ink,
  },
  sectionBlock: {
    gap: 8,
  },
  sectionCaps: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 1.1,
    color: colors.ash,
  },
  presetsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetPill: {
    minHeight: touch.min - 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: 'rgba(47, 107, 79, 0.22)',
  },
  presetPillActive: {
    backgroundColor: colors.moss,
    borderColor: colors.moss,
  },
  presetText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    color: colors.moss,
  },
  presetTextActive: {
    color: colors.mist,
  },
  impactCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
  },
  impactGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  impactBadge: {
    width: '48%',
    flexGrow: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radii.sm,
    gap: 3,
  },
  impactTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  impactLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11.5,
    color: colors.ink,
  },
  impactValue: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  groupsStack: {
    gap: 10,
  },
  groupCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 10,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  groupIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupTitleCol: {
    flex: 1,
    gap: 1,
  },
  groupLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 14.5,
    color: colors.ink,
  },
  groupSubtitle: {
    fontFamily: fonts.body,
    fontSize: 11.5,
    color: colors.ash,
  },
  groupMetricsCol: {
    alignItems: 'flex-end',
  },
  pctText: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  fractionText: {
    fontFamily: fonts.body,
    fontSize: 11,
    color: colors.ash,
    fontVariant: ['tabular-nums'],
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  trackTouchArea: {
    flex: 1,
    height: touch.min,
    justifyContent: 'center',
  },
  trackBg: {
    height: 10,
    borderRadius: 5,
    backgroundColor: 'rgba(92, 83, 76, 0.14)',
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: 5,
  },
  thumb: {
    position: 'absolute',
    marginLeft: -11,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.card,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 3,
    elevation: 3,
  },
  thumbCore: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  stepBtn: {
    width: touch.min,
    height: touch.min,
    borderRadius: radii.sm,
    backgroundColor: colors.mist,
    borderWidth: 1,
    borderColor: 'rgba(47, 107, 79, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.96 }],
  },
  stepText: {
    fontFamily: fonts.bodyBold,
    fontSize: 20,
    lineHeight: 22,
    color: colors.moss,
  },
});
