import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import {
  defaultHealthSyncAdapter,
  runHealthSyncSafely,
  type HealthActivityCategoryId,
  type HealthSyncAdapter,
  type SanitizedHealthMetrics,
} from '../../adapters/healthSyncAdapter';
import {
  formatAttributeLabel,
  RandomAttributeProvider,
} from '../../attributes/random';
import type { AttributeVector } from '../../attributes/types';
import { colors, fonts, radii, touch } from '../../theme/tokens';
import {
  ArrowRightIcon,
  HeartLeafIcon,
  SproutCrestIcon,
  WaterDropIcon,
} from '../Icons';
import { PrimaryButton } from '../PrimaryButton';
import { BottomSheet } from './BottomSheet';

type CategoryId = HealthActivityCategoryId;

type Props = {
  visible: boolean;
  onClose: () => void;
  onApply: (attrs: AttributeVector) => void;
  adapter?: HealthSyncAdapter;
};

const WORKOUT_TYPES: Record<CategoryId, string[]> = {
  movement: ['Brisk Forest Walk', 'Trail Hike', 'Morning Mobility'],
  heart: ['Tempo Cycling', 'Ridge Trail Run', 'Coastal Swim'],
  recovery: ['Restorative Yoga', 'Breath & Stretch', 'Easy Stroll'],
};

const ATTRIBUTE_ORDER: (keyof AttributeVector)[] = [
  'energy',
  'recovery',
  'waterDemand',
  'landIntensity',
  'trophicPressure',
  'pollution',
];

function ActivityRing({ score }: { score: number }) {
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 50;
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0.08, Math.min(1, safeScore / 100));
  const strokeDashoffset = circumference * (1 - clamped);

  return (
    <View style={styles.ringWrap}>
      <Svg width={84} height={84} viewBox="0 0 84 84">
        <Circle
          cx={42}
          cy={42}
          r={radius}
          stroke="rgba(58, 139, 184, 0.18)"
          strokeWidth={8}
          fill="none"
        />
        <Circle
          cx={42}
          cy={42}
          r={radius}
          stroke={colors.water}
          strokeWidth={8}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="none"
          rotation="-90"
          origin="42, 42"
        />
      </Svg>
      <View pointerEvents="none" style={styles.ringCenter}>
        <Text style={styles.ringValue}>{safeScore}%</Text>
        <Text style={styles.ringSub}>Vitality</Text>
      </View>
    </View>
  );
}

export function HealthSheet({
  visible,
  onClose,
  onApply,
  adapter = defaultHealthSyncAdapter,
}: Props) {
  const [category, setCategory] = useState<CategoryId>('movement');
  const [rollCount, setRollCount] = useState(1);
  const [attrs, setAttrs] = useState<AttributeVector>(() =>
    new RandomAttributeProvider('health', 0x11e1_7001).reroll(),
  );
  const [syncedMetrics, setSyncedMetrics] =
    useState<SanitizedHealthMetrics | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncingReqId, setSyncingReqId] = useState<number | null>(null);

  const mountedRef = useRef(true);
  const syncSeqRef = useRef(0);
  const appliedRef = useRef(false);
  const isSyncing = visible && syncingReqId !== null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      syncSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (visible) {
      appliedRef.current = false;
    } else {
      syncSeqRef.current += 1;
    }
  }, [visible]);

  const handleClose = useCallback(() => {
    syncSeqRef.current += 1;
    setSyncingReqId(null);
    onClose();
  }, [onClose]);

  const reroll = (nextCat: CategoryId = category) => {
    const nextRoll = rollCount + 1;
    setCategory(nextCat);
    setRollCount(nextRoll);
    setSyncedMetrics(null);
    setSyncNotice(null);
    setAttrs(
      new RandomAttributeProvider('health', 0x11e1_7001 + nextRoll * 97).reroll(),
    );
  };

  const handleSyncHealth = useCallback(() => {
    syncSeqRef.current += 1;
    const reqId = syncSeqRef.current;
    setSyncingReqId(reqId);
    setSyncNotice(null);

    runHealthSyncSafely(adapter, {
      seed: Date.now() + reqId * 53,
      category,
    })
      .then((outcome) => {
        if (!mountedRef.current || syncSeqRef.current !== reqId) return;
        setSyncingReqId(null);

        if (outcome.status === 'ok') {
          setSyncedMetrics(outcome.metrics);
          setAttrs(outcome.metrics.attributes);
          setCategory(outcome.metrics.category);
          return;
        }

        setSyncNotice(outcome.message);
      })
      .catch(() => {
        if (!mountedRef.current || syncSeqRef.current !== reqId) return;
        setSyncingReqId(null);
        setSyncNotice(
          'Could not read health metrics right now. Simulated workout values remain active.',
        );
      });
  }, [adapter, category]);

  const safeEnergy = Number.isFinite(attrs.energy) ? Math.max(0, Math.min(1, attrs.energy)) : 0.5;
  const safeRecovery = Number.isFinite(attrs.recovery) ? Math.max(0, Math.min(1, attrs.recovery)) : 0.5;

  const activeMinutes = syncedMetrics
    ? syncedMetrics.workoutMinutes
    : Math.round(22 + safeEnergy * 46);
  const kcalDelta = Math.round(130 + safeEnergy * 240);
  const recoveryScore = syncedMetrics
    ? syncedMetrics.vitalityScore
    : Math.round(52 + safeRecovery * 45);
  const activityList = WORKOUT_TYPES[category] ?? WORKOUT_TYPES.movement;
  const safeActivityIdx =
    ((Math.round(safeEnergy * 10 + rollCount) % activityList.length) +
      activityList.length) %
    activityList.length;
  const activityName = activityList[safeActivityIdx] ?? 'Trail Hike';

  return (
    <BottomSheet
      visible={visible}
      title="Exercise influence"
      subtitle="Activity that shapes your day — simulated until native Health connects."
      accentColor={colors.water}
      onClose={handleClose}
      disclaimer="An exercise boost lifts your world for a while and then fades; your meal history decides where the world settles. Coming later: Apple Health & Health Connect sync. Values are simulated in MVP; small moves, real impact — not medical advice."
      footer={
        <PrimaryButton
          label="Apply to Today"
          variant="water"
          trailingIcon={<ArrowRightIcon size={17} color={colors.mist} />}
          onPress={() => {
            if (appliedRef.current) return;
            appliedRef.current = true;
            onApply(attrs);
            handleClose();
          }}
        />
      }
    >
      {/* Connected Movement · Heart · Recovery category nodes */}
      <View style={styles.nodesCard}>
        <View pointerEvents="none" style={styles.dottedConnector} />
        {(
          [
            { id: 'movement', label: 'Movement' },
            { id: 'heart', label: 'Heart' },
            { id: 'recovery', label: 'Recovery' },
          ] as const
        ).map((node) => {
          const active = category === node.id;
          return (
            <Pressable
              key={node.id}
              onPress={() => reroll(node.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${node.label} activity profile`}
              style={styles.nodeItem}
            >
              <View
                style={[
                  styles.nodeCircle,
                  active && styles.nodeCircleActive,
                ]}
              >
                {node.id === 'movement' ? (
                  <WaterDropIcon
                    size={18}
                    color={active ? colors.mist : colors.water}
                  />
                ) : node.id === 'heart' ? (
                  <HeartLeafIcon
                    size={18}
                    color={active ? colors.mist : colors.water}
                  />
                ) : (
                  <SproutCrestIcon
                    size={18}
                    color={active ? colors.mist : colors.leaf}
                  />
                )}
              </View>
              <Text
                style={[
                  styles.nodeLabel,
                  active && styles.nodeLabelActive,
                ]}
              >
                {node.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Activity Ring + Workout Metrics Card */}
      <View style={styles.workoutHeroCard}>
        <ActivityRing score={recoveryScore} />

        <View style={styles.workoutMetricsCol}>
          <View style={styles.workoutPill}>
            <Text style={styles.workoutPillText}>
              {syncedMetrics ? 'SYNCED ACTIVITY SNAPSHOT' : 'SIMULATED WORKOUT'}
            </Text>
          </View>
          <Text style={styles.workoutTitle}>{activityName}</Text>
          <View style={styles.metricRowInline}>
            <Text style={styles.metricInlineVal}>{activeMinutes} min</Text>
            <Text style={styles.metricInlineDot}>·</Text>
            <Text style={styles.metricInlineVal}>+{kcalDelta} kcal</Text>
          </View>
          <Text style={styles.workoutHint}>
            Boosts world recovery & ecosystem resilience
          </Text>
        </View>
      </View>

      {syncNotice ? (
        <View style={styles.noticeCard} accessibilityRole="alert">
          <Text style={styles.noticeText}>{syncNotice}</Text>
        </View>
      ) : null}

      {/* Exercise-derived metric grid */}
      <View style={styles.metricsGrid}>
        <View style={styles.metricTile}>
          <Text style={styles.tileKey}>
            {syncedMetrics ? 'Steps Today' : 'Active Minutes'}
          </Text>
          <Text style={styles.tileVal}>
            {syncedMetrics
              ? syncedMetrics.steps.toLocaleString()
              : `${activeMinutes} min`}
          </Text>
        </View>
        <View style={styles.metricTile}>
          <Text style={styles.tileKey}>
            {syncedMetrics ? 'Sleep Restored' : 'Energy Influence'}
          </Text>
          <Text style={styles.tileVal}>
            {syncedMetrics ? `${syncedMetrics.sleepHours} hr` : `+${kcalDelta} kcal`}
          </Text>
        </View>
        <View style={styles.metricTile}>
          <Text style={styles.tileKey}>Recovery Score</Text>
          <Text style={styles.tileVal}>{recoveryScore}%</Text>
        </View>
        <View style={styles.metricTile}>
          <Text style={styles.tileKey}>
            {syncedMetrics ? 'Workout Duration' : 'Activity Type'}
          </Text>
          <Text style={styles.tileVal} numberOfLines={1}>
            {syncedMetrics
              ? `${syncedMetrics.workoutMinutes} min`
              : activityName.split(' ').slice(-1)[0]}
          </Text>
        </View>
      </View>

      {/* Attribute Impact Bars */}
      <View style={styles.barsCard}>
        <View style={styles.barsHeader}>
          <Text style={styles.sectionCaps}>EXERCISE-DERIVED ATTRIBUTES</Text>
          <Pressable
            onPress={() => reroll(category)}
            accessibilityRole="button"
            accessibilityLabel="Generate new exercise attributes"
            style={({ pressed }) => [
              styles.rerollPill,
              pressed && { opacity: 0.8 },
            ]}
          >
            <Text style={styles.rerollText}>Generate New</Text>
          </Pressable>
        </View>

        {ATTRIBUTE_ORDER.map((key) => {
          const val = Number.isFinite(attrs[key]) ? Math.max(0, Math.min(1, attrs[key])) : 0;
          const pct = Math.round(val * 100);
          const highlight = key === 'energy' || key === 'recovery';
          const barColor = highlight ? colors.water : colors.leaf;
          return (
            <View key={key} style={styles.attrRow}>
              <View style={styles.attrTop}>
                <Text style={styles.attrLabel}>{formatAttributeLabel(key)}</Text>
                <Text style={[styles.attrVal, { color: barColor }]}>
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
        label={
          isSyncing
            ? 'Syncing Steps, Sleep & Workouts…'
            : 'Sync Steps, Sleep & Workouts (Simulated)'
        }
        variant="secondary"
        disabled={isSyncing}
        onPress={handleSyncHealth}
        accessibilityHint="Syncs simulated mobile steps, sleep, and workout minutes"
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  nodesCard: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: 'rgba(58, 139, 184, 0.2)',
  },
  dottedConnector: {
    position: 'absolute',
    top: 34,
    left: '22%',
    right: '22%',
    height: 1,
    borderStyle: 'dashed',
    borderWidth: 1,
    borderColor: 'rgba(58, 139, 184, 0.35)',
  },
  nodeItem: {
    alignItems: 'center',
    gap: 6,
    minWidth: 72,
  },
  nodeCircle: {
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    backgroundColor: colors.waterSoft,
    borderWidth: 1.5,
    borderColor: 'rgba(58, 139, 184, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeCircleActive: {
    backgroundColor: colors.water,
    borderColor: colors.water,
  },
  nodeLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    color: colors.ash,
  },
  nodeLabelActive: {
    fontFamily: fonts.bodyBold,
    color: colors.deep,
  },
  workoutHeroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(58, 139, 184, 0.22)',
  },
  ringWrap: {
    width: 84,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringValue: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    color: colors.deep,
    fontVariant: ['tabular-nums'],
  },
  ringSub: {
    fontFamily: fonts.body,
    fontSize: 10,
    color: colors.ash,
  },
  workoutMetricsCol: {
    flex: 1,
    gap: 3,
  },
  workoutPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.waterSoft,
  },
  workoutPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: colors.waterDark,
  },
  workoutTitle: {
    fontFamily: fonts.displaySoft,
    fontSize: 18,
    color: colors.ink,
  },
  metricRowInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metricInlineVal: {
    fontFamily: fonts.bodyBold,
    fontSize: 13.5,
    color: colors.waterDark,
    fontVariant: ['tabular-nums'],
  },
  metricInlineDot: {
    color: colors.ash,
  },
  workoutHint: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.ash,
  },
  noticeCard: {
    backgroundColor: 'rgba(58, 139, 184, 0.09)',
    borderRadius: radii.md,
    padding: 11,
    borderWidth: 1,
    borderColor: 'rgba(58, 139, 184, 0.26)',
  },
  noticeText: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.ink,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metricTile: {
    width: '47%',
    flexGrow: 1,
    backgroundColor: colors.card,
    borderRadius: radii.md,
    padding: 11,
    borderWidth: 1,
    borderColor: 'rgba(58, 139, 184, 0.16)',
    gap: 2,
  },
  tileKey: {
    fontFamily: fonts.body,
    fontSize: 11.5,
    color: colors.ash,
  },
  tileVal: {
    fontFamily: fonts.bodyBold,
    fontSize: 15.5,
    color: colors.deep,
    fontVariant: ['tabular-nums'],
  },
  barsCard: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 13,
    borderWidth: 1,
    borderColor: 'rgba(58, 139, 184, 0.18)',
    gap: 10,
  },
  barsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionCaps: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 1,
    color: colors.ash,
  },
  rerollPill: {
    minHeight: 32,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.waterSoft,
    justifyContent: 'center',
  },
  rerollText: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    color: colors.waterDark,
  },
  attrRow: {
    gap: 4,
  },
  attrTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  attrLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    color: colors.ink,
  },
  attrVal: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  attrTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(58, 139, 184, 0.12)',
    overflow: 'hidden',
  },
  attrFill: {
    height: '100%',
    borderRadius: 4,
  },
});
