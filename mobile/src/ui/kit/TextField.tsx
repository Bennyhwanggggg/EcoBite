import { StyleSheet, TextInput, type TextInputProps } from 'react-native';

import { borderWidth, radii, spacing, touch, typeScale } from '../../theme';
import { themedStyles, useTheme } from '../../theme/ThemeContext';

type Props = Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  /** Read by screen readers; the field has no visible label of its own. */
  accessibilityLabel: string;
};

/** A single-line text input. */
export function TextField(props: Props) {
  const { colors, scheme } = useTheme();
  const styles = useStyles();
  return (
    <TextInput
      {...props}
      placeholderTextColor={colors.text.placeholder}
      keyboardAppearance={scheme}
      style={styles.input}
    />
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    input: {
      ...typeScale.bodyLarge,
      // A fixed line height clips the caret on Android inputs.
      lineHeight: undefined,
      minHeight: touch.min + 6,
      borderRadius: radii.md,
      backgroundColor: colors.surface.card,
      borderWidth: borderWidth.regular,
      borderColor: colors.border.input,
      paddingHorizontal: spacing.md + 2,
      paddingVertical: spacing.sm + 2,
      color: colors.text.primary,
    },
  }),
);
