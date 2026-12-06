import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { MAX_FOODS_PER_MEAL, searchFoods, type CatalogFood } from '../../meals/foodCatalog';
import { colors, fonts, radii, touch } from '../../theme/tokens';

type Props = {
  query: string;
  onQueryChange: (text: string) => void;
  selectedIds: readonly string[];
  onToggle: (food: CatalogFood) => void;
  inputLabel: string;
  placeholder: string;
  /** Heading above the list when the search box is empty. */
  emptyQueryHeading?: string;
  /** Rendered between the search box and the list, e.g. what the entry will count as. */
  children?: ReactNode;
};

/**
 * Search-and-pick food list. Choosing a food is the only way a player says
 * what a meal was; there are no attribute values to edit.
 */
export function FoodPicker({
  query,
  onQueryChange,
  selectedIds,
  onToggle,
  inputLabel,
  placeholder,
  emptyQueryHeading = 'COMMON FOODS',
  children,
}: Props) {
  const trimmed = query.trim();
  const results = searchFoods(trimmed, 6);
  const atLimit = selectedIds.length >= MAX_FOODS_PER_MEAL;

  return (
    <View style={styles.root}>
      <TextInput
        value={query}
        onChangeText={(text) => onQueryChange(text.slice(0, 80))}
        placeholder={placeholder}
        placeholderTextColor={colors.ash}
        maxLength={80}
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel={inputLabel}
        style={styles.input}
      />

      {children}

      <Text style={styles.heading}>
        {trimmed.length === 0 ? emptyQueryHeading : 'MATCHING FOODS'}
      </Text>

      {results.length === 0 ? (
        <Text style={styles.noMatch}>
          No food in the list matches that yet. Try a simpler word, like “chicken” or “rice”.
        </Text>
      ) : (
        <View style={styles.list}>
          {results.map((food) => {
            const selected = selectedIds.includes(food.id);
            const disabled = !selected && atLimit;
            return (
              <Pressable
                key={food.id}
                onPress={() => onToggle(food)}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled }}
                accessibilityLabel={`${selected ? 'Remove' : 'Choose'} ${food.name}`}
                style={({ pressed }) => [
                  styles.row,
                  selected && styles.rowSelected,
                  disabled && styles.rowDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.rowName, selected && styles.rowNameSelected]}>
                  {food.name}
                </Text>
                <Text style={[styles.rowMark, selected && styles.rowNameSelected]}>
                  {selected ? '✓ Chosen' : 'Choose'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 10,
  },
  input: {
    minHeight: touch.min + 4,
    borderRadius: radii.sm,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: 'rgba(47, 107, 79, 0.28)',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.body,
    fontSize: 15,
    color: colors.ink,
  },
  heading: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 1.1,
    color: colors.ash,
    marginTop: 2,
  },
  noMatch: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18.5,
    color: colors.ash,
  },
  list: {
    gap: 6,
  },
  row: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.sm,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  rowSelected: {
    backgroundColor: colors.moss,
    borderColor: colors.moss,
  },
  rowDisabled: {
    opacity: 0.45,
  },
  rowName: {
    flex: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    color: colors.ink,
  },
  rowNameSelected: {
    color: colors.mist,
  },
  rowMark: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12.5,
    color: colors.moss,
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.985 }],
  },
});
