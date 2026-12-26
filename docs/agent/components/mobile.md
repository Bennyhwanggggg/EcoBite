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
| Meal history | Meals logged by on-device photo scan or manual entry; attributes derived only from the history (`mobile/src/meals`, model in `docs/tech-stack.md`) |
| Activity | Manual workout entry and native Apple Health or Health Connect sync. Minutes logged today give a temporary energy lift. |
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
- **2026-12-26** — Improve meal scanning, add real Activity workouts, and show wildlife encounters (56 files) (PR #80). Touched components: mobile. Top path buckets: mobile (50), docs (4), AGENTS.md (1), principles (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-14** — Start hunting gradually when a world is opened, and hold a migrant back after a kill (15 files) (PR #79). Touched components: mobile. Top path buckets: mobile (13), docs (2). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-14** — Add thirteen land animals to the world as breeding pairs (54 files) (PR #59). Touched components: mobile. Top path buckets: mobile (50), docs (4). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Show what is new in the Journal, end the tour on it, and keep Recovery for what the player ate (19 files) (PR #78). Touched components: mobile. Top path buckets: mobile (17), docs (2). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Let a hunter digest its kill, make a birth wait for its place, and top older worlds up with fruiting plants over minutes (16 files) (PR #77). Touched components: mobile. Top path buckets: mobile (14), docs (2). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Let players place what their ranks unlock, and stamp animals they tap as Spotted (47 files) (PR #76). Touched components: mobile. Top path buckets: mobile (44), docs (3). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Reload the inlined world page after a WebView crash (6 files) (PR #75). Touched components: mobile. Top path buckets: mobile (6). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Have predators chase, prey flee, and plant eaters walk to the plants they eat (49 files) (PR #65). Touched components: mobile. Top path buckets: mobile (47), docs (2). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Run the ecosystem step on a worker that keeps the session (14 files) (PR #71). Touched components: mobile. Top path buckets: mobile (14). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Pan the frame gate once around an aged globe (1 files) (PR #66). Touched components: mobile. Top path buckets: mobile (1). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Draw a herd with one instanced mesh per shared part (3 files) (PR #68). Touched components: mobile. Top path buckets: mobile (3). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-12-13** — Keep the creature inspector card whole on screen at every edge (5 files) (PR #64). Touched components: mobile. Top path buckets: mobile (5). Re-read AGENTS.md index + component notes before follow-up work.
<!-- agent-context:recent:end -->
