# EcoBite — agent instructions

Portable root contract and **directory index** for coding agents (Cursor, Codex, Claude Code, and similar). Start here; follow links for depth.

## What this product is

EcoBite is a **mobile-only** interactive 3D world simulation that shows how dietary choices cascade through ecosystems (food chains, wildlife, biodiversity, land use, resources, sustainability).

- Primary surface: **mobile app** (iPhone 13+ / recent Android), not a web marketing site.
- Core loop: player adjusts diet → simulation world responds visually and systemically.
- Canonical product name: **EcoBite** only.

Agent context owns *how to build*. Product requirements and tech design live in the PRD — cite it; do not paste large sections into principles or rules.

## Stack (MVP direction locked)

| Area | Direction | Status |
| --- | --- | --- |
| 3D / world | **Three.js** — low-poly animated **glTF** on a **large sphere** | **Locked** |
| App shell | **Expo + React Native** wrapping Three.js (WebView default; GL view optional) | Locked direction — shell details may refine |
| Persistence | **Single autosave** (client-local) | **Locked** |
| Food / Activity | Food profiles estimate ecological impact. Activity uses actual workouts from manual entry, Apple Health, or Health Connect. | Implemented |
| Backend | Not required for MVP; add only when product needs it | Later |
| Auth | Mobile-safe tokens when backend exists | When backend exists |

Unresolved shell details stay marked **Assumption**. Never default back to Unity.

## How agents should work

1. **Read before write:** this index → PRD (for *what*) → `principles/*` → component notes → path-scoped `.cursor/rules` → `workflows/` as needed.
2. **Mobile-first:** touch, battery, thermal, offline/poor network, small screens. No hover-only or desktop-only defaults.
3. **Three.js world, not Unity:** scene/assets/sim presentation stay in the Three.js + glTF pipeline.
4. **Smallest change:** no speculative frameworks.
5. **One owner:** durable rules in `principles/`; recipes in `workflows/`; living architecture in `docs/agent/`; keep this file as index + invariants.
6. **Verify:** automated tests when they exist; call out device/WebGL/a11y checks in the PR.
7. **Secrets:** never commit keys or production credentials.
8. **Git:** feature branch + PR for human/agent work. **Exception:** the agent-context GitHub Action may commit bot updates **directly to `main`** (see pipeline below).

## Directory index (find docs fast)

| Need | Location |
| --- | --- |
| **Product PRD + tech design** | [`docs/product/ecobite-prd-and-tech-design.md`](docs/product/ecobite-prd-and-tech-design.md) |
| **Agent-relevant changelog** (last 50) | [`CHANGELOG.agent.md`](CHANGELOG.agent.md) |
| Mobile UI / Three.js / a11y / device perf | [`principles/frontend.md`](principles/frontend.md) |
| API / auth / data / simulation services | [`principles/backend.md`](principles/backend.md) |
| Naming, testing, security, release | [`principles/shared.md`](principles/shared.md) |
| **Design system** (tokens, light and dark themes, type, shared components, usage rules) | [`docs/design-system.md`](docs/design-system.md) |
| **World ecology rules** (what borders what, generate-once, generator versions) | [`docs/world-ecology-rules.md`](docs/world-ecology-rules.md) |
| **Rewards and the Journal** (goals, milestones, ranks, field guide, storage) | [`docs/rewards-and-journal.md`](docs/rewards-and-journal.md) |
| **Mobile frontend architecture notes** | [`docs/agent/components/mobile.md`](docs/agent/components/mobile.md) |
| Backend architecture notes (stub / later) | [`docs/agent/components/backend.md`](docs/agent/components/backend.md) |
| Component map + pipeline scope | [`docs/agent/components/README.md`](docs/agent/components/README.md) |
| Auto-update pipeline | [`docs/agent/pipeline.md`](docs/agent/pipeline.md) |
| Cursor always-apply / path rules | [`.cursor/rules/`](.cursor/rules/) |
| Lean playbooks | [`workflows/`](workflows/) |
| Extending agent context | [`docs/agent/README.md`](docs/agent/README.md) |
| Claude Code shim | [`CLAUDE.md`](CLAUDE.md) → this file |

## Invariants (every change)

- **Mobile-only** product; no primary web client without an explicit product decision.
- **Diet → ecosystem** causality must stay legible on the sphere world.
- MVP stack is **Three.js + glTF**, mobile-wrapped — **not Unity**.
- **Offline-tolerant** client + **single autosave**; network is a later enhancement.
- Food profiles estimate ecological impact. Activity uses actual workouts and read-only health permissions.
- Accessibility and mid-tier device performance are first-class.
- Keep agent context lean: prune or relocate rather than append forever.

## Agent-context auto-update pipeline

After a PR **merges into `main`**, [`.github/workflows/agent-context-update.yml`](.github/workflows/agent-context-update.yml) summarizes what landed, prepends [`CHANGELOG.agent.md`](CHANGELOG.agent.md) (trim to 50), and revises architecture notes for **affected components**.

- **Active now:** `mobile` (and shared agent-doc paths).
- **Later:** enable `backend` in the same pipeline when server code lands (mapping already stubbed in `docs/agent/components/`).
- Bot commits use `[agent-context][skip ci]`; the workflow **skips** bot/path-only loops. Details: [`docs/agent/pipeline.md`](docs/agent/pipeline.md).

## Maintaining this file

Keep only always-needed facts and this index. Prefer rewriting or pruning over appending. Point to authoritative files instead of repeating them.
