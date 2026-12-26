import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type {
  BiomeFocusId,
  CameraAction,
  InsightsSnapshot,
} from '../bridge/messages';
import { buildNotificationBellModel } from '../events/eventHistoryModel';
import type { EventLog } from '../events/eventLog';
import {
  borderWidth,
  elevation,
  fontScaleLimit,
  motion,
  radii,
  spacing,
  touch,
  type ToneName,
} from '../theme';
import { themedStyles, useTheme } from '../theme/ThemeContext';
import {
  BellIcon,
  ChartBarsIcon,
  FoodScanIcon,
  GearIcon,
  HeartLeafIcon,
  JournalIcon,
  LeafPairIcon,
  MoonCrescentIcon,
  PawIcon,
  SunCycleIcon,
} from './Icons';
import {
  buildHudTopStatusModel,
  HUD_DOCK_ITEMS,
  HUD_DOCK_LABEL_INSET,
  HUD_DOCK_LABEL_MIN_SCALE,
  HUD_DOCK_MARGIN,
  HUD_DOCK_PADDING,
  HUD_ZOOM_CONTROLS,
  resolveHudTopBarDensity,
  type HudDockItemId,
} from './hudModel';
import {
  AppText,
  BellButton,
  Gem,
  IconButton,
  TopBarButton,
  TopBarDivider,
  TopBarPill,
  TopBarSegment,
  type IconComponent,
} from './kit';
import { PlacingBar, type PlacingBarModel } from './PlacingBar';
import { balanceTone } from './statusTone';

export type SheetId =
  | 'meals'
  | 'meal-entry'
  | 'food'
  | 'activity'
  | 'insights'
  | 'settings'
  | 'events'
  | 'journal'
  | 'milestones'
  | 'field-guide'
  | 'places';

type Props = {
  insights: InsightsSnapshot | null;
  eventLog: EventLog;
  onControlCamera: (action: CameraAction, biome?: BiomeFocusId) => void;
  onOpen: (sheet: SheetId) => void;
  /** Set while the player is choosing a spot for an item. The bar takes the dock's place. */
  placing?: (PlacingBarModel & { onCancel: () => void; onConfirm: () => void }) | null;
};

const DOCK_ART: Record<HudDockItemId, { icon: IconComponent; tone: ToneName }> = {
  meals: { icon: LeafPairIcon, tone: 'good' },
  activity: { icon: HeartLeafIcon, tone: 'info' },
  insights: { icon: ChartBarsIcon, tone: 'neutral' },
  journal: { icon: JournalIcon, tone: 'warn' },
};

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
  placing,
}: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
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

  const statusTone = balanceTone(topStatus.balanceStatus);

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {/* Top bar: ecosystem status, settings, notification bell */}
      <View
        pointerEvents="box-none"
        style={[styles.topArea, { paddingTop: insets.top + spacing.xs + 2 }]}
      >
        <View pointerEvents="box-none" style={styles.topBarRow}>
          <TopBarPill
            onPress={() => onOpen('insights')}
            accessibilityLabel={topStatus.accessibilityLabel}
          >
            <TopBarSegment>
              <View
                style={[styles.healthDot, { backgroundColor: colors.tone[statusTone].solid }]}
              />
              <AppText variant="label" maxFontSizeMultiplier={fontScaleLimit.hud}>
                {topStatus.balancePercentLabel}
              </AppText>
              {density === 'roomy' ? (
                <AppText
                  variant="captionStrong"
                  tone={statusTone}
                  maxFontSizeMultiplier={fontScaleLimit.hud}
                >
                  {topStatus.balanceStatusLabel}
                </AppText>
              ) : null}
            </TopBarSegment>

            <TopBarDivider />

            <TopBarSegment>
              <PawIcon size={13} color={colors.tone.good.fg} />
              <AppText variant="label" maxFontSizeMultiplier={fontScaleLimit.hud}>
                {topStatus.creatureCountLabel}
              </AppText>
            </TopBarSegment>

            <TopBarDivider />

            <TopBarSegment shrink>
              {density === 'compact' ? null : topStatus.clockIcon === 'moon' ? (
                <MoonCrescentIcon size={13} color={colors.tone.info.fg} />
              ) : (
                <SunCycleIcon size={13} color={colors.tone.warn.fg} />
              )}
              {/* The clock and day count are never cut off: at a large system font they shrink to fit. */}
              <AppText
                variant="captionStrong"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                maxFontSizeMultiplier={fontScaleLimit.hud}
                style={styles.clock}
              >
                {topStatus.timeAndDaysLabel}
              </AppText>
            </TopBarSegment>
          </TopBarPill>

          <TopBarButton
            icon={GearIcon}
            onPress={() => onOpen('settings')}
            accessibilityLabel="Settings"
          />

          <BellButton
            icon={BellIcon}
            onPress={() => onOpen('events')}
            accessibilityLabel={bell.accessibilityLabel}
            accessibilityHint="Opens the event history"
            badgeLabel={bell.badgeLabel}
          />
        </View>
      </View>

      {/* Right-edge +/- zoom control (Simulator scroll does not emit DOM wheel zoom on iOS WKWebView) */}
      <View
        pointerEvents="box-none"
        style={[styles.cameraClusterWrap, { top: insets.top + 64 }]}
      >
        <View style={styles.cameraCluster}>
          {HUD_ZOOM_CONTROLS.map((ctrl, idx) => (
            <View key={ctrl.action}>
              {idx > 0 ? <View style={styles.camDivider} /> : null}
              <Pressable
                onPress={() => onControlCamera(ctrl.action)}
                accessibilityRole="button"
                accessibilityLabel={ctrl.accessibilityLabel}
                style={({ pressed }) => [styles.camBtn, pressed && styles.pressed]}
              >
                <AppText variant="title" maxFontSizeMultiplier={fontScaleLimit.hud}>
                  {ctrl.symbol}
                </AppText>
              </Pressable>
            </View>
          ))}
        </View>
      </View>

      {!placing ? (
        <View pointerEvents="box-none" style={[styles.scanAction, { bottom: Math.max(insets.bottom, spacing.sm) + touch.min + 44 }]}>
          <IconButton
            icon={FoodScanIcon}
            accessibilityLabel="Scan meal"
            variant="primary"
            size={52}
            iconSize={25}
            onPress={() => onOpen('food')}
          />
        </View>
      ) : null}

      {/* The dock holds destinations. The placing bar takes its place when needed. */}
      <View
        pointerEvents="box-none"
        style={[
          styles.bottomArea,
          { paddingBottom: Math.max(insets.bottom, spacing.sm) + spacing.xs },
        ]}
      >
        {placing ? (
          <PlacingBar {...placing} />
        ) : (
        <View style={styles.dock}>
          {HUD_DOCK_ITEMS.map((item) => {
            const { icon: Icon, tone } = DOCK_ART[item.id];
            return (
              <Pressable
                key={item.id}
                onPress={() => onOpen(item.id)}
                style={({ pressed }) => [styles.dockItem, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={item.accessibilityLabel}
              >
                <Gem tone={tone} size={touch.min}>
                  {(color) => <Icon size={21} color={color} />}
                </Gem>
                {/* A label is never cut off: at a large system font it shrinks to fit its slot. */}
                <AppText
                  variant="captionStrong"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={HUD_DOCK_LABEL_MIN_SCALE}
                  maxFontSizeMultiplier={fontScaleLimit.hud}
                  style={styles.dockLabel}
                >
                  {item.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        )}
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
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
      gap: spacing.sm - 2,
    },
    healthDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      borderWidth: borderWidth.hairline,
      borderColor: colors.border.strong,
    },
    clock: {
      flexShrink: 1,
    },
    cameraClusterWrap: {
      position: 'absolute',
      right: spacing.md,
      alignItems: 'flex-end',
    },
    cameraCluster: {
      borderRadius: radii.pill,
      backgroundColor: colors.surface.hud,
      borderWidth: borderWidth.regular,
      borderColor: colors.border.hud,
      ...elevation.floating,
    },
    camBtn: {
      width: touch.min,
      height: touch.min,
      alignItems: 'center',
      justifyContent: 'center',
    },
    camDivider: {
      height: borderWidth.hairline,
      backgroundColor: colors.border.strong,
    },
    bottomArea: {
      position: 'absolute',
      left: HUD_DOCK_MARGIN,
      right: HUD_DOCK_MARGIN,
      bottom: 0,
    },
    scanAction: {
      position: 'absolute',
      right: HUD_DOCK_MARGIN,
    },
    dock: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: HUD_DOCK_PADDING,
      paddingVertical: spacing.sm,
      borderRadius: radii.xl,
      backgroundColor: colors.surface.hud,
      borderWidth: borderWidth.regular,
      borderColor: colors.border.hud,
      ...elevation.floating,
    },
    dockItem: {
      flex: 1,
      minHeight: touch.min + 16,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
    },
    dockLabel: {
      alignSelf: 'stretch',
      textAlign: 'center',
      paddingHorizontal: HUD_DOCK_LABEL_INSET,
    },
    pressed: {
      opacity: motion.press.opacity,
      transform: [{ scale: motion.press.scale }],
    },
  }),
);
