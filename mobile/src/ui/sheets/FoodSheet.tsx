import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
import { colors, fonts, radii, spacing } from '../../theme/tokens';
import { ArrowRightIcon, CameraShutterIcon, SproutCrestIcon } from '../Icons';
import { FoodPicker } from '../meals/FoodPicker';
import { ImpactChips } from '../meals/ImpactChips';
import { PrimaryButton } from '../PrimaryButton';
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

const CHIP_DESCRIPTIONS: Record<string, { detail: string; accent: string }> = {
  'Leafy greens': { detail: 'Vegetables, herbs & greens', accent: '#2F6B4F' },
  'Whole grains': { detail: 'Grains, bread, rice & pasta', accent: '#C98A3B' },
  Legumes: { detail: 'Beans, lentils & plant protein', accent: '#5FA86B' },
  Dairy: { detail: 'Milk, cheese, yogurt & eggs', accent: '#B85D43' },
  Poultry: { detail: 'Chicken & other poultry', accent: '#9D6B4B' },
  'Red meat': { detail: 'Beef, pork & lamb', accent: '#8B4A3A' },
  Fish: { detail: 'Fish & seafood', accent: '#3A8BB8' },
  Fruit: { detail: 'Fresh fruit', accent: '#E07A5F' },
  'Processed snack': { detail: 'Sweets, fried & packaged food', accent: '#C45A2A' },
  Nuts: { detail: 'Nuts & seeds', accent: '#8B6A4A' },
  'Neutral estimate': {
    detail: 'This photo was not confidently recognized',
    accent: '#8A8175',
  },
};

function MealViewfinderArt() {
  return (
    <Svg width="100%" height={138} viewBox="0 0 320 138">
      <Ellipse cx={160} cy={72} rx={94} ry={54} fill="#E4ECE6" />
      <Ellipse cx={160} cy={70} rx={82} ry={46} fill="#FFFFFF" />
      <Polygon points="108,68 130,44 156,56 144,82" fill="#5FA86B" />
      <Polygon points="122,80 148,66 164,90 132,96" fill="#2F6B4F" />
      <Polygon points="164,40 198,48 182,72" fill="#E6B86A" />
      <Polygon points="184,58 216,68 192,90" fill="#D49B4B" />
      <Circle cx={162} cy={78} r={14} fill="#5C4438" />
      <Circle cx={175} cy={88} r={9} fill="#E07A5F" />
      <Circle cx={148} cy={52} r={7} fill="#A8C96B" />
      <Path
        d="M22 32V16H38M282 16H298V32M298 106V122H282M38 122H22V106"
        stroke="#2F6B4F"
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
          <PrimaryButton
            label="Add to Meal History"
            trailingIcon={<ArrowRightIcon size={17} color={colors.mist} />}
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
      <View style={styles.viewfinderCard}>
        <MealViewfinderArt />
        <View style={styles.viewfinderMeta}>
          <View style={styles.viewfinderTextCol}>
            <Text style={styles.viewfinderTitle}>
              {phase === 'result'
                ? wasCorrected
                  ? 'Food chosen by you'
                  : isNeutral
                    ? 'Neutral estimate'
                    : 'Meal recognized'
                : 'Meal viewfinder'}
            </Text>
            <Text style={styles.viewfinderSub}>
              {phase === 'result'
                ? isNeutral
                  ? 'The photo stayed on this device'
                  : 'Recognized on this device'
                : 'Camera and library photos stay on this device'}
            </Text>
          </View>

          <Pressable
            onPress={() => startScan('camera')}
            accessibilityRole="button"
            accessibilityLabel="Take meal photo"
            style={({ pressed }) => [
              styles.shutterBtn,
              pressed && { transform: [{ scale: 0.94 }], opacity: 0.9 },
            ]}
          >
            <CameraShutterIcon size={20} color={colors.mist} />
          </Pressable>
        </View>
      </View>

      {phase === 'idle' ? (
        <View style={styles.idleActions}>
          <PrimaryButton
            label="Pick Meal Photo"
            onPress={() => startScan('library')}
            accessibilityHint="Opens your photo library. Recognition runs on this device and the photo is not uploaded."
          />
          <PrimaryButton
            label="Enter Meal by Hand"
            variant="secondary"
            onPress={onEnterManually}
            accessibilityHint="Type what you ate or choose it from the food list instead of using a photo."
          />
        </View>
      ) : null}

      {phase === 'permission_denied' || phase === 'error' ? (
        <View style={styles.noticeCard} accessibilityRole="alert">
          <Text style={styles.noticeTitle}>
            {phase === 'permission_denied'
              ? 'Camera or Photo Access Needed'
              : 'Could Not Read Meal Photo'}
          </Text>
          <Text style={styles.noticeBody}>
            {statusNotice ?? 'You can enter the meal by hand instead.'}
          </Text>
          <View style={styles.idleActions}>
            <PrimaryButton label="Try Photo Again" onPress={() => startScan('library')} />
            <PrimaryButton
              label="Enter Meal by Hand"
              variant="secondary"
              onPress={onEnterManually}
            />
          </View>
        </View>
      ) : null}

      {phase === 'analyzing' ? (
        <View style={styles.progressCard}>
          <View style={styles.progressHeader}>
            <Text style={styles.progressLabel}>Analyzing your meal…</Text>
            <Text style={styles.progressPct}>{progress}%</Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progress}%` }]} />
          </View>
          <Text style={styles.progressHint}>Running the on-device food model</Text>
        </View>
      ) : null}

      {phase === 'result' && draft && attrs ? (
        <View style={styles.resultStack}>
          {/* Detected Foods Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.sectionCaps}>
                {wasCorrected ? 'YOUR CHOICE' : isNeutral ? 'NEUTRAL ESTIMATE' : 'DETECTED FOODS'}
              </Text>
              <View style={styles.simPill}>
                <Text style={styles.simPillText}>
                  {wasCorrected ? 'Corrected' : isNeutral ? 'Estimate' : 'On device'}
                </Text>
              </View>
            </View>

            <Text style={styles.mealName}>{draft.name}</Text>
            {isNeutral ? (
              <Text style={styles.foodDetail}>
                {statusNotice ? `${statusNotice} ` : ''}
                It counts as an average, balanced meal unless you choose the food.
              </Text>
            ) : null}

            {draft.chips.map((chip) => {
              const meta = CHIP_DESCRIPTIONS[chip] ?? {
                detail: 'Recognized on this device',
                accent: colors.moss,
              };
              return (
                <View key={chip} style={styles.foodRow}>
                  <View
                    style={[
                      styles.foodDotWrap,
                      { backgroundColor: `${meta.accent}1A` },
                    ]}
                  >
                    <SproutCrestIcon size={15} color={meta.accent} />
                  </View>
                  <View style={styles.foodTextCol}>
                    <Text style={styles.foodName}>{chip}</Text>
                    <Text style={styles.foodDetail}>{meta.detail}</Text>
                  </View>
                </View>
              );
            })}

            <PrimaryButton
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
          </View>

          {/* Effect of this meal on the world, on top of the existing history */}
          <View style={styles.card}>
            <Text style={styles.sectionCaps}>ESTIMATED EFFECT ON YOUR WORLD</Text>
            <ImpactChips
              badges={impact?.badges ?? []}
              emptyLabel={
                isNeutral
                  ? 'No noticeable change. Choose the food to count it properly.'
                  : 'No noticeable change to your world'
              }
            />
            <Text style={styles.foodDetail}>Your world eases toward this gradually.</Text>
          </View>

          {/* Key Meal Summary Grid */}
          <View style={styles.summaryGrid}>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryVal}>{estCalories} kcal</Text>
              <Text style={styles.summaryKey}>Est. Energy</Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryVal}>{estProtein} g</Text>
              <Text style={styles.summaryKey}>Protein</Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryVal}>{estFiber} g</Text>
              <Text style={styles.summaryKey}>Fiber</Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryVal}>{estPlantPct}%</Text>
              <Text style={styles.summaryKey}>Recovery Index</Text>
            </View>
          </View>

          <PrimaryButton
            label="Scan Another Photo"
            variant="secondary"
            onPress={() => startScan('library')}
          />
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  viewfinderCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
  },
  viewfinderMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  viewfinderTextCol: {
    flex: 1,
    gap: 2,
  },
  viewfinderTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 14.5,
    color: colors.ink,
  },
  viewfinderSub: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.ash,
  },
  shutterBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.moss,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0E2419',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  idleActions: {
    gap: 10,
  },
  noticeCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(196, 90, 42, 0.28)',
    gap: 10,
  },
  noticeTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: colors.ink,
  },
  noticeBody: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18.5,
    color: colors.ash,
  },
  progressCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: colors.ink,
  },
  progressPct: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    color: colors.moss,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 10,
    borderRadius: 5,
    backgroundColor: 'rgba(47, 107, 79, 0.14)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 5,
    backgroundColor: colors.leaf,
  },
  progressHint: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.ash,
  },
  resultStack: {
    gap: 12,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 13,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionCaps: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 1.1,
    color: colors.ash,
  },
  simPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(47, 107, 79, 0.12)',
  },
  simPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    color: colors.moss,
  },
  mealName: {
    fontFamily: fonts.displaySoft,
    fontSize: 19,
    color: colors.ink,
  },
  foodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 3,
  },
  foodDotWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foodTextCol: {
    flex: 1,
    gap: 1,
  },
  foodName: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    color: colors.ink,
  },
  foodDetail: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.ash,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  summaryCell: {
    width: '47%',
    flexGrow: 1,
    backgroundColor: colors.card,
    borderRadius: radii.md,
    padding: 11,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 2,
  },
  summaryVal: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    color: colors.moss,
    fontVariant: ['tabular-nums'],
  },
  summaryKey: {
    fontFamily: fonts.body,
    fontSize: 11.5,
    color: colors.ash,
  },
});
