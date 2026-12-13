import FredokaBold from '../../assets/fonts/Fredoka-Bold.ttf';
import FredokaSemiBold from '../../assets/fonts/Fredoka-SemiBold.ttf';
import NunitoBold from '../../assets/fonts/Nunito-Bold.ttf';
import NunitoExtraBold from '../../assets/fonts/Nunito-ExtraBold.ttf';
import NunitoMedium from '../../assets/fonts/Nunito-Medium.ttf';

import { fontFamily } from './typography';

/**
 * Which bundled font file plays each type role in the app shell. The files
 * ship inside the app; nothing is fetched at run time. To change a typeface,
 * replace the files in `assets/fonts/` (keep their licence beside them) and
 * edit this map and `world/src/ui/fontFaces.ts`.
 */
export const fontAssets: Record<string, number> = {
  [fontFamily.display]: FredokaBold,
  [fontFamily.heading]: FredokaSemiBold,
  [fontFamily.body]: NunitoMedium,
  [fontFamily.bodyBold]: NunitoBold,
  [fontFamily.bodyBlack]: NunitoExtraBold,
};
