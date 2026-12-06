import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  buildEnvironmentSummary,
  buildMealHistoryRows,
} from '../../meals/mealHistoryModel';
import type { LegacyBaseline, MealRecord } from '../../meals/types';
import { colors, fonts, radii, touch } from '../../theme/tokens';
import {
  CameraShutterIcon,
  PencilNoteIcon,
  SproutCrestIcon,
  VolcanoIcon,
  WaterDropIcon,
} from '../Icons';
import { ImpactChips } from '../meals/ImpactChips';
import { PrimaryButton } from '../PrimaryButton';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  meals: readonly MealRecord[];
  legacyBaseline: LegacyBaseline | null;
  /** Injected in tests; defaults to the device clock. */
  nowMs?: number;
  onClose: () => void;
  onScanMeal: () => void;
  onEnterMeal: () => void;
  onCorrectMeal: (mealId: string) => void;
  onRemoveMeal: (mealId: string) => void;
};

/**
 * Meal history. The world follows these records and nothing else: there are
 * no sliders or presets here, only the meals and what each one did.
 */
export function MealHistorySheet({
  visible,
  meals,
  legacyBaseline,
  nowMs,
  onClose,
  onScanMeal,
  onEnterMeal,
  onCorrectMeal,
  onRemoveMeal,
}: Props) {
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [openedAt] = useState(() => Date.now());
  const now = nowMs ?? openedAt;
  const rows = buildMealHistoryRows(meals, legacyBaseline, now);
  const summary = buildEnvironmentSummary(meals, legacyBaseline, now);

  return (
    <BottomSheet
      visible={visible}
      title="Meals"
      subtitle="Your world follows what you eat. Add each meal with a photo or by typing it in."
      onClose={onClose}
      disclaimer="Effects are ecological estimates from the kind of food, not nutrition advice. Meals stay on this device."
      footer={
        <View style={styles.addRow}>
          <PrimaryButton
            label="Scan Meal Photo"
            leadingIcon={<CameraShutterIcon size={18} color={colors.mist} />}
            onPress={onScanMeal}
            style={styles.addButton}
            accessibilityHint="Opens the camera or photo library. Recognition runs on this device."
          />
          <PrimaryButton
            label="Enter Meal"
            variant="secondary"
            leadingIcon={<PencilNoteIcon size={18} color={colors.moss} />}
            onPress={onEnterMeal}
            style={styles.addButton}
            accessibilityHint="Type what you ate or choose it from the food list."
          />
        </View>
      }
    >
      <View style={styles.card}>
        <Text style={styles.sectionCaps}>YOUR WORLD FROM RECENT MEALS</Text>
        <View style={styles.badgeGrid}>
          {summary.badges.map((badge) => {
            const toneColor = badge.favorable ? colors.moss : colors.lava;
            return (
              <View
                key={badge.id}
                style={[
                  styles.badge,
                  {
                    backgroundColor: badge.favorable
                      ? 'rgba(95, 168, 107, 0.14)'
                      : 'rgba(196, 90, 42, 0.13)',
                  },
                ]}
                accessible
                accessibilityLabel={`${badge.label}: ${badge.level}, ${badge.scorePct} percent`}
              >
                <View style={styles.badgeTop}>
                  {badge.id === 'water' ? (
                    <WaterDropIcon size={13} color={colors.water} />
                  ) : badge.id === 'lava' ? (
                    <VolcanoIcon size={13} color={toneColor} />
                  ) : (
                    <SproutCrestIcon size={13} color={toneColor} />
                  )}
                  <Text style={styles.badgeLabel}>{badge.label}</Text>
                </View>
                <Text style={[styles.badgeValue, { color: toneColor }]}>
                  {badge.level} · {badge.scorePct}%
                </Text>
              </View>
            );
          })}
        </View>
        <Text style={styles.caption}>{summary.caption}</Text>
        {summary.legacyNote ? (
          <Text style={styles.caption}>{summary.legacyNote}</Text>
        ) : null}
      </View>

      <Text style={styles.sectionCaps}>MEAL HISTORY</Text>

      {rows.length === 0 ? (
        <View style={styles.emptyCard} accessibilityLabel="No meals logged yet">
          <View style={styles.emptyIcon}>
            <SproutCrestIcon size={26} color={colors.moss} />
          </View>
          <Text style={styles.emptyTitle}>No meals yet</Text>
          <Text style={styles.emptyBody}>
            Scan a meal photo or enter a meal below. Each one appears here with what it did to
            your land, water, wildlife, and air.
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {rows.map((row) => {
            const confirming = pendingRemoveId === row.id;
            return (
              <View key={row.id} style={styles.mealCard}>
                <View accessible accessibilityLabel={row.accessibilityLabel} style={styles.mealMain}>
                  <View style={styles.mealHeader}>
                    <Text style={styles.mealName} numberOfLines={2}>
                      {row.name}
                    </Text>
                    <View style={styles.sourcePill}>
                      <Text style={styles.sourcePillText}>{row.sourceLabel}</Text>
                    </View>
                  </View>
                  <Text style={styles.mealMeta}>
                    {row.timeLabel}
                    {row.weightPct > 0
                      ? ` · counts ${row.weightPct}% now`
                      : ' · no longer counts'}
                  </Text>
                  {row.countedAs ? (
                    <Text style={styles.mealMeta}>
                      Counted as {row.countedAs}
                      {row.isNeutralEstimate ? ' (an average, balanced meal)' : ''}
                    </Text>
                  ) : null}
                  {row.chips.length > 0 && !row.isNeutralEstimate ? (
                    <Text style={styles.mealChips}>{row.chips.join(' · ')}</Text>
                  ) : null}
                </View>

                <View style={styles.impactBlock}>
                  <Text style={styles.impactCaps}>EFFECT ON YOUR WORLD</Text>
                  <ImpactChips
                    badges={row.impactBadges}
                    emptyLabel={
                      row.isNeutralEstimate
                        ? 'No noticeable change. Choose the food to count it properly.'
                        : 'No noticeable change to your world'
                    }
                  />
                </View>

                <View style={styles.actionsRow}>
                  <Pressable
                    onPress={() => {
                      setPendingRemoveId(null);
                      onCorrectMeal(row.id);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Change food for ${row.name}`}
                    style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
                  >
                    <Text style={styles.actionText}>Change food</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      if (confirming) {
                        setPendingRemoveId(null);
                        onRemoveMeal(row.id);
                      } else {
                        setPendingRemoveId(row.id);
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={
                      confirming ? `Confirm remove ${row.name}` : `Remove ${row.name}`
                    }
                    style={({ pressed }) => [
                      styles.actionBtn,
                      confirming && styles.actionBtnDanger,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.actionText, confirming && styles.actionTextDanger]}>
                      {confirming ? 'Tap again to remove' : 'Remove'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  addRow: {
    flexDirection: 'row',
    gap: 10,
  },
  addButton: {
    flex: 1,
    paddingHorizontal: 10,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
  },
  sectionCaps: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 1.1,
    color: colors.ash,
  },
  badgeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  badge: {
    width: '48%',
    flexGrow: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radii.sm,
    gap: 3,
  },
  badgeTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  badgeLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11.5,
    color: colors.ink,
  },
  badgeValue: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  caption: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 17.5,
    color: colors.ash,
  },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    paddingVertical: 22,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
  },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(95, 168, 107, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontFamily: fonts.displaySoft,
    fontSize: 19,
    color: colors.ink,
  },
  emptyBody: {
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 19.5,
    color: colors.ash,
    textAlign: 'center',
  },
  list: {
    gap: 10,
  },
  mealCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 9,
  },
  mealMain: {
    gap: 2,
  },
  mealHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  mealName: {
    flex: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 15.5,
    color: colors.ink,
  },
  sourcePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(47, 107, 79, 0.12)',
  },
  sourcePillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    color: colors.moss,
  },
  mealMeta: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    color: colors.ash,
  },
  mealChips: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    color: colors.mossOlive,
  },
  impactBlock: {
    gap: 6,
  },
  impactCaps: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 1,
    color: colors.ash,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    minHeight: touch.min,
    paddingHorizontal: 12,
    borderRadius: radii.sm,
    backgroundColor: colors.mist,
    borderWidth: 1,
    borderColor: 'rgba(47, 107, 79, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnDanger: {
    backgroundColor: 'rgba(224, 122, 95, 0.14)',
    borderColor: colors.coral,
  },
  actionText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    color: colors.moss,
  },
  actionTextDanger: {
    color: colors.lava,
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.97 }],
  },
});
