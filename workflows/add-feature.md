# Workflow: add a small feature

1. **Clarify:** Is this client-only, service-only, or both? If product behavior is unclear, stop and ask — do not invent PRD mechanics.
2. **Read principles:** `principles/frontend.md` and/or `principles/backend.md`, plus `principles/shared.md`.
3. **Implement smallest slice** that demonstrates diet→world causality when relevant.
4. **Tests:** cover pure logic/contracts; note device gaps.
5. **Flags:** gate unfinished simulation content if it would ship confusing world states.
6. **Verify** via [`verify.md`](verify.md).
