import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import { activeMinutesToday, workoutName, type Workout, type WorkoutSource } from '../../activity/workouts';
import { syncWorkouts, type WorkoutSyncResult } from '../../adapters/workoutSync';
import { formatMealTime } from '../../meals/mealHistoryModel';
import { spacing } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { HeartLeafIcon, PlusIcon } from '../Icons';
import { WorkoutEntry } from '../activity/WorkoutEntry';
import { AppText, Button, Card, EmptyState, Notice, SectionLabel } from '../kit';
import { BottomSheet } from './BottomSheet';

type SyncSource = Exclude<WorkoutSource, 'manual'>;

type Props = {
  workouts: readonly Workout[];
  onClose: () => void;
  onLog: (workouts: readonly Workout[]) => void;
  onRemove: (source: WorkoutSource, id: string) => void;
  onClearImported: () => void;
  sync?: (source: SyncSource) => Promise<WorkoutSyncResult>;
};

export function ActivitySheet({
  workouts, onClose, onLog, onRemove, onClearImported, sync = syncWorkouts,
}: Props) {
  const { colors } = useTheme();
  const [editing, setEditing] = useState(false);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [removeKey, setRemoveKey] = useState<string | null>(null);
  const [clearPending, setClearPending] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const readingRef = useRef(false);
  const activeRef = useRef(true);
  const source = Platform.OS === 'ios' ? 'apple-health' : 'health-connect';
  const provider = source === 'apple-health' ? 'Apple Health' : 'Health Connect';
  const nativePlatform = Platform.OS === 'ios' || Platform.OS === 'android';
  const minutes = Math.round(activeMinutesToday(workouts, now));

  useEffect(() => {
    activeRef.current = true;
    const clock = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      activeRef.current = false;
      clearInterval(clock);
    };
  }, []);

  const importWorkouts = async () => {
    if (readingRef.current) return;
    readingRef.current = true;
    setReading(true);
    setNotice(null);
    let result: WorkoutSyncResult;
    try {
      result = await sync(source);
    } catch {
      result = { status: 'error', workouts: [] };
    }
    readingRef.current = false;
    if (!activeRef.current) return;
    setReading(false);
    setNow(Date.now());
    if (result.status === 'ok') {
      const existingIds = new Set(workouts.filter((workout) => workout.source === source).map((workout) => workout.id));
      const added = result.workouts.filter((workout) => !existingIds.has(workout.id)).length;
      if (result.workouts.length > 0) onLog(result.workouts);
      setNotice({
        error: false,
        text: added > 0 ? `Imported ${added} ${added === 1 ? 'workout' : 'workouts'}.` : 'No new workouts in the past 7 days.',
      });
      return;
    }
    const text = result.status === 'permission_denied'
      ? `Allow workout access in ${provider}, or log a workout here.`
      : result.status === 'unavailable'
        ? `${provider} is unavailable in this build or on this device. You can log a workout here.`
        : `Couldn’t read ${provider}. Try again or log a workout here.`;
    setNotice({ text, error: true });
  };

  return (
    <BottomSheet
      visible
      title="Activity"
      tone="info"
      onClose={onClose}
      footer={editing ? undefined : (
        <Button label="Log workout" leadingIcon={PlusIcon} disabled={reading} onPress={() => setEditing(true)} />
      )}
    >
      {editing ? (
        <WorkoutEntry
          onCancel={() => setEditing(false)}
          onSave={(workout) => {
            onLog([workout]);
            setNow(Date.now());
            setEditing(false);
          }}
        />
      ) : (
        <>
          <Card tone="info">
            <SectionLabel>ACTIVE TODAY</SectionLabel>
            <AppText variant="heading">{minutes} min</AppText>
            {nativePlatform ? (
              <Button label={`Sync ${provider}`} variant="secondary" onPress={() => void importWorkouts()} disabled={reading} />
            ) : null}
            {reading ? (
              <View style={styles.actions}>
                <ActivityIndicator color={colors.tone.info.fg} />
                <AppText accessibilityLiveRegion="polite">Reading workouts…</AppText>
              </View>
            ) : null}
          </Card>
          {notice ? <Notice tone={notice.error ? 'warn' : 'good'} title={notice.text} alert={notice.error} /> : null}
          {workouts.length === 0 ? (
            <EmptyState icon={HeartLeafIcon} title="No workouts yet" body="Log one here or sync your health app." />
          ) : (
            <>
              <SectionLabel>WORKOUTS</SectionLabel>
              {workouts.slice(0, showAll ? workouts.length : 5).map((workout) => {
                const key = `${workout.source}:${workout.id}`;
                return (
                  <Card key={key}>
                    <AppText variant="subheading">{workoutName(workout)}</AppText>
                    <AppText variant="caption" tone="secondary">
                      {formatMealTime(workout.endAt, now)} · {Math.max(1, Math.round(workout.minutes))} min
                    </AppText>
                    {workout.activeCalories !== undefined ? (
                      <AppText variant="caption" tone="secondary">
                        {workout.source === 'manual' ? 'Estimated ' : ''}{workout.activeCalories} active kcal
                      </AppText>
                    ) : null}
                    <Button label={removeKey === key ? 'Confirm remove' : 'Remove'} size="sm" variant="ghost"
                      accessibilityLabel={`${removeKey === key ? 'Confirm remove' : 'Remove'} ${workoutName(workout)}`}
                      onPress={() => {
                        if (removeKey === key) {
                          onRemove(workout.source, workout.id);
                          setRemoveKey(null);
                        } else {
                          setRemoveKey(key);
                        }
                      }}
                    />
                  </Card>
                );
              })}
              {workouts.length > 5 ? <Button label={showAll ? 'Show fewer' : 'Show all workouts'} variant="ghost" size="sm" onPress={() => setShowAll(!showAll)} /> : null}
            </>
          )}
          <Button label="About Activity" variant="ghost" size="sm" expanded={showInfo} onPress={() => setShowInfo(!showInfo)} />
          {showInfo ? (
            <Card variant="inset">
              <AppText variant="caption" tone="secondary">
                Workout minutes give your world a temporary energy lift. Sync reads the past 7 days. Your workout log stays on this device.
              </AppText>
              {workouts.some((workout) => workout.source !== 'manual') ? (
                <Button label={clearPending ? 'Confirm clear imported workouts' : 'Clear imported workouts'} variant="danger" size="sm" onPress={() => {
                  if (clearPending) onClearImported();
                  setClearPending(!clearPending);
                }} />
              ) : null}
            </Card>
          ) : null}
        </>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
