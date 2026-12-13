import { palette } from './palette';

/** 4pt spacing scale. */
export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radii = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  pill: 999,
} as const;

export const touch = {
  /** Smallest interactive area, in points. */
  min: 44,
} as const;

export const borderWidth = {
  hairline: 1,
  regular: 1.5,
  /** The bottom edge of a pressable control. */
  lip: 4,
} as const;

export type Elevation = {
  shadowColor: string;
  shadowOffset: { width: number; height: number };
  shadowOpacity: number;
  shadowRadius: number;
  elevation: number;
};

function shadow(height: number, radius: number, opacity: number, android: number): Elevation {
  return {
    // One dark shadow serves both themes.
    shadowColor: palette.soil900,
    shadowOffset: { width: 0, height },
    shadowOpacity: opacity,
    shadowRadius: radius,
    elevation: android,
  };
}

/** Shadow steps: cards, floating chrome over the world, and sheets and dialogs. */
export const elevation = {
  card: shadow(2, 4, 0.08, 1),
  floating: shadow(5, 10, 0.22, 6),
  overlay: shadow(8, 18, 0.3, 10),
} as const;

export const motion = {
  /** Milliseconds. */
  duration: {
    fast: 90,
    base: 160,
    /** A number counting up or a bar filling, to show what was just earned. */
    reveal: 700,
  },
  /** Applied while a control is held down. */
  press: {
    scale: 0.97,
    opacity: 0.9,
  },
} as const;
