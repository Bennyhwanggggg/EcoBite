# EcoBite development guide

EcoBite is a **mobile-only** Expo + React Native app. There is no separate web app, backend service, or API server in this repo today.

The component map, meal and health data flow, simulation boundaries, Mobile CI path filters, and Terraform scaffold are in [`tech-stack.md`](./tech-stack.md). This page is the command guide.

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
- `mobile/src/adapters/foodScanAdapter.ts` recognizes a meal photo on device. `mobile/src/adapters/healthSyncAdapter.ts` is still a local mock for health input.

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

## On-device food recognition

Camera and photo-library scans read the selected image bytes and classify them in the app. EcoBite does not upload the photo, call a food API, or use an API key or nutrition database.

| | |
| --- | --- |
| Model | Apache-2.0 MobileNetV2 Food-101 checkpoint from [AlexKoff88/mobilenet_v2_food101](https://huggingface.co/AlexKoff88/mobilenet_v2_food101). Reported top-1 accuracy is 76.35%. |
| Packaged weights | `mobile/assets/models/food101/food101-mobilenet-v2.bin`, 2,456,316 bytes (about 2.3 MiB). Per-output-channel int8 weights, float32 biases, batch-norm fused. License and source notes: `mobile/assets/models/food101/NOTICE.md` and `LICENSE`. |
| Runtime | TypeScript convolution in `mobile/src/foodRecognition/`. No custom native module, so Expo Go can still open the app and run recognition. A development build is not required for this model. |
| Input | The photo is resized on device (shorter side 256, then a 224 center crop) and classified from those pixels. |
| Fallback | Confidence below 0.30, or a model that fails to load or run, applies one stable neutral meal estimate. That estimate does not depend on the URI. Sample Meal Scan is still a no-photo simulation. |
| Permissions | `expo-image-picker` in `mobile/app.json` asks for camera and photo library access. The microphone permission is off. |

Inference runs on the JavaScript thread and yields between layer groups. It does not need a GPU. iPhone 13+ and recent Android phones are the target; the first photo scan pays the model load, then later scans reuse it.

## Backend, API, and environment variables

There is currently no backend/API service in this repository and no required API keys for local development. No `.env` file is required for the one-command startup path.

Food recognition stays on device. Health sync is still mocked locally. Add backend services or API keys only when product scope requires them, and document any new local setup here.
