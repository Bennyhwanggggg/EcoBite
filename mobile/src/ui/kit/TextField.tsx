import { StyleSheet, TextInput, type TextInputProps } from 'react-native';

import { borderWidth, colors, radii, spacing, touch, typeScale } from '../../theme';

type Props = Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  /** Read by screen readers; the field has no visible label of its own. */
  accessibilityLabel: string;
};

/** A single-line text input. */
export function TextField(props: Props) {
  return (
    <TextInput {...props} placeholderTextColor={colors.text.placeholder} style={styles.input} />
  );
}

const styles = StyleSheet.create({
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
});
