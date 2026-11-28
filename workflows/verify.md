# Workflow: verify before PR

1. Confirm the change matches mobile-only EcoBite scope (`AGENTS.md`).
2. Run available automated checks (lint/tests) for touched packages once they exist.
3. If UI/3D changed: list manual device checks (gesture, safe area, Reduce Motion, mid-tier perf).
4. If API/data changed: note migration/compat impact for installed clients.
5. Ensure no secrets or large binary dumps are staged.
6. Open/update PR with user-visible impact + risks; keep agent-context-only changes separate from product PRD PRs.
