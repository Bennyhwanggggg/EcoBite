import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  estimateActiveCalories,
  WORKOUT_ACTIVITIES,
  type Workout,
  type WorkoutActivity,
} from '../../activity/workouts';
import { spacing } from '../../theme';
import { AppText, Button, Card, Chip, TextField } from '../kit';

const activities = Object.entries(WORKOUT_ACTIVITIES) as [WorkoutActivity, { label: string; met: number | null }][];
const formatTime = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

export function WorkoutEntry({ onSave, onCancel }: {
  onSave: (workout: Workout) => void;
  onCancel: () => void;
}) {
  const [activity, setActivity] = useState<WorkoutActivity | null>(null);
  const [showTypes, setShowTypes] = useState(false);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [duration, setDuration] = useState('');
  const [showTime, setShowTime] = useState(false);
  const [day, setDay] = useState<'today' | 'yesterday'>('today');
  const [time, setTime] = useState(() => formatTime(new Date()));
  const [showEstimate, setShowEstimate] = useState(false);
  const [weight, setWeight] = useState('');
  const [error, setError] = useState('');
  const saved = useRef(false);
  const minutes = Number(duration);
  const kg = Number(weight.replace(',', '.'));
  const kcal = activity && showEstimate ? estimateActiveCalories(activity, minutes, kg) : undefined;
  const filtered = activities.filter(([id, { label }]) =>
    id === 'other' || label.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const save = () => {
    if (saved.current) return;
    if (!activity || !/^\d+$/.test(duration) || minutes < 1 || minutes > 1440) {
      setError('Choose an activity and enter a duration from 1 to 1,440 minutes.');
      return;
    }
    if (showEstimate && weight.trim() && kcal === undefined) {
      setError('Enter a weight from 20 to 500 kg, or leave it blank.');
      return;
    }
    const now = Date.now();
    const ended = new Date(now);
    if (showTime) {
      const clock = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
      if (!clock) {
        setError('Enter an end time in 24-hour format, like 18:30.');
        return;
      }
      if (day === 'yesterday') ended.setDate(ended.getDate() - 1);
      ended.setHours(Number(clock[1]), Number(clock[2]), 0, 0);
      if (ended.getTime() > now) {
        setError('Choose an end time in the past.');
        return;
      }
    }
    const endAt = ended.getTime();
    saved.current = true;
    onSave({
      id: `manual-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      source: 'manual',
      activity,
      ...(activity === 'other' && name.trim() ? { name: name.trim() } : {}),
      minutes,
      startAt: endAt - minutes * 60_000,
      endAt,
      ...(kcal !== undefined ? { activeCalories: kcal } : {}),
    });
  };

  return (
    <Card>
      <AppText variant="subheading">Log a workout</AppText>
      <Button
        label={activity ? WORKOUT_ACTIVITIES[activity].label : 'Choose activity'}
        variant="secondary"
        expanded={showTypes}
        onPress={() => setShowTypes(!showTypes)}
      />
      {showTypes ? <>
        <TextField accessibilityLabel="Search activities" placeholder="Search activities" value={search} onChangeText={setSearch} />
        <View style={styles.actions}>
          {filtered.map(([id, { label }]) => (
            <Chip key={id} label={label} selected={activity === id} onPress={() => {
              setActivity(id);
              setSearch('');
              setShowTypes(false);
              setShowEstimate(false);
              setError('');
            }} />
          ))}
        </View>
      </> : null}
      {activity === 'other' ? (
        <TextField accessibilityLabel="Workout name" placeholder="Workout name (optional)" maxLength={64} value={name} onChangeText={setName} />
      ) : null}
      <AppText variant="captionStrong">Duration (minutes)</AppText>
      <TextField accessibilityLabel="Duration (minutes)" inputMode="numeric" maxLength={4} value={duration} onChangeText={setDuration} />
      <Button label="Change end time" variant="ghost" size="sm" expanded={showTime} onPress={() => setShowTime(!showTime)} />
      {showTime ? <>
        <View style={styles.actions}>
          <Chip label="Today" selected={day === 'today'} onPress={() => setDay('today')} />
          <Chip label="Yesterday" selected={day === 'yesterday'} onPress={() => setDay('yesterday')} />
        </View>
        <TextField accessibilityLabel="End time (24-hour)" value={time} maxLength={5} onChangeText={setTime} />
      </> : null}
      {activity && WORKOUT_ACTIVITIES[activity].met !== null ? (
        <Button label="Estimate calories" variant="ghost" size="sm" expanded={showEstimate} onPress={() => setShowEstimate(!showEstimate)} />
      ) : null}
      {showEstimate ? <>
        <AppText variant="captionStrong">Body weight (kg)</AppText>
        <TextField accessibilityLabel="Body weight (kg)" inputMode="decimal" maxLength={6} value={weight} onChangeText={setWeight} />
        <AppText variant="caption" tone="secondary">
          {kcal === undefined ? 'Used for this estimate only.' : `About ${kcal} active kcal · estimated`}
        </AppText>
      </> : null}
      {error ? <AppText tone="bad" accessibilityRole="alert">{error}</AppText> : null}
      <View style={styles.actions}>
        <Button label="Save workout" onPress={save} />
        <Button label="Cancel" variant="ghost" onPress={onCancel} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
