import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  buildEnvironmentSummary,
  buildMealHistoryRows,
} from '../../meals/mealHistoryModel';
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
}: Props) {
  const { colors } = useTheme();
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

      <Card>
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
      </Card>

      <SectionLabel>MEAL HISTORY</SectionLabel>

      {rows.length === 0 ? (
        <EmptyState
          icon={SproutCrestIcon}
          title="No meals yet"
          body="Scan a meal photo or enter a meal below. Each one appears here with what it did to your land, water, wildlife, and air."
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
                  <AppText variant="caption" tone="secondary">
                    {row.timeLabel}
                    {row.weightPct > 0
                      ? ` · counts ${row.weightPct}% now`
                      : ' · no longer counts'}
                  </AppText>
                  {row.countedAs ? (
                    <AppText variant="caption" tone="secondary">
                      Counted as {row.countedAs}
                      {row.isNeutralEstimate ? ' (an average, balanced meal)' : ''}
                    </AppText>
                  ) : null}
                  {row.chips.length > 0 && !row.isNeutralEstimate ? (
                    <AppText variant="captionStrong" tone="good">
                      {row.chips.join(' · ')}
                    </AppText>
                  ) : null}
                </View>

                <View style={styles.impactBlock}>
                  <SectionLabel>EFFECT ON YOUR WORLD</SectionLabel>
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
                    label={confirming ? 'Tap again to remove' : 'Remove'}
                    accessibilityLabel={
                      confirming ? `Confirm remove ${row.name}` : `Remove ${row.name}`
                    }
                    variant={confirming ? 'danger' : 'ghost'}
                    size="sm"
                    onPress={() => {
                      if (confirming) {
                        setPendingRemoveId(null);
                        onRemoveMeal(row.id);
                      } else {
                        setPendingRemoveId(row.id);
                      }
                    }}
                  />
                </View>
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
    alignItems: 'center',
    gap: spacing.sm,
  },
});
