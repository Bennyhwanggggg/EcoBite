# Frontend principles (mobile)

Durable decision rules for EcoBite’s client UI and 3D world. Stack is not fully locked — treat framework names below as **assumptions** until the tech design lands.

## Product surface

- **Mobile-only:** design for portrait-first phones; support tablets as enhancement. No hover-dependent affordances.
- **One primary composition:** the world view is the hero. Diet controls are secondary controls that drive the world — not a dashboard of cards.
- **Touch targets:** minimum ~44×44 pt interactive areas; avoid dense icon clusters over the 3D scene.
- **Safe areas:** respect notch, home indicator, and dynamic island insets for all chrome and CTAs.

## UI / UX

- Prefer **direct manipulation** (sliders, toggles, drag) for diet levers so cause→effect stays obvious.
- Feedback must be **visible in the world** within a short, predictable delay; pair with concise non-blocking status text when needed.
- Prefer progressive disclosure: advanced nutrition/ecology detail behind secondary screens, not the main play surface.
- Motion explains state change (ecosystem response); avoid decorative animation that costs battery or distracts from causality.
- Copy stays plain-language; ecology terms appear with short in-context explanation, not walls of text.

## 3D / world simulation presentation

- Target **stable frame pacing** on mid-tier devices before visual fidelity. Degrade LODs, shadows, and particle density under thermal/GPU pressure.
- Keep simulation **readable**: population/land-use changes should be distinguishable without opening a stats panel.
- Separate **render loop** concerns from **simulation tick** concerns so UI jank does not stall ecology logic (and vice versa).
- Asset budgets: prefer compressed textures, instancing, and shared materials; document heavy assets in PRs.
- Never block the UI thread on long simulation steps — chunk work or move it off the main JS/UI thread when the stack allows.

## Accessibility

- Support Dynamic Type / system font scaling for non-world chrome.
- Provide non-color cues (shape, motion, labels) for ecosystem health states.
- Screen-reader labels for all diet controls and critical status; announce significant world-state changes without spamming.
- Respect Reduce Motion: soften or skip non-essential camera/FX motion.
- Contrast for overlays on 3D: assume busy backgrounds; use scrims or solid control regions.

## Performance & device hygiene

- Measure on a **mid-tier Android and a recent iPhone** before calling a feature done (manual checklist OK until automation exists).
- Watch JS bridge traffic, re-renders, and texture memory; avoid per-frame React state thrash for simulation outputs.
- Cache cold-start assets; avoid huge blocking loads before first interactive frame.
- Battery: pause or throttle simulation when backgrounded; tear down GL/3D resources on blur when safe.
- Logging: verbose world diagnostics behind a debug flag — never flood production logs.

## Code organization (assumption: React Native–like)

- Colocate screen/feature modules; keep 3D/scene code behind a clear boundary from pure UI controls.
- Prefer typed props/state at feature boundaries.
- Snapshot or component tests for control chrome; keep 3D smoke tests lean (load scene, tick once) until a harness exists.

## Out of scope for frontend principles

- Product requirements / level design narratives → PRD.
- Server simulation authority → `principles/backend.md`.
- Store listing / release checklists → `principles/shared.md` and `workflows/`.
