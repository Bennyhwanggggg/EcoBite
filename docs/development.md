# EcoBite development guide

EcoBite is a **mobile-only** Expo + React Native app. There is no separate web app, backend service, or API server in this repo today.

The component map, meal and health data flow, simulation boundaries, Mobile CI path filters, and Terraform scaffold are in [`tech-stack.md`](./tech-stack.md). This page is the command guide.

## Quick start from a fresh clone

Prerequisites:

- Node.js with npm.
- For a real mobile run: Expo Go on an iOS/Android device on the same Wi-Fi, an Android emulator, or the iOS Simulator on macOS with Xcode installed.
- For a phone plugged into this Mac: the [physical phone](#physical-phones-on-a-mac) steps (USB debug build, or LAN Expo Go).

From the repo root:

```bash
npm start
```

This root command:

1. Installs `mobile/` dependencies when `mobile/node_modules/` is missing.
2. Runs the existing mobile startup path.
3. Builds the embedded Three.js world bundle.
4. Starts Expo/Metro for the mobile app.

Use the Expo QR code with Expo Go, or use the Expo CLI shortcuts for a local Android emulator or iOS Simulator. A phone connected to this Mac follows [Physical phones on a Mac](#physical-phones-on-a-mac). Any browser URL printed by Expo is a development-tooling surface, not an EcoBite web product.

## Physical phones on a Mac

Use this when a physical Android phone, a physical iPhone, or both are plugged into the Mac. Simulator shortcuts and the one-command root `npm start` flow above still apply. No API key and no `.env` file are required.

Install `mobile/` dependencies first. Root `npm start` does that when `mobile/node_modules/` is missing; stop Metro with `Ctrl+C` before the USB commands if you only needed the install.

### Expo Go on the same Wi-Fi

Root `npm start` runs the mobile `start` script (`expo start`). The default Metro host is the LAN. Keep the phone and the Mac on the same Wi-Fi and scan the QR code with Expo Go.

From `mobile/`, this limits Metro to this Mac and the simulator:

```bash
npm start -- --localhost
```

That appends `--localhost` to `expo start`. It reaches this Mac and the simulator (the iOS Simulator, and an Android emulator that Expo launches). A physical phone needs the USB debug build below, or Metro on the LAN with Expo Go on the same Wi-Fi.

Root `npm start` does not append extra flags. Pass `--localhost` from `mobile/`.

### USB debug build

From `mobile/`, this compiles a local debug build and installs it over USB onto a connected, unlocked, trusted phone:

```bash
npm run world:build && npx expo run:android --device
npm run world:build && npx expo run:ios --device
```

`world:build` refreshes the embedded Three.js world before the native compile. The first run generates gitignored `mobile/android` and `mobile/ios`. Run one platform at a time. If Metro is already listening on the default port, the next command leaves that server in place.

`mobile/package.json` names the scripts `android` and `ios`. They run `world:build`, then `expo start --android` or `expo start --ios`. From `mobile/`, a device flag on those scripts looks like this:

```bash
npm run android -- --device
npm run ios -- --device
```

Expo SDK 58 rejects `--device` on `expo start` (`unknown or unexpected option: --device`). Use the `expo run` commands above to install the debug build.

- Android needs USB debugging. Unlock the phone and accept the computer's debugging prompt. `adb devices` should list it as `device`.
- iOS needs a signing team in Xcode. Unlock the phone and tap Trust. Set the Team on the EcoBite target (Signing & Capabilities), or pick the team when the build prompts. The bundle id is already `com.ecobite.app`.

Leave the phone unlocked until the install finishes. If more than one phone of that platform is attached, Expo asks which one to use.

### Frame time on a physical phone

The world page is an inline HTML string, so `?perf=1` on a URL does not reach the installed app. The readout is off unless `EXPO_PUBLIC_ECOBITE_PERF=1` was set when that build's JavaScript was bundled. That includes a release APK. A build that leaves the variable unset stays silent.

Gradle does not otherwise treat that variable as an input of `createBundleReleaseJsAndAssets`. A plain release built straight after a perf-log release then reused the perf-on bundle, and the two APKs were byte-identical until the bundle task was forced. `app.json` applies `mobile/plugins/withEcobitePerfGradle.js` on `expo prebuild`, which records the variable on that task. `mobile/android` is generated, so the snippet has to come from the plugin. After pulling this change, regenerate the native project once so an existing `android/` directory picks it up:

```bash
npx expo prebuild --platform android
```

From `mobile/`, a debug install still uses Metro. Restart Metro if it was already running without the variable:

```bash
npm run world:build
EXPO_PUBLIC_ECOBITE_PERF=1 npx expo run:android --device
```

A release APK bakes the flag into the bundle. Build the measurement one and the everyday one as separate commands. The gradle input rebuilds the bundle when the variable changes:

```bash
npm run world:build
EXPO_PUBLIC_ECOBITE_PERF=1 npx expo run:android --variant release --device
# everyday build, log off:
npx expo run:android --variant release --device
```

Every launch prints one line, `EcoBitePerf build enabled=1` or `enabled=0`. Frame lines are separate and appear only when the flag is on. Check an APK before installing it, and check a phone that already has a build:

```bash
node scripts/inspect-android-perf-apk.mjs android/app/build/outputs/apk/release/app-release.apk
adb logcat -d -v brief ReactNativeJS:I *:S | grep "EcoBitePerf build"
```

The shell calls `window.__ecobitePerf.setEnabled(true)` after the world loads when the flag is on.

On the phone, let the world sit (idle), then pan, then wait a couple of seconds so the last batch is logged. Capture the log and turn it into p50/p95:

```bash
adb logcat -c
# idle, then pan, on the phone
adb logcat -d -v brief ReactNativeJS:I *:S | grep EcoBitePerf > perf.log
node scripts/parse-ecobite-perf-log.mjs perf.log
```

Each `EcoBitePerf frame` line is one frame (`pan=0` idle, `pan=1` while the finger or a scripted pan is driving the camera) and includes draw calls, triangles, and the visible creature count. `EcoBitePerf summary` lines are a rolling window and are not what the parser uses. The phone bars are frame p50 ≤ 33ms and p95 ≤ 50ms, with p50 ≤ 16.7ms as the goal. A headless Chrome run is not that measurement.

### Headless frame budget (CI gate)

Mobile CI runs this after the unit, fuzz, and journey gates, on every pull request and every push that touches `mobile/**` or `.github/workflows/mobile-ci.yml`, including merges to `main`. It fails the check when a budget is crossed. The step runs the bench three times (`WORLD_FRAME_REPEATS`, default 3, each in a fresh page) and prints every repeat.

SwiftShader wall-clock frame time is printed and is not a budget. Percentile tails of the render tick and of the ecology snapshot are printed and are not budgets either. Across fifteen Mobile CI runs of one unchanged world bundle, idle snapshot p95 moved through 22–107ms and pan snapshot p95 reached 118ms, while snapshot p50 on those runs stayed between 12ms and 24ms. A single slow frame on a shared runner was failing the old p95 ceiling.

From `mobile/`, with Playwright's Chromium installed (`npx playwright install chromium`):

```bash
npm run perf:gate
```

Budgets live in one file, `mobile/world/perf-budgets.json`. What is gated:

- Median across the repeats of `jsMs` p50 and `snapMs` p50, for idle and for the scripted pan. The ceilings are unchanged: 30ms for the render tick and 40ms for the snapshot. The worst CI p50 of the unchanged bundle was 26.8ms for the render tick and 23.9ms for the snapshot, so neither ceiling has failed unchanged code. A full-globe height resample still lands near 470ms snapshot p50 and fails.
- `callsP95Max` and `trianglesP95Max` on every repeat. These barely moved in CI (draw calls about 339–432, triangles about 844k–889k) and stay at the previous ceilings.
- Floors (`animalsMin`, `capFloraMin`, `capAnimalsMin`) on every repeat, so one repeat that empties the globe still fails.

To change a budget on purpose, edit that file and say in the pull request which measurement moved and why. Do not raise a ceiling to hide a regression, and do not lower a floor to make the world emptier.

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

USB installs for a connected phone are under [Physical phones on a Mac](#physical-phones-on-a-mac).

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
| Fallback | Confidence below 0.30, or a model that fails to load or run, is logged as one stable neutral meal estimate, which the player can correct by choosing the food. That estimate does not depend on the URI. There is no sample scan; a meal that cannot be photographed is entered by hand from the Meals sheet. |
| Permissions | `expo-image-picker` in `mobile/app.json` asks for camera and photo library access. The microphone permission is off. |

Inference runs on the JavaScript thread and yields between layer groups. It does not need a GPU. iPhone 13+ and recent Android phones are the target; the first photo scan pays the model load, then later scans reuse it.

## Backend, API, and environment variables

There is currently no backend/API service in this repository and no required API keys for local development. No `.env` file is required for the one-command startup path.

Food recognition stays on device. Health sync is still mocked locally. Add backend services or API keys only when product scope requires them, and document any new local setup here.
