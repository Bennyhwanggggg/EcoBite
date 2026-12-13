import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Ellipse, Path, Polygon } from 'react-native-svg';

import {
  defaultFoodScanAdapter,
  runFoodScanSafely,
  type FoodScanAdapter,
  type FoodScanSource,
} from '../../adapters/foodScanAdapter';
import { buildCorrectedFood, type CatalogFood } from '../../meals/foodCatalog';
import { previewMealImpact } from '../../meals/mealModel';
import { mealDraftFromScan } from '../../meals/scanMeal';
import type { LegacyBaseline, MealDraft, MealRecord } from '../../meals/types';
import { borderWidth, spacing, type ThemeColors } from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import { ArrowRightIcon, CameraShutterIcon, SproutCrestIcon } from '../Icons';
import {
  AppText,
  Badge,
  Button,
  Card,
  IconButton,
  ListRow,
  Notice,
  ProgressBar,
  SectionLabel,
  StatTile,
} from '../kit';
import { FoodPicker } from '../meals/FoodPicker';
import { ImpactChips } from '../meals/ImpactChips';
import { BottomSheet } from './BottomSheet';

type Phase = 'idle' | 'analyzing' | 'result' | 'permission_denied' | 'error';

type Props = {
  visible: boolean;
  meals: readonly MealRecord[];
  legacyBaseline: LegacyBaseline | null;
  onClose: () => void;
  /** Adds the scanned (or corrected) meal to the meal history. */
  onLogMeal: (draft: MealDraft) => void;
  /** Switches to manual entry when a photo is not an option. */
  onEnterManually: () => void;
  adapter?: FoodScanAdapter;
};

type FoodGroupId = keyof ThemeColors['data']['foodGroup'];

const CHIP_DESCRIPTIONS: Record<string, { detail: string; group: FoodGroupId }> = {
  'Leafy greens': { detail: 'Vegetables, herbs & greens', group: 'greens' },
  'Whole grains': { detail: 'Grains, bread, rice & pasta', group: 'grains' },
  Legumes: { detail: 'Beans, lentils & plant protein', group: 'legumes' },
  Dairy: { detail: 'Milk, cheese, yogurt & eggs', group: 'dairy' },
  Poultry: { detail: 'Chicken & other poultry', group: 'poultry' },
  'Red meat': { detail: 'Beef, pork & lamb', group: 'redMeat' },
  Fish: { detail: 'Fish & seafood', group: 'fish' },
  Fruit: { detail: 'Fresh fruit', group: 'fruit' },
  'Processed snack': { detail: 'Sweets, fried & packaged food', group: 'processed' },
  Nuts: { detail: 'Nuts & seeds', group: 'nuts' },
  'Neutral estimate': {
    detail: 'This photo was not confidently recognized',
    group: 'neutral',
  },
};

function MealViewfinderArt() {
  const { plateArt } = useTheme().colors;
  return (
    <Svg width="100%" height={138} viewBox="0 0 320 138">
      <Ellipse cx={160} cy={72} rx={94} ry={54} fill={plateArt.shadow} />
      <Ellipse cx={160} cy={70} rx={82} ry={46} fill={plateArt.plate} />
      <Polygon points="108,68 130,44 156,56 144,82" fill={plateArt.leafLight} />
      <Polygon points="122,80 148,66 164,90 132,96" fill={plateArt.leafDark} />
      <Polygon points="164,40 198,48 182,72" fill={plateArt.grainLight} />
      <Polygon points="184,58 216,68 192,90" fill={plateArt.grainDark} />
      <Circle cx={162} cy={78} r={14} fill={plateArt.protein} />
      <Circle cx={175} cy={88} r={9} fill={plateArt.fruit} />
      <Circle cx={148} cy={52} r={7} fill={plateArt.garnish} />
      <Path
        d="M22 32V16H38M282 16H298V32M298 106V122H282M38 122H22V106"
        stroke={plateArt.frame}
        strokeWidth={2.5}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

export function FoodSheet({
  visible,
  meals,
  legacyBaseline,
  onClose,
  onLogMeal,
  onEnterManually,
  adapter = defaultFoodScanAdapter,
}: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [scanned, setScanned] = useState<MealDraft | null>(null);
  const [scannedAt, setScannedAt] = useState(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [correctionQuery, setCorrectionQuery] = useState('');
  const [correctionFoods, setCorrectionFoods] = useState<CatalogFood[]>([]);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mountedRef = useRef(true);
  const scanSeqRef = useRef(0);
  const loggedRef = useRef(false);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      scanSeqRef.current += 1;
      clearTimers();
    };
  }, [clearTimers]);

  useEffect(() => {
    if (!visible) {
      scanSeqRef.current += 1;
      clearTimers();
    } else {
      loggedRef.current = false;
    }
  }, [clearTimers, visible]);

  const startScan = useCallback(
    (source: FoodScanSource) => {
      clearTimers();
      scanSeqRef.current += 1;
      const reqId = scanSeqRef.current;
      loggedRef.current = false;
      setStatusNotice(null);
      setPhase('analyzing');
      setProgress(28);

      timersRef.current.push(
        setTimeout(() => {
          if (mountedRef.current && scanSeqRef.current === reqId) {
            setProgress(72);
          }
        }, 120),
      );

      runFoodScanSafely(adapter, source, { seed: Date.now() + reqId * 31 })
        .then((outcome) => {
          if (!mountedRef.current || scanSeqRef.current !== reqId) return;
          clearTimers();

          if (outcome.status === 'ok') {
            setScanned(mealDraftFromScan(outcome));
            setScannedAt(Date.now());
            setCorrecting(false);
            setCorrectionQuery('');
            setCorrectionFoods([]);
            setStatusNotice(outcome.message ?? null);
            setProgress(100);
            setPhase('result');
            return;
          }

          if (outcome.status === 'canceled') {
            setProgress(0);
            setPhase(scanned ? 'result' : 'idle');
            return;
          }

          if (outcome.status === 'permission_denied') {
            setProgress(0);
            setStatusNotice(outcome.message);
            setPhase('permission_denied');
            return;
          }

          setProgress(0);
          setStatusNotice(outcome.message);
          setPhase('error');
        })
        .catch(() => {
          if (!mountedRef.current || scanSeqRef.current !== reqId) return;
          clearTimers();
          setProgress(0);
          setStatusNotice('Meal scan encountered an error. You can enter the meal by hand instead.');
          setPhase('error');
        });
    },
    [adapter, clearTimers, scanned],
  );

  // A wrong scan is fixed by choosing the food, never by editing its attributes.
  const corrected = buildCorrectedFood(correctionFoods.map((food) => food.id));
  const draft: MealDraft | null =
    scanned && corrected ? { source: 'photo', ...corrected } : scanned;
  const isNeutral = draft?.match === 'neutral';
  const wasCorrected = draft?.match === 'picked';
  const impact =
    draft && phase === 'result'
      ? previewMealImpact(meals, { ...draft, id: 'preview', at: scannedAt }, legacyBaseline)
      : null;
  const attrs = draft?.attrs ?? null;

  const toggleCorrection = (food: CatalogFood) => {
    setCorrectionFoods((prev) =>
      prev.some((f) => f.id === food.id)
        ? prev.filter((f) => f.id !== food.id)
        : [...prev, food].slice(0, 4),
    );
  };

  const estCalories = attrs ? Math.round(360 + attrs.energy * 340) : 0;
  const estProtein = attrs ? Math.round(12 + attrs.trophicPressure * 24) : 0;
  const estFiber = attrs ? Math.round(6 + attrs.recovery * 16) : 0;
  const estPlantPct = attrs ? Math.round(attrs.recovery * 100) : 0;

  return (
    <BottomSheet
      visible={visible}
      title="Scan a meal"
      subtitle="Take or pick a photo of what you ate. EcoBite recognizes it and adds it to your meal history."
      onClose={onClose}
      disclaimer="Meal photos are recognized on this device and are not uploaded. If the model is unsure, EcoBite logs a neutral estimate that you can correct by choosing the food. These figures are ecological estimates, not nutrition advice."
      footer={
        phase === 'result' && draft ? (
          <Button
            label="Add to Meal History"
            trailingIcon={ArrowRightIcon}
            onPress={() => {
              if (loggedRef.current) return;
              loggedRef.current = true;
              onLogMeal(draft);
            }}
          />
        ) : null
      }
    >
      {/* Meal Viewfinder Card */}
      <Card>
        <MealViewfinderArt />
        <View style={styles.viewfinderMeta}>
          <View style={styles.viewfinderTextCol}>
            <AppText variant="subheading">
              {phase === 'result'
                ? wasCorrected
                  ? 'Food chosen by you'
                  : isNeutral
                    ? 'Neutral estimate'
                    : 'Meal recognized'
                : 'Meal viewfinder'}
            </AppText>
            <AppText variant="caption" tone="secondary">
              {phase === 'result'
                ? isNeutral
                  ? 'The photo stayed on this device'
                  : 'Recognized on this device'
                : 'Camera and library photos stay on this device'}
            </AppText>
          </View>

          <IconButton
            icon={CameraShutterIcon}
            variant="primary"
            size={50}
            iconSize={22}
            onPress={() => startScan('camera')}
            accessibilityLabel="Take meal photo"
          />
        </View>
      </Card>

      {phase === 'idle' ? (
        <View style={styles.stack}>
          <Button
            label="Pick Meal Photo"
            onPress={() => startScan('library')}
            accessibilityHint="Opens your photo library. Recognition runs on this device and the photo is not uploaded."
          />
          <Button
            label="Enter Meal by Hand"
            variant="secondary"
            onPress={onEnterManually}
            accessibilityHint="Type what you ate or choose it from the food list instead of using a photo."
          />
        </View>
      ) : null}

      {phase === 'permission_denied' || phase === 'error' ? (
        <Notice
          alert
          tone="warn"
          title={
            phase === 'permission_denied'
              ? 'Camera or Photo Access Needed'
              : 'Could Not Read Meal Photo'
          }
          body={statusNotice ?? 'You can enter the meal by hand instead.'}
        >
          <View style={styles.stack}>
            <Button label="Try Photo Again" onPress={() => startScan('library')} />
            <Button
              label="Enter Meal by Hand"
              variant="secondary"
              onPress={onEnterManually}
            />
          </View>
        </Notice>
      ) : null}

      {phase === 'analyzing' ? (
        <Card>
          <View style={styles.rowBetween}>
            <AppText variant="subheading">Analyzing your meal…</AppText>
            <AppText variant="numeric" tone="good">
              {progress}%
            </AppText>
          </View>
          <ProgressBar value={progress} accessibilityLabel="Meal scan progress" />
          <AppText variant="caption" tone="secondary">
            Running the on-device food model
          </AppText>
        </Card>
      ) : null}

      {phase === 'result' && draft && attrs ? (
        <View style={styles.stack}>
          {/* Detected Foods Card */}
          <Card>
            <View style={styles.rowBetween}>
              <SectionLabel>
                {wasCorrected ? 'YOUR CHOICE' : isNeutral ? 'NEUTRAL ESTIMATE' : 'DETECTED FOODS'}
              </SectionLabel>
              <Badge
                tone={isNeutral ? 'neutral' : 'good'}
                label={wasCorrected ? 'Corrected' : isNeutral ? 'Estimate' : 'On device'}
              />
            </View>

            <AppText variant="heading">{draft.name}</AppText>
            {isNeutral ? (
              <AppText variant="caption" tone="secondary">
                {statusNotice ? `${statusNotice} ` : ''}
                It counts as an average, balanced meal unless you choose the food.
              </AppText>
            ) : null}

            {draft.chips.map((chip) => {
              const meta = CHIP_DESCRIPTIONS[chip] ?? {
                detail: 'Recognized on this device',
                group: 'greens' as const,
              };
              return (
                <ListRow
                  key={chip}
                  title={chip}
                  subtitle={meta.detail}
                  style={styles.foodRow}
                  leading={
                    <View style={styles.foodOrb}>
                      <SproutCrestIcon size={16} color={colors.data.foodGroup[meta.group]} />
                    </View>
                  }
                />
              );
            })}

            <Button
              label={correcting ? 'Hide Food List' : 'Not Right? Choose the Food'}
              variant="secondary"
              onPress={() => setCorrecting((prev) => !prev)}
              accessibilityHint="Pick what this meal really was from the food list."
            />
            {correcting ? (
              <FoodPicker
                query={correctionQuery}
                onQueryChange={setCorrectionQuery}
                selectedIds={correctionFoods.map((food) => food.id)}
                onToggle={toggleCorrection}
                inputLabel="Search foods to correct this scan"
                placeholder="Search foods, e.g. lentil soup"
              />
            ) : null}
          </Card>

          {/* Effect of this meal on the world, on top of the existing history */}
          <Card>
            <SectionLabel>ESTIMATED EFFECT ON YOUR WORLD</SectionLabel>
            <ImpactChips
              badges={impact?.badges ?? []}
              emptyLabel={
                isNeutral
                  ? 'No noticeable change. Choose the food to count it properly.'
                  : 'No noticeable change to your world'
              }
            />
            <AppText variant="caption" tone="secondary">
              Your world eases toward this gradually.
            </AppText>
          </Card>

          {/* Key Meal Summary Grid */}
          <View style={styles.summaryGrid}>
            <StatTile style={styles.summaryCell} value={`${estCalories} kcal`} label="Est. Energy" />
            <StatTile style={styles.summaryCell} value={`${estProtein} g`} label="Protein" />
            <StatTile style={styles.summaryCell} value={`${estFiber} g`} label="Fiber" />
            <StatTile style={styles.summaryCell} value={`${estPlantPct}%`} label="Recovery Index" />
          </View>

          <Button
            label="Scan Another Photo"
            variant="secondary"
            onPress={() => startScan('library')}
          />
        </View>
      ) : null}
    </BottomSheet>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    viewfinderMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    viewfinderTextCol: {
      flex: 1,
      gap: spacing.xxs,
    },
    stack: {
      gap: spacing.md,
    },
    rowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    foodRow: {
      paddingVertical: spacing.xs,
    },
    foodOrb: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface.inset,
      borderWidth: borderWidth.hairline,
      borderColor: colors.border.subtle,
    },
    summaryGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    summaryCell: {
      width: '47%',
      flexGrow: 1,
    },
  }),
);
