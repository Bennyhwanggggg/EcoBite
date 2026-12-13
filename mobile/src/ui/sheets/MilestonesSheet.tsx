import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { buildMilestoneSections, type MilestoneRow } from '../../progression/journalViewModel';
import type { ProgressionState } from '../../progression/types';
import { spacing } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { LockIcon, RingsIcon } from '../Icons';
import { AppText, Badge, Card, Gem, ListRow, Notice, ProgressBar, SectionLabel } from '../kit';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  progression: ProgressionState;
  /** Earned since the Journal was last opened; flagged as new. */
  newIds: readonly string[];
  /** Injected in tests; defaults to the device clock. */
  nowMs?: number;
  onClose: () => void;
};

function Row({ row, first }: { row: MilestoneRow; first: boolean }) {
  const { colors } = useTheme();
  return (
    <ListRow
      align="top"
      divider={!first}
      style={styles.row}
      accessibilityLabel={row.accessibilityLabel}
      leading={
        <Gem tone={row.earned ? 'warn' : 'neutral'} size={36}>
          {(color) =>
            row.earned ? <RingsIcon size={17} color={color} /> : <LockIcon size={16} color={color} />
          }
        </Gem>
      }
    >
      <View style={styles.head}>
        <AppText variant="subheading" style={styles.title}>
          {row.title}
        </AppText>
        {row.isNew ? <Badge label="New" tone="bad" /> : null}
      </View>
      {row.earned ? (
        <AppText variant="captionStrong" tone="good">
          {row.earnedLabel}
        </AppText>
      ) : (
        <AppText variant="caption" tone="secondary">
          {row.detail}
        </AppText>
      )}
      {row.progressLabel ? (
        <View style={styles.progress}>
          <View style={styles.bar}>
            <ProgressBar value={row.percent} tone="warn" size="sm" minVisible={3} />
          </View>
          <AppText variant="numeric">{row.progressLabel}</AppText>
        </View>
      ) : null}
      <View style={styles.rings}>
        <RingsIcon size={13} color={colors.tone.warn.fg} />
        <AppText variant="captionStrong" tone="warn">
          {row.earned ? `+${row.ringsLabel}` : row.ringsLabel}
        </AppText>
      </View>
    </ListRow>
  );
}

/** Every one-off milestone, by group: what has been earned, and what each open one takes. */
export function MilestonesSheet({ visible, progression, newIds, nowMs, onClose }: Props) {
  const [openedAt] = useState(() => Date.now());
  const sections = buildMilestoneSections(progression, nowMs ?? openedAt, newIds);
  const earned = sections.reduce((sum, section) => sum + section.earned, 0);
  const total = sections.reduce((sum, section) => sum + section.rows.length, 0);

  return (
    <BottomSheet
      visible={visible}
      title="Milestones"
      subtitle={`${earned} of ${total} earned. Each one is kept for good.`}
      tone="warn"
      onClose={onClose}
    >
      {earned === 0 ? (
        <Notice
          tone="info"
          title="None earned yet"
          body="Your first meal earns the first one. Each row below says what it takes, and none of them has a deadline."
        />
      ) : null}
      {sections.map((section) => (
        <View key={section.group} style={styles.section}>
          <SectionLabel>
            {section.title} · {section.earned} of {section.rows.length}
          </SectionLabel>
          <Card style={styles.card}>
            {section.rows.map((row, index) => (
              <Row key={row.id} row={row} first={index === 0} />
            ))}
          </Card>
        </View>
      ))}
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
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    flexShrink: 1,
  },
  progress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  bar: {
    flex: 1,
  },
  rings: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
});
