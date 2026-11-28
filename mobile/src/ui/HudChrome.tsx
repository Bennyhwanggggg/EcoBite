import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, spacing, touch } from '../theme/tokens';

export type SheetId = 'diet' | 'food' | 'health' | 'insights' | 'settings';

type Props = {
  autosavedWhisper?: boolean;
  onOpen: (sheet: SheetId) => void;
};

const FABS: { id: SheetId; label: string; mark: string }[] = [
  { id: 'diet', label: 'Diet', mark: 'D' },
  { id: 'food', label: 'Food', mark: 'F' },
  { id: 'health', label: 'Health', mark: 'H' },
  { id: 'insights', label: 'Insights', mark: 'I' },
];

export function HudChrome({ autosavedWhisper, onOpen }: Props) {
  const insets = useSafeAreaInsets();

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View
        pointerEvents="box-none"
        style={[styles.top, { paddingTop: insets.top + spacing.sm }]}
      >
        <Pressable
          onPress={() => onOpen('settings')}
          style={styles.gear}
          accessibilityRole="button"
          accessibilityLabel="Settings"
          hitSlop={8}
        >
          <Text style={styles.gearText}>Settings</Text>
        </Pressable>
        {autosavedWhisper ? (
          <Text style={styles.whisper} accessibilityLiveRegion="polite">
            Autosaved
          </Text>
        ) : (
          <View />
        )}
      </View>

      <View
        pointerEvents="box-none"
        style={[styles.fabs, { paddingBottom: insets.bottom + spacing.md }]}
      >
        {FABS.map((fab) => (
          <Pressable
            key={fab.id}
            onPress={() => onOpen(fab.id)}
            style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
            accessibilityRole="button"
            accessibilityLabel={fab.label}
          >
            <Text style={styles.fabMark}>{fab.mark}</Text>
            <Text style={styles.fabLabel}>{fab.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  gear: {
    minHeight: touch.min,
    minWidth: touch.min,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(242, 246, 243, 0.88)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gearText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    color: colors.ink,
  },
  whisper: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.whisper,
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  fabs: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  fab: {
    flex: 1,
    minHeight: touch.min + 8,
    borderRadius: 16,
    backgroundColor: 'rgba(242, 246, 243, 0.94)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 8,
  },
  fabPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.9,
  },
  fabMark: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: colors.moss,
  },
  fabLabel: {
    fontFamily: fonts.body,
    fontSize: 11,
    color: colors.deep,
  },
});
