import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type {
  BiomeFocusId,
  CameraAction,
  InsightCallout,
  InsightsSnapshot,
} from '../bridge/messages';
import { buildInsightsViewModel } from '../insights/insightsModel';
import { colors, fonts, radii, spacing, touch } from '../theme/tokens';
import {
  ChartBarsIcon,
  CompassResetIcon,
  FoodScanIcon,
  GearIcon,
  HeartLeafIcon,
  LeafPairIcon,
  MountainIcon,
  PawIcon,
  PineTreeIcon,
  SproutCrestIcon,
  SunCycleIcon,
  VolcanoIcon,
  WaterDropIcon,
} from './Icons';

export type SheetId = 'diet' | 'food' | 'health' | 'insights' | 'settings';

type Props = {
  insights: InsightsSnapshot | null;
  autosavedWhisper?: boolean;
  activeBiome: BiomeFocusId | null;
  activeCalloutToast: InsightCallout | null;
  onDismissToast: () => void;
  onControlCamera: (action: CameraAction, biome?: BiomeFocusId) => void;
  onOpen: (sheet: SheetId) => void;
};

const DOCK_ITEMS: {
  id: SheetId;
  label: string;
  renderIcon: () => ReactNode;
}[] = [
  {
    id: 'diet',
    label: 'Diet',
    renderIcon: () => <LeafPairIcon size={21} color={colors.mist} />,
  },
  {
    id: 'food',
    label: 'Food Scan',
    renderIcon: () => <FoodScanIcon size={21} color={colors.mist} />,
  },
  {
    id: 'health',
    label: 'Health Sync',
    renderIcon: () => <HeartLeafIcon size={21} color={colors.mist} />,
  },
  {
    id: 'insights',
    label: 'Insights',
    renderIcon: () => <ChartBarsIcon size={21} color={colors.mist} />,
  },
];

const BIOME_CHIPS: {
  id: BiomeFocusId;
  label: string;
  renderIcon: (active: boolean) => ReactNode;
}[] = [
  {
    id: 'forest',
    label: 'Forest',
    renderIcon: (active) => (
      <PineTreeIcon size={13} color={active ? colors.ink : colors.meadow} />
    ),
  },
  {
    id: 'lake',
    label: 'Lake',
    renderIcon: (active) => (
      <WaterDropIcon size={13} color={active ? colors.ink : '#7EC8EE'} />
    ),
  },
  {
    id: 'mountains',
    label: 'Mountains',
    renderIcon: (active) => (
      <MountainIcon size={13} color={active ? colors.ink : colors.skyTop} />
    ),
  },
  {
    id: 'volcano',
    label: 'Volcano',
    renderIcon: (active) => (
      <VolcanoIcon size={13} color={active ? colors.ink : colors.coral} />
    ),
  },
];

/**
 * In-world HUD overlay.
 * Every container uses `pointerEvents="box-none"` so single-finger orbit drag
 * and two-finger pinch-zoom reach the underlying Three.js WebView unhindered.
 */
export function HudChrome({
  insights,
  autosavedWhisper,
  activeBiome,
  activeCalloutToast,
  onDismissToast,
  onControlCamera,
  onOpen,
}: Props) {
  const insets = useSafeAreaInsets();
  const vm = buildInsightsViewModel(insights);

  const healthColor =
    vm.health.status === 'Thriving'
      ? colors.meadow
      : vm.health.status === 'Balanced'
        ? colors.sand
        : colors.coral;

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {/* Top translucent ecosystem status bar + quick settings */}
      <View
        pointerEvents="box-none"
        style={[styles.topArea, { paddingTop: insets.top + spacing.xs + 2 }]}
      >
        <View pointerEvents="box-none" style={styles.topBarRow}>
          <Pressable
            onPress={() => onOpen('insights')}
            accessibilityRole="button"
            accessibilityLabel={
              vm.hasWorldData
                ? `Ecosystem health ${vm.health.score} percent ${vm.health.status}, ${vm.totalWildlife} wildlife, ${
                    vm.dayCycle
                      ? `${vm.dayCycle.formattedClock} ${vm.dayCycle.phaseLabel}, `
                      : ''
                  }${vm.health.season} day ${vm.health.day}. Tap for Insights.`
                : 'Ecosystem status loading. Tap for Insights.'
            }
            style={({ pressed }) => [
              styles.statusPill,
              pressed && styles.subtlePressed,
            ]}
          >
            <View style={styles.statusSegment}>
              <View
                style={[styles.healthDot, { backgroundColor: healthColor }]}
              />
              <Text style={styles.statusPrimary}>
                {vm.hasWorldData ? `${vm.health.score}%` : '—'}
              </Text>
              <Text style={[styles.statusBadgeText, { color: healthColor }]}>
                {vm.hasWorldData ? vm.health.status : 'Syncing'}
              </Text>
            </View>

            <View style={styles.divider} />

            <View style={styles.statusSegment}>
              <PawIcon size={13} color={colors.meadow} />
              <Text style={styles.statusPrimary}>
                {vm.hasWorldData ? `${vm.totalWildlife}` : '—'}
              </Text>
            </View>

            <View style={styles.divider} />

            <View style={styles.statusSegment}>
              <SunCycleIcon
                size={13}
                color={vm.dayCycle?.isNight ? '#A8D0E6' : colors.sand}
              />
              <Text style={styles.statusSecondary} numberOfLines={1}>
                {vm.dayCycle
                  ? `${vm.dayCycle.formattedClock} · ${vm.dayCycle.phaseLabel}`
                  : `${vm.health.season} · D${vm.health.day}`}
              </Text>
            </View>
          </Pressable>

          <Pressable
            onPress={() => onOpen('settings')}
            style={({ pressed }) => [
              styles.settingsBtn,
              pressed && styles.subtlePressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={8}
          >
            <GearIcon size={19} color={colors.mist} />
          </Pressable>
        </View>

        {/* Subtle biome quick-jump chips + Autosaved whisper */}
        <View pointerEvents="box-none" style={styles.subTopRow}>
          <View pointerEvents="box-none" style={styles.biomeChipRow}>
            {BIOME_CHIPS.map((chip) => {
              const active = activeBiome === chip.id;
              return (
                <Pressable
                  key={chip.id}
                  onPress={() => onControlCamera('focusBiome', chip.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Jump camera to ${chip.label}`}
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.biomeChip,
                    active && styles.biomeChipActive,
                    pressed && styles.subtlePressed,
                  ]}
                >
                  {chip.renderIcon(active)}
                  <Text
                    style={[
                      styles.biomeChipLabel,
                      active && styles.biomeChipLabelActive,
                    ]}
                  >
                    {chip.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {autosavedWhisper ? (
            <View pointerEvents="none" style={styles.whisperPill}>
              <Text style={styles.whisperText} accessibilityLiveRegion="polite">
                Autosaved
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Non-intrusive right-edge camera zoom / reset helper cluster */}
      <View
        pointerEvents="box-none"
        style={[styles.cameraClusterWrap, { top: insets.top + 108 }]}
      >
        <View style={styles.cameraCluster}>
          <Pressable
            onPress={() => onControlCamera('zoomIn')}
            accessibilityRole="button"
            accessibilityLabel="Zoom in"
            hitSlop={6}
            style={({ pressed }) => [
              styles.camBtn,
              pressed && styles.subtlePressed,
            ]}
          >
            <Text style={styles.camBtnSymbol}>+</Text>
          </Pressable>
          <View style={styles.camDivider} />
          <Pressable
            onPress={() => onControlCamera('zoomOut')}
            accessibilityRole="button"
            accessibilityLabel="Zoom out"
            hitSlop={6}
            style={({ pressed }) => [
              styles.camBtn,
              pressed && styles.subtlePressed,
            ]}
          >
            <Text style={styles.camBtnSymbol}>−</Text>
          </Pressable>
          <View style={styles.camDivider} />
          <Pressable
            onPress={() => onControlCamera('reset')}
            accessibilityRole="button"
            accessibilityLabel="Reset camera view"
            hitSlop={6}
            style={({ pressed }) => [
              styles.camBtn,
              pressed && styles.subtlePressed,
            ]}
          >
            <CompassResetIcon size={16} color={colors.mist} />
          </Pressable>
        </View>
      </View>

      {/* Bottom area: floating ecological callout toast + floating glass dock */}
      <View
        pointerEvents="box-none"
        style={[
          styles.bottomArea,
          { paddingBottom: Math.max(insets.bottom, spacing.sm) + spacing.xs },
        ]}
      >
        {activeCalloutToast ? (
          <View pointerEvents="box-none" style={styles.toastWrap}>
            <Pressable
              onPress={() => {
                onDismissToast();
                onOpen('insights');
              }}
              accessibilityRole="button"
              accessibilityLabel={`Ecological update: ${activeCalloutToast.text}. Tap to view Insights.`}
              style={({ pressed }) => [
                styles.toastCard,
                pressed && styles.subtlePressed,
              ]}
            >
              <View style={styles.toastIconWrap}>
                <SproutCrestIcon size={16} color={colors.meadow} />
              </View>
              <Text style={styles.toastText} numberOfLines={2}>
                {activeCalloutToast.text}
              </Text>
              <Pressable
                onPress={onDismissToast}
                accessibilityRole="button"
                accessibilityLabel="Dismiss notification"
                hitSlop={10}
                style={styles.toastDismiss}
              >
                <Text style={styles.toastDismissText}>×</Text>
              </Pressable>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.dock}>
          {DOCK_ITEMS.map((item) => (
            <Pressable
              key={item.id}
              onPress={() => onOpen(item.id)}
              style={({ pressed }) => [
                styles.dockItem,
                pressed && styles.dockItemPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={item.label}
            >
              <View style={styles.dockOrb}>{item.renderIcon()}</View>
              <Text style={styles.dockLabel} numberOfLines={1}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  topArea: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.md,
    gap: 8,
  },
  topBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusPill: {
    flex: 1,
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.glassDark,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  statusSegment: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  healthDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusPrimary: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    color: colors.mist,
    fontVariant: ['tabular-nums'],
  },
  statusBadgeText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11.5,
  },
  statusSecondary: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    color: 'rgba(242, 246, 243, 0.88)',
    fontVariant: ['tabular-nums'],
  },
  divider: {
    width: 1,
    height: 14,
    backgroundColor: 'rgba(242, 246, 243, 0.2)',
  },
  settingsBtn: {
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    backgroundColor: colors.glassDark,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  biomeChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  biomeChip: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(22, 39, 30, 0.58)',
    borderWidth: 1,
    borderColor: 'rgba(242, 246, 243, 0.22)',
  },
  biomeChipActive: {
    backgroundColor: colors.meadow,
    borderColor: colors.meadow,
  },
  biomeChipLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11.5,
    color: colors.mist,
  },
  biomeChipLabelActive: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
  },
  whisperPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(22, 39, 30, 0.55)',
  },
  whisperText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    color: colors.meadow,
  },
  cameraClusterWrap: {
    position: 'absolute',
    right: spacing.md,
    alignItems: 'flex-end',
  },
  cameraCluster: {
    borderRadius: radii.pill,
    backgroundColor: 'rgba(22, 39, 30, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(242, 246, 243, 0.22)',
    overflow: 'hidden',
  },
  camBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  camBtnSymbol: {
    fontFamily: fonts.bodyBold,
    fontSize: 19,
    lineHeight: 22,
    color: colors.mist,
  },
  camDivider: {
    height: 1,
    backgroundColor: 'rgba(242, 246, 243, 0.16)',
  },
  bottomArea: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: 0,
    gap: 10,
  },
  toastWrap: {
    alignItems: 'stretch',
  },
  toastCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: radii.lg,
    backgroundColor: colors.glassDarkStrong,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    shadowColor: '#07120C',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 5,
  },
  toastIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(168, 201, 107, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastText: {
    flex: 1,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.mist,
  },
  toastDismiss: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastDismissText: {
    fontFamily: fonts.bodyBold,
    fontSize: 18,
    color: 'rgba(242, 246, 243, 0.65)',
  },
  dock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: radii.xl + 4,
    backgroundColor: colors.glassDark,
    borderWidth: 1.2,
    borderColor: colors.glassBorder,
    shadowColor: '#07120C',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.34,
    shadowRadius: 14,
    elevation: 7,
  },
  dockItem: {
    flex: 1,
    minHeight: touch.min + 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  dockItemPressed: {
    transform: [{ scale: 0.95 }],
    opacity: 0.9,
  },
  dockOrb: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(95, 168, 107, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(168, 201, 107, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 11.5,
    color: colors.mist,
    letterSpacing: 0.1,
  },
  subtlePressed: {
    opacity: 0.86,
    transform: [{ scale: 0.97 }],
  },
});
