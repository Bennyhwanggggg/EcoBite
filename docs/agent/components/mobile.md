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
| Diet / mock attributes | Touch controls + mock food/health entry points |
| Persistence | Single local autosave (debounced, crash-safe) |
| Insights | Counts / areas / charts as secondary surface |

Path conventions once scaffolded (preferred): shell screens separate from `scene/` / `world/` modules; assets as `.gltf` / `.glb`.

## Targets & constraints

- Devices: iPhone 13+; Android on any of the last 7 major OS versions.
- Perf: mid-tier WebGL floor (~30 FPS); throttle when backgrounded.
- A11y: labels, Reduce Motion, non-color status cues.
- Not Unity. Not a primary browser product.

## Keep in mind

- Sphere world is the primary composition; diet UI drives visible ecosystem change.
- Mock food/health only in MVP — no clinical coaching copy.
- Offline-tolerant default; no backend required for playable MVP.

## Recent landings

<!-- agent-context:recent:start -->
- **2026-11-29** — Implement collision-only predation, strict health rules, 23-species lifespans & tap inspector (17 files) (PR #22). Touched components: mobile. Top path buckets: mobile (17). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Simplify HUD top status pill, live local clock, and +/- zoom controls (8 files) (PR #21). Touched components: mobile. Top path buckets: mobile (8). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Add closed 360° looping sphere terrain, sculpted mountains, and great-circle pinch camera (22 files) (PR #20). Touched components: mobile. Top path buckets: mobile (22). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Add sea biomes, 12 marine creatures, and 9-axis ocean ecology (43 files) (PR #19). Touched components: mobile. Top path buckets: mobile (43). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Upgrade 14 animal rigs with higher-detail sculpted low-poly anatomy (11 files) (PR #18). Touched components: mobile. Top path buckets: mobile (11). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Calibrate realistic species locomotion kinematics and real-world simulation time (22 files) (PR #17). Touched components: mobile. Top path buckets: mobile (22). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Implement gradual ecological inertia, frontier biome succession & smooth 3D transitions (21 files) (PR #16). Touched components: mobile. Top path buckets: mobile (21). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Integrate 45-species botanical flora & pond ecology into 3D world and Insights (17 files) (PR #15). Touched components: mobile. Top path buckets: mobile (17). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Add botanical metadata catalog and procedural low-poly 3D flora models (7 files) (PR #14). Touched components: mobile. Top path buckets: mobile (7). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Implement multi-axis plant ecology, wetland zonation, pond oxygen balance, and wildlife foraging (10 files) (PR #13). Touched components: mobile. Top path buckets: mobile (10). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Upgrade Three.js sphere terrain, 14-species low-poly animals, and WebView touch camera (14 files) (PR #12). Touched components: mobile. Top path buckets: mobile (14). Re-read AGENTS.md index + component notes before follow-up work.
- **2026-11-29** — Redesign EcoBite RN UI, homescreen live preview, WebView touch pass-through, and 14-species Insights (24 files) (PR #11). Touched components: mobile. Top path buckets: mobile (24). Re-read AGENTS.md index + component notes before follow-up work.
<!-- agent-context:recent:end -->
