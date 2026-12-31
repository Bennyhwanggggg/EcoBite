import { useRef, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';

import { defaultFoodScanAdapter, type FoodScanAdapter } from '../../adapters/foodScanAdapter';
import { buildCorrectedFood, MAX_FOODS_PER_MEAL, type CatalogFood } from '../../meals/foodCatalog';
import { previewMealImpact } from '../../meals/mealModel';
import type { MealNutrition } from '../../meals/nutrition';
import type { LegacyBaseline, MealDraft, MealRecord } from '../../meals/types';
import { radii, spacing } from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import { CameraShutterIcon } from '../Icons';
import { AppText, Button, Card, Notice, SectionLabel } from '../kit';
import { FoodPicker } from '../meals/FoodPicker';
import { ImpactChips } from '../meals/ImpactChips';
import { MealNutritionEditor } from '../meals/MealNutritionEditor';
import { pickMealPhoto, useMealPhotoScan, type PickMealPhoto } from '../meals/useMealPhotoScan';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  meals: readonly MealRecord[];
  legacyBaseline: LegacyBaseline | null;
  onClose: () => void;
  onLogMeal: (draft: MealDraft) => void;
  onEnterManually: () => void;
  adapter?: FoodScanAdapter;
  pickPhoto?: PickMealPhoto;
};

export function FoodSheet({ visible, ...props }: Props) {
  return visible ? <MealPhotoSheet {...props} /> : null;
}

function MealPhotoSheet({
  meals,
  legacyBaseline,
  onClose,
  onLogMeal,
  onEnterManually,
  adapter = defaultFoodScanAdapter,
  pickPhoto = pickMealPhoto,
}: Omit<Props, 'visible'>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { scan, picking, error, start } = useMealPhotoScan(adapter, pickPhoto);
  const savedRef = useRef(false);
  const [showSources, setShowSources] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [panel, setPanel] = useState<'food' | 'nutrition' | null>(null);
  const [query, setQuery] = useState('');
  const [foods, setFoods] = useState<CatalogFood[]>([]);
  const [nutrition, setNutrition] = useState<MealNutrition>();
  const analyzing = scan.status === 'analyzing';
  const ids = foods.map((food) => food.id);
  const correction = buildCorrectedFood(ids);
  const draft = scan.status === 'review'
    ? { ...scan.draft, ...correction, confidence: correction ? undefined : scan.draft.confidence, nutrition }
    : null;
  const needsChoice = scan.status === 'review' && draft?.match === 'neutral' && scan.suggestions.length > 0;
  const showSuggestions = panel !== 'nutrition' && (needsChoice || (panel === 'food' && !query.trim()));
  const selectPhoto = (source: 'camera' | 'library') => void start(source, () => {
    setShowSources(false);
    setPanel(null);
    setQuery('');
    setFoods([]);
    setNutrition(undefined);
  });

  return (
    <BottomSheet
      visible
      title={scan.status === 'review' ? 'Review meal' : 'Scan a meal'}
      closeLabel="History"
      onClose={onClose}
      footer={draft ? (
        <Button
          label="Save to Meal History"
          disabled={picking || needsChoice || panel === 'nutrition'}
          onPress={() => {
            if (savedRef.current) return;
            savedRef.current = true;
            onLogMeal(draft);
          }}
        />
      ) : undefined}
    >
      {scan.status !== 'idle' ? (
        <Image
          key={scan.photo.uri}
          accessible
          accessibilityLabel="Selected meal photo"
          source={{ uri: scan.photo.uri }}
          resizeMode="contain"
          style={styles.photo}
        />
      ) : null}
      {analyzing ? (
        <Card>
          <View style={styles.row} accessible accessibilityState={{ busy: true }}>
            <ActivityIndicator color={colors.tone.good.fg} />
            <AppText variant="subheading" accessibilityLiveRegion="polite">Analyzing your meal…</AppText>
          </View>
        </Card>
      ) : null}
      {error ? <Notice alert tone="warn" {...error} /> : null}
      {scan.status === 'review' && draft ? (
        <Card>
          <AppText variant="heading" accessibilityLiveRegion="polite">
            {needsChoice ? 'Which dish?' : draft.name}
          </AppText>
          {draft.match === 'neutral' && !scan.suggestions.length && scan.notice ? <AppText variant="caption" tone="secondary">{scan.notice}</AppText> : null}
          {showSuggestions && scan.suggestions.length > 0 ? (
            <View style={styles.actions}>
              {scan.suggestions.filter((food) => !draft.foods.includes(food.id)).map((food) => (
                <Button
                  key={food.id}
                  label={food.name}
                  accessibilityLabel={`Use suggestion ${food.name}`}
                  variant="secondary"
                  size="sm"
                  onPress={() => {
                    setFoods([food]);
                    setQuery('');
                    setPanel(null);
                  }}
                />
              ))}
            </View>
          ) : null}
          {!needsChoice ? (
            <>
              <SectionLabel>WORLD IMPACT</SectionLabel>
              <ImpactChips badges={previewMealImpact(meals, { ...draft, id: 'preview', at: scan.at }, legacyBaseline).badges} />
            </>
          ) : null}
          <View style={styles.actions}>
            <Button label="Change food" variant="secondary" size="sm" expanded={panel === 'food'} onPress={() => setPanel(panel === 'food' ? null : 'food')} />
            <Button label="Edit nutrition" variant="secondary" size="sm" expanded={panel === 'nutrition'} onPress={() => setPanel(panel === 'nutrition' ? null : 'nutrition')} />
          </View>
          {panel === 'food' ? (
            <FoodPicker
              query={query}
              onQueryChange={setQuery}
              selectedIds={ids}
              onToggle={(food) => setFoods((current) =>
                current.some((item) => item.id === food.id)
                  ? current.filter((item) => item.id !== food.id)
                  : [...current, food].slice(0, MAX_FOODS_PER_MEAL)
              )}
              inputLabel="Search foods to correct this scan"
              placeholder="Search foods"
            />
          ) : null}
          {panel === 'nutrition' ? (
            <MealNutritionEditor
              nutrition={nutrition}
              onCancel={() => setPanel(null)}
              onSave={(next) => {
                setNutrition(next);
                setPanel(null);
              }}
            />
          ) : null}
        </Card>
      ) : null}
      {!analyzing && (scan.status === 'idle' || showSources) ? (
        <View style={styles.row}>
          <Button label="Take photo" leadingIcon={CameraShutterIcon} onPress={() => selectPhoto('camera')} disabled={picking} style={styles.source} />
          <Button label="Choose photo" variant="secondary" onPress={() => selectPhoto('library')} disabled={picking} style={styles.source} />
        </View>
      ) : null}
      {scan.status === 'review' ? (
        <Button label="Change photo" variant="ghost" size="sm" expanded={showSources} onPress={() => setShowSources(!showSources)} />
      ) : scan.status === 'idle' ? (
        <Button label="Enter manually" variant="ghost" size="sm" onPress={onEnterManually} disabled={picking} />
      ) : null}
      {scan.status === 'idle' ? (
        <>
          <Button label="Photo privacy" variant="ghost" size="sm" expanded={showPrivacy} onPress={() => setShowPrivacy(!showPrivacy)} />
          {showPrivacy ? <AppText variant="caption" tone="secondary">Photos are processed on this device. Only meal details are saved in History.</AppText> : null}
        </>
      ) : null}
    </BottomSheet>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  photo: {
    width: '100%',
    aspectRatio: 16 / 10,
    borderRadius: radii.md,
    backgroundColor: colors.surface.inset,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  source: { flex: 1, paddingHorizontal: spacing.sm },
}));
