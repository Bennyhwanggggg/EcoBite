# Agent-relevant changelog

Last **50** entries of changes that matter for coding agents (architecture, principles, stack, pipelines, durable docs). Newest first.

Maintained primarily by the post-merge agent-context GitHub Action. Humans may edit carefully; do not use this as a player-facing release notes file.

---

## 2026-12-13 — Stream the APK bundle when checking the perf-log marker (2 files) (PR #70)

- **What:** Stream the APK bundle when checking the perf-log marker (2 files)
- **Why:** `scripts/inspect-android-perf-apk.mjs` crashed on a real release APK with `spawnSync unzip ENOBUFS`. The embedded world bundle is about 4.7 MB and Node's default stdout buffer for `execFileSync` is 1 MB. The rest of #62 is fine: a plain rel
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (2). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-13 — Show tree crowns on the title preview while the world is in winter. (7 files) (PR #60)

- **What:** Show tree crowns on the title preview while the world is in winter. (7 files)
- **Why:** The title screen's world preview showed bare tree trunks and a few loose fragments.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (6), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-13 — Make a drag move the ground the finger covers, and stop the camera moving on its own (16 files) (PR #61)

- **What:** Make a drag move the ground the finger covers, and stop the camera moving on its own (16 files)
- **Why:** Benny, after playing on a Galaxy S25 and a Pixel 6: panning feels too fast, and the camera "seems to move randomly a lot of times very easily", possibly after selecting an animal.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (15), principles (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-13 — Invalidate the Android release bundle when the perf flag changes (9 files) (PR #62)

- **What:** Invalidate the Android release bundle when the perf flag changes (9 files)
- **Why:** A plain release APK built straight after a perf-log one reused the perf-on JavaScript bundle. Gradle does not treat `EXPO_PUBLIC_ECOBITE_PERF` as an input of `createBundleReleaseJsAndAssets`, so the bundle task stayed up to date and the two
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (8), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-13 — Stop the event history from being added to itself, and repair saves where it was (10 files) (PR #63)

- **What:** Stop the event history from being added to itself, and repair saves where it was (10 files)
- **Why:** On Benny's simulator on 13 Dec the event history behind the bell went from 13 rows (11 unread) to 26 rows (24 unread). Rows `evt-17` to `evt-29` were exact repeats of the first 13.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (9), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-13 — Spread flora updates across three frames (3 files) (PR #58)

- **What:** Spread flora updates across three frames (3 files)
- **Why:** On the Pixel, world JS is about 10–14 ms every frame. Flora was a large part of that: about 3,250 stands are damped every frame, and because a snapshot arrives at 10 Hz some stand is always still damping, so every instance matrix was rebuil
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (3). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-13 — Add a dark theme and a Light, Dark or system choice in Settings (71 files) (PR #57)

- **What:** Add a dark theme and a Light, Dark or system choice in Settings (71 files)
- **Why:** What changes for the player
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (60), docs (8), cursor (1), AGENTS.md (1), principles (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-13 — Log frame times from a release build when the perf env is set (2 files) (PR #56)

- **What:** Log frame times from a release build when the perf env is set (2 files)
- **Why:** Pixel frame measurements need a release APK. The readout was gated on `__DEV__`, so a release build stayed silent unless someone edited the shell and reverted it. Measurement builds should not depend on an uncommitted edit.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (2). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-13 — Draw each animal with one mesh per joint and pose only the rigs on screen (12 files) (PR #55)

- **What:** Draw each animal with one mesh per joint and pose only the rigs on screen (12 files)
- **Why:** Benny asked for more land species and more land animals. Animals are the part of the frame that grows with both: each rig is sculpted from 14 to 51 small parts, and every part was its own draw call. One deer cost 51 draws, and six animals o
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (11), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-13 — Remove the "Living Biosphere" badge and the drag-and-pinch hint from the title screen (2 files) (PR #54)

- **What:** Remove the "Living Biosphere" badge and the drag-and-pinch hint from the title screen (2 files)
- **Why:** What changes for the player
- **Keep in mind:** Touched components: mobile. Top path buckets: docs (1), mobile (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-13 — Give EcoBite a game-like design system and adopt it across the app (84 files) (PR #53)

- **What:** Give EcoBite a game-like design system and adopt it across the app (84 files)
- **Why:** What changes for the player
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (73), docs (8), cursor (1), AGENTS.md (1), principles (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Regenerate the embedded world bundle after #51 (1 files) (PR #52)

- **What:** Regenerate the embedded world bundle after #51 (1 files)
- **Why:** On current `main` (`4080d0c`), `npm run world:build` rewrites `mobile/src/bridge/generatedWorldHtml.ts`. #51 changed the world source and did not commit a new bundle. The phone loads this file, so it was still the previous world.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Stop per-frame globe samples from hitching animal updates (11 files) (PR #51)

- **What:** Stop per-frame globe samples from hitching animal updates (11 files)
- **Why:** Idle JS p50 failures were real pauses inside `animals.update`, not runner noise. On two cores, about 28–36% of frames took ~15 ms in the animal update while `biome.update` stayed at 0.1 ms. Each creature was sampling the full globe landform
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (11). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Clear spent floating patches from the pond, a few at a time (7 files) (PR #50)

- **What:** Clear spent floating patches from the pond, a few at a time (7 files)
- **Why:** After #47, Benny's pond thinned its duckweed mat correctly (cover 1.0 to 0.45), but all 19 duckweed patches were still on the pond eight and a half minutes in, at about a twentieth of full size each. The renderer draws a patch at no less th
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (5), docs (2). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Report time away only after ten minutes, on load and on return from the background (6 files) (PR #48)

- **What:** Report time away only after ten minutes, on load and on return from the background (6 files)
- **Why:** On Benny's simulator, 177 seconds on the title screen raised a "While you were away" event when he pressed Continue World.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (5), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Keep the open sea blue at every hour (4 files) (PR #49)

- **What:** Keep the open sea blue at every hour (4 files)
- **Why:** On Benny's simulator at 4:30 AM the pond reads clear blue and the open sea reads near-black, about RGB (0, 16, 29), with only the shore strip blue.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (4). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Keep the pond's oxygen and fish in a balanced world (10 files) (PR #47)

- **What:** Keep the pond's oxygen and fish in a balanced world (10 files)
- **Why:** In a new world on the default diet, floating plants covered the pond within two minutes, dissolved oxygen went to zero and stayed there, and fish were held at one to three. It did the same before #36 and #46.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (8), docs (2). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Keep a reopened world's species: live play holds what the habitat feeds (19 files) (PR #46)

- **What:** Keep a reopened world's species: live play holds what the habitat feeds (19 files)
- **Why:** Benny's saved world, reopened on the simulator after 2.26 days:
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (17), docs (2). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Give the ground terrain detail: grass, soil, sand, rock and snow (5 files) (PR #42)

- **What:** Give the ground terrain detail: grass, soil, sand, rock and snow (5 files)
- **Why:** Stacked on #41. Benny, after the #41 shots: "can we make the surface like grass etc also much more refined, like cities skyline grassland and mountain etc".
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (5). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Shade the ground and water surface per pixel in the material (4 files) (PR #41)

- **What:** Shade the ground and water surface per pixel in the material (4 files)
- **Why:** "For the surface, is it better to use a material mesh instead to improve its quality while maintaining performance, we can just do this for surfaces but not objects."
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (4). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Lay out land and ecology from one set of rules, and generate each world once (40 files) (PR #36)

- **What:** Lay out land and ecology from one set of rules, and generate each world once (40 files)
- **Why:** What Benny asked for
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (37), AGENTS.md (1), docs (1), principles (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Give every logged meal an event-history row and keep fatal errors on screen (19 files) (PR #37)

- **What:** Give every logged meal an event-history row and keep fatal errors on screen (19 files)
- **Why:** Stacked on #35 (the notification bell). This PR's diff is only the two follow-ups below; it will be rebased onto `main` and retargeted once #35 lands.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (18), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Move world notifications behind a top-bar bell with an event history (23 files) (PR #35)

- **What:** Move world notifications behind a top-bar bell with an event history (23 files)
- **Why:** What changes for the player
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (22), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Gate frame-time tails on the best repeat (4 files) (PR #45)

- **What:** Gate frame-time tails on the best repeat (4 files)
- **Why:** PR #40 stopped failing unchanged code by dropping render-tick and snapshot p95. That also stopped CI from catching a hitch on under half the frames, which leaves p50 inside budget. p50 ceilings stay where the review left them (`jsMsP50Max` 
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (4). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Count real elapsed days on the HUD and in Insights (6 files) (PR #39)

- **What:** Count real elapsed days on the HUD and in Insights (6 files)
- **Why:** The day counter now counts whole real days since the game instance started. A new world is on day 0; a day-old world reads `D1`.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (5), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-10 — Stop offline catch-up tests failing on runner noise (8 files) (PR #44)

- **What:** Stop offline catch-up tests failing on runner noise (8 files)
- **Why:** PR #42 failed `realTimeClock.test.ts` ("integrates ... offline absences in &nbsp;&nbsp;
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (8). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-09 — Stabilize the world frame budget against shared-runner tails (6 files) (PR #40)

- **What:** Stabilize the world frame budget against shared-runner tails (6 files)
- **Why:** The frame budget from #33 failed unchanged code. On fifteen Mobile CI runs of one world bundle, idle snapshot p95 ran 22, 31, 36, 42, 65, 70, 70, 75, 82, 87, 97, 105, and 107ms (plus a pan snapshot p95 of 118ms). The two "idle snapshot p95 
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (4), github (1), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-06 — Drive the world from a meal history instead of diet sliders (44 files) (PR #34)

- **What:** Drive the world from a meal history instead of diet sliders (44 files)
- **Why:** What changed for the player
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (38), docs (4), cursor (1), principles (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-06 — Gate the world frame budget in Mobile CI (5 files) (PR #33)

- **What:** Gate the world frame budget in Mobile CI (5 files)
- **Why:** What was gated before
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (3), github (1), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-06 — Enable the world perf readout in a dev build (9 files) (PR #32)

- **What:** Enable the world perf readout in a dev build (9 files)
- **Why:** `?perf=1` is read from the world page URL. The installed app loads that page as an inline HTML string, so the query string never exists and `window.__ecobitePerf.setEnabled` stayed off on the Pixel 6.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (8), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-06 — Shorten the world frame without thinning the globe (13 files) (PR #31)

- **What:** Shorten the world frame without thinning the globe (13 files)
- **Why:** Panning was waiting on a frame that was already about 520ms before the finger moved. The camera quaternion is cheap. The frame was re-running fractal height noise for every plant and animal, redrawing the back of the planet, and rewriting e
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (13). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-06 — Set the approved EcoBite app icon (6 files) (PR #30)

- **What:** Set the approved EcoBite app icon (6 files)
- **Why:** Wires Benny's approved low-poly globe (trees, deer, and bird on a cream field) as the EcoBite home-screen icon for iOS and Android. Gameplay is unchanged. There is no `ios/` or `android/` directory in this repo, so the icon is configured in
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (6). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-06 — Document the USB phone dev loop for a Mac (3 files) (PR #29)

- **What:** Document the USB phone dev loop for a Mac (3 files)
- **Why:** A developer with a physical Android phone or iPhone plugged into this Mac can follow the local flow from the development guide. Simulator shortcuts and root `npm start` stay in place. There is still no API key, backend, web app, or Netlify 
- **Keep in mind:** Touched components: shared/docs. Top path buckets: docs (2), README.md (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-06 — Document the on-device EcoBite tech stack (4 files) (PR #28)

- **What:** Document the on-device EcoBite tech stack (4 files)
- **Why:** Adds [`docs/tech-stack.md`](https://github.com/Bennyhwanggggg/EcoBite/blob/cursor/tech-stack-docs-d9bf/docs/tech-stack.md), a stack description checked against the current app code:
- **Keep in mind:** Touched components: shared/docs. Top path buckets: docs (2), README.md (1), infra (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-05 — Recognize meal photos on device (28 files) (PR #27)

- **What:** Recognize meal photos on device (28 files)
- **Why:** Camera and photo-library scans now classify the selected image bytes on the phone. The old URI-hash placeholder is gone.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (25), docs (2), infra (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-05 — Add safe Terraform cloud scaffold (11 files) (PR #26)

- **What:** Add safe Terraform cloud scaffold (11 files)
- **Why:** Add an empty-by-default Terraform root under `infra/terraform` with GitHub provider wiring and optional management for non-secret GitHub Actions repository variables.
- **Keep in mind:** Touched components: shared/docs. Top path buckets: infra (10), docs (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-12-01 — Add one-command local mobile start (9 files) (PR #25)

- **What:** Add one-command local mobile start (9 files)
- **Why:** Add root `npm start` that bootstraps missing `mobile/` dependencies and delegates to the existing Expo mobile startup path.
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (5), README.md (1), docs (1), package.json (1), scripts (1). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Enable unrestricted 360° globe swiping, trackpad scrolling & whole-globe biosphere (13 files) (PR #23)

- **What:** Enable unrestricted 360° globe swiping, trackpad scrolling & whole-globe biosphere (13 files)
- **Why:** Fixes every cause of bounded/limited swiping, trackpad scrolling, and barren off-patch globe regions so players can swipe or scroll seamlessly across **100% of the closed `360°` sphere** in any direction (`360°`, `720°`+, across poles and a
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (13). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Implement collision-only predation, strict health rules, 23-species lifespans & tap inspector (17 files) (PR #22)

- **What:** Implement collision-only predation, strict health rules, 23-species lifespans & tap inspector (17 files)
- **Why:** Implements researched 23-species wild life expectancies, multi-tier trophic foraging, strict collision-only predation, starvation/attack-only health loss, and a 60fps 3D tap-to-inspect creature health & lifespan overlay in `mobile/world/`:
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (17). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Simplify HUD top status pill, live local clock, and +/- zoom controls (8 files) (PR #21)

- **What:** Simplify HUD top status pill, live local clock, and +/- zoom controls (8 files)
- **Why:** **Remove Play-mode quick-jump area bar**: Removes the horizontal biome quick-jump chip row (`Forest`, `Lake`, `Mountains`, `Volcano`) and transient `Autosaved` sub-pill below the top status bar in `HudChrome.tsx` while keeping underlying `s
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (8). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Add closed 360° looping sphere terrain, sculpted mountains, and great-circle pinch camera (22 files) (PR #20)

- **What:** Add closed 360° looping sphere terrain, sculpted mountains, and great-circle pinch camera (22 files)
- **Why:** **Closed 360° Watertight Sphere (`sphereMath.ts`, `sim/terrain.ts`, `render/terrain.ts`, `render/biome.ts`)**:
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (22). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Add sea biomes, 12 marine creatures, and 9-axis ocean ecology (43 files) (PR #19)

- **What:** Add sea biomes, 12 marine creatures, and 9-axis ocean ecology (43 files)
- **Why:** Adds coastal & pelagic sea biomes, 12 marine fauna species, 4 biogenic marine foundation habitats, and a coupled 9-axis `MarineWaterState` ocean chemistry simulation to **EcoBite** (`mobile/`), rebased cleanly onto PR #18's modular `render/
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (43). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Upgrade 14 animal rigs with higher-detail sculpted low-poly anatomy (11 files) (PR #18)

- **What:** Upgrade 14 animal rigs with higher-detail sculpted low-poly anatomy (11 files)
- **Why:** Refactors the 1,820-line monolithic `mobile/world/src/render/speciesModels.ts` into a thin `= 14` sculpted child meshes per species, finite geometry & hierarchy world matrices across `locoPhase` / `idlePhase` sweeps, zero foot-slip when sta
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (11). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Calibrate realistic species locomotion kinematics and real-world simulation time (22 files) (PR #17)

- **What:** Calibrate realistic species locomotion kinematics and real-world simulation time (22 files)
- **Why:** Replaces EcoBite's uniform greybox animal velocities, continuous sliding motion, and fixed `1/60` frame counter with **biologically calibrated multi-tier species locomotion kinematics** across all EcoBite fauna (`11` inland terrestrial/fres
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (22). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Implement gradual ecological inertia, frontier biome succession & smooth 3D transitions (21 files) (PR #16)

- **What:** Implement gradual ecological inertia, frontier biome succession & smooth 3D transitions (21 files)
- **Why:** Updates EcoBite's spatial ecosystem simulation and Three.js spherical world renderer so player actions (**Diet**, **Food / Meal scans**, and **Health / Exercise events**) unfold **gradually over ~20–60s of live play** rather than snapping o
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (21). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Integrate 45-species botanical flora & pond ecology into 3D world and Insights (17 files) (PR #15)

- **What:** Integrate 45-species botanical flora & pond ecology into 3D world and Insights (17 files)
- **Why:** Integrates EcoBite's 45-species procedural low-poly botanical catalog (`mobile/world/src/flora/`) and multi-axis flora + pond simulation (`mobile/world/src/sim/flora.ts`, `floraProfiles.ts`) end-to-end into the 3D spherical world renderer, 
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (17). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Add botanical metadata catalog and procedural low-poly 3D flora models (7 files) (PR #14)

- **What:** Add botanical metadata catalog and procedural low-poly 3D flora models (7 files)
- **Why:** Adds EcoBite's botanical metadata catalog (`FLORA_CATALOG`) and procedural faceted low-poly Three.js model builders (`buildFloraMesh`, `updateFloraMeshState`, `disposeFloraMesh`) in `mobile/world/src/flora/` matching `sim/flora.ts` 1:1 acro
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (7). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Implement multi-axis plant ecology, wetland zonation, pond oxygen balance, and wildlife foraging (10 files) (PR #13)

- **What:** Implement multi-axis plant ecology, wetland zonation, pond oxygen balance, and wildlife foraging (10 files)
- **Why:** Add EcoBite's canonical multi-axis botanical simulation across all 11 groups (`FLORA_SPECIES_IDS` / `FLORA_SPECIES_SPECS` in `mobile/world/src/sim/floraProfiles.ts` & `mobile/world/src/sim/flora.ts`), matching the 3D botanical catalog 1:1 w
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (10). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Upgrade Three.js sphere terrain, 14-species low-poly animals, and WebView touch camera (14 files) (PR #12)

- **What:** Upgrade Three.js sphere terrain, 14-species low-poly animals, and WebView touch camera (14 files)
- **Why:** Upgrades EcoBite's Three.js world renderer (`mobile/world/`), spherical multi-biome mountain terrain, 14-species articulated low-poly animal models & animations, and mobile WebView touch camera controls — wired directly to PR #10's Ecosyste
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (14). Re-read AGENTS.md index + component notes before follow-up work.

## 2026-11-29 — Redesign EcoBite RN UI, homescreen live preview, WebView touch pass-through, and 14-species Insights (24 files) (PR #11)

- **What:** Redesign EcoBite RN UI, homescreen live preview, WebView touch pass-through, and 14-species Insights (24 files)
- **Why:** Redesigns and polishes EcoBite's Expo React Native UI (`mobile/src/**`) to match the Visual Design Pack across all screens and bottom sheets, adds a persistent live multi-animal Homescreen diorama preview, ensures WebView single-finger drag
- **Keep in mind:** Touched components: mobile. Top path buckets: mobile (24). Re-read AGENTS.md index + component notes before follow-up work.

