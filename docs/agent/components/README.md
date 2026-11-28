# Component architecture notes

Living notes the post-merge **agent-context pipeline** updates when PRs land on `main`. Agents should read the component file for the area they touch.

| Component | Status in pipeline | Notes file | Typical paths |
| --- | --- | --- | --- |
| **mobile** | **Active** | [`mobile.md`](mobile.md) | `app/`, `src/`, `mobile/`, `client/`, `scene/`, `world/`, screens/components, `*.{tsx,jsx,ts,js}`, glTF/GLB, Expo config |
| **backend** | **Stub — enable later** | [`backend.md`](backend.md) | `server/`, `api/`, `backend/`, `services/`, `functions/`, migrations, SQL/Prisma |

## How the pipeline uses this

1. On PR merge to `main`, changed paths are mapped to one or more components.
2. For each **active** matched component, the updater prepends a short “Recent landing” and refreshes keep-in-minds when paths imply stack/structure shifts.
3. **Backend** stays documented but inactive until product work introduces server code — then flip it to active in `.github/scripts/agent_context_config.json` (no redesign required).

## Manual edits

- Keep the **Architecture snapshot** sections accurate when you intentionally change structure.
- Prefer durable rules in `principles/*`; keep these files as *current shape + recent landings*.
- Do not paste the full PRD here — link [`docs/product/ecobite-prd-and-tech-design.md`](../../product/ecobite-prd-and-tech-design.md).
