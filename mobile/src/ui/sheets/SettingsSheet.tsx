import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { AppSettings } from '../../persistence/types';
import { spacing } from '../../theme';
import { AppText, Button, Card, ListRow, Notice, SectionLabel, Toggle } from '../kit';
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
      <Card style={styles.menu}>
        <ListRow
          title="Ambient Audio"
          subtitle="Outdoor biosphere soundbed when unmuted"
          trailing={
            <Toggle
              value={settings.audioEnabled}
              onValueChange={(audioEnabled) => onChange({ ...settings, audioEnabled })}
              accessibilityLabel="Audio enabled"
            />
          }
        />
        <ListRow
          divider
          title="Reduce Motion"
          subtitle="Calms idle sway, water shimmer, and camera motion"
          trailing={
            <Toggle
              value={settings.reduceMotion}
              onValueChange={(reduceMotion) => onChange({ ...settings, reduceMotion })}
              accessibilityLabel="Reduce motion"
            />
          }
        />
      </Card>

      {onReplayTour ? (
        <Button
          label="Replay Field Guide"
          variant="secondary"
          onPress={onReplayTour}
          accessibilityHint="Replays the 3-step interactive onboarding tour over the live world"
        />
      ) : null}

      <Card>
        <SectionLabel>SCIENTIFIC DISCLAIMER</SectionLabel>
        <AppText variant="body">
          EcoBite is an illustrative food-web simulation. Population and land-cover
          shifts are directional for ecological learning — not peer-reviewed LCA,
          carbon accounting, or medical advice.
        </AppText>
      </Card>

      <Card>
        <SectionLabel>CREDITS</SectionLabel>
        <AppText variant="body">
          EcoBite — custom low-poly sphere biosphere · Three.js · Expo React Native.
          Single local autosave · Offline-tolerant · No ads in MVP.
        </AppText>
        <AppText variant="caption" tone="secondary">
          Fonts: Fredoka and Nunito, under the SIL Open Font License 1.1.
        </AppText>
      </Card>

      {!confirmingReset ? (
        <Button
          label="Reset World & Autosave"
          variant="danger"
          onPress={() => setConfirmingReset(true)}
          accessibilityHint="Opens confirmation before clearing the single autosave"
        />
      ) : (
        <Notice tone="bad" alert title="Reset living biosphere?">
          <AppText variant="body">
            Your planet is generated once and kept every time you come back. Resetting
            clears your single local autosave and meal history and generates a new one.
            This cannot be undone.
          </AppText>
          <View style={styles.confirmActions}>
            <Button
              label="Cancel"
              variant="secondary"
              style={styles.confirmBtn}
              onPress={() => setConfirmingReset(false)}
            />
            <Button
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
        </Notice>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  menu: {
    paddingVertical: spacing.sm,
    gap: 0,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  confirmBtn: {
    flex: 1,
    paddingHorizontal: spacing.sm,
  },
});
