import type { ReactNode } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, radii, spacing, touch } from '../../theme/tokens';
import { SproutCrestIcon } from '../Icons';

type Props = {
  visible: boolean;
  title: string;
  subtitle?: string;
  accentColor?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  disclaimer?: string;
};

export function BottomSheet({
  visible,
  title,
  subtitle,
  accentColor = colors.moss,
  onClose,
  children,
  footer,
  disclaimer,
}: Props) {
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
            { paddingBottom: Math.max(insets.bottom, spacing.md) },
          ]}
          accessibilityViewIsModal
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            <View
              style={[
                styles.emblem,
                { backgroundColor: `${accentColor}18`, borderColor: `${accentColor}38` },
              ]}
            >
              <SproutCrestIcon size={18} color={accentColor} />
            </View>
            <View style={styles.headerText}>
              <Text style={styles.title}>{title}</Text>
              {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            </View>
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [
                styles.closePill,
                pressed && { opacity: 0.8 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={8}
            >
              <Text style={[styles.closeText, { color: accentColor }]}>Done</Text>
            </Pressable>
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
            {disclaimer ? (
              <View style={styles.disclaimerBox}>
                <Text style={styles.disclaimer}>{disclaimer}</Text>
              </View>
            ) : null}
          </ScrollView>

          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.scrim,
  },
  sheet: {
    maxHeight: '89%',
    backgroundColor: colors.mist,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderColor: 'rgba(47, 107, 79, 0.18)',
  },
  handle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.ash,
    opacity: 0.3,
    marginBottom: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: 12,
  },
  emblem: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  headerText: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 25,
    lineHeight: 30,
    color: colors.ink,
  },
  subtitle: {
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.ash,
  },
  closePill: {
    minHeight: touch.min,
    minWidth: touch.min,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(47, 107, 79, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  body: {
    flexGrow: 0,
  },
  bodyContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.md,
    gap: 12,
  },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(47, 107, 79, 0.14)',
    gap: spacing.sm,
  },
  disclaimerBox: {
    marginTop: 4,
    padding: 10,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(92, 83, 76, 0.07)',
  },
  disclaimer: {
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: colors.ash,
  },
});
