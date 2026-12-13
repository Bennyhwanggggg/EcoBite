import { Switch } from 'react-native';

import { colors } from '../../theme';

type Props = {
  value: boolean;
  onValueChange: (next: boolean) => void;
  accessibilityLabel: string;
};

/** The platform switch in the app's colours. */
export function Toggle({ value, onValueChange, accessibilityLabel }: Props) {
  return (
    <Switch
      value={value}
      onValueChange={onValueChange}
      accessibilityLabel={accessibilityLabel}
      trackColor={{ true: colors.toggle.trackOn, false: colors.toggle.trackOff }}
      thumbColor={colors.toggle.thumb}
      ios_backgroundColor={colors.toggle.trackOff}
    />
  );
}
