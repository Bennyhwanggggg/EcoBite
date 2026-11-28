/** EcoBite visual tokens — mirrors docs/ecobite-visual-design.md */

export const colors = {
  moss: '#2F6B4F',
  mossDark: '#1F4B36',
  mossOlive: '#355E43',
  leaf: '#5FA86B',
  meadow: '#A8C96B',
  earth: '#8B6A4A',
  sand: '#C4A882',
  goldBorder: 'rgba(214, 190, 134, 0.78)',
  water: '#3A8BB8',
  waterDark: '#276B91',
  waterSoft: 'rgba(58, 139, 184, 0.14)',
  deep: '#1E4A5C',
  lava: '#C45A2A',
  ash: '#5C534C',
  skyTop: '#D7E8F2',
  skyBottom: '#B8D4C8',
  ink: '#1C2A24',
  mist: '#F2F6F3',
  card: '#FFFFFF',
  cardMuted: '#EBF1EC',
  cardBorder: 'rgba(47, 107, 79, 0.14)',
  coral: '#E07A5F',
  scrim: 'rgba(20, 34, 27, 0.42)',
  whisper: 'rgba(242, 246, 243, 0.92)',
  glassDark: 'rgba(22, 39, 30, 0.72)',
  glassDarkStrong: 'rgba(19, 35, 27, 0.84)',
  glassBorder: 'rgba(168, 201, 107, 0.44)',
  glassSubtleBorder: 'rgba(242, 246, 243, 0.22)',
  glassLight: 'rgba(242, 246, 243, 0.9)',
} as const;

export const fonts = {
  display: 'Fraunces_700Bold',
  displaySoft: 'Fraunces_600SemiBold',
  body: 'NunitoSans_400Regular',
  bodyMedium: 'NunitoSans_600SemiBold',
  bodyBold: 'NunitoSans_700Bold',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const radii = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const touch = {
  min: 44,
} as const;
