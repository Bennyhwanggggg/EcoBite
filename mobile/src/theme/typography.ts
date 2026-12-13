/**
 * Type tokens. The family names below are the names the fonts are registered
 * under on both sides: `fontAssets.ts` for React Native and
 * `world/src/ui/fontFaces.ts` for the WebView. They name a role, not a typeface,
 * so swapping a typeface means replacing the font files and those two maps.
 *
 * Current faces (both SIL OFL 1.1, bundled in `assets/fonts/`):
 * - Display: Fredoka. Rounded, chunky and game-like for titles and buttons.
 * - Body: Nunito. Rounded to match, with a tall x-height and fixed-width
 *   digits, so small labels and changing numbers stay readable.
 */
export const fontFamily = {
  /** Wordmark and hero numbers. */
  display: 'EcoBite-Display',
  /** Titles, headings and button labels. */
  heading: 'EcoBite-Heading',
  body: 'EcoBite-Body',
  bodyBold: 'EcoBite-BodyBold',
  /** Numbers, overlines and badges. */
  bodyBlack: 'EcoBite-BodyBlack',
} as const;

export type TypeVariant =
  | 'wordmark'
  | 'display'
  | 'title'
  | 'heading'
  | 'subheading'
  | 'buttonLarge'
  | 'button'
  | 'buttonSmall'
  | 'bodyLarge'
  | 'bodyLargeStrong'
  | 'body'
  | 'label'
  | 'caption'
  | 'captionStrong'
  | 'overline'
  | 'numeric'
  | 'numericLarge'
  | 'micro';

export type TypeStyle = {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing?: number;
  textTransform?: 'uppercase';
};

/**
 * The type scale, in points. Sizes scale with the system font size. Nothing
 * that carries meaning is set below 11pt.
 */
export const typeScale: Record<TypeVariant, TypeStyle> = {
  wordmark: { fontFamily: fontFamily.display, fontSize: 58, lineHeight: 64, letterSpacing: 0.5 },
  display: { fontFamily: fontFamily.display, fontSize: 30, lineHeight: 36 },
  title: { fontFamily: fontFamily.heading, fontSize: 24, lineHeight: 29 },
  heading: { fontFamily: fontFamily.heading, fontSize: 18, lineHeight: 23 },
  subheading: { fontFamily: fontFamily.heading, fontSize: 16, lineHeight: 21 },
  buttonLarge: { fontFamily: fontFamily.heading, fontSize: 21, lineHeight: 26, letterSpacing: 0.3 },
  button: { fontFamily: fontFamily.heading, fontSize: 17, lineHeight: 22, letterSpacing: 0.2 },
  buttonSmall: { fontFamily: fontFamily.heading, fontSize: 14, lineHeight: 18, letterSpacing: 0.2 },
  bodyLarge: { fontFamily: fontFamily.body, fontSize: 15, lineHeight: 22 },
  bodyLargeStrong: { fontFamily: fontFamily.bodyBold, fontSize: 15, lineHeight: 22 },
  body: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20 },
  label: { fontFamily: fontFamily.bodyBold, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 17 },
  captionStrong: { fontFamily: fontFamily.bodyBold, fontSize: 12, lineHeight: 17 },
  overline: {
    fontFamily: fontFamily.bodyBlack,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  numeric: { fontFamily: fontFamily.bodyBlack, fontSize: 14, lineHeight: 19 },
  numericLarge: { fontFamily: fontFamily.bodyBlack, fontSize: 17, lineHeight: 22 },
  micro: { fontFamily: fontFamily.bodyBlack, fontSize: 11, lineHeight: 14 },
};

/**
 * Upper limits for system font scaling. Text in sheets scales freely because
 * sheets scroll. Chrome that floats over the world is capped so a large system
 * font cannot grow it across the world or push the clock off the top bar.
 */
export const fontScaleLimit = {
  /** The title wordmark, which already fills the width of a small phone. */
  wordmark: 1.1,
  hud: 1.35,
  control: 1.6,
} as const;
