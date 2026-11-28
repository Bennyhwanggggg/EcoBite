import { Switch, StyleSheet, Text, View } from 'react-native';

import type { AppSettings } from '../../persistence/types';
import { colors, fonts, radii, spacing } from '../../theme/tokens';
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
      subtitle="Audio, motion accessibility, scientific disclaimer, and world reset."
      onClose={onClose}
    >
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.label}>Ambient Audio</Text>
            <Text style={styles.hint}>Outdoor biosphere soundbed when unmuted</Text>
          </View>
          <Switch
            value={settings.audioEnabled}
            onValueChange={(audioEnabled) =>
              onChange({ ...settings, audioEnabled })
            }
            accessibilityLabel="Audio enabled"
            trackColor={{ true: colors.leaf, false: 'rgba(92, 83, 76, 0.35)' }}
          />
        </View>

        <View style={styles.divider} />

        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.label}>Reduce Motion</Text>
            <Text style={styles.hint}>
              Calms idle sway, water shimmer, and camera motion
            </Text>
          </View>
          <Switch
            value={settings.reduceMotion}
            onValueChange={(reduceMotion) =>
              onChange({ ...settings, reduceMotion })
            }
            accessibilityLabel="Reduce motion"
            trackColor={{ true: colors.leaf, false: 'rgba(92, 83, 76, 0.35)' }}
          />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionCaps}>SCIENTIFIC DISCLAIMER</Text>
        <Text style={styles.body}>
          EcoBite is an illustrative food-web simulation. Population and land-cover
          shifts are directional for ecological learning — not peer-reviewed LCA,
          carbon accounting, or medical advice.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionCaps}>CREDITS</Text>
        <Text style={styles.body}>
          EcoBite — custom low-poly sphere biosphere · Three.js · Expo React Native.
          Single local autosave · Offline-tolerant · No ads in MVP.
        </Text>
      </View>

      <PrimaryButton
        label="Reset World & Autosave"
        variant="danger"
        onPress={onResetWorld}
        accessibilityHint="Clears the single autosave and starts a brand-new ecosystem"
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 4,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(47, 107, 79, 0.16)',
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: colors.ink,
  },
  hint: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.ash,
  },
  sectionCaps: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 1,
    color: colors.ash,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.deep,
  },
});
