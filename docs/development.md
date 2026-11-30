# EcoBite development guide

EcoBite is a **mobile-only** Expo + React Native app. There is no separate web app, backend service, or API server in this repo today.

## Quick start from a fresh clone

Prerequisites:

- Node.js with npm.
- For a real mobile run: Expo Go on an iOS/Android device, an Android emulator, or the iOS Simulator on macOS with Xcode installed.

From the repo root:

```bash
npm start
```

This root command:

1. Installs `mobile/` dependencies when `mobile/node_modules/` is missing.
2. Runs the existing mobile startup path.
3. Builds the embedded Three.js world bundle.
4. Starts Expo/Metro for the mobile app.

Use the Expo QR code with Expo Go, or use the Expo CLI shortcuts for a local Android emulator or iOS Simulator. Any browser URL printed by Expo is a development-tooling surface, not an EcoBite web product.

## Components

### Mobile Expo app (`mobile/`)

- `mobile/src/app/` contains Expo Router screens.
- `mobile/src/ui/` contains mobile UI chrome, sheets, controls, and charts.
- `mobile/src/bridge/` connects the React Native shell to the embedded world WebView.
- `mobile/src/persistence/` owns the single local autosave path via AsyncStorage.
- `mobile/src/adapters/foodScanAdapter.ts` and `mobile/src/adapters/healthSyncAdapter.ts` are local mock adapters for MVP food and health inputs.

Useful commands:

```bash
npm start                 # from repo root: bootstrap mobile deps and start Expo
npm run mobile:start      # from repo root: start mobile after deps already exist
npm --prefix mobile start # equivalent direct mobile start
```

### Three.js world bundle (`mobile/world/`)

The 3D ecosystem simulation lives under `mobile/world/` and is bundled by Vite. The mobile app does not load a remote world; it embeds generated local HTML into `mobile/src/bridge/generatedWorldHtml.ts`.

Useful commands:

```bash
npm --prefix mobile run world:build # build and embed the world for the mobile app
npm --prefix mobile run world:dev   # browser-only world iteration at localhost:5173
```

`world:dev` is for fast renderer/simulation iteration only. It is not the EcoBite product client and does not make this a web app.

## Verification and tests

Install dependencies first:

```bash
npm start
```

Then stop Expo with `Ctrl+C` before running test commands.

Core checks:

```bash
npm --prefix mobile run lint
npm --prefix mobile run typecheck
npm --prefix mobile run test:unit
npm --prefix mobile run test:fuzz
```

Journey tests use Playwright. On a fresh machine, install the browser once:

```bash
cd mobile
npx playwright install chromium
```

Then run:

```bash
npm --prefix mobile run test:journeys
npm --prefix mobile run ci
```

`npm --prefix mobile run ci` builds the world, lints, typechecks, and runs unit, fuzz, and journey tests.

## Backend, API, and environment variables

There is currently no backend/API service in this repository and no required API keys for local development. No `.env` file is required for the one-command startup path.

MVP food scanning and health sync are mocked locally in the mobile app. Add backend services, API keys, or device-native health/photo integrations only when product scope requires them, and document any new local setup here.
