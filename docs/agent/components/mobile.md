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
- **2026-12-13** — Show tree crowns on the title preview while the world is in winter. (7 files) (PR #60). Touched components: mobile. Top path buckets: mobile (6), docs (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Make a drag move the ground the finger covers, and stop the camera moving on its own (16 files) (PR #61). Touched components: mobile. Top path buckets: mobile (15), principles (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Invalidate the Android release bundle when the perf flag changes (9 files) (PR #62). Touched components: mobile. Top path buckets: mobile (8), docs (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Stop the event history from being added to itself, and repair saves where it was (10 files) (PR #63). Touched components: mobile. Top path buckets: mobile (9), docs (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Spread flora updates across three frames (3 files) (PR #58). Touched components: mobile. Top path buckets: mobile (3). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Add a dark theme and a Light, Dark or system choice in Settings (71 files) (PR #57). Touched components: mobile. Top path buckets: mobile (60), docs (8), cursor (1), AGENTS.md (1), principles (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Log frame times from a release build when the perf env is set (2 files) (PR #56). Touched components: mobile. Top path buckets: mobile (2). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Draw each animal with one mesh per joint and pose only the rigs on screen (12 files) (PR #55). Touched components: mobile. Top path buckets: mobile (11), docs (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Remove the "Living Biosphere" badge and the drag-and-pinch hint from the title screen (2 files) (PR #54). Touched components: mobile. Top path buckets: docs (1), mobile (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Give EcoBite a game-like design system and adopt it across the app (84 files) (PR #53). Touched components: mobile. Top path buckets: mobile (73), docs (8), cursor (1), AGENTS.md (1), principles (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-10** — Regenerate the embedded world bundle after #51 (1 files) (PR #52). Touched components: mobile. Top path buckets: mobile (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-10** — Stop per-frame globe samples from hitching animal updates (11 files) (PR #51). Touched components: mobile. Top path buckets: mobile (11). Re-read AGENTS.md index + component notes before follow-up work.
<!-- agent-context:recent:end -->
