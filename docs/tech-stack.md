# EcoBite tech stack

EcoBite is a **mobile-only Expo app**. A meal photo, a workout log, and the 3D world all stay on the phone. This repository contains the Expo shell, the on-device food model, the embedded Three.js world, a single local autosave, Mobile CI, and an empty-by-default Terraform scaffold.

Play does not call a backend, food API, nutrition database, or hosted website. Expo may print a browser URL while Metro is running, and `mobile/package.json` has a `web` script because the Expo SDK includes that target. That URL is a development-tooling surface. The product client is the iOS or Android app.

Versions below are the ranges declared in [`mobile/package.json`](../mobile/package.json) and [`.github/workflows/mobile-ci.yml`](../.github/workflows/mobile-ci.yml).

## How the pieces connect

```mermaid
flowchart TB
  subgraph phone [On the phone]
    shell[Expo Router shell]
    food[Food-101 classifier]
    health[Apple Health or Health Connect]
    save[AsyncStorage autosave]
    webview[react-native-webview]
    subgraph bundle [Embedded world bundle]
      sim[TypeScript simulation]
      render[Three.js renderer]
    end
  end

  shell --> food
  shell --> health
  shell --> save
  shell <--> webview
  webview --> sim
  sim --> render
  sim --> webview
```

The shell is [`mobile/src/app/index.tsx`](../mobile/src/app/index.tsx). It keeps one `WorldWebView` on screen and drives it through [`useGameController`](../mobile/src/state/useGameController.ts). Screens are phases of that home route (`loading`, `title`, `tour`, `play`), not separate clients.

| Piece | Where it lives | What it does |
| --- | --- | --- |
| Expo shell | `mobile/src/app`, `mobile/src/ui` | Title, tour, HUD, and meal history / meal entry / photo scan / health / insights / settings / event history sheets |
| Meal history | `mobile/src/meals` | Meal records, the food list for manual entry, and the model that turns the history into attributes |
| Food recognition | `mobile/src/foodRecognition`, `mobile/assets/models/food101` | Classifies JPEG bytes on device |
| Activity | `mobile/src/activity`, `mobile/modules/workout-sync` | Reads real workouts or saves manual entries. Active minutes drive a temporary energy effect. |
| Attribute bridge | `mobile/src/bridge/messages.ts` | JSON messages between the shell and the WebView |
| World | `mobile/world` | Vite bundle inlined into `mobile/src/bridge/generatedWorldHtml.ts` |
| Simulation | `mobile/world/src/sim` | Fixed-step ecosystem on a sphere patch |
| Save | `mobile/src/persistence/autosave.ts` | One AsyncStorage slot, key `ecobite:single-autosave` |
| Journal | `mobile/src/progression`, `mobile/src/persistence/progressionStore.ts` | Weekly goals, milestones, ranks and the field guide, under their own key `ecobite:progression`. See [`rewards-and-journal.md`](rewards-and-journal.md) |

The world is driven by an `AttributeVector` (`landIntensity`, `waterDemand`, `trophicPressure`, `pollution`, `recovery`, `energy`). The player cannot set those values. They log meals, by photo or by hand, and the shell derives the vector from the meal history (see [Meal history and the environment](#meal-history-and-the-environment)). The shell posts the derived target as `shell:setAttributes` with source `diet`. A health event is posted with source `health` and is followed by the derived target again, so it is a short lift and not a new resting point. The world eases toward the target, keeps simulating, and posts `world:insights` and `world:autosave` back. The shell draws insights and writes the autosave.

```mermaid
sequenceDiagram
  participant Player
  participant Shell as Expo shell
  participant Model as On-device model
  participant Health as Apple Health or Health Connect
  participant World as Three.js world
  participant Save as AsyncStorage

  Player->>Shell: Camera or library photo
  Shell->>Model: JPEG bytes
  Model-->>Shell: Food-101 class, or neutral fallback
  Player->>Shell: Save to Meal History after review
  Shell->>Shell: Append meal record, derive attributes from history
  Shell->>World: shell:setAttributes source diet
  World->>World: applyDiet, then tick (eases toward the target)
  World-->>Shell: world:insights and world:autosave
  Shell->>Save: ecobite:single-autosave

  Player->>Shell: Type a meal or choose foods from the list
  Shell->>Shell: Match words to the food list, append meal record, derive attributes
  Shell->>World: shell:setAttributes source diet

  Player->>Shell: Log a workout or sync
  Shell->>Health: Read workouts with permission
  Health-->>Shell: Workout sessions and available active calories
  Shell->>Shell: Save workouts and count new active minutes
  Shell->>World: shell:setAttributes source health
  Shell->>World: shell:setAttributes source diet (meal-derived target)
  World->>World: applyHealth, applyDiet, then tick
  World-->>Shell: world:insights and world:autosave
  Shell->>Save: ecobite:single-autosave
```

## Mobile app

The client is an Expo SDK 58 app (`expo` `~58.1.0`) on React Native `0.88.1` and React `19.3.0`. The entry is `expo-router/entry`. Routes live in `mobile/src/app/`: `_layout.tsx` loads Fraunces and Nunito Sans and renders an Expo Router stack; `index.tsx` is the only screen.

App identity in [`mobile/app.json`](../mobile/app.json):

| Field | Value |
| --- | --- |
| Name / slug / scheme | EcoBite / `ecobite` / `ecobite` |
| Version | `0.1.0` |
| iOS bundle id | `com.ecobite.app` |
| Android package | `com.ecobite.app` |
| Orientation | Portrait. iPad is off (`supportsTablet: false`) |

`ios/` and `android/` are not checked in. Native projects are generated by Expo when a build needs them. There is no `eas.json` and no EAS project id in the repo, so store builds are not configured here.

The shell talks to the world only through `post` / `onMessage` on [`WorldWebView`](../mobile/src/bridge/WorldWebView.tsx). Outbound messages are injected as JavaScript. Inbound messages are parsed by `parseWorldMessage`, which accepts `world:ready`, `world:autosave`, `world:insights`, and `world:error`. A terminated WebView process reloads the same embedded HTML.

Sheets:

| Sheet | What it does |
| --- | --- |
| Meals (`MealHistorySheet`) | Read-only. Lists meal records (what, when, photo scan or manual entry, what it counted as) with each meal's effect on the world, an optional world summary, and an empty state. Entry points for a photo scan and for manual entry. Per meal: change the food, or remove the meal (two taps). No sliders, presets, or attribute inputs. |
| Meal entry (`MealEntrySheet`) | Manual entry. The player types what they ate and/or chooses up to four foods from the list. Also the correction screen for a logged meal (`Change food`). Submits through `logMeal` / `correctMeal`. |
| Photo scan (`FoodSheet`) | Camera or library photo → on-device recognition → `Add to Meal History`. A wrong result is corrected by choosing the food before it is logged. There is no sample or random meal. |
| Activity (`ActivitySheet`) | One workout log with manual entry and read-only sync. New minutes today give the world a temporary energy lift. |
| Insights | Reads the latest `world:insights` snapshot |
| Settings | `audioEnabled`, `reduceMotion` (forwarded as `shell:reduceMotion`), tour replay, world reset |
| Journal (`JournalSheet`), with `MilestonesSheet`, `FieldGuideSheet` and `PlacesSheet` opening from it | Steward rank and rings, this week's three goals, milestones, a page per species recorded in the world, and what each rank has unlocked. From Places the player puts an unlocked item in the world or removes one (`startPlacing`, `confirmPlace`, `removePlaced`). Nothing here sets an attribute, and nothing placed changes the simulation |

Every meal change (`logMeal`, `correctMeal`, `removeMeal`) goes through `applyEnvironment` in `useGameController`, which re-derives the attributes from the history, posts them with source `diet`, and writes the save. Nothing else in the shell sets the world's target.

When the app goes `background` or `inactive`, the controller posts `shell:pause`, asks the world for an autosave, and writes the shell save. Returning to `active` posts `shell:resume`. In play mode the world can catch the session up to wall-clock time after that pause.

## Meal history and the environment

The environment attributes are derived only from the meal history. The code is [`mobile/src/meals/mealModel.ts`](../mobile/src/meals/mealModel.ts).

```
attributes = baseline + Σ wᵢ × (mealᵢ − baseline) / (BASELINE_WEIGHT + Σ wᵢ)
wᵢ         = 0.5 ^ (ageDaysᵢ / MEAL_HALF_LIFE_DAYS)
```

| Constant | Value | Meaning |
| --- | --- | --- |
| `MEAL_HALF_LIFE_DAYS` | 3 | A meal counts half as much every three days. |
| `MEAL_WINDOW_DAYS` | 14 | A meal older than this no longer counts. |
| `MAX_WEIGHTED_MEALS` | 30 | Only the newest 30 meals inside the window count. |
| `BASELINE_WEIGHT` | 2 | The baseline counts as much as two meals eaten right now. One fresh meal moves the target a third of the way toward that meal; a week of steady logging puts roughly 85% of the weight on meals. |
| `MEAL_HISTORY_LIMIT` | 60 | Records kept on disk and shown in the list. |
| `LEGACY_HALF_LIFE_DAYS` | 7 | Fade of a world carried over from a pre-history save (see Persistence). |

- **No history.** The baseline is `NEUTRAL_ATTRIBUTES`, which is `dietToAttributes` of the balanced reference diet. A new world, a reset world, and a world whose meals have all aged out sit there.
- **Decay is by real time.** Weights fall while the app is closed. The controller re-derives when play starts, when the app returns to `active`, and every `ENVIRONMENT_REFRESH_INTERVAL_MS` (10 minutes) while it stays open, and only posts when some attribute moved by at least `0.002`.
- **Gradual.** The derived target is posted without `immediate`. `applyDiet` in the world keeps the live drivers where they are and lets them ease toward the target (`ECOLOGICAL_INERTIA_TAU_SEC` is 15). `immediate` is used only to start a brand-new world.
- **Per-meal effect.** `computeMealImpacts` reports, for each meal, the derived attributes just after it was logged minus just before. The history shows that as signed changes to the Land Use, Water Draw, Biodiversity, and Carbon / Lava badges, with direction in an arrow and in the accessibility label.
- **A meal record** (`MealRecord` in `mobile/src/meals/types.ts`) holds `id`, `at`, `source` (`photo` or `manual`), `name`, `foods` (food-list ids), `chips`, `match` (`model`, `picked`, `text`, or `neutral`), an optional `note` and `confidence`, and the meal's own `attrs`.

### Manual entry

Manual entry runs on the device with no network and no key. [`foodCatalog.ts`](../mobile/src/meals/foodCatalog.ts) holds the food list: the 101 dishes the photo model knows, with ids equal to the class labels, plus about 40 everyday foods and ingredients with aliases. Every food points at one of the photo scan's food profiles in `classMap.ts`, so a typed dish and a scanned dish get the same attributes.

1. Foods the player chooses from the list always win (`match: 'picked'`).
2. Otherwise `matchFoodsFromText` reads foods out of the typed words (`match: 'text'`). Text is lowercased, stripped of accents and punctuation, and plurals are folded. The longest phrase wins over the words inside it, so "chicken curry" is one dish and not chicken plus curry. At most four foods count.
3. Several foods in one meal are averaged with equal weight.
4. If nothing matches, the meal is logged as a neutral estimate (`match: 'neutral'`), the same attributes an unrecognized photo gets. It counts as an average, balanced meal until the player corrects it.

A wrong scan or a wrong match is corrected by choosing the food, before saving or afterwards using **Change food** in **History**. Players can enter energy, protein, carbohydrates, fat, and fiber during scan review or from History. The autosave keeps these optional values with the meal. The world still derives its attributes from the food profile.

## On-device food recognition

Camera and library scans classify pixels on the device. The photo is not uploaded, and the URI string is not a model feature.

| | |
| --- | --- |
| Checkpoint | Apache-2.0 MobileNetV2 Food-101 from [AlexKoff88/mobilenet_v2_food101](https://huggingface.co/AlexKoff88/mobilenet_v2_food101). Reported top-1 accuracy is 76.35%. |
| Weights | `mobile/assets/models/food101/food101-mobilenet-v2.bin`, 2,456,316 bytes. Per-output-channel int8 weights, float32 biases, batch-norm fused. Notes: `NOTICE.md` and `LICENSE` in that folder. |
| Graph | `plan.json`: 101 labels, 74 ops, 224×224 input, ImageNet mean `[0.485, 0.456, 0.406]` and std `[0.229, 0.224, 0.225]`. |
| Runtime | TypeScript convolution in `mobile/src/foodRecognition/runtime.ts`. Weights are dequantized in memory. No TFLite, Core ML, or custom native module, so Expo Go can run recognition. |
| Thread | `recognizeImageBytes` runs on the JavaScript thread and yields with `setTimeout(0)` every four graph steps. It does not use a GPU. The first scan loads the asset; later scans reuse the promise in `modelBundle.ts`. |

```mermaid
flowchart LR
  pick[expo-image-picker]
  resize[expo-image-manipulator]
  bytes[JPEG bytes]
  decode[jpeg-js decode]
  tensor[224 RGB tensor]
  net[MobileNetV2]
  map[classMap profiles]
  neutral[Balanced reference diet]
  attrs[AttributeVector]

  pick --> resize --> bytes --> decode --> tensor --> net
  net -->|confidence at least 0.30 and known class| map --> attrs
  net -->|below 0.30, missing model, or failed run| neutral --> attrs
```

Capture and resize, from [`deviceFoodCapture.ts`](../mobile/src/foodRecognition/deviceFoodCapture.ts):

1. `expo-image-picker` requests camera permission or opens the system photo picker and returns a local URI after confirmation. Picker JPEG quality is `0.85`. The microphone permission in `app.json` is `false`.
2. `expo-image-manipulator` decodes with a 1600 pixel cap, scales the short side to 256, center-crops 224×224, and writes a JPEG at compress `0.9`.
3. `expo-file-system` reads those bytes and removes the resized cache file. If resize throws, the original file is used only when it is between 16 and 1,500,000 bytes.
4. `jpeg-js` decodes the JPEG (max 4 megapixels). `rgbaToModelInput` resamples to a 224×224 NCHW float tensor. A square 224 crop makes that resample match the pixels already cropped.

[`foodScanAdapter.ts`](../mobile/src/adapters/foodScanAdapter.ts) then maps the result:

- Confidence at least `MIN_FOOD_CONFIDENCE` (`0.3`) and a class in `CLASS_PROFILES` (all 101 Food-101 labels) becomes diet shares and chips. Shares go through `dietToAttributes`. Chips are the dish name plus the food groups for that profile.
- Confidence below 0.30, a failed load, or a failed run returns `unrecognizedMealAttributes()`, which is `dietToAttributes` of the balanced diet preset, and the chip `Unrecognized meal`. That fallback does not depend on the URI.
- Unreadable bytes return an error. The player can retry or enter the meal by hand.

Analysis starts after a photo is selected. The scan sheet uses the picker URI to preview the photo during analysis and review. EcoBite releases the returned cache file when the player replaces the photo or leaves the sheet. Saving returns to History and persists meal details without an image or photo URI. `runFoodScanSafely` clamps attributes to `[0, 1]`. `mealDraftFromScan` uses the recognized class as the food ID or creates a neutral estimate.

## 3D world

The world is a Vite 6 TypeScript app in `mobile/world`. `npm run world:build` writes `mobile/assets/world`, then [`mobile/scripts/embed-world.mjs`](../mobile/scripts/embed-world.mjs) inlines the JS and CSS into `mobile/src/bridge/generatedWorldHtml.ts`. `WorldWebView` loads that string as HTML. The phone does not fetch a remote world page.

`npm run world:dev` serves the same bundle with Vite on `localhost:5173` (`strictPort: true`) for renderer iteration. That dev server is not an EcoBite web product.

Inside the WebView, [`main.ts`](../mobile/world/src/main.ts) owns the session. Each animation frame calls `tick` unless `shell:pause` set the sim paused. Visuals update when `floor(simTime * 10)` changes, so the mesh snapshot is about 10 Hz while the render loop stays on `requestAnimationFrame`. Insights post about once per second. Play-mode autosave messages post about every 5 seconds.

`simTime` is in seconds and runs at real-time speed: live frames add their wall-clock delta, and time spent closed or in the background is added on load and resume. The HUD and Insights day count is `floor(simTime / 86,400)`, the whole real days since the game instance started (`computeSeasonAndDay` in [`insightsModel.ts`](../mobile/src/insights/insightsModel.ts)). A new world is on day 0. Creature ages use the same day length (`SECONDS_PER_SIM_DAY`). The flora season cycle does not: `SEASON_CYCLE_SEC` in `flora.ts` is still 120 seconds, 30 seconds a season. In winter Play draws deciduous plants without their foliage. The title preview draws that winter as the following spring (`showcaseFloraSeason` in [`floraSystem.ts`](../mobile/world/src/render/floraSystem.ts)), so it never shows bare trunks; `npm run test:journeys` checks this from the embedded bundle.

Rendering uses Three.js `^0.182.0`. [`createWorld.ts`](../mobile/world/src/render/createWorld.ts) caps `pixelRatio` at 2. Animals are procedural low-poly rigs driven by `THREE.AnimationMixer` in `animals.ts`. The current renderer does not load `.gltf` or `.glb` files. A rig is sculpted from 14 to 51 parts, and `consolidateRigMeshes` (`render/models/rigMerge.ts`) bakes the parts under each joint into one mesh with per-vertex colour and roughness, so a rig costs one draw call per joint (6 to 16) and animals of a species share the geometry. Joints are posed only for rigs inside the camera frustum; a rig out of view keeps moving and keeps its gait phase. `node scripts/world-model-sheet.mjs out.png` (from `mobile/`) renders a contact sheet of the rigs. Terrain, flora, rocks, and clouds use `InstancedMesh`. There is no Web Worker in the world source; the sim and the renderer share the WebView page.

The sphere constants in [`terrain.ts`](../mobile/world/src/sim/terrain.ts) are `SPHERE_RADIUS = 264`, `PATCH_SIZE = 48`, and `TERRAIN_GRID_SIZE = 32`. [`mobile/README.md`](../mobile/README.md) still mentions an earlier radius of 320. `BIOME_TYPES` lists 14 biomes, including marine tiles (`water_deep`, `water_shallow`, `coastal_shelf`, `coral_reef`, `kelp_forest`, `open_ocean`, `shore`) and land tiles (`grass`, `flower_meadow`, `forest`, `dirt`, `mountain`, `snow_peak`, `lava`).

Shell messages the world handles include `shell:ready`, `shell:mode` (`preview` or `play`), `shell:load`, `shell:pause`, `shell:resume`, `shell:setAttributes`, `shell:requestAutosave`, `shell:reduceMotion`, `shell:camera`, `shell:reset`, and for placing `shell:placing`, `shell:place` and `shell:removePlaced`. The world answers placing with `world:placing`, `world:placed` and `world:playerLayer`, and posts `world:spotted` when the player taps an animal. The title phase uses `preview` and does not persist preview ticks. Play and tour use `play`, load the saved session when it still has wildlife, and accept autosave messages.

## Persistence

There is one save slot. [`autosave.ts`](../mobile/src/persistence/autosave.ts) stores a version-3 `ShellSave` JSON blob in AsyncStorage under `ecobite:single-autosave`.

The blob holds onboarding progress, tour step, settings, the meal history (`meals`, up to 60 records), an optional `legacyBaseline`, the serialized world session, up to 120 insight samples, up to 20 callouts, the last insights snapshot, the event log behind the notification bell (up to 120 entries, 30-day retention; one row per logged meal, kept in step with the meal history), and `savedAt`. Future `lastSimulatedAtMs` and meal times are clamped to now so elapsed time does not go negative. Meal records are sanitized on every load and write.

The event log's saved history enters memory once per session. If the save is read again in the same session (a retried load, or a hot update during development), the log already in memory is kept, and rows logged before the first read are added to the saved history once. Builds before 13 Dec 2026 appended the history to itself on a second read and wrote event log `version` 1. `sanitizeEventLog` repairs a version 1 log once, when it is read: it keeps one row per entry (same category, wording and first occurrence) and returns version 2, which is then taken as it is.

`coerceShellSave` also accepts a version 1 or 2 shell envelope and an older world-only session. Those were written when the player set diet shares with sliders and presets, and they hold no meals. Migration:

- The meal history starts empty. Nothing is invented from the old shares.
- The world itself (seed, terrain, creatures, flora, samples, callouts, settings) loads unchanged.
- The world's saved attribute target becomes `legacyBaseline` (`{ attributes, migratedAt }`). With no saved world, the attributes of the saved diet shares are used; a legacy `grains` share still folds half into `plants` first. If that already equals the neutral baseline, nothing is carried.
- While it lasts, `legacyBaseline` replaces the neutral baseline in the model above. On upgrade day the derived attributes equal the old target exactly, so the world does not move. The carried-over part then halves every `LEGACY_HALF_LIFE_DAYS` (7) toward neutral and is dropped below 2% (about 40 days), while logged meals take over. The history sheet says how much of the world it still shapes.
- The migrated blob is written on the next autosave, without the old `diet` field. `migratedAt` is kept, so the fade does not restart.

Writes are single-flight. A newer save replaces the pending one. Unchanged payloads are skipped by fingerprint. Numbers are rounded to 5 decimal places before compare and write. The in-memory `saveRef` updates before the disk write, so a storage failure leaves the running world intact.

A save that exists but cannot be opened is not treated as a fresh start. `readShellSave` reports `storage` (the device read failed) or `damaged` (what came back is not a usable save), and the shell holds a blocking screen: try again, or start a new world. Nothing is written over the save until the player chooses. A world error from the WebView blocks the same way, with a reload. Both are also logged to the event log.

Failures do not throw. Out-of-space errors (`Code=640`, `ENOSPC`, `QuotaExceededError`, `SQLITE_FULL`, and the same family) and other I/O errors set a storage warning. Retry backoff starts at 2 seconds and doubles up to 60 seconds. The shell also asks for an autosave every 5 seconds during play and tour, and again when the app backgrounds.

The Journal is not in that blob. It is stored under `ecobite:progression` and written only when it changes, a few times a day. A world reset keeps what the player earned and starts the Journal's record of the world again. A journal that is missing or cannot be used is rebuilt from the save's meals and world, so it can never hold a blocking screen. Details: [`rewards-and-journal.md`](rewards-and-journal.md#storage).

On each world autosave, `main.ts` also writes `localStorage` key `ecobite:world-autosave-cache`. Boot does not read that key. The session that comes back after a restart is the AsyncStorage blob, sent in with `shell:load`.

## Simulation and gameplay boundaries

These limits are what the TypeScript in `mobile/world/src/sim` and the shell adapters actually implement.

The ecological numbers are app-side formulas. `dietToAttributes` maps five food-group shares (plants, meat, dairy, seafood, processed) onto the six attributes. Food profiles in `classMap.ts` are fixed shares per kind of dish, then the same formula; photo scans and manual entry both use them. They are not a nutrition database and they are not clinical advice. Activity uses recorded or manually entered workout data.

| Input | Code path | Effect on the world |
| --- | --- | --- |
| Meal logged, corrected, or removed; meal weights decayed | `applyDiet` in `engine.ts`, with the attributes derived from the meal history | Sets the attribute target. With the default non-immediate apply, the current effective attributes stay put and pending impulses are halved. `ECOLOGICAL_INERTIA_TAU_SEC` is 15, so the live drivers ease toward the target. |
| Applied health event | `applyHealth`, then `applyDiet` with the meal-derived target | `applyHealth` adds a clamped impulse in `[-0.45, 0.45]` (default impulse weight `0.45`). The `applyDiet` that follows puts the target back on the meal-derived value and halves the impulse, so the lift decays and the world settles where the meals put it. |
| `applyFood` | Not sent by the shell | The world still implements a `food` source, but meals reach the world only through the derived `diet` target. |

## Workout data

Activity imports the past seven calendar days from Apple Health or Android Health Connect. Google Fit can share workouts through Health Connect if enabled. Sync needs a native build and permission to read workouts. Active calories use HealthKit workout statistics or the Health Connect provider's active-calorie total during the session when available.

Manual entries use the selected workout type, duration and end time. Optional active-calorie estimates use a representative [2024 Adult Compendium](https://pacompendium.com/) value and the entered weight, subtracting one resting MET. The app saves the estimate and discards the weight. A workout with unknown intensity or weight can be logged without calories.

Today’s total combines overlapping workout intervals without counting the same minutes twice. Only newly logged minutes today, capped at 60 minutes for game balance, give the world a temporary energy lift. Workout records share the local autosave. Imported records can be cleared in Activity. EcoBite disables Android cloud backup for app data and uses AsyncStorage’s default backup exclusion on iOS.

## Ecosystem simulation

- `tick` accumulates time and runs `step` at `FIXED_DT = 0.05` seconds, at most 64 steps per call. A live frame delta is capped by `MAX_LIVE_FRAME_DT_SEC = 0.25`.
- `ANIMAL_SPECIES` has 36 ids: 18 terrestrial (`rabbit`, `deer`, `fox`, `wolf`, `bear`, and the 13 in `LAND_FAUNA_SPECIES`: `mouse`, `squirrel`, `marmot`, `hedgehog`, `stoat`, `badger`, `wolverine`, `lynx`, `boar`, `ibex`, `bison`, `tortoise`, `adder`), freshwater `fish`, `turtle`, `crocodile`, `frog`, aerial `bird` and `falcon`, plus 12 marine species (`clownfish`, `sardine`, `moon_jellyfish`, `common_octopus`, `manta_ray`, `dolphin`, `shark`, `humpback_whale`, `shore_crab`, `sea_turtle`, `sea_otter`, `seagull`). The 13 newer land animals are declared in `sim/landFauna/` (ids and head-counts, locomotion, life history, behaviour, place in the food web), and `LAND_FAUNA_HEAD_COUNT` switches each on or off. Research: [`docs/land-animal-species.md`](land-animal-species.md).
- Predation damage requires `evaluatePredationCollision` to report `colliding`. Overlap farther than the contact radius does not apply a bite.
- Each species has a sustainable head-count, `sustainableHeadCount(speciesCarryingCapacity(…))`. In live play an animal starves only while its species is above that number, and the offline catch-up loses only those. An animal is added, by a birth, a migrant or the catch-up, only up to `growthHeadCount`, which asks for `GROWTH_CAPACITY_MARGIN` (0.1 of an animal) of capacity past the rounding edge, so a capacity that sits on an edge does not add an animal and then starve it; within it, hunger stops at `SUBSISTENCE_HUNGER` (0.6). A prey species at or below `preyRefugeCount` (four fifths of its head-count, never under two) cannot be hunted. A species that cannot breed back (fewer than two animals, or one sex) and is below `growthHeadCount` gets one migrant per `MIGRATION_COOLDOWN_SEC` (18). A birth fills a place only after it has stood open for `breedingIntervalSec` (six times `mateCooldown`), and the wait starts again at each birth and each kill in the species. A hunter's hunger does not rise for `digestSec` after a kill (twelve times its `restAfterChaseSec`). Both factors are in `sim/behaviour.ts`. Rules and reasons: [`docs/world-ecology-rules.md`](world-ecology-rules.md#populations).
- Pond floating plants ease toward `sustainableFloatingCover(pollution)` (0.45 in clean water, up to 0.97) over `FLOATING_COVER_TAU_SEC` (40). Lilies and lotus keep to `ROOTED_FLOATING_COVER` (0.45) and duckweed takes the rest. Pond oxygen is a balance of rates solved over the step, so it settles over about a minute for any step length. A pond tile carries at most one stand per layer (emergent, floating, submerged). A floating patch under `SPENT_FLOATING_GROWTH` (0.12) is spent and breaks up, smallest first and one at a time (`SPENT_BREAKUP_TAU_SEC` 20), while the surface holds about what its water feeds.
- `FLORA_SPECIES_IDS` lists 49 botanical species across 12 groups, including four marine flora (`staghorn_coral`, `brain_coral`, `giant_kelp`, `eelgrass`). Population stock channels used beside the animal list are the four ids `grass`, `shrubs`, `trees`, and `flowers`.
- Spawns stop at `MAX_TOTAL_ENTITIES = 240`. Insight and session samples keep the last 120 points.
- A day in the life-history clock is `SECONDS_PER_SIM_DAY = 86400`.
- On play-mode load, `shell:load` calls `advanceSessionToWallClock` when the saved session has a time anchor. `computeOfflineCatchUpPlan` ignores gaps under 0.02 seconds, uses fine steps up to 1.5 seconds, then coarse substeps. A plan uses at most `MAX_CATCHUP_SUBSTEPS` (12) substeps and at most `MAX_ECOLOGICAL_CATCHUP_WINDOW_SEC` (86,400 seconds) of ecology. In play mode, resume runs that catch-up when the gap is at least `MIN_OFFLINE_CATCHUP_SEC` (0.5 seconds). A live frame longer than that same 0.5 seconds also takes the catch-up path instead of a single tick. Every gap is caught up, and one of at least `AWAY_NOTICE_MIN_SEC` (600 seconds) adds the “evolved while you were away” callout, which the shell files under “While you were away”. The same rule applies to a play-mode load, a resume from the background, and a late frame. A gap under `PAUSE_MAX_SEC` (600 seconds) is a pause: `settleAfterAway` puts every animal back where it stood with the state it had. A longer one is time away: animals have wandered, each hunter is part way through a meal and looks about for 6 to 30 seconds before it hunts. Animals the catch-up added to a herd are sheltered above its refuge (`state.sheltered`) and released one per `breedingIntervalSec`.
- `shell:reset` creates a new session and the shell deletes the AsyncStorage key. A reset is a new game instance: `resetWorld` also empties the meal history (`clearMealHistory`) and drops any `legacyBaseline`, then starts the new world at the neutral baseline.

## Local development and tests

From a fresh clone, at the repo root:

```bash
npm start
```

[`scripts/start-mobile.mjs`](../scripts/start-mobile.mjs) installs `mobile/` dependencies when `mobile/node_modules/` is missing, then runs the mobile `start` script. That script builds the world bundle and starts Expo. Open the project in Expo Go, an Android emulator, or the iOS Simulator. No `.env` file and no API key are required for that path. A phone plugged into this Mac — USB debug install, or LAN Expo Go when Metro is not bound to localhost — is in [Physical phones on a Mac](./development.md#physical-phones-on-a-mac).

| Command | Where | What it does |
| --- | --- | --- |
| `npm start` | repo root | Install if needed, build the world, start Expo |
| `npm run world:build && npx expo run:android --device` | `mobile/` | USB debug build on a connected Android phone |
| `npm run world:build && npx expo run:ios --device` | `mobile/` | USB debug build on a connected iPhone |
| `npm run mobile:start` | repo root | Start mobile when dependencies already exist |
| `npm --prefix mobile run world:build` | `mobile/` | Vite build plus embed into `generatedWorldHtml.ts` |
| `npm --prefix mobile run world:dev` | `mobile/` | Vite on port 5173 for world iteration |
| `npm --prefix mobile run lint` | `mobile/` | `eslint . --ext .ts,.tsx` |
| `npm --prefix mobile run typecheck` | `mobile/` | `tsc --noEmit` for the app and for `world/tsconfig.json` |
| `npm --prefix mobile run test:unit` | `mobile/` | Vitest, excluding fuzz and journey suites |
| `npm --prefix mobile run test:fuzz` | `mobile/` | Vitest fuzz suites under `src/__tests__/fuzz` and `world/src/__tests__/fuzz` |
| `npm --prefix mobile run test:journeys` | `mobile/` | Vitest journey suites, one file at a time |
| `npm --prefix mobile run ci` | `mobile/` | World build, lint, typecheck, unit, fuzz, and journeys |

Journey tests use Playwright. On a fresh machine, install Chromium once from `mobile/`:

```bash
npx playwright install chromium
```

Vitest `^3.2.4` runs the unit, fuzz, and journey files. Playwright `^1.65.1` is the browser used by the journey harness. `happy-dom` is a dev dependency for component tests. Stop Expo with `Ctrl+C` before running the test scripts if Metro is still holding the checkout.

Step-by-step local setup also lives in [`development.md`](./development.md).

## Mobile CI

[`.github/workflows/mobile-ci.yml`](../.github/workflows/mobile-ci.yml) is the test workflow. It runs on `push` and `pull_request` only when the change touches `mobile/**` or `.github/workflows/mobile-ci.yml`. A docs-only change does not start this workflow.

```mermaid
flowchart TD
  event[Push or pull request]
  event --> paths{Changed paths include mobile or mobile-ci.yml?}
  paths -->|no| skip[Mobile CI does not run]
  paths -->|yes| job[ubuntu-latest, Node 22]
  job --> deps[npm ci in mobile]
  deps --> browser[Playwright Chromium with OS deps]
  browser --> world[npm run world:build]
  world --> check[lint and typecheck]
  check --> unit[test:unit]
  unit --> fuzz[test:fuzz]
  fuzz --> journeys[test:journeys]
```

The job's working directory is `mobile/`. Node is set up with `actions/setup-node@v4` at version `22`, caching `mobile/package-lock.json`. The root `package.json` script `mobile:ci` runs the same `npm --prefix mobile run ci` chain locally, without the Playwright OS-deps install step that CI adds first.

A second workflow, [`.github/workflows/agent-context-update.yml`](../.github/workflows/agent-context-update.yml), runs after a pull request merges to `main`. It refreshes `CHANGELOG.agent.md` and the mobile architecture notes, then commits to `main` with `[agent-context][skip ci]`. It skips bot authors and pull requests whose title contains `[agent-context]`. Optional secret names referenced there are `AGENT_CONTEXT_OPENAI_API_KEY` and `OPENAI_API_KEY`. The workflow token is the automatic `GITHUB_TOKEN`. Those secrets are not required to build or play the app.

## Terraform scaffold

[`infra/terraform`](../infra/terraform) is a GitHub-provider root for `Bennyhwanggggg/EcoBite`. `required_version` is `>= 1.6.0`. The GitHub provider is `integrations/github` `~> 6.5`.

By default it manages nothing. `manage_github_actions_variables` defaults to `false`, and `github_actions_variables` defaults to `{}`. The only resource is `github_actions_variable.repository`, and its `for_each` is empty unless that flag is true and the map is non-empty. Example tfvars in `infra/terraform/envs/*.tfvars.example` keep the flag false. Real `*.tfvars` files are gitignored.

This root is not applied by CI. Nothing in `.github/workflows` runs `terraform apply`. Local checks that do not need a token:

```bash
terraform -chdir=infra/terraform init -backend=false
terraform -chdir=infra/terraform fmt -check -recursive
terraform -chdir=infra/terraform validate
```

A plan with the example dev file should create no resources while the management flag stays false. Do not apply it until credentials, remote state, and an import review exist. The operating notes are in [`infra/terraform/README.md`](../infra/terraform/README.md) and [`docs/operations/cloud-resources.md`](./operations/cloud-resources.md).

The scaffold does not declare a backend, database, object store, function, domain, analytics provider, or Netlify site. The inventory local in `main.tf` still calls the food adapter a "Mock local food image flow". That string is older than the classifier. Meal photos are classified on device, as described above, and Terraform still has no food-related resource.

## Related docs

| Doc | Use it for |
| --- | --- |
| [`development.md`](./development.md) | Commands to install, run, and test |
| [`rewards-and-journal.md`](./rewards-and-journal.md) | Goals, milestones, ranks, the field guide, and how they are stored and tested |
| [`../mobile/README.md`](../mobile/README.md) | Why the world sits in a WebView, and the folder map |
| [`operations/cloud-resources.md`](./operations/cloud-resources.md) | What cloud resources the repo does and does not declare |
| [`../infra/terraform/README.md`](../infra/terraform/README.md) | How to validate the Terraform root without applying it |
| [`../AGENTS.md`](../AGENTS.md) | Product invariants and where agent guidance lives |
