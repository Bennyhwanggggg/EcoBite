import { StyleSheet, Text, View } from 'react-native';

import type { MealImpactBadge } from '../../meals/mealModel';
import { colors, fonts, radii } from '../../theme/tokens';

type Props = {
  badges: readonly MealImpactBadge[];
  /** Shown when the meal moved nothing by a full point. */
  emptyLabel?: string;
};

/**
 * Read-only chips for how one meal moved the world. Direction is carried by an
 * arrow and a signed number, not by color alone.
 */
export function ImpactChips({
  badges,
  emptyLabel = 'No noticeable change to your world',
}: Props) {
  if (badges.length === 0) {
    return <Text style={styles.empty}>{emptyLabel}</Text>;
  }
  return (
    <View style={styles.wrap}>
      {badges.map((badge) => {
        const tone = badge.favorable ? colors.moss : colors.lava;
        const sign = badge.deltaPct > 0 ? '+' : '−';
        return (
          <View
            key={badge.id}
            style={[
              styles.chip,
              {
                backgroundColor: badge.favorable
                  ? 'rgba(95, 168, 107, 0.14)'
                  : 'rgba(196, 90, 42, 0.13)',
              },
            ]}
            accessible
            accessibilityLabel={`${badge.label} ${badge.deltaPct > 0 ? 'up' : 'down'} ${Math.abs(
              badge.deltaPct,
            )} points, ${badge.favorable ? 'better' : 'worse'} for your world`}
          >
            <Text style={[styles.arrow, { color: tone }]}>
              {badge.deltaPct > 0 ? '▲' : '▼'}
            </Text>
            <Text style={styles.label}>{badge.label}</Text>
            <Text style={[styles.value, { color: tone }]}>
              {sign}
              {Math.abs(badge.deltaPct)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radii.sm,
  },
  arrow: {
    fontSize: 9,
  },
  label: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    color: colors.ink,
  },
  value: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  empty: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    color: colors.ash,
  },
});
