import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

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
import { colors, fonts, radii, touch } from '../../theme/tokens';
import { PencilNoteIcon } from '../Icons';
import { FoodPicker } from '../meals/FoodPicker';
import { ImpactChips } from '../meals/ImpactChips';
import { PrimaryButton } from '../PrimaryButton';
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
        <PrimaryButton
          label={correcting ? 'Save Food' : 'Add Meal'}
          disabled={!canSubmit}
          leadingIcon={<PencilNoteIcon size={18} color={colors.mist} />}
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
        <View style={styles.card}>
          <Text style={styles.sectionCaps}>MEAL TO CORRECT</Text>
          <Text style={styles.mealName}>{editingMeal.name}</Text>
          <Text style={styles.body}>
            {formatMealTime(editingMeal.at, openedAt)} ·{' '}
            {editingMeal.source === 'photo' ? 'Photo scan' : 'Manual entry'}
          </Text>
        </View>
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
        <View style={styles.card}>
          <Text style={styles.sectionCaps}>
            {correcting ? 'THIS MEAL WILL COUNT AS' : 'WE WILL COUNT THIS AS'}
          </Text>
          {picked.length > 0 ? (
            <View style={styles.pickedWrap}>
              {picked.map((food) => (
                <Pressable
                  key={food.id}
                  onPress={() => togglePicked(food)}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove chosen food ${food.name}`}
                  style={({ pressed }) => [styles.pickedChip, pressed && styles.pressed]}
                >
                  <Text style={styles.pickedChipText}>{food.name}</Text>
                  <Text style={styles.pickedChipX}>×</Text>
                </Pressable>
              ))}
            </View>
          ) : countedNames.length > 0 ? (
            <>
              <Text style={styles.mealName}>{countedNames.join(' + ')}</Text>
              <Text style={styles.body}>
                Matched from your words. Choose a food below if that is not right.
              </Text>
            </>
          ) : draft ? (
            <Text style={styles.body}>
              Nothing in the food list matches “{draft.name}” yet. Choose a food below, or add it as
              a neutral estimate (an average, balanced meal) and correct it later.
            </Text>
          ) : (
            <Text style={styles.body}>
              {correcting
                ? 'Choose up to four foods from the list below.'
                : 'Start typing, or choose up to four foods from the list below.'}
            </Text>
          )}

          {impact ? (
            <View style={styles.impactBlock}>
              <Text style={styles.impactCaps}>ESTIMATED EFFECT ON YOUR WORLD</Text>
              <ImpactChips
                badges={impact.badges}
              />
              <Text style={styles.footnote}>Your world eases toward this gradually.</Text>
            </View>
          ) : null}
        </View>
      </FoodPicker>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 7,
  },
  sectionCaps: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 1.1,
    color: colors.ash,
  },
  mealName: {
    fontFamily: fonts.bodyBold,
    fontSize: 15.5,
    color: colors.ink,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18.5,
    color: colors.ash,
  },
  pickedWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  pickedChip: {
    minHeight: touch.min - 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    backgroundColor: colors.moss,
  },
  pickedChipText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    color: colors.mist,
  },
  pickedChipX: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: 'rgba(242, 246, 243, 0.8)',
  },
  impactBlock: {
    gap: 6,
    marginTop: 4,
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(47, 107, 79, 0.18)',
  },
  impactCaps: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 1,
    color: colors.ash,
  },
  footnote: {
    fontFamily: fonts.body,
    fontSize: 11.5,
    color: colors.ash,
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.97 }],
  },
});
