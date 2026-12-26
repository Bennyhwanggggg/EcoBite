import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  borderWidth,
  elevation,
  radii,
  spacing,
  type ToneName,
} from '../../theme';
import { themedStyles } from '../../theme/ThemeContext';
import { SproutCrestIcon } from '../Icons';
import { AppText, Button, Card, Gem } from '../kit';

type Props = {
  visible: boolean;
  title: string;
  subtitle?: string;
  /** Colour of the header emblem. */
  tone?: ToneName;
  onClose: () => void;
  closeLabel?: string;
  children: ReactNode;
  footer?: ReactNode;
  disclaimer?: string;
};

/**
 * The paper sheet every secondary screen opens in: emblem, title, a Done
 * button, scrolling content, and an optional pinned footer for the main action.
 */
export function BottomSheet({
  visible,
  title,
  subtitle,
  tone = 'good',
  onClose,
  closeLabel,
  children,
  footer,
  disclaimer,
}: Props) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Pressable
          style={styles.scrim}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Dismiss sheet"
        />
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, spacing.lg) },
          ]}
          accessibilityViewIsModal
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            <Gem tone={tone} size={44}>
              {(color) => <SproutCrestIcon size={20} color={color} />}
            </Gem>
            <View style={styles.headerText}>
              <AppText variant="title" accessibilityRole="header">
                {title}
              </AppText>
              {subtitle ? (
                <AppText variant="body" tone="secondary">
                  {subtitle}
                </AppText>
              ) : null}
            </View>
            <Button
              label={closeLabel ?? 'Done'}
              accessibilityLabel={closeLabel ?? 'Close'}
              variant="secondary"
              size="sm"
              onPress={onClose}
            />
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
            {disclaimer ? (
              <Card variant="inset">
                <AppText variant="caption" tone="secondary">
                  {disclaimer}
                </AppText>
              </Card>
            ) : null}
          </ScrollView>

          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    root: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    scrim: {
      ...StyleSheet.absoluteFill,
      backgroundColor: colors.surface.scrim,
    },
    sheet: {
      maxHeight: '89%',
      backgroundColor: colors.surface.sheet,
      borderTopLeftRadius: radii.xl,
      borderTopRightRadius: radii.xl,
      paddingTop: spacing.sm,
      borderTopWidth: borderWidth.regular,
      borderColor: colors.surface.card,
      ...elevation.overlay,
    },
    handle: {
      alignSelf: 'center',
      width: 44,
      height: 5,
      borderRadius: radii.pill,
      backgroundColor: colors.border.strong,
      marginBottom: spacing.sm,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.md,
      gap: spacing.md,
    },
    headerText: {
      flex: 1,
      gap: spacing.xxs,
    },
    body: {
      flexGrow: 0,
    },
    bodyContent: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.xs,
      paddingBottom: spacing.lg,
      gap: spacing.md,
    },
    footer: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      borderTopWidth: borderWidth.hairline,
      borderTopColor: colors.border.subtle,
      gap: spacing.sm,
    },
  }),
);
