import { useEffect, useRef, useState } from 'react';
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
  onReplayTour?: () => void;
  onResetWorld: () => void;
};

export function SettingsSheet({
  visible,
  settings,
  onClose,
  onChange,
  onReplayTour,
  onResetWorld,
}: Props) {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const resettingRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      resettingRef.current = false;
    }
  }, [visible]);

  const handleClose = () => {
    setConfirmingReset(false);
    resettingRef.current = false;
    onClose();
  };

  return (
    <BottomSheet
      visible={visible}
      title="Settings"
      subtitle="Audio, motion accessibility, scientific disclaimer, and world reset."
      onClose={handleClose}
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

      {onReplayTour ? (
        <PrimaryButton
          label="Replay Field Guide"
          variant="secondary"
          onPress={onReplayTour}
          accessibilityHint="Replays the 3-step interactive onboarding tour over the live world"
        />
      ) : null}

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

      {!confirmingReset ? (
        <PrimaryButton
          label="Reset World & Autosave"
          variant="danger"
          onPress={() => setConfirmingReset(true)}
          accessibilityHint="Opens confirmation before clearing the single autosave"
        />
      ) : (
        <View style={styles.confirmCard} accessibilityRole="alert">
          <Text style={styles.confirmTitle}>Reset living biosphere?</Text>
          <Text style={styles.body}>
            Your planet is generated once and kept every time you come back. Resetting
            clears your single local autosave and meal history and generates a new one.
            This cannot be undone.
          </Text>
          <View style={styles.confirmActions}>
            <PrimaryButton
              label="Cancel"
              variant="secondary"
              style={styles.confirmBtn}
              onPress={() => setConfirmingReset(false)}
            />
            <PrimaryButton
              label="Confirm Reset"
              variant="danger"
              style={styles.confirmBtn}
              onPress={() => {
                if (resettingRef.current) return;
                resettingRef.current = true;
                setConfirmingReset(false);
                onResetWorld();
              }}
            />
          </View>
        </View>
      )}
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
  confirmCard: {
    backgroundColor: 'rgba(224, 122, 95, 0.09)',
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(224, 122, 95, 0.36)',
    gap: 10,
  },
  confirmTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 15.5,
    color: colors.ink,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
  },
  confirmBtn: {
    flex: 1,
    paddingHorizontal: 12,
  },
});
