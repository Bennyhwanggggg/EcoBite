import { Pressable, StyleSheet, View } from 'react-native';

import { borderWidth, motion, spacing, touch } from '../../theme';
import { themedStyles } from '../../theme/ThemeContext';
import { AppText } from './AppText';

type Option<T extends string> = {
  value: T;
  label: string;
  subtitle?: string;
  /** Read by screen readers instead of `label`, when the label alone is too short to make sense. */
  accessibilityLabel?: string;
};

type Props<T extends string> = {
  options: readonly Option<T>[];
  value: T;
  onChange: (next: T) => void;
};

/**
 * A short list where exactly one option is chosen, as rows inside a card.
 * The chosen row is marked with a filled dot, not by colour alone.
 */
export function OptionList<T extends string>({ options, value, onChange }: Props<T>) {
  const styles = useStyles();
  return (
    <View accessibilityRole="radiogroup">
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            style={({ pressed }) => [
              styles.row,
              index > 0 && styles.divider,
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.text}>
              <AppText variant="bodyLargeStrong">{option.label}</AppText>
              {option.subtitle ? (
                <AppText variant="caption" tone="secondary">
                  {option.subtitle}
                </AppText>
              ) : null}
            </View>
            <View style={[styles.mark, selected && styles.markSelected]}>
              {selected ? <View style={styles.dot} /> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const MARK_SIZE = 24;

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    row: {
      minHeight: touch.min,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.sm,
    },
    divider: {
      borderTopWidth: borderWidth.hairline,
      borderTopColor: colors.border.subtle,
    },
    text: {
      flex: 1,
      gap: spacing.xxs,
    },
    mark: {
      width: MARK_SIZE,
      height: MARK_SIZE,
      borderRadius: MARK_SIZE / 2,
      borderWidth: borderWidth.regular + 0.5,
      borderColor: colors.border.strong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    markSelected: {
      borderColor: colors.selected.face,
    },
    dot: {
      width: MARK_SIZE / 2,
      height: MARK_SIZE / 2,
      borderRadius: MARK_SIZE / 4,
      backgroundColor: colors.selected.face,
    },
    pressed: {
      opacity: motion.press.opacity,
    },
  }),
);
