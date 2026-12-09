import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  buildEventHistorySections,
  type EventHistoryRow,
} from '../../events/eventHistoryModel';
import type { EventLog, WorldEventCategory } from '../../events/eventLog';
import { colors, fonts, radii } from '../../theme/tokens';
import {
  BellIcon,
  GearIcon,
  HeartLeafIcon,
  LeafPairIcon,
  MoonCrescentIcon,
  PawIcon,
  SproutCrestIcon,
  VolcanoIcon,
  WaterDropIcon,
} from '../Icons';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  eventLog: EventLog;
  /** Read mark from before the sheet opened; newer rows are flagged as new. */
  newSinceSeq: number;
  onClose: () => void;
};

const CATEGORY_TINT: Record<WorldEventCategory, string> = {
  meal: colors.moss,
  health: '#B4553D',
  ecology: colors.mossOlive,
  wildlife: colors.earth,
  land: colors.lava,
  water: colors.waterDark,
  time: colors.ash,
  system: colors.ash,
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
    case 'system':
      return <GearIcon size={size} color={color} />;
    default:
      return <SproutCrestIcon size={size} color={color} />;
  }
}

function EventRow({ row, first }: { row: EventHistoryRow; first: boolean }) {
  const tint = CATEGORY_TINT[row.category];
  return (
    <View
      style={[styles.row, !first && styles.rowBorder]}
      accessible
      accessibilityLabel={row.accessibilityLabel}
    >
      <View style={[styles.iconChip, { backgroundColor: `${tint}1A` }]}>
        {renderCategoryIcon(row.category, tint)}
      </View>
      <View style={styles.rowBody}>
        <View style={styles.metaLine}>
          <Text style={[styles.category, { color: tint }]} numberOfLines={1}>
            {row.categoryLabel}
          </Text>
          <Text style={styles.time}>{row.timeLabel}</Text>
          {row.isNew ? (
            <View style={styles.newPill}>
              <Text style={styles.newPillText}>New</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.text}>{row.text}</Text>
        {row.repeatLabel ? <Text style={styles.repeat}>{row.repeatLabel}</Text> : null}
      </View>
    </View>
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
        <View style={styles.emptyCard}>
          <View style={styles.emptyIcon}>
            <BellIcon size={22} color={colors.moss} />
          </View>
          <Text style={styles.emptyTitle}>No events yet</Text>
          <Text style={styles.emptyBody}>
            Meal effects, ecology shifts and other changes in your world will collect
            here as they happen.
          </Text>
        </View>
      ) : (
        sections.map((section) => (
          <View key={section.key} style={styles.section}>
            <Text style={styles.dayHeading} accessibilityRole="header">
              {section.title}
            </Text>
            <View style={styles.card}>
              {section.rows.map((row, idx) => (
                <EventRow key={row.id} row={row} first={idx === 0} />
              ))}
            </View>
          </View>
        ))
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 6,
  },
  dayHeading: {
    fontFamily: fonts.bodyBold,
    fontSize: 11.5,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.ash,
    paddingHorizontal: 2,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    paddingHorizontal: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 11,
  },
  rowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(47, 107, 79, 0.16)',
  },
  iconChip: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  rowBody: {
    flex: 1,
    gap: 3,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  category: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
  },
  time: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    color: colors.ash,
    fontVariant: ['tabular-nums'],
  },
  newPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(224, 122, 95, 0.16)',
  },
  newPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    color: '#B4553D',
  },
  text: {
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.ink,
  },
  repeat: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    color: colors.ash,
    fontVariant: ['tabular-nums'],
  },
  emptyCard: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 28,
    paddingHorizontal: 20,
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  emptyIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(47, 107, 79, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    color: colors.ink,
  },
  emptyBody: {
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.ash,
    textAlign: 'center',
  },
});
