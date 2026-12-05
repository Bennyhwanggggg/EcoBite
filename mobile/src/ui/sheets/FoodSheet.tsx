import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, Path, Polygon } from 'react-native-svg';

import {
  defaultFoodScanAdapter,
  runFoodScanSafely,
  type FoodRecognitionInfo,
  type FoodScanAdapter,
  type FoodScanSource,
} from '../../adapters/foodScanAdapter';
import { formatAttributeLabel } from '../../attributes/random';
import type { AttributeVector } from '../../attributes/types';
import { colors, fonts, radii, spacing } from '../../theme/tokens';
import { ArrowRightIcon, CameraShutterIcon, SproutCrestIcon } from '../Icons';
import { PrimaryButton } from '../PrimaryButton';
import { BottomSheet } from './BottomSheet';

type Phase = 'idle' | 'analyzing' | 'result' | 'permission_denied' | 'error';

type Props = {
  visible: boolean;
  onClose: () => void;
  onApply: (attrs: AttributeVector, chips: string[]) => void;
  adapter?: FoodScanAdapter;
};

const CHIP_DESCRIPTIONS: Record<string, { detail: string; accent: string }> = {
  'Leafy greens': { detail: 'Field spinach & garden herbs', accent: '#2F6B4F' },
  'Whole grains': { detail: 'Toasted harvest grains, fiber-rich', accent: '#C98A3B' },
  Legumes: { detail: 'Seasoned black beans & lentils', accent: '#5FA86B' },
  Dairy: { detail: 'Cultured yogurt or soft cheese', accent: '#B85D43' },
  Poultry: { detail: 'Roasted poultry portion', accent: '#9D6B4B' },
  'Red meat': { detail: 'Braised pasture beef cut', accent: '#8B4A3A' },
  Fish: { detail: 'Seared fillet, omega-rich', accent: '#3A8BB8' },
  Fruit: { detail: 'Fresh seasonal citrus & berries', accent: '#E07A5F' },
  'Processed snack': { detail: 'Salted corn crisps, packaged', accent: '#C45A2A' },
  Nuts: { detail: 'Roasted almonds & seeds', accent: '#8B6A4A' },
  'Unrecognized meal': {
    detail: 'Neutral estimate — this photo was not confidently recognized',
    accent: '#8A8175',
  },
};

const ATTRIBUTE_ORDER: (keyof AttributeVector)[] = [
  'recovery',
  'landIntensity',
  'waterDemand',
  'trophicPressure',
  'pollution',
  'energy',
];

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
  onClose,
  onApply,
  adapter = defaultFoodScanAdapter,
}: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [chips, setChips] = useState<string[]>([]);
  const [attrs, setAttrs] = useState<AttributeVector | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [recognitionMode, setRecognitionMode] = useState<FoodRecognitionInfo['mode'] | null>(
    null,
  );
  const [activeSource, setActiveSource] = useState<FoodScanSource>('sample');
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mountedRef = useRef(true);
  const scanSeqRef = useRef(0);
  const appliedRef = useRef(false);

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
      appliedRef.current = false;
    }
  }, [clearTimers, visible]);

  const startScan = useCallback(
    (source: FoodScanSource) => {
      clearTimers();
      scanSeqRef.current += 1;
      const reqId = scanSeqRef.current;
      appliedRef.current = false;
      setStatusNotice(null);
      setRecognitionMode(null);
      setActiveSource(source);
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
            setChips(outcome.chips);
            setAttrs(outcome.attrs);
            setRecognitionMode(outcome.recognition?.mode ?? null);
            setStatusNotice(outcome.message ?? null);
            setProgress(100);
            setPhase('result');
            return;
          }

          if (outcome.status === 'canceled') {
            setProgress(0);
            setPhase(attrs ? 'result' : 'idle');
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
          setStatusNotice('Meal scan encountered an error. Try a Sample Meal Scan.');
          setPhase('error');
        });
    },
    [adapter, attrs, clearTimers],
  );

  const estCalories = attrs ? Math.round(360 + attrs.energy * 340) : 0;
  const estProtein = attrs ? Math.round(12 + attrs.trophicPressure * 24) : 0;
  const estFiber = attrs ? Math.round(6 + attrs.recovery * 16) : 0;
  const estPlantPct = attrs ? Math.round(attrs.recovery * 100) : 0;

  return (
    <BottomSheet
      visible={visible}
      title="What you ate"
      subtitle="Snap a photo or run a sample scan. We translate meal attributes into biosphere pressure."
      onClose={onClose}
      disclaimer="Meal photos are recognized on this device and are not uploaded. If the model is unsure, EcoBite uses a neutral estimate. Sample Meal Scan does not use a photo. These figures are ecological estimates, not nutrition advice."
      footer={
        phase === 'result' && attrs ? (
          <PrimaryButton
            label="Apply to Today"
            trailingIcon={<ArrowRightIcon size={17} color={colors.mist} />}
            onPress={() => {
              if (appliedRef.current) return;
              appliedRef.current = true;
              onApply(attrs, chips);
              onClose();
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
                ? recognitionMode === 'model'
                  ? 'Meal recognized'
                  : recognitionMode === 'fallback'
                    ? 'Neutral estimate'
                    : 'Sample meal captured'
                : 'Meal viewfinder'}
            </Text>
            <Text style={styles.viewfinderSub}>
              {phase === 'result'
                ? recognitionMode === 'model'
                  ? 'Recognized on this device'
                  : recognitionMode === 'fallback'
                    ? 'The photo stayed on this device'
                    : 'Sample meal, not a photo'
                : 'Camera and library photos stay on this device'}
            </Text>
          </View>

          <Pressable
            onPress={() => startScan('camera')}
            accessibilityRole="button"
            accessibilityLabel="Capture or scan sample meal"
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
            label="Scan Sample Meal"
            onPress={() => startScan('sample')}
            accessibilityHint="Builds a sample meal without using the camera or the on-device model"
          />
          <PrimaryButton
            label="Pick Meal Photo"
            variant="secondary"
            onPress={() => startScan('library')}
            accessibilityHint="Opens your photo library. Recognition runs on this device and the photo is not uploaded."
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
            {statusNotice ??
              'Use a Sample Meal Scan instead to keep shaping your biosphere.'}
          </Text>
          <View style={styles.idleActions}>
            <PrimaryButton
              label="Use Sample Meal Scan"
              onPress={() => startScan('sample')}
            />
            <PrimaryButton
              label="Try Photo Again"
              variant="secondary"
              onPress={() => startScan('library')}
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
          <Text style={styles.progressHint}>
            {activeSource === 'sample'
              ? 'Building a sample meal for the biosphere'
              : 'Running the on-device food model'}
          </Text>
        </View>
      ) : null}

      {phase === 'result' && attrs ? (
        <View style={styles.resultStack}>
          {/* Detected Foods Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.sectionCaps}>
                {recognitionMode === 'fallback'
                  ? 'NEUTRAL ESTIMATE'
                  : recognitionMode === 'sample'
                    ? 'SAMPLE MEAL'
                    : 'DETECTED FOODS'}
              </Text>
              <View style={styles.simPill}>
                <Text style={styles.simPillText}>
                  {recognitionMode === 'model'
                    ? 'On device'
                    : recognitionMode === 'fallback'
                      ? 'Estimate'
                      : recognitionMode === 'sample'
                        ? 'Sample'
                        : 'Simulated'}
                </Text>
              </View>
            </View>

            {recognitionMode === 'fallback' && statusNotice ? (
              <Text style={styles.foodDetail}>{statusNotice}</Text>
            ) : null}

            {chips.map((chip) => {
              const meta = CHIP_DESCRIPTIONS[chip] ?? {
                detail:
                  recognitionMode === 'model'
                    ? 'Recognized on this device'
                    : 'Mixed culinary ingredient',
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
                  <View style={styles.tagBadge}>
                    <Text style={[styles.tagBadgeText, { color: meta.accent }]}>
                      {recognitionMode === 'model'
                        ? 'Seen'
                        : recognitionMode === 'fallback'
                          ? 'Estimate'
                          : recognitionMode === 'sample'
                            ? 'Sample'
                            : 'Mock'}
                    </Text>
                  </View>
                </View>
              );
            })}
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

          {/* Ecological Attribute Impact Bars */}
          <View style={styles.card}>
            <Text style={styles.sectionCaps}>BIOSPHERE ATTRIBUTE IMPACT</Text>
            {ATTRIBUTE_ORDER.map((key) => {
              const val = Number.isFinite(attrs[key]) ? attrs[key] : 0;
              const pct = Math.round(val * 100);
              const positive = key === 'recovery' || key === 'energy';
              const barColor = positive
                ? colors.leaf
                : val > 0.55
                  ? colors.lava
                  : colors.moss;
              return (
                <View key={key} style={styles.attrItem}>
                  <View style={styles.attrHeader}>
                    <Text style={styles.attrLabel}>
                      {formatAttributeLabel(key)}
                    </Text>
                    <Text style={[styles.attrValue, { color: barColor }]}>
                      {val.toFixed(2)}
                    </Text>
                  </View>
                  <View style={styles.attrTrack}>
                    <View
                      style={[
                        styles.attrFill,
                        { width: `${pct}%`, backgroundColor: barColor },
                      ]}
                    />
                  </View>
                </View>
              );
            })}
          </View>

          <PrimaryButton
            label="Scan Another Sample"
            variant="secondary"
            onPress={() => startScan('sample')}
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
  tagBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.sm,
    backgroundColor: colors.mist,
  },
  tagBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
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
  attrItem: {
    gap: 5,
  },
  attrHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  attrLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    color: colors.ink,
  },
  attrValue: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  attrTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(92, 83, 76, 0.13)',
    overflow: 'hidden',
  },
  attrFill: {
    height: '100%',
    borderRadius: 4,
  },
});
