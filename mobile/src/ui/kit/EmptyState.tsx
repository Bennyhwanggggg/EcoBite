import { StyleSheet } from 'react-native';

import { spacing, type ToneName } from '../../theme';
import { AppText } from './AppText';
import type { IconComponent } from './Button';
import { Card } from './Card';
import { Gem } from './Gem';

type Props = {
  icon: IconComponent;
  title?: string;
  body: string;
  tone?: ToneName;
  accessibilityLabel?: string;
};

/** What a list or a panel shows before it has anything in it. */
export function EmptyState({ icon: Icon, title, body, tone = 'good', accessibilityLabel }: Props) {
  return (
    <Card style={styles.card} accessibilityLabel={accessibilityLabel}>
      <Gem tone={tone} size={56}>
        {(color) => <Icon size={26} color={color} />}
      </Gem>
      {title ? (
        <AppText variant="heading" align="center">
          {title}
        </AppText>
      ) : null}
      <AppText variant="body" tone="secondary" align="center">
        {body}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.xl,
  },
});
