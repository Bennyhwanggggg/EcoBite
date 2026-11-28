# EcoBite — agent instructions

This file is the portable root contract for coding agents (Cursor, Codex, Claude Code, and similar). Prefer it over inventing process from scratch.

## What this product is

EcoBite is a **mobile-only** interactive 3D world simulation that shows how dietary choices cascade through ecosystems (food chains, wildlife, biodiversity, land use, resources, sustainability).

- Primary surface: **native mobile app** (phone/tablet), not a web marketing site.
- Core loop: player adjusts diet → simulation world responds visually and systemically.
- Product/docs naming may mention “BiteSphere” historically; **repo and agent default name is EcoBite**.

Do **not** rewrite or replace the product PRD here. Product requirements and tech design live in their own docs/PRs. Agent context owns *how to build*, not *what to ship*.

## Stack assumptions (not finalized)

Mark unresolved choices explicitly in code comments and PRs until locked:

| Area | Working assumption | Status |
| --- | --- | --- |
| App shell | React Native (Expo-capable) or equivalent cross-platform mobile | **Assumption** |
| 3D / world | Device-capable 3D layer (e.g. React Three Fiber / Filament / Unity bridge) | **Assumption** |
| Backend | Optional API + persistence for accounts, progress, simulation configs | **Assumption** — may start client-local |
| Auth | Mobile-safe token/session flow; no secrets in the client binary | Required when backend exists |

When the PRD/tech-design worker locks a stack, update this table and the matching files under `principles/` — do not leave conflicting guidance.

## How agents should work in this repo

1. **Read before write:** `AGENTS.md` → relevant `principles/*` → path-scoped `.cursor/rules` → any `workflows/` playbook for the task.
2. **Mobile-first:** optimize for touch, battery, thermal, offline/poor network, and small screens. Do not default to web layouts, hover UX, or desktop-only APIs.
3. **Smallest change:** implement the smallest supported outcome; avoid speculative frameworks and unused abstractions.
4. **One owner:** put durable decision rules in `principles/`; put step recipes in `workflows/`; keep `AGENTS.md` for always-needed facts and pointers only.
5. **No PRD duplication:** link or cite product docs; never copy large PRD sections into agent context.
6. **Verify on device constraints:** prefer unit/integration tests you can run in CI; call out manual device checks (perf, gestures, a11y) in the PR.
7. **Secrets:** never commit keys, tokens, or production credentials. Use env / secret stores only.
8. **Git:** work on a feature branch; open a PR for review. Do not push straight to `main`.

## Where detail lives

| Need | Location |
| --- | --- |
| Mobile UI / 3D / a11y / device perf | [`principles/frontend.md`](principles/frontend.md) |
| API / auth / data / simulation services | [`principles/backend.md`](principles/backend.md) |
| Naming, testing, security, release hygiene | [`principles/shared.md`](principles/shared.md) |
| Cursor always-apply / path rules | [`.cursor/rules/`](.cursor/rules/) |
| Lean playbooks | [`workflows/`](workflows/) |
| Extending this layout | [`docs/agent/README.md`](docs/agent/README.md) |

## Invariants (every change)

- Preserve **mobile-only** product intent; do not introduce a primary web client without an explicit product decision.
- Keep the **diet → ecosystem** causal loop understandable: UI changes should remain legible in the world simulation.
- Prefer **offline-tolerant** client behavior; network is enhancement, not the only path to a playable loop (until product says otherwise).
- Accessibility and performance on mid-tier devices are first-class, not polish.
- Agent context stays lean: prune or relocate detail rather than appending forever.

## Maintaining this file

Keep knowledge that almost every future agent session needs. Point to authoritative files instead of repeating them. Prefer rewriting or pruning over appending.
