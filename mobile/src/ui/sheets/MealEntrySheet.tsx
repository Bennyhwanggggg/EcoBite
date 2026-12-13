import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  buildCorrectedFood,
  buildManualMealDraft,
  catalogFoodNames,
  MAX_FOODS_PER_MEAL,
  type CatalogFood,
} from '../../meals/foodCatalog';
import { formatMealTime } from '../../meals/mealHistoryModel';
import { previewMealImpact } from '../../meals/mealModel';
import type { LegacyBaseline, MealDraft, MealRecord } from '../../meals/types';
import { borderWidth, spacing } from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import { CloseIcon, PencilNoteIcon } from '../Icons';
import { AppText, Button, Card, Chip, SectionLabel } from '../kit';
import { FoodPicker } from '../meals/FoodPicker';
import { ImpactChips } from '../meals/ImpactChips';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  meals: readonly MealRecord[];
  legacyBaseline: LegacyBaseline | null;
  /** When set, the sheet corrects what this logged meal was instead of adding one. */
  editingMeal?: MealRecord | null;
  onClose: () => void;
  onAddMeal: (draft: MealDraft) => void;
  onCorrectMeal: (mealId: string, foodIds: string[]) => void;
};

/**
 * Manual meal entry and meal correction. The player types what they ate or
 * chooses it from the food list; EcoBite works out the effect on the world.
 * Works fully on the device.
 */
export function MealEntrySheet({
  visible,
  meals,
  legacyBaseline,
  editingMeal = null,
  onClose,
  onAddMeal,
  onCorrectMeal,
}: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<CatalogFood[]>([]);
  const [openedAt] = useState(() => Date.now());
  const submittedRef = useRef(false);
  const correcting = editingMeal !== null;
  const pickedIds = picked.map((food) => food.id);

  const draft: MealDraft | null = correcting
    ? null
    : buildManualMealDraft({ text, pickedFoodIds: pickedIds });
  const correction = correcting ? buildCorrectedFood(pickedIds) : null;

  // Preview the effect against the history the new or corrected meal would join.
  const impact = correcting
    ? correction && editingMeal
      ? previewMealImpact(
          meals.filter((meal) => meal.at < editingMeal.at && meal.id !== editingMeal.id),
          { ...editingMeal, ...correction },
          legacyBaseline,
        )
      : null
    : draft
      ? previewMealImpact(meals, { ...draft, id: 'preview', at: openedAt }, legacyBaseline)
      : null;

  const togglePicked = (food: CatalogFood) => {
    setPicked((prev) =>
      prev.some((f) => f.id === food.id)
        ? prev.filter((f) => f.id !== food.id)
        : prev.length >= MAX_FOODS_PER_MEAL
          ? prev
          : [...prev, food],
    );
  };

  const countedNames = correcting
    ? picked.map((food) => food.name)
    : draft
      ? catalogFoodNames(draft.foods)
      : [];
  const canSubmit = correcting ? correction !== null : draft !== null;

  return (
    <BottomSheet
      visible={visible}
      title={correcting ? 'Change food' : 'Enter a meal'}
      subtitle={
        correcting
          ? 'Choose what this meal really was. The world updates from the food you pick.'
          : 'Type what you ate, or choose it from the list. EcoBite works out what it does to your world.'
      }
      onClose={onClose}
      disclaimer="Foods are matched on this device against EcoBite's built-in food list. Nothing is sent anywhere."
      footer={
        <Button
          label={correcting ? 'Save Food' : 'Add Meal'}
          disabled={!canSubmit}
          leadingIcon={PencilNoteIcon}
          onPress={() => {
            if (submittedRef.current || !canSubmit) return;
            if (correcting && editingMeal) {
              submittedRef.current = true;
              onCorrectMeal(editingMeal.id, pickedIds);
            } else if (draft) {
              submittedRef.current = true;
              onAddMeal(draft);
            }
          }}
        />
      }
    >
      {correcting && editingMeal ? (
        <Card>
          <SectionLabel>MEAL TO CORRECT</SectionLabel>
          <AppText variant="subheading">{editingMeal.name}</AppText>
          <AppText variant="body" tone="secondary">
            {formatMealTime(editingMeal.at, openedAt)} ·{' '}
            {editingMeal.source === 'photo' ? 'Photo scan' : 'Manual entry'}
          </AppText>
        </Card>
      ) : null}

      <FoodPicker
        query={text}
        onQueryChange={setText}
        selectedIds={pickedIds}
        onToggle={togglePicked}
        inputLabel={correcting ? 'Search foods' : 'What did you eat'}
        placeholder={
          correcting ? 'Search foods, e.g. lentil soup' : 'e.g. chicken curry with rice'
        }
      >
        <Card>
          <SectionLabel>
            {correcting ? 'THIS MEAL WILL COUNT AS' : 'WE WILL COUNT THIS AS'}
          </SectionLabel>
          {picked.length > 0 ? (
            <View style={styles.pickedWrap}>
              {picked.map((food) => (
                <Chip
                  key={food.id}
                  selected
                  label={food.name}
                  onPress={() => togglePicked(food)}
                  accessibilityLabel={`Remove chosen food ${food.name}`}
                  trailing={<CloseIcon size={12} color={colors.selected.label} />}
                />
              ))}
            </View>
          ) : countedNames.length > 0 ? (
            <>
              <AppText variant="subheading">{countedNames.join(' + ')}</AppText>
              <AppText variant="body" tone="secondary">
                Matched from your words. Choose a food below if that is not right.
              </AppText>
            </>
          ) : draft ? (
            <AppText variant="body" tone="secondary">
              Nothing in the food list matches “{draft.name}” yet. Choose a food below, or add it as
              a neutral estimate (an average, balanced meal) and correct it later.
            </AppText>
          ) : (
            <AppText variant="body" tone="secondary">
              {correcting
                ? 'Choose up to four foods from the list below.'
                : 'Start typing, or choose up to four foods from the list below.'}
            </AppText>
          )}

          {impact ? (
            <View style={styles.impactBlock}>
              <SectionLabel>ESTIMATED EFFECT ON YOUR WORLD</SectionLabel>
              <ImpactChips
                badges={impact.badges}
              />
              <AppText variant="caption" tone="secondary">
                Your world eases toward this gradually.
              </AppText>
            </View>
          ) : null}
        </Card>
      </FoodPicker>
    </BottomSheet>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    pickedWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    impactBlock: {
      gap: spacing.sm - 2,
      marginTop: spacing.xs,
      paddingTop: spacing.sm + 2,
      borderTopWidth: borderWidth.hairline,
      borderTopColor: colors.border.subtle,
    },
  }),
);
