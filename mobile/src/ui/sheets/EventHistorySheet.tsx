import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  buildEventHistorySections,
  type EventHistoryRow,
} from '../../events/eventHistoryModel';
import type { EventLog, WorldEventCategory } from '../../events/eventLog';
import { spacing, type ToneName } from '../../theme';
import {
  BellIcon,
  GearIcon,
  HeartLeafIcon,
  JournalIcon,
  LeafPairIcon,
  MoonCrescentIcon,
  PawIcon,
  SproutCrestIcon,
  VolcanoIcon,
  WaterDropIcon,
} from '../Icons';
import { AppText, Badge, Card, EmptyState, Gem, ListRow, SectionLabel } from '../kit';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  eventLog: EventLog;
  /** Read mark from before the sheet opened; newer rows are flagged as new. */
  newSinceSeq: number;
  onClose: () => void;
};

const CATEGORY_TONE: Record<WorldEventCategory, ToneName> = {
  meal: 'good',
  health: 'warn',
  ecology: 'good',
  wildlife: 'neutral',
  land: 'bad',
  water: 'info',
  time: 'neutral',
  journal: 'warn',
  system: 'neutral',
};

function renderCategoryIcon(category: WorldEventCategory, color: string): ReactNode {
  const size = 17;
  switch (category) {
    case 'meal':
      return <LeafPairIcon size={size} color={color} />;
    case 'health':
      return <HeartLeafIcon size={size} color={color} />;
    case 'wildlife':
      return <PawIcon size={size} color={color} />;
    case 'land':
      return <VolcanoIcon size={size} color={color} />;
    case 'water':
      return <WaterDropIcon size={size} color={color} />;
    case 'time':
      return <MoonCrescentIcon size={size} color={color} />;
    case 'journal':
      return <JournalIcon size={size} color={color} />;
    case 'system':
      return <GearIcon size={size} color={color} />;
    default:
      return <SproutCrestIcon size={size} color={color} />;
  }
}

function EventRow({ row, first }: { row: EventHistoryRow; first: boolean }) {
  const tone = CATEGORY_TONE[row.category];
  return (
    <ListRow
      align="top"
      divider={!first}
      style={styles.row}
      accessibilityLabel={row.accessibilityLabel}
      leading={
        <Gem tone={tone} size={36}>
          {(color) => renderCategoryIcon(row.category, color)}
        </Gem>
      }
    >
      <View style={styles.metaLine}>
        <AppText variant="captionStrong" tone={tone} numberOfLines={1} style={styles.category}>
          {row.categoryLabel}
        </AppText>
        <AppText variant="caption" tone="secondary">
          {row.timeLabel}
        </AppText>
        {row.isNew ? <Badge label="New" tone="bad" /> : null}
      </View>
      <AppText variant="body">{row.text}</AppText>
      {row.repeatLabel ? (
        <AppText variant="caption" tone="secondary">
          {row.repeatLabel}
        </AppText>
      ) : null}
    </ListRow>
  );
}

export function EventHistorySheet({ visible, eventLog, newSinceSeq, onClose }: Props) {
  const sections = buildEventHistorySections(eventLog, new Date(), newSinceSeq);

  return (
    <BottomSheet
      visible={visible}
      title="Event History"
      subtitle="What has happened in your world, newest first."
      onClose={onClose}
    >
      {sections.length === 0 ? (
        <EmptyState
          icon={BellIcon}
          title="No events yet"
          body="Meal effects, ecology shifts and other changes in your world will collect here as they happen."
        />
      ) : (
        sections.map((section) => (
          <View key={section.key} style={styles.section}>
            <SectionLabel>{section.title}</SectionLabel>
            <Card style={styles.card}>
              {section.rows.map((row, idx) => (
                <EventRow key={row.id} row={row} first={idx === 0} />
              ))}
            </Card>
          </View>
        ))
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.sm,
  },
  card: {
    paddingVertical: spacing.xs,
    gap: 0,
  },
  row: {
    paddingVertical: spacing.md,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  category: {
    flexShrink: 1,
  },
});
