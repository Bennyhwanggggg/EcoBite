import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { MAX_FOODS_PER_MEAL, searchFoods, type CatalogFood } from '../../meals/foodCatalog';
import { spacing } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { CheckIcon } from '../Icons';
import { AppText, ListRow, SectionLabel, TextField } from '../kit';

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
  const { colors } = useTheme();
  const trimmed = query.trim();
  const results = searchFoods(trimmed, 6);
  const atLimit = selectedIds.length >= MAX_FOODS_PER_MEAL;

  return (
    <View style={styles.root}>
      <TextField
        value={query}
        onChangeText={(text) => onQueryChange(text.slice(0, 80))}
        placeholder={placeholder}
        maxLength={80}
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel={inputLabel}
      />

      {children}

      <SectionLabel>{trimmed.length === 0 ? emptyQueryHeading : 'MATCHING FOODS'}</SectionLabel>

      {results.length === 0 ? (
        <AppText variant="body" tone="secondary">
          No food in the list matches that yet. Try a simpler word, like “chicken” or “rice”.
        </AppText>
      ) : (
        <View style={styles.list}>
          {results.map((food) => {
            const selected = selectedIds.includes(food.id);
            return (
              <ListRow
                key={food.id}
                variant="boxed"
                title={food.name}
                onPress={() => onToggle(food)}
                selected={selected}
                disabled={!selected && atLimit}
                accessibilityLabel={`${selected ? 'Remove' : 'Choose'} ${food.name}`}
                trailing={
                  <View style={styles.mark}>
                    {selected ? <CheckIcon color={colors.selected.label} /> : null}
                    <AppText variant="captionStrong" tone={selected ? 'inverse' : 'action'}>
                      {selected ? 'Chosen' : 'Choose'}
                    </AppText>
                  </View>
                }
              />
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.md,
  },
  list: {
    gap: spacing.sm,
  },
  mark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
});
