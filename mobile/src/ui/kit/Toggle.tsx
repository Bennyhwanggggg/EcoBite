import { Switch } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';


type Props = {
  value: boolean;
  onValueChange: (next: boolean) => void;
  accessibilityLabel: string;
};

/** The platform switch in the app's colours. */
export function Toggle({ value, onValueChange, accessibilityLabel }: Props) {
  const { colors } = useTheme();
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
