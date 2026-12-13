import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { MealRecord } from '../../meals/types';
import {
  buildJournalModel,
  buildNewSinceModel,
  type WeekDayModel,
} from '../../progression/journalViewModel';
import type { ProgressionState } from '../../progression/types';
import { borderWidth, radii, spacing } from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';
import { ArrowRightIcon, CheckIcon, JournalIcon, PawIcon, RingsIcon, SproutCrestIcon } from '../Icons';
import {
  AppText,
  Badge,
  Button,
  Card,
  EmptyState,
  Gem,
  ListRow,
  Notice,
  ProgressBar,
  SectionLabel,
  StatTile,
} from '../kit';
import { useEasedNumber } from '../useEasedNumber';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  progression: ProgressionState;
  meals: readonly MealRecord[];
  /** Injected in tests; defaults to the device clock. */
  nowMs?: number;
  onClose: () => void;
  onOpenMilestones: () => void;
  onOpenFieldGuide: () => void;
  onOpenPlaces: () => void;
  /** How many items the world holds for the player now. */
  placedCount?: number;
  /** What was earned since the Journal was last opened, as the ids that were unseen. */
  newIds?: readonly string[];
  /** Show what is new in place, without the count moving. */
  reduceMotion?: boolean;
};

const DAY_MARK = 26;

/** Lists of new ids whose count-up has been shown. Keyed by the list itself, which lasts one visit. */
const shownMoving = new WeakSet<object>();

function DayMark({ day }: { day: WeekDayModel }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.day} accessible accessibilityLabel={day.accessibilityLabel}>
      <AppText variant={day.isToday ? 'captionStrong' : 'caption'} tone={day.isToday ? 'primary' : 'secondary'}>
        {day.initial}
      </AppText>
      <View
        style={[
          styles.dayMark,
          day.state === 'logged' && styles.dayLogged,
          day.state === 'ahead' && styles.dayAhead,
          day.isToday && day.state !== 'logged' && styles.dayToday,
        ]}
      >
        {/* A tick, an empty ring or a small dot: the state never rests on colour alone. */}
        {day.state === 'logged' ? (
          <CheckIcon size={14} color={colors.text.inverse} />
        ) : day.state === 'ahead' ? (
          <View style={styles.dayDot} />
        ) : null}
      </View>
    </View>
  );
}

/**
 * The Journal: the player's rank, this week's three goals, and the way into
 * milestones, the field guide and what they have earned. Nothing here can be
 * lost, and no food is graded.
 */
export function JournalSheet({
  visible,
  progression,
  meals,
  nowMs,
  onClose,
  onOpenMilestones,
  onOpenFieldGuide,
  onOpenPlaces,
  placedCount = 0,
  newIds = [],
  reduceMotion = false,
}: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [openedAt] = useState(() => Date.now());
  const model = buildJournalModel(progression, meals, nowMs ?? openedAt);
  const { rank } = model;
  // What was new when the sheet opened stays up while it is open.
  const [fresh] = useState(() => buildNewSinceModel(newIds));
  const gained = fresh?.rings ?? 0;
  // The count moves the first time this news is shown, not each time the player comes
  // back to the Journal from one of its sheets.
  const [animate] = useState(() => !reduceMotion && gained > 0 && !shownMoving.has(newIds));
  useEffect(() => {
    if (gained > 0) shownMoving.add(newIds);
    // Noted once, for the news this sheet opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The count and the bar move once, from where they stood to where they stand now.
  const ringsShown = Math.round(useEasedNumber(Math.max(0, rank.rings - gained), rank.rings, { animate }));
  const barNow = rank.next?.percent ?? 100;
  const barBefore =
    fresh?.rankReached != null || !rank.next ? 0 : Math.max(0, barNow - (gained / rank.next.span) * 100);
  const barShown = useEasedNumber(barBefore, barNow, { animate });
  const placeFree = fresh?.rankReached != null && placedCount < rank.places;

  return (
    <BottomSheet
      visible={visible}
      title="Journal"
      subtitle="This week’s goals, your milestones, and what you have earned for your world."
      tone="warn"
      onClose={onClose}
      disclaimer="A world-friendly meal is lighter on land, water, wildlife and air than a balanced plate. It is about your world, not about calories or good and bad food. Nothing is ever taken away for a meal."
    >
      {model.isEmpty ? (
        <EmptyState
          icon={JournalIcon}
          tone="warn"
          title="Your journal starts with your first meal"
          body="Log a meal from Meals or Scan. It earns your first two rings and your first rank. Goals start fresh every Monday, and nothing you earn is ever taken away."
          accessibilityLabel="Journal is empty. Log your first meal to start it."
        />
      ) : null}

      {fresh ? (
        <Notice tone="good" title={fresh.title}>
          <View accessible accessibilityLabel={fresh.accessibilityLabel} style={styles.fresh}>
            {fresh.lines.map((line) => (
              <AppText key={line} variant="body">
                {line}
              </AppText>
            ))}
            {fresh.rings > 0 ? (
              <View style={styles.ringTag}>
                <RingsIcon size={13} color={colors.tone.good.fg} />
                <AppText variant="captionStrong" tone="good">
                  +{fresh.rings} {fresh.rings === 1 ? 'ring' : 'rings'} since you last looked
                </AppText>
              </View>
            ) : null}
          </View>
          {placeFree ? (
            <View style={styles.freshAction}>
              <Button
                label="Choose a place for it"
                accessibilityLabel="Open Places to put something in your world"
                variant="secondary"
                size="sm"
                onPress={onOpenPlaces}
              />
            </View>
          ) : null}
        </Notice>
      ) : null}

      <Card accessible accessibilityLabel={rank.accessibilityLabel}>
        <View style={styles.rankRow}>
          <Gem tone="warn" size={52}>
            {(color) => <RingsIcon size={26} color={color} />}
          </Gem>
          <View style={styles.rankText}>
            <SectionLabel>STEWARD RANK</SectionLabel>
            <AppText variant="heading">{rank.name}</AppText>
          </View>
          <View style={styles.rankRings}>
            <AppText variant="display">{ringsShown}</AppText>
            <AppText variant="caption" tone="secondary">
              {rank.rings === 1 ? 'ring' : 'rings'}
            </AppText>
          </View>
        </View>
        {rank.next ? (
          <>
            <ProgressBar value={barShown} tone="warn" minVisible={3} />
            <AppText variant="caption" tone="secondary">
              {rank.next.label}
            </AppText>
          </>
        ) : (
          <AppText variant="caption" tone="secondary">
            This is the highest rank. Every 20 more rings adds a place, up to 12.
          </AppText>
        )}
      </Card>

      <SectionLabel>THIS WEEK</SectionLabel>
      <Card>
        <View style={styles.week}>
          {model.weekDays.map((day) => (
            <DayMark key={day.key} day={day} />
          ))}
        </View>
        {model.goals.map((goal, index) => (
          <View
            key={goal.id}
            style={[styles.goal, index > 0 && styles.goalDivider]}
            accessible
            accessibilityLabel={goal.accessibilityLabel}
          >
            <View style={styles.goalHead}>
              <AppText variant="bodyLargeStrong" style={styles.goalTitle}>
                {goal.title}
              </AppText>
              {goal.done ? (
                <Badge label="Done" tone="good" />
              ) : (
                <AppText variant="numeric">{goal.progressLabel}</AppText>
              )}
            </View>
            <ProgressBar value={goal.percent} tone={goal.done ? 'good' : 'warn'} size="sm" />
            <View style={styles.goalFoot}>
              <AppText variant="caption" tone="secondary" style={styles.goalDetail}>
                {goal.detail}
              </AppText>
              <View style={styles.ringTag}>
                <RingsIcon size={13} color={colors.tone.warn.fg} />
                <AppText variant="captionStrong" tone="warn">
                  {goal.done ? '+1' : '1 ring'}
                </AppText>
              </View>
            </View>
          </View>
        ))}
        <AppText variant="caption" tone="secondary">
          New goals every Monday. Nothing is lost if a week is missed.
        </AppText>
      </Card>

      <Card style={styles.menu}>
        <ListRow
          title="Milestones"
          subtitle={`${model.milestonesEarned} of ${model.milestonesTotal} earned`}
          onPress={onOpenMilestones}
          accessibilityLabel={`Milestones, ${model.milestonesEarned} of ${model.milestonesTotal} earned`}
          leading={
            <Gem tone="warn" size={36}>
              {(color) => <RingsIcon size={17} color={color} />}
            </Gem>
          }
          trailing={<ArrowRightIcon size={18} color={colors.text.secondary} />}
        />
        <ListRow
          divider
          title="Field guide"
          subtitle={
            model.speciesRecorded === 0
              ? 'Fills in when you enter your world'
              : `${model.speciesRecorded} recorded, ${model.speciesSettled} settled`
          }
          onPress={onOpenFieldGuide}
          accessibilityLabel={`Field guide, ${model.speciesRecorded} species recorded, ${model.speciesSettled} settled`}
          leading={
            <Gem tone="good" size={36}>
              {(color) => <PawIcon size={17} color={color} />}
            </Gem>
          }
          trailing={<ArrowRightIcon size={18} color={colors.text.secondary} />}
        />
        <ListRow
          divider
          title="Places"
          subtitle={
            model.rank.places === 0
              ? `${model.unlocksEarned} of ${model.unlocksTotal} unlocked`
              : `${placedCount} of ${model.rank.places} in use, ${model.unlocksEarned} of ${model.unlocksTotal} unlocked`
          }
          onPress={onOpenPlaces}
          accessibilityLabel={`Places, ${placedCount} of ${model.rank.places} in use, ${model.unlocksEarned} of ${model.unlocksTotal} unlocked`}
          leading={
            <Gem tone="info" size={36}>
              {(color) => <SproutCrestIcon size={17} color={color} />}
            </Gem>
          }
          trailing={<ArrowRightIcon size={18} color={colors.text.secondary} />}
        />
      </Card>

      <SectionLabel>YOUR RECORD</SectionLabel>
      <View style={styles.record}>
        {model.record.map((item) => (
          <StatTile
            key={item.label}
            value={item.value}
            label={item.label}
            align="center"
            style={styles.recordTile}
          />
        ))}
      </View>
    </BottomSheet>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    rankRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    rankText: {
      flex: 1,
      gap: spacing.xxs,
    },
    rankRings: {
      alignItems: 'center',
    },
    fresh: {
      gap: spacing.xs,
    },
    freshAction: {
      flexDirection: 'row',
      marginTop: spacing.xs,
    },
    week: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingBottom: spacing.xs,
    },
    day: {
      alignItems: 'center',
      gap: spacing.xs,
    },
    dayMark: {
      width: DAY_MARK,
      height: DAY_MARK,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: borderWidth.regular,
      borderColor: colors.border.strong,
      backgroundColor: colors.surface.inset,
    },
    dayLogged: {
      backgroundColor: colors.action.primary.face,
      borderColor: colors.action.primary.border,
    },
    dayAhead: {
      borderColor: colors.border.subtle,
      backgroundColor: colors.surface.card,
    },
    dayToday: {
      borderWidth: borderWidth.lip - 1,
      borderColor: colors.text.primary,
    },
    dayDot: {
      width: spacing.xs,
      height: spacing.xs,
      borderRadius: radii.pill,
      backgroundColor: colors.border.strong,
    },
    goal: {
      gap: spacing.xs + 2,
      paddingVertical: spacing.sm,
    },
    goalDivider: {
      borderTopWidth: borderWidth.hairline,
      borderTopColor: colors.border.subtle,
    },
    goalHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    goalTitle: {
      flex: 1,
    },
    goalFoot: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    goalDetail: {
      flex: 1,
    },
    ringTag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    menu: {
      paddingVertical: spacing.xs,
      gap: 0,
    },
    record: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    recordTile: {
      width: '30%',
      flexGrow: 1,
    },
  }),
);
