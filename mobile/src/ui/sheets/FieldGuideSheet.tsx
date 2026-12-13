import { StyleSheet, View } from 'react-native';

import type { HabitatDomainId } from '../../insights/insightsModel';
import { ESTABLISHED_DAYS, SETTLED_DAYS } from '../../progression/catalog';
import {
  buildFieldGuideModel,
  type FieldGuideEntry,
  type FieldGuideStamp,
} from '../../progression/journalViewModel';
import type { ProgressionState } from '../../progression/types';
import { spacing, type ToneName } from '../../theme';
import { DomainHabitatIcon, PawIcon } from '../Icons';
import { AppText, Card, Chip, EmptyState, Gem, ListRow, SectionLabel, StatTile } from '../kit';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  progression: ProgressionState;
  onClose: () => void;
};

const HABITAT_TONE: Record<HabitatDomainId, ToneName> = {
  land: 'good',
  water: 'info',
  amphibious: 'warn',
  sky: 'neutral',
};

const STAMP_TONE: Record<FieldGuideStamp, ToneName> = {
  Recorded: 'neutral',
  Settled: 'good',
  Established: 'warn',
  Spotted: 'info',
};

function Entry({
  entry,
  domain,
  first,
}: {
  entry: FieldGuideEntry;
  domain: HabitatDomainId;
  first: boolean;
}) {
  return (
    <ListRow
      align="top"
      divider={!first}
      style={styles.row}
      accessibilityLabel={entry.accessibilityLabel}
      leading={
        <Gem tone={HABITAT_TONE[domain]} size={36}>
          {(color) => <DomainHabitatIcon domain={domain} size={17} color={color} />}
        </Gem>
      }
    >
      <AppText variant="subheading">{entry.label}</AppText>
      <AppText variant="caption" tone="secondary">
        {entry.role}
      </AppText>
      <View style={styles.stamps}>
        {entry.stamps.map((stamp) => (
          <Chip key={stamp} label={stamp} tone={STAMP_TONE[stamp]} />
        ))}
      </View>
      {entry.note ? (
        <AppText variant="caption" tone="secondary">
          {entry.note}
        </AppText>
      ) : null}
    </ListRow>
  );
}

/**
 * A page for every species recorded in the player's world. A species is
 * recorded when it is there, settles once it has been there on a week of
 * visits, and is established after a month of them.
 */
export function FieldGuideSheet({ visible, progression, onClose }: Props) {
  const model = buildFieldGuideModel(progression);

  return (
    <BottomSheet
      visible={visible}
      title="Field guide"
      subtitle="The animals of your world, and how long each has been with you."
      tone="good"
      onClose={onClose}
      disclaimer={`Recorded: the species is living in your world. Settled: it was there on ${SETTLED_DAYS} days you visited. Established: on ${ESTABLISHED_DAYS} days. Spotted: you found one in your world and tapped it. A species your world can no longer feed stops counting days until it returns.`}
    >
      {model.recorded === 0 ? (
        <EmptyState
          icon={PawIcon}
          title="No species recorded yet"
          body="Enter your world and its animals are recorded here. Come back on other days and they settle in."
          accessibilityLabel="Field guide is empty. Enter your world to record its species."
        />
      ) : (
        <>
          <View style={styles.summary}>
            <StatTile value={model.recorded} label="recorded" align="center" style={styles.tile} />
            <StatTile value={model.settled} label="settled" align="center" style={styles.tile} />
            <StatTile
              value={model.established}
              label="established"
              align="center"
              compact
              style={styles.tile}
            />
            <StatTile value={model.spotted} label="spotted" align="center" style={styles.tile} />
          </View>
          {model.sections.map((section) => (
            <View key={section.id} style={styles.section}>
              <SectionLabel>{section.title}</SectionLabel>
              <Card style={styles.card}>
                {section.entries.map((entry, index) => (
                  <Entry key={entry.id} entry={entry} domain={section.id} first={index === 0} />
                ))}
              </Card>
            </View>
          ))}
        </>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  // Four tiles: two rows of two, so each label keeps its room at a large system font.
  summary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  tile: {
    flexGrow: 1,
    flexBasis: '40%',
  },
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
  stamps: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs + 2,
    paddingTop: spacing.xxs,
  },
});
