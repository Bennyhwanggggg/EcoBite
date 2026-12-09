import { useEffect, useState, type ReactNode } from 'react';
import {
  AppState,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type {
  BiomeFocusId,
  CameraAction,
  InsightsSnapshot,
} from '../bridge/messages';
import { buildNotificationBellModel } from '../events/eventHistoryModel';
import type { EventLog } from '../events/eventLog';
import { colors, fonts, radii, spacing, touch } from '../theme/tokens';
import {
  BellIcon,
  ChartBarsIcon,
  FoodScanIcon,
  GearIcon,
  HeartLeafIcon,
  LeafPairIcon,
  MoonCrescentIcon,
  PawIcon,
  SunCycleIcon,
} from './Icons';
import {
  buildHudTopStatusModel,
  HUD_ZOOM_CONTROLS,
  resolveHudTopBarDensity,
} from './hudModel';

export type SheetId =
  | 'meals'
  | 'meal-entry'
  | 'food'
  | 'health'
  | 'insights'
  | 'settings'
  | 'events';

type Props = {
  insights: InsightsSnapshot | null;
  eventLog: EventLog;
  onControlCamera: (action: CameraAction, biome?: BiomeFocusId) => void;
  onOpen: (sheet: SheetId) => void;
};

const DOCK_ITEMS: {
  id: SheetId;
  label: string;
  renderIcon: () => ReactNode;
}[] = [
  {
    id: 'meals',
    label: 'Meals',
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

const TOP_BAR_BTN_SIZE = 40;
/** Extends each 40pt top-bar button to a 52pt touch target. */
const TOP_BAR_BTN_HIT_SLOP = 6;

/**
 * Minimal in-world HUD overlay.
 * Every container uses `pointerEvents="box-none"` so single-finger great-circle pan
 * and two-finger pinch-zoom reach the underlying Three.js WebView unhindered.
 * World events never appear over the world: they collect behind the top-right bell.
 */
export function HudChrome({
  insights,
  eventLog,
  onControlCamera,
  onOpen,
}: Props) {
  const insets = useSafeAreaInsets();
  const density = resolveHudTopBarDensity(useWindowDimensions().width);
  const [clockTick, setClockTick] = useState<Date>(() => new Date());

  useEffect(() => {
    const syncClock = () => {
      const next = new Date();
      setClockTick((prev) =>
        prev.getHours() === next.getHours() &&
        prev.getMinutes() === next.getMinutes()
          ? prev
          : next,
      );
    };

    syncClock();
    const intervalId = setInterval(syncClock, 10_000);
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncClock();
      }
    });

    return () => {
      clearInterval(intervalId);
      appStateSub.remove();
    };
  }, []);

  const topStatus = buildHudTopStatusModel(insights, clockTick);
  const bell = buildNotificationBellModel(eventLog);

  const healthColor =
    topStatus.balanceStatus === 'Thriving'
      ? colors.meadow
      : topStatus.balanceStatus === 'Balanced'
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
            accessibilityLabel={topStatus.accessibilityLabel}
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
                {topStatus.balancePercentLabel}
              </Text>
              {density === 'roomy' ? (
                <Text style={[styles.statusBadgeText, { color: healthColor }]}>
                  {topStatus.balanceStatusLabel}
                </Text>
              ) : null}
            </View>

            <View style={styles.divider} />

            <View style={styles.statusSegment}>
              <PawIcon size={13} color={colors.meadow} />
              <Text style={styles.statusPrimary}>
                {topStatus.creatureCountLabel}
              </Text>
            </View>

            <View style={styles.divider} />

            <View style={styles.statusTimeSegment}>
              {density === 'compact' ? null : topStatus.clockIcon === 'moon' ? (
                <MoonCrescentIcon size={13} color="#A8D0E6" />
              ) : (
                <SunCycleIcon size={13} color={colors.sand} />
              )}
              <Text style={styles.statusSecondary} numberOfLines={1}>
                {topStatus.timeAndDaysLabel}
              </Text>
            </View>
          </Pressable>

          <Pressable
            onPress={() => onOpen('settings')}
            style={({ pressed }) => [
              styles.topBarBtn,
              pressed && styles.subtlePressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={TOP_BAR_BTN_HIT_SLOP}
          >
            <GearIcon size={19} color={colors.mist} />
          </Pressable>

          <Pressable
            onPress={() => onOpen('events')}
            style={({ pressed }) => [
              styles.topBarBtn,
              pressed && styles.subtlePressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={bell.accessibilityLabel}
            accessibilityHint="Opens the event history"
            hitSlop={TOP_BAR_BTN_HIT_SLOP}
          >
            <BellIcon size={19} color={colors.mist} />
            {bell.badgeLabel ? (
              <View style={styles.bellBadge} pointerEvents="none">
                <Text style={styles.bellBadgeText}>{bell.badgeLabel}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>

      {/* Right-edge +/- zoom helper pill (Simulator scroll does not emit DOM wheel zoom on iOS WKWebView) */}
      <View
        pointerEvents="box-none"
        style={[styles.cameraClusterWrap, { top: insets.top + 62 }]}
      >
        <View style={styles.cameraCluster}>
          {HUD_ZOOM_CONTROLS.map((ctrl, idx) => (
            <View key={ctrl.action}>
              {idx > 0 ? <View style={styles.camDivider} /> : null}
              <Pressable
                onPress={() => onControlCamera(ctrl.action)}
                accessibilityRole="button"
                accessibilityLabel={ctrl.accessibilityLabel}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.camBtn,
                  pressed && styles.subtlePressed,
                ]}
              >
                <Text style={styles.camBtnSymbol}>{ctrl.symbol}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      </View>

      {/* Bottom area: floating glass dock */}
      <View
        pointerEvents="box-none"
        style={[
          styles.bottomArea,
          { paddingBottom: Math.max(insets.bottom, spacing.sm) + spacing.xs },
        ]}
      >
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
  },
  topBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  statusPill: {
    flex: 1,
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 5,
    paddingHorizontal: 11,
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
  statusTimeSegment: {
    flexShrink: 1,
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
    flexShrink: 1,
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
  topBarBtn: {
    width: TOP_BAR_BTN_SIZE,
    height: TOP_BAR_BTN_SIZE,
    borderRadius: TOP_BAR_BTN_SIZE / 2,
    backgroundColor: colors.glassDark,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.coral,
    borderWidth: 1.5,
    borderColor: colors.mossDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    lineHeight: 13,
    color: colors.card,
    fontVariant: ['tabular-nums'],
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
