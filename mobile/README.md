# EcoBite mobile

Expo (React Native) shell + Three.js ecosystem sim for **EcoBite**.

## Architecture choice

| Option | Perf (many animated meshes) | Maintainability | Popularity / stores |
|---|---|---|---|
| **Expo + WebView** (chosen) | Good enough for mid-tier with LOD, entity caps, and a near-flat camera patch; Web Workers available inside the WebView for sim | Best for a greenfield TS/Three team: full web Three.js + glTF toolchain, DOM overlays/charts, one world codebase | Expo + EAS is the mainstream RN packaging path for App Store / Play |
| **Expo + expo-gl** | Potentially stronger native GL path; more native bridge friction; workers/charts harder | Higher upkeep (`expo-three` / GL lifecycle); weaker web-dev loop | Same Expo store story; less community Three.js material |
| **Capacitor + Three** | Similar WebView characteristics | Fine for web-first teams; weaker RN module story for later HealthKit / Health Connect | Works for stores; smaller Expo-style ecosystem |

**Default: Expo + `react-native-webview` hosting a Vite-built Three.js TypeScript bundle.**

Rationale: mid-tier phones can hit the ≥30 FPS bar with a budgeted scene (sphere patch, capped agents, LOD/culling later). For a greenfield team, WebView keeps Three.js, glTF, workers, and UI overlays in familiar web TS — ship via EAS. If profiling fails the FPS gate, migrate the canvas to `expo-gl` while keeping pure-TS `sim/` + `attributes/` packages.

## Layout

```text
mobile/
  src/app/           Expo Router screens (title → tour → play)
  src/bridge/        RN ↔ WebView messages + WorldWebView
  src/theme/         Design tokens: light and dark colour, type, spacing, radii, elevation, motion; theme provider (docs/design-system.md)
  src/ui/            Title, HUD chrome, meal history/meal entry/photo scan/health/insights/settings sheets
  src/ui/kit/        Shared components: text, buttons, cards, rows, chips, bars, top bar, gems
  src/meals/         Meal records, manual-entry food list, and the meal history → attributes model
  src/attributes/    Food-group shares → attributes formula; health input is still mocked
  src/insights/      Callouts + land-cover helpers
  src/events/        Event log behind the top-bar notification bell (coalesce, cap, read state)
  src/persistence/   Single-slot AsyncStorage autosave (interval + background)
  src/state/         Game controller (bridge + sheets + save)
  world/             Three.js + Vite world bundle
    src/render/      Sphere, patch camera, biome, animals, sim adapter
    src/sim/         Food-web engine + serializeSession (public API)
    src/attributes/  DietAttributeProvider + RandomAttributeProvider
    src/ui/          Design tokens and fonts for the WebView, debug HUD stub
    fonts/           Subset fonts inlined into the world bundle
    src/persistence/ localStorage cache (mirrors RN autosave)
```

## Sphere world greybox (P0-5 / P0-6)

| Concern | Greybox choice |
|---|---|
| Sphere | `r = 320` world units |
| Camera height | `8–28` clamped (`default 14`) — ratio ≈ **23:1** so the patch reads nearly flat |
| FOV | `55°` |
| Touch | One-finger drag pans, with the grabbed ground staying under the finger; pinch zooms about the fingers; a two-finger twist turns. The camera moves only on a gesture. Tuning: `world/src/render/cameraTuning.ts` |
| Biome | Dirt, meadow, shore+water, lava scar, instanced trees + flowers |
| Animals | ≥6 low-poly placeholders (`rabbit`, `deer`, `wolf`, `bear`, `bird`, `fish`, `falcon`, `seagull`) on tangent space |
| Animation | Procedural `idle` / `walk` clips via **`AnimationMixer`** — same hooks swap to skinned glTF clips later |
| Sim bridge | `render/simAdapter.ts` — maps real `GameSession.state.landCover` + populations via `sessionToVisualSnapshot`; mock helper only for isolated render QA |

### Perf: instancing & LOD notes

- **Instancing:** trees (trunk + canopy) and flowers use `InstancedMesh`. Prefer merging future small props into instances rather than one mesh per plant.
- **Agent cap:** representative animals are capped (~48). Sim stocks can be large; visuals show a budgeted subset via `syncCounts`.
- **LOD (next):** distance bands — near: full skinned GLB; mid: low-poly / fewer bones; far: impostor or hide. Hide agents behind the sphere horizon (dot(normal, camDir) cull).
- **Pixel ratio:** capped at `2`. Shadows off for MVP greybox.
- **Snapshot rate:** visual sync ~10 Hz; render loop stays on `requestAnimationFrame` with mixer `dt`.
- **Reduce motion:** freezes mixer poses and water/lava shimmer when the shell sends the flag.

## Commands

```bash
cd mobile
npm install
npm run ci          # world build + lint + typecheck + tests
npm start           # builds world, then Expo
npm run world:dev   # browser-only Three.js iteration (Vite) — open http://localhost:5173
```

### Run the world (browser greybox)

```bash
cd mobile
npm install
npm run world:dev
```

Touch: drag to pan, pinch to zoom, twist to turn. Mouse: drag to pan, shift-drag to orbit, scroll to pan, ctrl-scroll to zoom.

Targets: iPhone 13+; Android last 7 major OS versions. Custom GLBs are not required yet — geometric placeholders are AnimationMixer-ready.
