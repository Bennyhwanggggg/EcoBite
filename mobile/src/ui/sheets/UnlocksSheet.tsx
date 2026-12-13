import { StyleSheet, View } from 'react-native';

import { buildRankModel, buildUnlocksModel, type UnlockRow } from '../../progression/journalViewModel';
import type { ProgressionState } from '../../progression/types';
import { spacing } from '../../theme';
import { LockIcon, SproutCrestIcon } from '../Icons';
import { AppText, Badge, Card, Gem, ListRow, Notice, SectionLabel } from '../kit';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  progression: ProgressionState;
  onClose: () => void;
};

function Row({ row, first }: { row: UnlockRow; first: boolean }) {
  return (
    <ListRow
      align="top"
      divider={!first}
      style={styles.row}
      accessibilityLabel={row.accessibilityLabel}
      leading={
        <Gem tone={row.earned ? 'good' : 'neutral'} size={36}>
          {(color) =>
            row.earned ? (
              <SproutCrestIcon size={17} color={color} />
            ) : (
              <LockIcon size={16} color={color} />
            )
          }
        </Gem>
      }
    >
      <View style={styles.head}>
        <AppText variant="subheading" style={styles.title}>
          {row.name}
        </AppText>
        <Badge label={row.kindLabel} tone={row.earned ? 'good' : 'neutral'} />
      </View>
      <AppText variant="caption" tone="secondary">
        {row.blurb}
      </AppText>
      {row.earned ? null : (
        <AppText variant="captionStrong" tone="secondary">
          Unlocks at {row.rankLabel}
        </AppText>
      )}
    </ListRow>
  );
}

/**
 * What each rank has unlocked for the player's world, and what is still to come.
 * Until the world can take placed items, this is a list of what is kept for them.
 */
export function UnlocksSheet({ visible, progression, onClose }: Props) {
  const model = buildUnlocksModel(progression);
  const rank = buildRankModel(progression);
  const placesLine =
    model.places === 0
      ? 'Your first rank gives you a place in your world to fill.'
      : `Your rank gives you ${model.places} ${model.places === 1 ? 'place' : 'places'} in your world to fill.`;

  return (
    <BottomSheet
      visible={visible}
      title="Earned for your world"
      subtitle="Plantings and small structures your ranks have unlocked."
      tone="info"
      onClose={onClose}
    >
      <Notice
        tone="info"
        title={`${rank.name} · ${model.earned.length} of ${model.earned.length + model.locked.length} unlocked`}
      >
        <AppText variant="body">
          {placesLine}
          {model.placementAvailable
            ? ''
            : ' Placing them arrives in a coming update. Everything you earn is kept until then.'}
        </AppText>
      </Notice>

      {model.earned.length > 0 ? (
        <View style={styles.section}>
          <SectionLabel>UNLOCKED</SectionLabel>
          <Card style={styles.card}>
            {model.earned.map((row, index) => (
              <Row key={row.id} row={row} first={index === 0} />
            ))}
          </Card>
        </View>
      ) : null}

      {model.locked.length > 0 ? (
        <View style={styles.section}>
          <SectionLabel>STILL TO EARN</SectionLabel>
          <Card style={styles.card}>
            {model.locked.map((row, index) => (
              <Row key={row.id} row={row} first={index === 0} />
            ))}
          </Card>
        </View>
      ) : null}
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
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: {
    flexShrink: 1,
  },
});
