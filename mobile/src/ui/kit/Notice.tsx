import type { ReactNode } from 'react';

import type { ToneName } from '../../theme';
import { AppText } from './AppText';
import { Card } from './Card';

type Props = {
  tone?: ToneName;
  title?: string;
  body?: string;
  /** Read out as soon as it appears. Use for something the player must act on. */
  alert?: boolean;
  children?: ReactNode;
};

/** An inline message in a sheet: a warning, an error to recover from, or a confirmation. */
export function Notice({ tone = 'warn', title, body, alert = false, children }: Props) {
  return (
    <Card tone={tone} accessibilityRole={alert ? 'alert' : undefined}>
      {title ? <AppText variant="subheading">{title}</AppText> : null}
      {body ? <AppText variant="body">{body}</AppText> : null}
      {children}
    </Card>
  );
}
