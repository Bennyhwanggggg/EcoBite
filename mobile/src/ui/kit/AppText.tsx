import { Text, type TextProps } from 'react-native';

import { colors, typeScale, type ToneName, type TypeVariant } from '../../theme';

export type TextTone = 'primary' | 'secondary' | 'inverse' | 'action' | ToneName;

const TONE_COLOR: Record<TextTone, string> = {
  primary: colors.text.primary,
  secondary: colors.text.secondary,
  inverse: colors.text.inverse,
  action: colors.action.secondary.label,
  neutral: colors.tone.neutral.fg,
  good: colors.tone.good.fg,
  warn: colors.tone.warn.fg,
  bad: colors.tone.bad.fg,
  info: colors.tone.info.fg,
};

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
  return (
    <Text
      {...rest}
      style={[
        typeScale[variant],
        { color: color ?? TONE_COLOR[tone] },
        align ? { textAlign: align } : null,
        style,
      ]}
    />
  );
}
