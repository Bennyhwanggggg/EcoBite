# Mobile frontend — architecture notes

**Pipeline status:** active (updated after merges that touch mobile paths).  
**Principles:** [`principles/frontend.md`](../../../principles/frontend.md) · **PRD:** [`docs/product/ecobite-prd-and-tech-design.md`](../../product/ecobite-prd-and-tech-design.md)

## Architecture snapshot

Greenfield mobile client. Expected shape (mark deviations in PRs):

| Layer | Intent |
| --- | --- |
| App shell | Expo + React Native; hosts the Three.js world (WebView default) |
| World / scene | Three.js + TypeScript; large sphere; low-poly animated glTF |
| Simulation | Client-side ticks; keep off the render/UI thread when possible |
| Meal history | Meals logged by on-device photo scan or manual entry; attributes derived only from the history (`mobile/src/meals`, model in `docs/tech-stack.md`); health is still a mock entry point |
| Persistence | Single local autosave (debounced, crash-safe) |
| Insights | Counts / areas / charts as secondary surface |

Path conventions once scaffolded (preferred): shell screens separate from `scene/` / `world/` modules; assets as `.gltf` / `.glb`.

## Targets & constraints

- Devices: iPhone 13+; Android on any of the last 7 major OS versions.
- Perf: mid-tier WebGL floor (~30 FPS); throttle when backgrounded.
- A11y: labels, Reduce Motion, non-color status cues.
- Not Unity. Not a primary browser product.

## Keep in mind

- Sphere world is the primary composition; the meal history drives visible ecosystem change. No UI sets diet or environment attributes directly.
- Mock food/health only in MVP — no clinical coaching copy.
- Offline-tolerant default; no backend required for playable MVP.

## Recent landings

<!-- agent-context:recent:start -->
- **2026-12-09** — Stabilize the world frame budget against shared-runner tails (6 files) (PR #40). Touched components: mobile. Top path buckets: mobile (4), github (1), docs (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-06** — Drive the world from a meal history instead of diet sliders (44 files) (PR #34). Touched components: mobile. Top path buckets: mobile (38), docs (4), cursor (1), principles (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-06** — Gate the world frame budget in Mobile CI (5 files) (PR #33). Touched components: mobile. Top path buckets: mobile (3), github (1), docs (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-06** — Enable the world perf readout in a dev build (9 files) (PR #32). Touched components: mobile. Top path buckets: mobile (8), docs (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-06** — Shorten the world frame without thinning the globe (13 files) (PR #31). Touched components: mobile. Top path buckets: mobile (13). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-06** — Set the approved EcoBite app icon (6 files) (PR #30). Touched components: mobile. Top path buckets: mobile (6). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-05** — Recognize meal photos on device (28 files) (PR #27). Touched components: mobile. Top path buckets: mobile (25), docs (2), infra (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-01** — Add one-command local mobile start (9 files) (PR #25). Touched components: mobile. Top path buckets: mobile (5), README.md (1), docs (1), package.json (1), scripts (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Enable unrestricted 360° globe swiping, trackpad scrolling & whole-globe biosphere (13 files) (PR #23). Touched components: mobile. Top path buckets: mobile (13). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Implement collision-only predation, strict health rules, 23-species lifespans & tap inspector (17 files) (PR #22). Touched components: mobile. Top path buckets: mobile (17). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Simplify HUD top status pill, live local clock, and +/- zoom controls (8 files) (PR #21). Touched components: mobile. Top path buckets: mobile (8). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Add closed 360° looping sphere terrain, sculpted mountains, and great-circle pinch camera (22 files) (PR #20). Touched components: mobile. Top path buckets: mobile (22). Re-read AGENTS.md index + component notes before follow-up work.
<!-- agent-context:recent:end -->
