import { StyleSheet, View } from 'react-native';

import type { MealImpactBadge } from '../../meals/mealModel';
import { spacing } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { TrendArrowIcon } from '../Icons';
import { AppText, Chip } from '../kit';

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
  const { colors } = useTheme();
  if (badges.length === 0) {
    return (
      <AppText variant="caption" tone="secondary">
        {emptyLabel}
      </AppText>
    );
  }
  return (
    <View style={styles.wrap}>
      {badges.map((badge) => {
        const tone = badge.favorable ? 'good' : 'bad';
        const sign = badge.deltaPct > 0 ? '+' : '−';
        return (
          <Chip
            key={badge.id}
            tone={tone}
            label={badge.label}
            accessibilityLabel={`${badge.label} ${badge.deltaPct > 0 ? 'up' : 'down'} ${Math.abs(
              badge.deltaPct,
            )} points, ${badge.favorable ? 'better' : 'worse'} for your world`}
            leading={
              <TrendArrowIcon
                direction={badge.deltaPct > 0 ? 'up' : 'down'}
                color={colors.tone[tone].fg}
              />
            }
            trailing={
              <AppText variant="label" tone={tone}>
                {sign}
                {Math.abs(badge.deltaPct)}
              </AppText>
            }
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm - 2,
  },
});
