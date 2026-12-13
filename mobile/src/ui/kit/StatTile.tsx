import type { ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from './AppText';
import { Card } from './Card';

type Props = {
  value: ReactNode;
  label: string;
  /** Art above the value, e.g. a habitat icon. */
  leading?: ReactNode;
  align?: 'left' | 'center';
  /** Keeps the label on one line, shrinking it a little if needed. For narrow tiles. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** One number with its name, for grids of figures. */
export function StatTile({
  value,
  label,
  leading,
  align = 'left',
  compact = false,
  style,
}: Props) {
  return (
    <Card variant="inset" style={[align === 'center' && styles.center, style]}>
      {leading}
      <AppText variant="numericLarge" numberOfLines={1}>
        {value}
      </AppText>
      <AppText
        variant="caption"
        tone="secondary"
        numberOfLines={compact ? 1 : 2}
        adjustsFontSizeToFit={compact}
        minimumFontScale={0.8}
        align={align}
      >
        {label}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
  },
});
