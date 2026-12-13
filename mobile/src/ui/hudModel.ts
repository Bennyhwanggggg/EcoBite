import type { CameraAction, InsightsSnapshot } from '../bridge/messages';
import { buildInsightsViewModel } from '../insights/insightsModel';
import { borderWidth, spacing } from '../theme';

export type HudClockIconKind = 'sun' | 'moon';

export type HudLocalClock = {
  formattedTime: string;
  isNight: boolean;
  iconKind: HudClockIconKind;
};

export type HudTopStatusModel = {
  hasWorldData: boolean;
  balanceScore: number;
  balancePercentLabel: string;
  balanceStatus: 'Thriving' | 'Balanced' | 'Stressed';
  balanceStatusLabel: string;
  creatureCount: number;
  creatureCountLabel: string;
  totalDays: number;
  localTimeLabel: string;
  timeAndDaysLabel: string;
  clockIcon: HudClockIconKind;
  isNight: boolean;
  accessibilityLabel: string;
};

export const HUD_ZOOM_CONTROLS: readonly {
  action: CameraAction;
  symbol: string;
  accessibilityLabel: string;
}[] = [
  { action: 'zoomIn', symbol: '+', accessibilityLabel: 'Zoom in' },
  { action: 'zoomOut', symbol: '−', accessibilityLabel: 'Zoom out' },
] as const;

export type HudDockItemId = 'meals' | 'food' | 'health' | 'insights' | 'journal';

/**
 * The five places a player can go, left to right. The label under each emblem is
 * one word, so five fit across a 360pt phone. Screen readers get the full name.
 */
export const HUD_DOCK_ITEMS: readonly {
  id: HudDockItemId;
  label: string;
  accessibilityLabel: string;
}[] = [
  { id: 'meals', label: 'Meals', accessibilityLabel: 'Meals' },
  { id: 'food', label: 'Scan', accessibilityLabel: 'Food Scan' },
  { id: 'health', label: 'Health', accessibilityLabel: 'Health Sync' },
  { id: 'insights', label: 'Insights', accessibilityLabel: 'Insights' },
  { id: 'journal', label: 'Journal', accessibilityLabel: 'Journal' },
] as const;

/** Space between the dock and each side of the screen, and inside the dock's own edge. */
export const HUD_DOCK_MARGIN = spacing.md;
export const HUD_DOCK_PADDING = spacing.sm;
/** Room kept clear on each side of a label inside its slot. */
export const HUD_DOCK_LABEL_INSET = spacing.xxs;

/**
 * A dock label never wraps or loses its end. At a large system font on a narrow
 * phone it shrinks to fit its slot instead, by at most this much.
 */
export const HUD_DOCK_LABEL_MIN_SCALE = 0.75;

/** Width each dock item gets on a screen `windowWidth` points wide. */
export function hudDockSlotWidth(windowWidth: number, itemCount = HUD_DOCK_ITEMS.length): number {
  const width = Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : 390;
  const inside = width - 2 * HUD_DOCK_MARGIN - 2 * HUD_DOCK_PADDING - 2 * borderWidth.regular;
  return inside / Math.max(1, itemCount);
}

export type HudTopBarDensity = 'roomy' | 'regular' | 'compact';

/**
 * How much the top status pill can show beside the settings and notification
 * buttons before the clock and day count would be cut off. The balance `%`,
 * creature count, local time and elapsed days show at every density.
 * - `roomy`: also the balance status word and the sun/moon glyph.
 * - `regular`: drops the status word (it stays in the accessibility label).
 * - `compact`: also drops the sun/moon glyph.
 */
export function resolveHudTopBarDensity(windowWidth: number): HudTopBarDensity {
  if (!Number.isFinite(windowWidth) || windowWidth <= 0) return 'regular';
  if (windowWidth >= 430) return 'roomy';
  if (windowWidth >= 380) return 'regular';
  return 'compact';
}

function fallbackFormatClock(date: Date): string {
  const h24 = date.getHours();
  const mins = date.getMinutes();
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const mm = mins < 10 ? `0${mins}` : `${mins}`;
  return `${h12}:${mm} ${period}`;
}

/**
 * Format the user's current local device time via `Intl.DateTimeFormat`
 * and pair it with a local day (`06:00–18:59`) vs night (`19:00–05:59`) icon.
 */
export function formatLocalDeviceClock(now: Date = new Date()): HudLocalClock {
  const safeDate =
    now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();

  let formattedTime: string;
  try {
    formattedTime = new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    })
      .format(safeDate)
      .replace(/[\u202F\u00A0]/g, ' ')
      .trim();
  } catch {
    formattedTime = fallbackFormatClock(safeDate);
  }

  const hour = safeDate.getHours();
  const isNight = hour < 6 || hour >= 19;

  return {
    formattedTime,
    isNight,
    iconKind: isNight ? 'moon' : 'sun',
  };
}

/**
 * Build the minimal Play-mode top status pill model:
 * - `%` balance + status label (e.g. `67% Balanced`)
 * - Exact creature count (e.g. `26`)
 * - Live local clock time + total elapsed days (e.g. `2:55 PM · D1755`)
 * - Zero season labels (`Spring` / `Summer` / `Autumn` / `Winter`)
 */
export function buildHudTopStatusModel(
  insights: InsightsSnapshot | null,
  now: Date = new Date(),
): HudTopStatusModel {
  const vm = buildInsightsViewModel(insights);
  const clock = formatLocalDeviceClock(now);

  const balancePercentLabel = vm.hasWorldData ? `${vm.health.score}%` : '—';
  const balanceStatusLabel = vm.hasWorldData ? vm.health.status : 'Syncing';
  const creatureCountLabel = vm.hasWorldData ? `${vm.totalWildlife}` : '—';
  const timeAndDaysLabel = vm.hasWorldData
    ? `${clock.formattedTime} · D${vm.health.day}`
    : clock.formattedTime;

  const accessibilityLabel = vm.hasWorldData
    ? `Ecosystem balance ${vm.health.score} percent ${vm.health.status}, ${vm.totalWildlife} wildlife, ${clock.formattedTime}, day ${vm.health.day}. Tap for Insights.`
    : `Ecosystem status loading, ${clock.formattedTime}. Tap for Insights.`;

  return {
    hasWorldData: vm.hasWorldData,
    balanceScore: vm.health.score,
    balancePercentLabel,
    balanceStatus: vm.health.status,
    balanceStatusLabel,
    creatureCount: vm.totalWildlife,
    creatureCountLabel,
    totalDays: vm.health.day,
    localTimeLabel: clock.formattedTime,
    timeAndDaysLabel,
    clockIcon: clock.iconKind,
    isNight: clock.isNight,
    accessibilityLabel,
  };
}
