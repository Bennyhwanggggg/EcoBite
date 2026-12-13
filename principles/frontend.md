# Frontend principles (mobile + Three.js)

Durable decision rules for EcoBite’s mobile shell and Three.js world. MVP stack direction is **locked**: Three.js (mobile-wrapped), not Unity. Exact mobile wrapper may still refine — mark shell details as **Assumption** until named.

## Product surface

- **Mobile-only:** design for portrait-first phones; support tablets as enhancement. No hover-dependent affordances.
- **One primary composition:** the **sphere world** is the hero. Meal logging and the meal history are secondary surfaces that drive the world — not a dashboard of cards.
- **Touch targets:** minimum ~44×44 pt interactive areas; avoid dense icon clusters over the 3D scene.
- **Safe areas:** respect notch, home indicator, and dynamic island insets for all chrome and CTAs.

## UI / UX

- **No direct diet or environment controls.** Players log meals (photo scan or manual entry) and the world follows the meal history. Never add sliders, presets, or inputs that set diet shares or attributes; a wrong meal is corrected by choosing the food. Keep cause→effect obvious by showing each meal's effect next to the meal.
- Feedback must be **visible on the sphere world** within a short, predictable delay; pair with concise non-blocking status text when needed.
- Prefer progressive disclosure: advanced ecology detail behind secondary screens, not the main play surface.
- Motion explains state change (ecosystem response); avoid decorative animation that costs battery or distracts from causality.
- Build UI from the design system: tokens in `mobile/src/theme`, components in `mobile/src/ui/kit`, rules in [`docs/design-system.md`](../docs/design-system.md). No raw colours, font names or font sizes in screens or in the world's DOM overlays. Read colours from the active theme (`useTheme()`, `themedStyles()`) so every screen follows light and dark; the theme never changes the 3D scene's own day and night.
- Copy stays plain-language; ecology terms appear with short in-context explanation, not walls of text.
- **Mock food/health attributes** in MVP: show plausible placeholders that support the learning loop — do not build clinical nutrition tracking or calorie-coach UX.

## 3D / Three.js world

- **Renderer:** Three.js inside the mobile shell. Do not scaffold Unity projects or Unity-first asset pipelines for MVP.
- **World shape:** low-poly animated **glTF** content arranged on a **large sphere** (planet-like play surface). Prefer shared materials, instancing, and modest texture budgets.
- **Assets:** author/import animated glTF (`.gltf` / `.glb`); keep poly counts and animation clips appropriate for mid-tier mobile GPUs.
- Target **stable frame pacing** (≥30 FPS floor on mid-tier) before visual fidelity. Degrade lights, shadows, pixel ratio, and draw distance under thermal/GPU pressure.
- Keep simulation **readable** on the sphere: land-use / population / vegetation shifts should be distinguishable without opening a stats panel.
- **One owner for where things can be.** Ground cover, and what may grow, sit or live on it, comes from the environment manager (`mobile/world/src/environment/`, rules in [`docs/world-ecology-rules.md`](../docs/world-ecology-rules.md)). Diet shifts its fields; nothing writes cover or places flora, props or creatures around it.
- **An environment is generated once per game instance.** Only the confirmed reset in settings draws a new seed. A change to the ecology rules is a new generator version, never an edit to a shipped one.
- Separate **render loop** (`requestAnimationFrame` / Three.js) from **simulation tick** so UI jank does not stall ecology logic (and vice versa).
- Camera: touch orbit/pan/zoom around the sphere; clamp extremes so players cannot lose the world or clip through it.
- **The camera moves only because of a gesture or a camera control.** A drag keeps the grabbed ground under the finger at every zoom; a tap, a selection, a resume or a world update never moves it; any glide comes from the finger's own release speed and ends quickly. Tuning lives in one file, `mobile/world/src/render/cameraTuning.ts`.
- Never block the JS/UI thread on long simulation steps — chunk work or use workers when the shell allows.
- Pause or throttle the renderer when the app backgrounds; dispose geometries/materials/textures on teardown paths that will not resume soon.

## Accessibility

- Support Dynamic Type / system font scaling for non-world chrome.
- Provide non-color cues (shape, motion, labels) for ecosystem health states.
- Screen-reader labels for all meal entry controls, meal records, and critical status; announce significant world-state changes without spamming.
- Respect Reduce Motion: soften or skip non-essential camera/FX motion (including sphere auto-spin if present).
- Contrast for overlays on 3D: assume busy backgrounds; use scrims or solid control regions.

## Performance & device hygiene

- Measure on a **mid-tier Android and a recent iPhone** before calling a feature done (manual checklist OK until automation exists).
- Watch WebGL context loss, texture memory, draw calls, and bridge traffic between native shell and the Three.js view.
- Avoid per-frame React (or equivalent) state thrash for simulation outputs — push high-frequency values through refs/scene graph, not full UI re-renders.
- Cache cold-start glTF packs; avoid huge blocking loads before first interactive frame. Prefer progressive load of non-critical sphere regions.
- Logging: verbose world diagnostics behind a debug flag — never flood production logs.

## Code organization

- Keep Three.js scene/graph/loaders behind a clear boundary from pure UI controls (diet chrome, sheets, settings).
- Prefer typed props/state at feature boundaries.
- Colocate shell screens vs `scene/` / `world/` modules once the scaffold exists.
- Component tests for control chrome; keep 3D smoke tests lean (load glTF, place on sphere, tick once) until a device harness exists.

## Out of scope for frontend principles

- Product requirements / level design narratives → PRD.
- Server simulation authority → `principles/backend.md`.
- Store listing / release checklists → `principles/shared.md` and `workflows/`.
