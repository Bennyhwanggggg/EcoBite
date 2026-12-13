import { Text, type TextProps } from 'react-native';

import { typeScale, type ThemeColors, type ToneName, type TypeVariant } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';

export type TextTone = 'primary' | 'secondary' | 'inverse' | 'action' | ToneName;

function toneColor(colors: ThemeColors, tone: TextTone): string {
  switch (tone) {
    case 'primary':
      return colors.text.primary;
    case 'secondary':
      return colors.text.secondary;
    case 'inverse':
      return colors.text.inverse;
    case 'action':
      return colors.action.secondary.label;
    default:
      return colors.tone[tone].fg;
  }
}

type Props = TextProps & {
  variant?: TypeVariant;
  tone?: TextTone;
  /** For text on a coloured face whose label colour comes from a token, e.g. a button. */
  color?: string;
  align?: 'left' | 'center' | 'right';
};

/**
 * The one text widget. Pick a `variant` from the type scale and a `tone`;
 * do not set a font family, size or raw colour at the call site.
 */
export function AppText({
  variant = 'body',
  tone = 'primary',
  color,
  align,
  style,
  ...rest
}: Props) {
  const { colors } = useTheme();
  return (
    <Text
      {...rest}
      style={[
        typeScale[variant],
        { color: color ?? toneColor(colors, tone) },
        align ? { textAlign: align } : null,
        style,
      ]}
    />
  );
}
