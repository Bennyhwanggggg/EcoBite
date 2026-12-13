# EcoBite design system

The look is **Paper Planet**: the cream paper, bark, leaf, river and sand of the app icon and the low-poly world, with chunky rounded type and faceted "gem" emblems. One set of tokens drives the React Native shell and the DOM overlays inside the WebView world.

| Where | What |
| --- | --- |
| [`mobile/src/theme/`](../mobile/src/theme/) | Tokens: colour, type, spacing, radii, elevation, motion, chart colours |
| [`mobile/src/ui/kit/`](../mobile/src/ui/kit/) | Shared components |
| [`mobile/assets/fonts/`](../mobile/assets/fonts/) | Bundled fonts and their licences |
| [`mobile/world/src/ui/`](../mobile/world/src/ui/) | The same tokens and fonts for the WebView |

## Rules

1. Screens use **tokens and kit components only**. No hex, `rgba()`, font family, font size or font weight in `src/ui`, `src/app` or the world overlays. `theme.test.ts` fails the build on one.
2. All text goes through `AppText` with a `variant` and a `tone`.
3. Text contrast is **WCAG AA** (4.5:1). `theme.test.ts` checks every text colour against every surface it is used on. Add the pair there when you add a token.
4. Colour is never the only cue: a status has a word, a change has an arrow and a signed number, a chart series has a dash pattern.
5. Every control is at least **44pt** in both directions (`touch.min`), by size or by `hitSlop`.
6. Text scales with the system font size. Sheets scroll, so their text is uncapped. Chrome that floats over the world is capped with `fontScaleLimit` so it cannot grow across the world.
7. The world stays the hero: nothing new floats over it. The HUD is the top bar, the zoom control and the dock.

## Colour

Raw ramps live in `palette.ts` and are imported only by the theme. Everything else uses the semantic names in `colors.ts`.

| Token | Use |
| --- | --- |
| `colors.surface.sheet` / `card` / `inset` | Sheet background, cards on it, tiles inside a card |
| `colors.surface.hud` | Opaque chrome over the 3D world |
| `colors.surface.scrim` / `blocking` / `track` | Behind a sheet, behind a blocking error, empty part of a bar |
| `colors.text.primary` / `secondary` / `inverse` | Ink, supporting text, text on a coloured face |
| `colors.border.subtle` / `strong` / `hud` / `input` | Card edges, dividers, chrome outline, text field |
| `colors.action.primary` / `water` / `secondary` / `danger` / `ghost` | Button `face`, `lip`, `border`, `label` |
| `colors.tone.good` / `warn` / `bad` / `info` / `neutral` | Status: `fg` text, `bg` tint, `border`, `solid` bar fill |
| `colors.gem.*` | Facet shades and icon colour of an emblem |
| `colors.brand`, `colors.selected`, `colors.toggle` | Wordmark, selected rows and chips, switches |
| `terrainColor`, `habitatColor`, `speciesColor`, `foodGroupColor`, `plateArt`, `chart` | Charts, swatches and illustration. Never text colour |

World balance maps to a tone in `ui/statusTone.ts`: Thriving is `good`, Balanced is `warn`, Stressed is `bad`.

## Type

Two open-source families, both SIL OFL 1.1, bundled in the app and loaded from it. Nothing is fetched at run time.

- **Fredoka** (SemiBold, Bold): display. Rounded and chunky, for the wordmark, titles, headings and buttons.
- **Nunito** (Medium, Bold, ExtraBold): body. Rounded to match, tall x-height, fixed-width digits so counts and the clock do not jitter.

| Variant | Face | Size / line | Use |
| --- | --- | --- | --- |
| `wordmark` | Fredoka Bold | 58 / 64 | EcoBite on the title screen |
| `display` | Fredoka Bold | 30 / 36 | Hero numbers |
| `title` | Fredoka SemiBold | 24 / 29 | Sheet and dialog titles |
| `heading` | Fredoka SemiBold | 18 / 23 | Section headings, card titles |
| `subheading` | Fredoka SemiBold | 16 / 21 | Names inside a card |
| `buttonLarge` / `button` / `buttonSmall` | Fredoka SemiBold | 21 / 17 / 14 | Button labels |
| `bodyLarge` / `bodyLargeStrong` | Nunito Medium / Bold | 15 / 22 | Dialog copy, row titles |
| `body` | Nunito Medium | 14 / 20 | Paragraphs |
| `label` | Nunito Bold | 13 / 18 | Field and bar labels, chip text |
| `caption` / `captionStrong` | Nunito Medium / Bold | 12 / 17 | Supporting text, HUD labels |
| `overline` | Nunito ExtraBold | 11 / 15, caps | Group labels |
| `numeric` / `numericLarge` | Nunito ExtraBold | 14 / 17 | Counts, percentages |
| `micro` | Nunito ExtraBold | 11 / 14 | Badges |

Nothing is set below 11pt.

The `.ttf` files are the static Google Fonts builds (as shipped in `@expo-google-fonts/fredoka` 0.4.1 and `@expo-google-fonts/nunito` 0.4.2). Each family's `OFL-*.txt` sits beside them, and the WebView subsets keep the copyright and licence records inside the file.

## Space, shape, depth, motion

| Token | Values |
| --- | --- |
| `spacing` | `xxs` 2, `xs` 4, `sm` 8, `md` 12, `lg` 16, `xl` 24, `xxl` 32 |
| `radii` | `sm` 10, `md` 14, `lg` 20, `xl` 28, `pill` |
| `borderWidth` | `hairline` 1, `regular` 1.5, `lip` 4 (the bottom edge of a button) |
| `elevation` | `card`, `floating` (chrome over the world), `overlay` (sheets, dialogs) |
| `motion` | `duration.fast` 90 ms, `duration.base` 160 ms; `press` scale 0.97, opacity 0.9 |

A pressed button sinks onto its lip; other controls scale and dim with `motion.press`. Motion explains a state change and is never decoration. The Reduce Motion setting is unchanged.

## Components

All in `mobile/src/ui/kit`.

| Component | Use |
| --- | --- |
| `AppText` | Every piece of text |
| `Button` | Actions. `primary` once per screen, `water` for exercise, `secondary` beside or below it, `danger` for destructive, `ghost` for the quiet option. Sizes `lg`, `md`, `sm` |
| `IconButton` | Round icon-only control. Needs an accessibility label |
| `TopBarPill`, `TopBarSegment`, `TopBarDivider`, `TopBarButton`, `BellButton` | The world top bar: status pill, settings, bell with unread count |
| `Card` | `raised` on a sheet, `inset` for a tile inside a card, `floating` over the world. `tone` tints it |
| `SectionLabel`, `SectionHeading` | Caps label that opens a card; heading between groups of cards |
| `ListRow` | Menu and list rows: `plain` inside a card, `boxed` for pick lists. Takes a trailing control |
| `BottomSheet` (`ui/sheets`) | Every secondary screen: emblem, title, Done, scrolling body, pinned footer |
| `Notice` | Inline warning, error or confirmation. `alert` reads it out |
| `TextField` | Single-line input |
| `Toggle` | Switch |
| `Chip` | With `onPress`, a filter or removable choice. Without, a read-only tinted tag |
| `Badge`, `CountBadge` | Small status word; unread count on the bell |
| `ProgressBar`, `Meter` | Health, progress and share bars; `Meter` adds a label, value and note |
| `StatTile` | One number with its name, in grids |
| `Gem` | Faceted low-poly emblem that holds an icon |
| `EmptyState` | What a list shows before it has anything |

Icons (`ui/Icons.tsx`) have no colour of their own; pass a token.

## Inside the WebView

The world bundle imports `mobile/src/theme` directly, so the creature inspector and its selection ring use the same colour, radius and motion tokens (`world/src/ui/worldTheme.ts`). The two faces the world draws text with are registered under the same family names as in the shell (`world/src/ui/fontFaces.ts`), from subsets in `mobile/world/fonts/` that Vite inlines. They add about 18 kB (26 kB base64) to a 1 MB bundle.

After any change under `mobile/world` or `mobile/src/theme`, run `npm run world:build` and commit `generatedWorldHtml.ts`.

## Changing the look

- **Palette:** edit `palette.ts`. Run `npm run test:unit`; the contrast test names any pair that drops below AA.
- **Typeface:** put the new `.ttf` files and their licence in `mobile/assets/fonts/`, point the roles at them in `src/theme/fontAssets.ts`, list the world's faces in `scripts/subset-world-fonts.py` and `world/src/ui/fontFaces.ts`, then run `python3 scripts/subset-world-fonts.py` and `npm run world:build`. Sizes are in `typography.ts`.

## Before and after

Captured in headless Chromium at 390×844 from the real shell and world bundle, both from the same saved game. Left is before, right is after.

| Screen | |
| --- | --- |
| Title | ![Title screen before and after](design-system/title.jpg) |
| World and HUD | ![World HUD before and after](design-system/world-hud.jpg) |
| Meal history | ![Meal history before and after](design-system/meal-history.jpg) |
| Meal entry | ![Meal entry before and after](design-system/meal-entry.jpg) |
| Event history | ![Event history before and after](design-system/event-history.jpg) |
| Settings | ![Settings before and after](design-system/settings.jpg) |
| Inspect sheet | ![Creature inspector before and after](design-system/inspect-sheet.jpg) |
