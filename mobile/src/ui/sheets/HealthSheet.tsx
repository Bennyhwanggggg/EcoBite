import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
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
import { fontScaleLimit, motion, spacing, touch } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import {
  ArrowRightIcon,
  HeartLeafIcon,
  SproutCrestIcon,
  WaterDropIcon,
} from '../Icons';
import {
  AppText,
  Badge,
  Button,
  Card,
  Gem,
  Meter,
  Notice,
  SectionLabel,
  StatTile,
} from '../kit';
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
  const { colors } = useTheme();
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 50;
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0.08, Math.min(1, safeScore / 100));
  const strokeDashoffset = circumference * (1 - clamped);

  return (
    <View style={styles.ringWrap}>
      <Svg width={88} height={88} viewBox="0 0 84 84">
        <Circle
          cx={42}
          cy={42}
          r={radius}
          stroke={colors.tone.info.bg}
          strokeWidth={9}
          fill="none"
        />
        <Circle
          cx={42}
          cy={42}
          r={radius}
          stroke={colors.tone.info.solid}
          strokeWidth={9}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="none"
          rotation="-90"
          origin="42, 42"
        />
      </Svg>
      <View pointerEvents="none" style={styles.ringCenter}>
        <AppText variant="numericLarge" maxFontSizeMultiplier={fontScaleLimit.control}>
          {safeScore}%
        </AppText>
        <AppText variant="micro" tone="secondary" maxFontSizeMultiplier={fontScaleLimit.control}>
          Vitality
        </AppText>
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
      tone="info"
      onClose={handleClose}
      disclaimer="An exercise boost lifts your world for a while and then fades; your meal history decides where the world settles. Coming later: Apple Health & Health Connect sync. Values are simulated in MVP; small moves, real impact — not medical advice."
      footer={
        <Button
          label="Apply to Today"
          variant="water"
          trailingIcon={ArrowRightIcon}
          onPress={() => {
            if (appliedRef.current) return;
            appliedRef.current = true;
            onApply(attrs);
            handleClose();
          }}
        />
      }
    >
      {/* Movement · Heart · Recovery activity profiles */}
      <Card style={styles.nodesCard}>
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
              style={({ pressed }) => [styles.nodeItem, pressed && styles.pressed]}
            >
              <Gem tone={active ? 'info' : 'neutral'} size={touch.min + 4}>
                {(color) =>
                  node.id === 'movement' ? (
                    <WaterDropIcon size={19} color={color} />
                  ) : node.id === 'heart' ? (
                    <HeartLeafIcon size={19} color={color} />
                  ) : (
                    <SproutCrestIcon size={19} color={color} />
                  )
                }
              </Gem>
              <AppText variant="captionStrong" tone={active ? 'info' : 'secondary'}>
                {node.label}
              </AppText>
            </Pressable>
          );
        })}
      </Card>

      {/* Activity Ring + Workout Metrics Card */}
      <Card style={styles.workoutHeroCard}>
        <ActivityRing score={recoveryScore} />

        <View style={styles.workoutMetricsCol}>
          <Badge
            tone="info"
            label={syncedMetrics ? 'SYNCED ACTIVITY SNAPSHOT' : 'SIMULATED WORKOUT'}
          />
          <AppText variant="heading">{activityName}</AppText>
          <AppText variant="numeric" tone="info">
            {activeMinutes} min · +{kcalDelta} kcal
          </AppText>
          <AppText variant="caption" tone="secondary">
            Boosts world recovery & ecosystem resilience
          </AppText>
        </View>
      </Card>

      {syncNotice ? <Notice tone="info" alert body={syncNotice} /> : null}

      {/* Exercise-derived metric grid */}
      <View style={styles.metricsGrid}>
        <StatTile
          style={styles.metricTile}
          label={syncedMetrics ? 'Steps Today' : 'Active Minutes'}
          value={syncedMetrics ? syncedMetrics.steps.toLocaleString() : `${activeMinutes} min`}
        />
        <StatTile
          style={styles.metricTile}
          label={syncedMetrics ? 'Sleep Restored' : 'Energy Influence'}
          value={syncedMetrics ? `${syncedMetrics.sleepHours} hr` : `+${kcalDelta} kcal`}
        />
        <StatTile style={styles.metricTile} label="Recovery Score" value={`${recoveryScore}%`} />
        <StatTile
          style={styles.metricTile}
          label={syncedMetrics ? 'Workout Duration' : 'Activity Type'}
          value={
            syncedMetrics
              ? `${syncedMetrics.workoutMinutes} min`
              : activityName.split(' ').slice(-1)[0]
          }
        />
      </View>

      {/* Attribute Impact Bars */}
      <Card>
        <View style={styles.barsHeader}>
          <View style={styles.barsTitle}>
            <SectionLabel>EXERCISE-DERIVED ATTRIBUTES</SectionLabel>
          </View>
          <Button
            label="Generate New"
            accessibilityLabel="Generate new exercise attributes"
            variant="secondary"
            size="sm"
            onPress={() => reroll(category)}
          />
        </View>

        {ATTRIBUTE_ORDER.map((key) => {
          const val = Number.isFinite(attrs[key]) ? Math.max(0, Math.min(1, attrs[key])) : 0;
          const highlight = key === 'energy' || key === 'recovery';
          return (
            <Meter
              key={key}
              label={formatAttributeLabel(key)}
              valueLabel={val.toFixed(2)}
              value={Math.round(val * 100)}
              tone={highlight ? 'info' : 'good'}
            />
          );
        })}
      </Card>

      <Button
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  nodeItem: {
    alignItems: 'center',
    gap: spacing.xs,
    minWidth: 76,
    minHeight: touch.min,
  },
  pressed: {
    opacity: motion.press.opacity,
    transform: [{ scale: motion.press.scale }],
  },
  workoutHeroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  ringWrap: {
    width: 88,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  workoutMetricsCol: {
    flex: 1,
    gap: spacing.xs,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  metricTile: {
    width: '47%',
    flexGrow: 1,
  },
  barsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  barsTitle: {
    flex: 1,
  },
});
