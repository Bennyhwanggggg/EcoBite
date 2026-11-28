# EcoBite — agent instructions

This file is the portable root contract for coding agents (Cursor, Codex, Claude Code, and similar). Prefer it over inventing process from scratch.

## What this product is

EcoBite is a **mobile-only** interactive 3D world simulation that shows how dietary choices cascade through ecosystems (food chains, wildlife, biodiversity, land use, resources, sustainability).

- Primary surface: **mobile app** (phone/tablet), not a web marketing site.
- Core loop: player adjusts diet → simulation world responds visually and systemically.
- Product/docs naming may mention “BiteSphere” historically; **repo and agent default name is EcoBite**.

Do **not** rewrite or replace the product PRD here. Product requirements and tech design live in their own docs/PRs. Agent context owns *how to build*, not *what to ship*.

## Stack (MVP direction locked)

Benny locked the MVP stack. Do **not** introduce Unity as default.

| Area | Direction | Status |
| --- | --- | --- |
| 3D / world | **Three.js** — low-poly animated **glTF** content on a **large sphere** world | **Locked** for MVP |
| App shell | **Mobile-wrapped** Three.js (cross-platform mobile shell; exact wrapper TBD) | **Locked direction** — shell choice may refine |
| Persistence | **Single autosave** (client-local); no multi-slot cloud save in MVP | **Locked** for MVP |
| Food / health | **Mock attributes** for diet/food/health in MVP (plausible placeholders, not clinical tracking) | **Locked** for MVP |
| Backend | Optional API later; MVP stays client-local unless product explicitly needs a service | Introduce only when needed |
| Auth | Mobile-safe token/session flow when backend exists; no secrets in the client binary | Required when backend exists |

Unresolved shell details (e.g. Expo + WebView vs RN WebGL bridge) stay marked **Assumption** in PRs until tech design names one. Never default back to Unity.

## How agents should work in this repo

1. **Read before write:** `AGENTS.md` → relevant `principles/*` → path-scoped `.cursor/rules` → any `workflows/` playbook for the task.
2. **Mobile-first:** optimize for touch, battery, thermal, offline/poor network, and small screens. Do not default to web-marketing layouts, hover UX, or desktop-only APIs.
3. **Three.js world, not Unity:** scene/assets/sim presentation belong in the Three.js + glTF pipeline inside the mobile shell.
4. **Smallest change:** implement the smallest supported outcome; avoid speculative frameworks and unused abstractions.
5. **One owner:** put durable decision rules in `principles/`; put step recipes in `workflows/`; keep `AGENTS.md` for always-needed facts and pointers only.
6. **No PRD duplication:** link or cite product docs; never copy large PRD sections into agent context.
7. **Verify on device constraints:** prefer unit/integration tests you can run in CI; call out manual device checks (perf, gestures, a11y, WebGL) in the PR.
8. **Secrets:** never commit keys, tokens, or production credentials. Use env / secret stores only.
9. **Git:** work on a feature branch; open a PR for review. Do not push straight to `main`.

## Where detail lives

| Need | Location |
| --- | --- |
| Mobile UI / Three.js / a11y / device perf | [`principles/frontend.md`](principles/frontend.md) |
| API / auth / data / simulation services | [`principles/backend.md`](principles/backend.md) |
| Naming, testing, security, release hygiene | [`principles/shared.md`](principles/shared.md) |
| Cursor always-apply / path rules | [`.cursor/rules/`](.cursor/rules/) |
| Lean playbooks | [`workflows/`](workflows/) |
| Extending this layout | [`docs/agent/README.md`](docs/agent/README.md) |

## Invariants (every change)

- Preserve **mobile-only** product intent; do not introduce a primary web client without an explicit product decision.
- Keep the **diet → ecosystem** causal loop understandable: UI changes should remain legible on the sphere world.
- MVP rendering stack is **Three.js + glTF**, mobile-wrapped — not Unity.
- Prefer **offline-tolerant** client behavior with **single autosave**; network is enhancement for later.
- MVP food/health values stay **mock attributes**, not a real nutrition coach.
- Accessibility and performance on mid-tier devices are first-class, not polish.
- Agent context stays lean: prune or relocate detail rather than appending forever.

## Maintaining this file

Keep knowledge that almost every future agent session needs. Point to authoritative files instead of repeating them. Prefer rewriting or pruning over appending.
