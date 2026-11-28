import { Switch, StyleSheet, Text, View } from 'react-native';

import type { AppSettings } from '../../persistence/types';
import { colors, fonts, spacing } from '../../theme/tokens';
import { PrimaryButton } from '../PrimaryButton';
import { BottomSheet } from './BottomSheet';

type Props = {
  visible: boolean;
  settings: AppSettings;
  onClose: () => void;
  onChange: (next: AppSettings) => void;
  onResetWorld: () => void;
};

export function SettingsSheet({
  visible,
  settings,
  onClose,
  onChange,
  onResetWorld,
}: Props) {
  return (
    <BottomSheet
      visible={visible}
      title="Settings"
      subtitle="Audio, motion, credits, and scientific disclaimer."
      onClose={onClose}
    >
      <View style={styles.row}>
        <View style={styles.rowText}>
          <Text style={styles.label}>Audio</Text>
          <Text style={styles.hint}>Ambient world sounds (when available)</Text>
        </View>
        <Switch
          value={settings.audioEnabled}
          onValueChange={(audioEnabled) => onChange({ ...settings, audioEnabled })}
          accessibilityLabel="Audio enabled"
          trackColor={{ true: colors.leaf, false: colors.ash }}
        />
      </View>

      <View style={styles.row}>
        <View style={styles.rowText}>
          <Text style={styles.label}>Reduce motion</Text>
          <Text style={styles.hint}>Softer land morphs; less camera sway</Text>
        </View>
        <Switch
          value={settings.reduceMotion}
          onValueChange={(reduceMotion) => onChange({ ...settings, reduceMotion })}
          accessibilityLabel="Reduce motion"
          trackColor={{ true: colors.leaf, false: colors.ash }}
        />
      </View>

      <Text style={styles.section}>Scientific disclaimer</Text>
      <Text style={styles.body}>
        EcoBite is an illustrative food-web toy. Population and land shifts are
        directional for learning — not peer-reviewed LCA, carbon accounting, or
        medical advice.
      </Text>

      <Text style={styles.section}>Credits</Text>
      <Text style={styles.body}>
        EcoBite — custom low-poly world · Three.js · Expo. English only. No ads in
        MVP.
      </Text>

      <PrimaryButton
        label="Reset world"
        variant="danger"
        onPress={onResetWorld}
        accessibilityHint="Destroys the single autosave and starts a new world"
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    color: colors.ink,
  },
  hint: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.ash,
  },
  section: {
    fontFamily: fonts.displaySoft,
    fontSize: 16,
    color: colors.ink,
    marginTop: spacing.md,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: colors.deep,
  },
});
