/** EcoBite visual tokens — mirrors docs/ecobite-visual-design.md */

export const colors = {
  moss: '#2F6B4F',
  leaf: '#5FA86B',
  meadow: '#A8C96B',
  earth: '#8B6A4A',
  sand: '#C4A882',
  water: '#3A8BB8',
  deep: '#1E4A5C',
  lava: '#C45A2A',
  ash: '#5C534C',
  skyTop: '#D7E8F2',
  skyBottom: '#B8D4C8',
  ink: '#1C2A24',
  mist: '#F2F6F3',
  coral: '#E07A5F',
  scrim: 'rgba(28, 42, 36, 0.4)',
  whisper: 'rgba(242, 246, 243, 0.85)',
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

export const touch = {
  min: 44,
} as const;
