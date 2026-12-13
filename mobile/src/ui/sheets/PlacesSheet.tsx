import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { PlacedItemSnapshot } from '../../bridge/messages';
import {
  buildPlacesModel,
  type PlaceableRow,
  type PlacedRow,
} from '../../progression/places';
import type { ProgressionState } from '../../progression/types';
import { spacing } from '../../theme';
import { LockIcon, SproutCrestIcon } from '../Icons';
import { AppText, Badge, Button, Card, EmptyState, Gem, ListRow, Notice, SectionLabel } from '../kit';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  progression: ProgressionState;
  /** What the world says is placed in it now. */
  placed: readonly PlacedItemSnapshot[];
  onClose: () => void;
  /** Leave the sheet and choose a spot in the world for this item. */
  onPlace: (kind: string) => void;
  onRemove: (id: string) => void;
  /** What was earned since the Journal was last opened, to flag items a new rank brought. */
  newIds?: readonly string[];
};

function PlacedItemRow({
  row,
  first,
  confirming,
  onPress,
}: {
  row: PlacedRow;
  first: boolean;
  confirming: boolean;
  onPress: () => void;
}) {
  return (
    <ListRow
      align="top"
      divider={!first}
      style={styles.row}
      accessibilityLabel={row.accessibilityLabel}
      leading={
        <Gem tone={row.struggling ? 'warn' : 'good'} size={36}>
          {(color) => <SproutCrestIcon size={17} color={color} />}
        </Gem>
      }
    >
      <AppText variant="subheading">{row.name}</AppText>
      <AppText variant="caption" tone="secondary">
        {row.status}
      </AppText>
      {row.struggling ? (
        <AppText variant="caption" tone="secondary">
          Plantings pick up as your recent meals get lighter on your world.
        </AppText>
      ) : null}
      <View style={styles.action}>
        <Button
          label={confirming ? 'Tap again to remove' : 'Remove'}
          accessibilityLabel={confirming ? `Confirm remove ${row.name}` : `Remove ${row.name}`}
          variant={confirming ? 'danger' : 'ghost'}
          size="sm"
          onPress={onPress}
        />
      </View>
    </ListRow>
  );
}

function PlaceableItemRow({
  row,
  first,
  locked,
  canPlace,
  isNew,
  onPlace,
}: {
  row: PlaceableRow;
  first: boolean;
  locked: boolean;
  canPlace: boolean;
  isNew: boolean;
  onPlace: () => void;
}) {
  return (
    <ListRow
      align="top"
      divider={!first}
      style={styles.row}
      accessibilityLabel={isNew ? `New. ${row.accessibilityLabel}` : row.accessibilityLabel}
      leading={
        <Gem tone={locked ? 'neutral' : 'good'} size={36}>
          {(color) =>
            locked ? <LockIcon size={16} color={color} /> : <SproutCrestIcon size={17} color={color} />
          }
        </Gem>
      }
    >
      <View style={styles.head}>
        <AppText variant="subheading" style={styles.title}>
          {row.name}
        </AppText>
        <View style={styles.badges}>
          {isNew ? <Badge label="New" tone="bad" /> : null}
          <Badge label={row.kindLabel} tone={locked ? 'neutral' : 'good'} />
        </View>
      </View>
      <AppText variant="caption" tone="secondary">
        {row.blurb}
      </AppText>
      {locked ? (
        <AppText variant="captionStrong" tone="secondary">
          Unlocks at {row.rankLabel}
        </AppText>
      ) : (
        <View style={styles.action}>
          <Button
            label="Place in world"
            accessibilityLabel={`Place ${row.name} in your world`}
            accessibilityHint={
              canPlace ? 'Closes this sheet so you can choose a spot' : 'All your places are in use'
            }
            variant="secondary"
            size="sm"
            disabled={!canPlace}
            onPress={onPlace}
          />
        </View>
      )}
    </ListRow>
  );
}

/**
 * What the player has placed in their world, what their ranks have unlocked and is
 * ready to place, and what is still to come.
 */
export function PlacesSheet({
  visible,
  progression,
  placed,
  onClose,
  onPlace,
  onRemove,
  newIds = [],
}: Props) {
  const model = buildPlacesModel(progression, placed);
  const newRanks = newIds.filter((id) => id.startsWith('rank:')).map((id) => Number(id.slice(5)));
  // A rank reached since the Journal was last opened, and any rank passed on the way to it.
  const newFrom = newRanks.length > 0 ? Math.min(...newRanks) : Number.POSITIVE_INFINITY;
  // What is new comes first, so it is seen without scrolling past what was already there.
  const ready = [
    ...model.ready.filter((row) => row.rank >= newFrom),
    ...model.ready.filter((row) => row.rank < newFrom),
  ];
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);

  return (
    <BottomSheet
      visible={visible}
      title="Places"
      subtitle="What you have earned for your world, and where you have put it."
      tone="info"
      onClose={onClose}
    >
      <Notice tone="info" title={`${model.rankName} · ${model.unlocked} of ${model.total} unlocked`}>
        <AppText variant="body">
          {model.summary}
          {model.places > 0 && !model.canPlace ? ' Remove something to place something else.' : ''}
        </AppText>
      </Notice>

      <View style={styles.section}>
        <SectionLabel>IN YOUR WORLD</SectionLabel>
        {model.inWorld.length === 0 ? (
          <EmptyState
            icon={SproutCrestIcon}
            tone="info"
            title="Nothing placed yet"
            body={
              model.ready.length === 0
                ? 'Log a meal to earn your first rank. It comes with a wildflower patch, a stone cairn and a place to put one.'
                : 'Choose something below, then pan your world to a spot for it.'
            }
          />
        ) : (
          <Card style={styles.card}>
            {model.inWorld.map((row, index) => (
              <PlacedItemRow
                key={row.id}
                row={row}
                first={index === 0}
                confirming={pendingRemoveId === row.id}
                onPress={() => {
                  if (pendingRemoveId === row.id) {
                    setPendingRemoveId(null);
                    onRemove(row.id);
                  } else {
                    setPendingRemoveId(row.id);
                  }
                }}
              />
            ))}
          </Card>
        )}
      </View>

      {model.ready.length > 0 ? (
        <View style={styles.section}>
          <SectionLabel>READY TO PLACE</SectionLabel>
          <Card style={styles.card}>
            {ready.map((row, index) => (
              <PlaceableItemRow
                key={row.kind}
                row={row}
                first={index === 0}
                locked={false}
                canPlace={model.canPlace}
                isNew={row.rank >= newFrom}
                onPlace={() => onPlace(row.kind)}
              />
            ))}
          </Card>
        </View>
      ) : null}

      {model.locked.length > 0 ? (
        <View style={styles.section}>
          <SectionLabel>STILL TO EARN</SectionLabel>
          <Card style={styles.card}>
            {model.locked.map((row, index) => (
              <PlaceableItemRow
                key={row.kind}
                row={row}
                first={index === 0}
                locked
                canPlace={false}
                isNew={false}
                onPlace={() => undefined}
              />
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
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  action: {
    flexDirection: 'row',
    marginTop: spacing.xs,
  },
});
