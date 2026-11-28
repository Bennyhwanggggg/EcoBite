# Backend — architecture notes

**Pipeline status:** stub / **inactive** until server code lands.  
**Principles:** [`principles/backend.md`](../../../principles/backend.md) · **PRD:** [`docs/product/ecobite-prd-and-tech-design.md`](../../product/ecobite-prd-and-tech-design.md)

## Architecture snapshot

MVP is **client-local**. No production API is required for the first playable loop.

When backend is introduced, expect:

| Concern | Intent |
| --- | --- |
| Role | Sync, accounts, or authoritative/validating simulation — pick one contract and document it |
| API | Mobile-friendly: small payloads, versioning, idempotent writes |
| Auth | Token-based; never trust client-supplied user ids |
| Data | Separate player progress from simulation/content definitions |

## Enabling the pipeline

1. Add real server paths (`server/`, `api/`, `backend/`, `services/`, …).
2. Set `backend.active` to `true` in [`.github/scripts/agent_context_config.json`](../../../.github/scripts/agent_context_config.json).
3. Keep this file’s snapshot current in the same PR that introduces the scaffold.

## Keep in mind

- Do not invent cloud multi-slot saves or admin portals before the mobile loop is playable.
- Simulation authority (client vs server) must be explicit in one place.

## Recent landings

<!-- agent-context:recent:start -->
- **2026-11-28** — Stub created for future pipeline activation. No backend code in repo yet.
<!-- agent-context:recent:end -->
