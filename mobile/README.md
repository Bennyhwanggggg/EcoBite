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
  src/app/           Expo Router screens
  src/bridge/        RN ↔ WebView messages + WorldWebView
  src/ui/            Native chrome stubs (sheets later)
  src/persistence/   Single-slot AsyncStorage autosave
  world/             Three.js + Vite world bundle
    src/render/      Sphere, camera patch, geometric placeholders
    src/sim/         Ecosystem tick stub
    src/attributes/  AttributeVector helpers
    src/ui/          In-WebView HUD stub
    src/persistence/ localStorage cache (mirrors RN autosave)
```

## Commands

```bash
cd mobile
npm install
npm run ci          # world build + lint + typecheck + tests
npm start           # builds world, then Expo
npm run world:dev   # browser-only Three.js iteration (Vite)
```

Targets: iPhone 13+; Android last 7 major OS versions. Blender assets are not required for this scaffold — geometric placeholders only.
