import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  buildEnvironmentSummary,
  buildMealHistoryRows,
} from '../../meals/mealHistoryModel';
import type { MealNutrition } from '../../meals/nutrition';
import type { LegacyBaseline, MealRecord } from '../../meals/types';
import { spacing } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import {
  CameraShutterIcon,
  PencilNoteIcon,
  SproutCrestIcon,
  VolcanoIcon,
  WaterDropIcon,
} from '../Icons';
import { AppText, Badge, Button, Card, EmptyState, Notice, SectionLabel } from '../kit';
import { ImpactChips } from '../meals/ImpactChips';
import { MealNutritionEditor } from '../meals/MealNutritionEditor';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  meals: readonly MealRecord[];
  legacyBaseline: LegacyBaseline | null;
  /** What the meal just logged earned in the Journal, shown once at the top. */
  journalNotice?: { title: string; body: string } | null;
  /** Injected in tests; defaults to the device clock. */
  nowMs?: number;
  onClose: () => void;
  onScanMeal: () => void;
  onEnterMeal: () => void;
  onCorrectMeal: (mealId: string) => void;
  onRemoveMeal: (mealId: string) => void;
  onEditNutrition: (mealId: string, nutrition: MealNutrition | undefined) => void;
};

/**
 * Meal history. The world follows these records and nothing else: there are
 * no sliders or presets here, only the meals and what each one did.
 */
export function MealHistorySheet({
  visible,
  meals,
  legacyBaseline,
  journalNotice,
  nowMs,
  onClose,
  onScanMeal,
  onEnterMeal,
  onCorrectMeal,
  onRemoveMeal,
  onEditNutrition,
}: Props) {
  const { colors } = useTheme();
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [editingNutritionId, setEditingNutritionId] = useState<string | null>(null);
  const [showSummary, setShowSummary] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const now = nowMs ?? openedAt;
  const rows = buildMealHistoryRows(meals, legacyBaseline, now);
  const summary = showSummary ? buildEnvironmentSummary(meals, legacyBaseline, now) : null;
  const editingNutrition = meals.find((meal) => meal.id === editingNutritionId)?.nutrition;

  return (
    <BottomSheet
      visible={visible}
      title="Meal history"
      onClose={onClose}
      footer={
        <View style={styles.addRow}>
          <Button
            label="Scan Photo"
            leadingIcon={CameraShutterIcon}
            onPress={onScanMeal}
            style={styles.addButton}
            accessibilityHint="Opens the camera or photo library. Recognition runs on this device."
          />
          <Button
            label="Enter Meal"
            variant="secondary"
            leadingIcon={PencilNoteIcon}
            onPress={onEnterMeal}
            style={styles.addButton}
            accessibilityHint="Type what you ate or choose it from the food list."
          />
        </View>
      }
    >
      {journalNotice ? (
        <Notice tone="good" title={journalNotice.title} body={journalNotice.body} />
      ) : null}

      <Button
        label="World summary"
        variant="ghost"
        size="sm"
        expanded={showSummary}
        onPress={() => setShowSummary(!showSummary)}
      />
      {summary ? <Card>
        <SectionLabel>YOUR WORLD FROM RECENT MEALS</SectionLabel>
        <View style={styles.badgeGrid}>
          {summary.badges.map((badge) => {
            const tone = badge.favorable ? 'good' : 'bad';
            const iconColor = colors.tone[tone].fg;
            return (
              <Card
                key={badge.id}
                variant="inset"
                tone={tone}
                style={styles.badge}
                accessible
                accessibilityLabel={`${badge.label}: ${badge.level}, ${badge.scorePct} percent`}
              >
                <View style={styles.badgeTop}>
                  {badge.id === 'water' ? (
                    <WaterDropIcon size={14} color={iconColor} />
                  ) : badge.id === 'lava' ? (
                    <VolcanoIcon size={14} color={iconColor} />
                  ) : (
                    <SproutCrestIcon size={14} color={iconColor} />
                  )}
                  <AppText variant="captionStrong">{badge.label}</AppText>
                </View>
                <AppText variant="numeric" tone={tone}>
                  {badge.level} · {badge.scorePct}%
                </AppText>
              </Card>
            );
          })}
        </View>
        <AppText variant="caption" tone="secondary">
          {summary.caption}
        </AppText>
        {summary.legacyNote ? (
          <AppText variant="caption" tone="secondary">
            {summary.legacyNote}
          </AppText>
        ) : null}
      </Card> : null}

      {rows.length === 0 ? (
        <EmptyState
          icon={SproutCrestIcon}
          title="No meals yet"
          body="Scan a photo or enter your first meal."
          accessibilityLabel="No meals logged yet"
        />
      ) : (
        <View style={styles.list}>
          {rows.map((row) => {
            const confirming = pendingRemoveId === row.id;
            return (
              <Card key={row.id}>
                <View accessible accessibilityLabel={row.accessibilityLabel} style={styles.mealMain}>
                  <View style={styles.mealHeader}>
                    <AppText variant="subheading" numberOfLines={2} style={styles.mealName}>
                      {row.name}
                    </AppText>
                    <Badge label={row.sourceLabel} tone="neutral" />
                  </View>
                  <AppText variant="caption" tone="secondary">{row.timeLabel}</AppText>
                  {row.countedAs ? (
                    <AppText variant="caption" tone="secondary">
                      Counted as {row.countedAs}
                    </AppText>
                  ) : null}
                </View>

                <View style={styles.impactBlock}>
                  <SectionLabel>WORLD IMPACT</SectionLabel>
                  <ImpactChips badges={row.impactBadges} />
                </View>

                <View style={styles.actionsRow}>
                  <Button
                    label="Change food"
                    accessibilityLabel={`Change food for ${row.name}`}
                    variant="secondary"
                    size="sm"
                    onPress={() => {
                      setPendingRemoveId(null);
                      onCorrectMeal(row.id);
                    }}
                  />
                  <Button
                    label="Nutrition"
                    accessibilityLabel={`Edit nutrition for ${row.name}`}
                    variant="secondary"
                    size="sm"
                    expanded={editingNutritionId === row.id}
                    onPress={() => setEditingNutritionId(editingNutritionId === row.id ? null : row.id)}
                  />
                  <Button
                    label={confirming ? 'Tap again to remove' : 'Remove'}
                    accessibilityLabel={
                      confirming ? `Confirm remove ${row.name}` : `Remove ${row.name}`
                    }
                    variant={confirming ? 'danger' : 'ghost'}
                    size="sm"
                    onPress={() => {
                      if (confirming) {
                        setPendingRemoveId(null);
                        if (editingNutritionId === row.id) setEditingNutritionId(null);
                        onRemoveMeal(row.id);
                      } else {
                        setPendingRemoveId(row.id);
                      }
                    }}
                  />
                </View>
                {editingNutritionId === row.id ? (
                  <MealNutritionEditor
                    key={row.id}
                    nutrition={editingNutrition}
                    onCancel={() => setEditingNutritionId(null)}
                    onSave={(nutrition) => {
                      onEditNutrition(row.id, nutrition);
                      setEditingNutritionId(null);
                    }}
                  />
                ) : null}
              </Card>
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
    gap: spacing.sm,
  },
  addButton: {
    flex: 1,
    paddingHorizontal: spacing.sm,
  },
  badgeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  badge: {
    width: '48%',
    flexGrow: 1,
  },
  badgeTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  list: {
    gap: spacing.md,
  },
  mealMain: {
    gap: spacing.xxs,
  },
  mealHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  mealName: {
    flex: 1,
  },
  impactBlock: {
    gap: spacing.sm - 2,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
});
