/**
 * Raw colour ramps for the "Paper Planet" look: the cream paper, bark, leaf,
 * river and sand of the app icon and the low-poly world, plus the warm night
 * soil the dark theme is laid on.
 *
 * Screens never import this file. They use the semantic tokens in `colors.ts`,
 * which maps these ramps to a light and a dark theme.
 */
export const palette = {
  paper50: '#FFFCF5',
  paper100: '#FFF6E6',
  paper200: '#FDEED7',
  paper400: '#EDD0A2',
  sand300: '#CDB692',

  /** Warm night soil: the dark theme's paper. */
  soil400: '#5C4D3A',
  soil500: '#463A2B',
  soil600: '#352B1F',
  soil700: '#292117',
  soil800: '#1E1810',
  soil900: '#15110C',

  bark500: '#8A6F55',
  bark600: '#6F5740',
  bark700: '#574230',
  bark800: '#3D2C1E',
  bark900: '#2B1E14',

  leaf100: '#E6F2CF',
  leaf300: '#A9D26F',
  leaf400: '#86BE4B',
  leaf500: '#62A63A',
  leaf600: '#3E802B',
  leaf700: '#336C27',
  leaf800: '#275220',

  river100: '#DDEEFA',
  river300: '#8EC4EC',
  river500: '#4795D6',
  river600: '#2A74B8',
  river700: '#215F98',
  river800: '#1A4A77',

  sun100: '#FFF0C4',
  sun300: '#FFD566',
  sun400: '#F9BE35',
  sun500: '#EFA31B',
  sun700: '#8C5A08',

  ember100: '#FBE1D5',
  ember300: '#F2A385',
  ember500: '#E0623A',
  ember600: '#C24724',
  ember700: '#9C381C',
  ember900: '#4A241A',

  stone300: '#A39A8F',
  stone500: '#7C746B',
  /** The pale sky haze behind the world before its first frame. */
  haze200: '#C8E0D8',
  /** The splash colour in `app.json`, so launch does not flash. */
  night900: '#1A2E1F',
} as const;

/** `#RRGGBB` at an alpha, as an `rgba()` string both React Native and CSS accept. */
export function alpha(hex: string, opacity: number): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}
