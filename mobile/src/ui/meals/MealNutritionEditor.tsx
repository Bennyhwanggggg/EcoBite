import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  MAX_NUTRIENT_VALUE,
  NUTRIENT_FIELDS,
  sanitizeMealNutrition,
  type MealNutrition,
} from '../../meals/nutrition';
import { spacing } from '../../theme';
import { AppText, Button, Card, TextField } from '../kit';

type Props = {
  nutrition?: MealNutrition;
  onSave: (nutrition: MealNutrition | undefined) => void;
  onCancel: () => void;
};

export function MealNutritionEditor({ nutrition, onSave, onCancel }: Props) {
  const [values, setValues] = useState(() =>
    NUTRIENT_FIELDS.map(({ key }) => String(nutrition?.[key] ?? '')),
  );
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const next: MealNutrition = {};
    for (const [index, { key, label }] of NUTRIENT_FIELDS.entries()) {
      const text = values[index].trim().replace(',', '.');
      if (!text) continue;
      const value = Number(text);
      if (!/^\d+(\.\d{0,2})?$/.test(text) || value > MAX_NUTRIENT_VALUE) {
        setError(`Enter a number from 0 to 99,999 for ${label}, or leave it blank.`);
        return;
      }
      next[key] = value;
    }
    onSave(sanitizeMealNutrition(next));
  };

  return (
    <Card variant="inset">
      <AppText variant="caption" tone="secondary">
        Amounts for the whole meal. Leave unknown values blank.
      </AppText>
      <View style={styles.fields}>
        {NUTRIENT_FIELDS.map(({ key, label }, index) => (
          <View key={key} style={styles.field}>
            <AppText variant="captionStrong">{label}</AppText>
            <TextField
              value={values[index]}
              onChangeText={(value) => {
                setValues((current) => current.map((text, i) => (i === index ? value : text)));
                setError(null);
              }}
              accessibilityLabel={label}
              inputMode="decimal"
              maxLength={8}
            />
          </View>
        ))}
      </View>
      {error ? <AppText tone="bad" accessibilityRole="alert">{error}</AppText> : null}
      <View style={styles.actions}>
        <Button label="Save nutrition" size="sm" onPress={save} />
        <Button label="Cancel" variant="ghost" size="sm" onPress={onCancel} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  field: { flexGrow: 1, width: '46%', gap: spacing.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
