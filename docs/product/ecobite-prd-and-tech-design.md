# EcoBite — Product Requirements & Technical Design

**Status:** Decision-ready draft for Benny (revised: Three.js mobile, sphere world, single autosave)  
**Product name:** EcoBite  
**Platform:** **Mobile only** (iOS + Android)  
**Repo:** [Bennyhwanggggg/EcoBite](https://github.com/Bennyhwanggggg/EcoBite) (greenfield — README only)  
**Assumptions** are marked explicitly; nothing below invents company policy.

---

## 1. Executive summary

**EcoBite** is an interactive **3D world simulation** on a **large spherical planet**. Players influence the ecosystem through diet (and later food-photo + health attributes). The world is **diverse and alive**: plants, trees, flowers, water, lava, earth, and many animated animals in food-web relationships. The camera only sees a surface section, so the sphere reads as a **nearly flat** landscape.

| | MVP | Post-MVP (designed now) |
|---|---|---|
| **Who** | Curious teens / adults; short educational play sessions | Educators, deeper personalization via food photo + Health |
| **Platform** | iOS + Android shell wrapping a Three.js world | Same |
| **Play** | Diverse sphere biome, diet + **mock** attribute entry points, full food-web sim, detailed insights, **one autosaved session** | Real on-device food model; Apple Health / Health Connect; ads |
| **Tech** | **Three.js + TypeScript** in **Expo (React Native) WebView** (or GL view); local single save | Swap mock attribute generators for real pipelines |

**Recommendation in one line:** Build the 3D sim in **Three.js (glTF/GLB, low-poly animated)**; package for mobile with **Expo + React Native** (default: **WebView hosting the Three.js app** for fastest ship); **no Unity**; **one constantly autosaved game** per device; MVP shows food-photo + health UI with **random attributes**; full predator–prey / plant sim + rich insights charts.

---

## 2. PRD

### 2.1 Problem

People hear that diet and lifestyle affect nature but rarely *see* cascading food webs. EcoBite makes cause-and-effect **visible on a living miniature planet**.

### 2.2 Goals

1. Make dietary (and attribute) → ecological causality intuitive within minutes.
2. Feel **biodiverse**, not sparse: many plant and animal types, water, earth, lava, interacting.
3. **Animated** low-poly life (idle / move / eat as needed).
4. Plausible, game-friendly simulation: eat, reproduce, decline, cascade.
5. Ship on **phones** without Unity on the build machine.
6. Design food-photo + Health integrations now; mock them in MVP.

### 2.3 Non-goals (MVP)

| Non-goal | Why |
|---|---|
| **Unity** | No Unity setup on this machine; Benny: not for MVP |
| Standalone browser product / Netlify as primary client | Mobile-only distribution |
| Multi save slots | **One session per device**, constant autosave |
| Real ML food analysis / real Health sync | **Surfaces exist; attributes are random in MVP** |
| Multiplayer | Single player for now |
| Ads | Later |
| Localization | English only |
| Exact peer-reviewed LCA | Directional truth > thesis fidelity |

### 2.4 Personas & jobs-to-be-done

| Persona | JTBD | Success |
|---|---|---|
| **Explorer (primary)** | “Show me a living world that reacts when I change how I eat / live.” | Sees animals eat, populations shift, opens charts that match what they saw |
| **Educator (secondary)** | “Demo food webs in 10–15 minutes on a phone.” | Insights panel supports discussion |
| **Guardian** | “Educational, age-appropriate, not creepy tracking.” | Clear disclaimer; Health/camera permission deferred until real features |

**Primary JTBD:** *When my diet or lifestyle attributes change, I see plants, animals, water, and land respond through a real food web — and I can inspect the numbers.*

### 2.5 Core gameplay loop

```text
Open app (resume one save) → See living sphere patch → Change diet / mock attributes
  → Sim ticks (eat, breed, die, land/water shift) → Watch animations
  → Open Insights (counts, areas, charts) → Keep playing (autosave)
```

1. **Inputs** — **meal history** (each meal added by **Food photo** scan or **manual entry**) + **Health / exercise** entry (MVP: simulated). Players never set diet or environment values directly (product decision 2026-12-06).  
2. **Simulation** — attributes → habitat pressures + resource availability → agent/population dynamics.  
3. **Presentation** — animated glTF entities on sphere surface; land cover morphs (forest, dirt, water, lava).  
4. **Insights** — detailed counts, areas, growth charts.  
5. **Autosave** — continuous; single slot.

### 2.6 World / content (MVP diversity bar)

The world must feel **rich**, not a single sparse meadow. Expand reasonably for MVP performance, but diversity is a **goal**.

| Category | MVP content (expand as budget allows) |
|---|---|
| **Flora** | Grass / ground cover, shrubs, **trees** (multiple variants), **flowers**, crops/patches |
| **Terrain / elements** | Dirt/earth, rock, **lake / water**, **lava** (volcanic patch — visual + habitat stressor), shore |
| **Herbivores / prey** | Rabbit, deer (or similar), fish (near water) |
| **Predators / birds** | Wolf, bear, bird (small passerine), **falcon**, **seagull** |
| **Other** | Ambient insects or flocking birds optional if perf allows |

**Art style:** **Low-poly / polygon** models.  
**Animation (required):** Models must be **animated** — at minimum **idle** and **locomotion**; **eat** (or forage) for species that consume; death/despawn can be fade for MVP. Prefer **skinned glTF clips** (`idle`, `walk`/`run`, `eat`).

**World shape**

- Geometry: large **sphere** (planet).  
- Camera: height + FOV such that only a **section** is visible → surface reads as **nearly flat**.  
- Sphere radius ≫ camera height (document concrete ratios in M1 greybox, e.g. radius 200–500 world units, camera 8–20 above surface — tune in playtest).  
- Entities placed in local tangent space (up = sphere normal).

### 2.7 Feature requirements

#### P0 — MVP

| ID | Feature | Acceptance criteria |
|---|---|---|
| P0-1 | **Onboarding** | Title → short tour (move camera, log a meal, open insights) → free play. Skippable after first step. |
| P0-2 | **Meal history drives the world** | No direct diet or attribute controls. Meals are logged by photo scan or manual entry (fully on device); the diet screen is a history of meal records with each meal's effect on the environment; attribute targets are derived only from that history (recency-weighted, ≥5 food groups behind the food profiles) and update ≤1s after a meal is logged, with the world easing toward them. |
| P0-3 | **Food photo surface (mock)** | Visible entry point (button/sheet). On use: pick/capture image **or** skip to “analyze”; **does not run a real model** — generates **random attribute numbers**; applies to sim; shows fake “detected” chips so UX is real. |
| P0-4 | **Health / exercise surface (mock)** | Visible entry point. On use: **no real Health permission required in MVP** (or soft “Connect later”); generates **random exercise-derived attributes**; applies to sim. Copy states values are simulated until Health ships. |
| P0-5 | **Sphere world + camera** | Large sphere; visible patch nearly flat; touch orbit/pan/zoom constrained to surface patch; no seeing whole planet by default. |
| P0-6 | **Diverse living scene** | At least flora + water + dirt + lava presence + ≥6 distinct animal types from the content table, all low-poly, with idle+move (eat where applicable). |
| P0-7 | **Full ecosystem sim** | Animals eat plants; predators eat prey; **reproduction and decline**; cascading population/land effects when diet/attributes change. Visible within a few minutes of play. |
| P0-8 | **Detailed insights** | Panel with: counts per animal type, tree area, water area, other key land metrics, **growth charts** (time series). Updates as sim runs. |
| P0-9 | **Insights callouts** | Major swings trigger short plain-language explanations (rate-limited). |
| P0-10 | **Single autosave** | **One** game state per device; save on interval + on background; resume always continues that session. No slot picker. |
| P0-11 | **Performance floor** | ≥30 FPS mid-tier Android + recent iPhone on MVP scene with diversity budget + LOD/culling. *Exact devices TBD (open question).* |
| P0-12 | **Store shell** | Icon, splash, settings (audio, reduce motion, credits, scientific disclaimer), English only, no ads. |

#### P1 — Quick follow-ups (designed now; ship after MVP)

| ID | Feature | Notes |
|---|---|---|
| P1-1 | **On-device food model** | Replace random generator: photo → attributes (macros / food-group proxies / eco scores). Same attribute schema as MVP mock. |
| P1-2 | **Health integration** | Apple HealthKit + Android Health Connect (or Google Fit where needed): exercise/activity → attributes → same sim drivers. |
| P1-3 | **Perf & content pack** | More species variants, better LODs, richer lava/water VFX |
| P1-4 | **Educator presentation mode** | Larger type, locked scenario |

#### P2 — Later

- Ads  
- Cloud backup of the single save  
- Multiplayer / class lobby  
- Localization  
- AR  

### 2.8 Attribute system (mock → real swap)

**Single attribute schema** drives the sim whether values come from diet UI, mock random, food model, or Health.

Example attribute vector *(tune in data files)*:

| Attribute | Role in sim |
|---|---|
| `landIntensity` | Pasture/crop demand → forest vs dirt vs farm |
| `waterDemand` | Lake size / water stress |
| `trophicPressure` | Hunting / livestock proxy → predator/prey balance |
| `pollution` | Water clarity, flower density, lava/“scar” growth |
| `recovery` | Restoration bias (plant-forward / exercise wellness framing) |
| `energy` | Activity from Health (post-MVP); mock random in MVP |

**MVP sources**

| Source | UI | Value production |
|---|---|---|
| Meal history (photo scan or manual entry) | Real | Deterministic map: meal → food profile → attributes, recency-weighted over the history |
| Food photo | Real surface | **`RandomAttributeProvider`** (seeded optional) |
| Health / exercise | Real surface | **`RandomAttributeProvider`** |

**Post-MVP swap**

```text
IAttributeProvider
  ├─ DietAttributeProvider        (MVP + forever)
  ├─ RandomAttributeProvider      (MVP food + health)  ──replace──►
  ├─ OnDeviceFoodModelProvider    (P1)
  └─ HealthConnectProvider        (P1)
```

Presentation and sim **only depend on `AttributeVector`**, never on whether ML/Health ran. Feature flags: `foodAnalysisMode: mock|onDevice`, `healthMode: mock|native`.

### 2.9 Simulation model (P0 — full food web)

**Principle:** Populations and resources are **stocks**; eating and habitat are **flows**; attributes bias carrying capacities and mortality/birth rates.

| System | Behavior |
|---|---|
| **Plants / trees / flowers** | Grow toward capacity set by land cover + water − pollution; consumed by herbivores |
| **Herbivores** (rabbit, deer, …) | Eat plants; reproduce if well-fed; decline if food scarce or predation high |
| **Predators** (wolf, bear, falcon, …) | Eat prey; reproduce/decline with prey availability |
| **Birds / seagull** | Niche: generalist / coastal-water linked; lighter coupling |
| **Fish** | Tied to water area / quality |
| **Land cover** | Forest, dirt, water, lava, flower meadow fractions on sphere patches; attributes shift targets; lava acts as hostile / barren stressor that expands under high pollution or “extractive” diets |
| **Cascades** | e.g. high landIntensity → less forest → fewer prey → predators decline → herbivore boom → plants crash |

**Implementation style (MVP):** Hybrid OK — **aggregate population stocks** per species (fast, chartable) + **representative animated agents** (N capped instances for visuals). Full per-animal ABM for thousands of agents is optional later if perf allows.

**Determinism:** Fixed sim timestep; `worldSeed` for placement; autosave stores full state + seed + simTime.

**Disclaimer:** Illustrative model, not a personal carbon or medical advisor.

### 2.10 UX flows

```mermaid
flowchart LR
  A[Title EcoBite] --> B[Resume single save / first-run tour]
  B --> C[World view]
  C --> D[Diet]
  C --> E[Food photo mock]
  C --> F[Health mock]
  C --> G[Insights charts]
  D --> H[Attributes update]
  E --> H
  F --> H
  H --> C
```

**Insights sheet (P0):** tabs or sections — Populations (per-animal counts), Land & water (tree area, water area, dirt, lava), Charts (growth over sim time), Recent causes (insight log).

### 2.11 Success metrics

| Metric | MVP target *(assumption)* |
|---|---|
| Time to first visible cascade | ≤ 3–5 min |
| Insights opened / session | ≥ 1 |
| Mock food or health used | ≥ 40% of sessions try at least one |
| Crash-free sessions | ≥ 99% |
| FPS | ≥ 30 on mid-tier targets |

### 2.12 Risks & open questions (after these decisions)

**Resolved by Benny (this revision):** mobile-only; no Unity MVP; Three.js direction; diverse content; low-poly animated; sphere world; single autosave; mock food/health surfaces; full food-web sim + detailed insights; single player; ads later; English only.

**Still blocking or shaping build:**

| # | Question | Impact |
|---|---|---|
| Q1 | Store listing / marketing copy consistency for **EcoBite** | Branding / stores |
| Q2 | **Age rating / audience** | Art tone, Health/camera copy |
| Q3 | **Confirm mobile shell:** Expo+WebView (recommended) vs Expo + `expo-gl` native Three bridge vs Capacitor? | Repo bootstrap |
| Q4 | **Asset source:** buy/download animated low-poly glTF packs vs commission vs Benny/artist in Blender? | Schedule; Blender optional if packs suffice |
| Q5 | **Target devices** for 30 FPS gate | LOD budgets |
| Q6 | **Camera: photo library only vs camera capture** in MVP mock? | Permissions even for mock |
| Q7 | **Health mock:** show “Connect” disabled vs fake dashboard with random? | UX honesty |
| Q8 | **Lava narrative:** volcanic biome flavor vs “environmental damage” metaphor — which tone? | Copy + visuals |
| Q9 | **Monetization later:** rewarded ads only vs banner — any hard no? | Architecture hooks only |

---

## 3. Visual / product design direction

### 3.1 3D world

- **Feel:** Living low-poly terrarium-planet — readable silhouettes, cheerful but not childish chaos.  
- **Diversity:** Multiple biomes **coexisting on one sphere** (forest, meadow, shore/lake, barren/dirt, lava scar) in the visible patch.  
- **Color:** Terrarium greens, clear water, warm earth, restrained lava glow (readable stress, not neon sci-fi).  
- **Motion (required):** Ambient idle cycles; locomotion when agents forage/hunt; eat animations; gentle water; lava shimmer; land morph over seconds. Ship intentional motions: agent life cycle, land-cover morph, insight pulse.  
- **Sphere read:** Horizon subtle curve only; avoid “marble in space” unless title camera.  
- **In-sim priority:** Ecological cause-and-effect clarity over marketing-page rules.

### 3.2 UI chrome (title / sheets)

- Brand-first title: **EcoBite** as hero wordmark.  
- Expressive typography (not Inter/Roboto/Arial as brand voice).  
- Atmospheric backgrounds on title; no card-clutter hero.  
- In-game: large touch targets; diet / Food / Health / Insights as clear entry points; charts legible on phone.  
- Avoid generic purple-glow or cream+terracotta AI clichés.

### 3.3 Key screens / moments

| Moment | Intent |
|---|---|
| Title | Brand + one line + Play (resumes save) |
| World | Full-bleed sphere patch; animated life; FABs: Meals, Food, Health, Insights |
| Meals | Bottom sheet; meal history (what, when, photo scan or manual entry) with each meal's effect on the environment; add by photo scan or manual entry; correct a meal by choosing the food; no sliders or presets |
| Food (mock) | Capture/upload → “analyzing” → random attributes chips → Apply |
| Health (mock) | “Exercise influence” → random attributes → Apply; note: simulated until Health ships |
| Insights | Counts, areas, growth charts, cause log |
| Settings | Audio, reduce motion, disclaimer, credits |

### 3.4 Accessibility & devices

- 44×44 pt targets; reduce motion → less camera sway, crossfade land, fewer anims.  
- Charts not color-only; labels + patterns.  
- Safe areas; **portrait primary**.  
- Pause sim when backgrounded; quality tiers (entity caps, shadows, draw distance).

---

## 4. Tech stack recommendation

### 4.1 Default stack (MVP) — **no Unity**

| Layer | Choice | Why |
|---|---|---|
| **3D** | **Three.js** + **TypeScript** | Benny direction; huge glTF ecosystem; rapid iteration; no Unity license/editor on machine |
| **glTF** | **GLB** with embedded animations | Standard for animated low-poly on Three (`AnimationMixer`) |
| **UI** | **React** (same TS monorepo) — DOM overlay on the WebView canvas **or** React Native UI chrome driving the WebView via bridge | Fast sheets/charts (Recharts / Victory / Chart.js) |
| **Mobile packaging (default)** | **Expo (React Native) + WebView** loading the local Three.js bundle (`react-native-webview`) | Clearest path to **iOS + Android** without Unity; one web-tech codebase; store binaries via EAS Build |
| **Alt packaging** | Capacitor shell; or `expo-gl` / `expo-three` for tighter native GL | Use if WebView perf fails gate |
| **State** | Zustand or Redux Toolkit + sim worker | UI thread vs sim |
| **Sim thread** | Web Worker inside WebView (or RN JS thread if native GL) | Keep 30 FPS |
| **Persistence** | **Single autosave** — `AsyncStorage` / MMKV from RN, or WebView `IndexedDB` synced to native | One session per device |
| **Backend MVP** | None | |
| **Analytics / crash** | Optional Sentry + privacy-light events | |
| **Auth** | None | |
| **Ads** | Not in MVP; reserve future AdMob hook | |
| **CI** | GitHub Actions: lint/test web bundle; EAS for store builds | |

**Default justification:** Three.js is the sim/render core. Expo+WebView is the **pragmatic mobile wrapper** so Benny ships iOS+Android with familiar web 3D skills and **without Unity**. If profiling shows WebView GPU limits, migrate canvas to `expo-gl` without rewriting the sim (keep attribute/sim packages pure TS).

### 4.2 Blender: required vs optional?

| Role | Verdict |
|---|---|
| **Day-to-day for Benny** | **Optional** if MVP uses **purchased / free animated low-poly glTF/GLB** packs (Poly Pizza, Sketchfab CC, itch, CGTrader, etc.) that already include idle/walk/eat clips |
| **Pipeline capability** | **Someone** must ensure clips are named/retargeted for Three (`idle`, `walk`, `eat`). That can be a contractor **or** occasional Blender cleanup |
| **Custom unique creatures / lava props** | Blender (or equivalent) **becomes required** for authoring new rigs/animations |
| **Honest Three.js note** | Three.js does **not** create animations — it **plays** glTF skins/morphs via `AnimationMixer`. Rigging & keyframes happen in **Blender / Maya / Mixamo-style tools** or come **pre-baked in purchased GLBs**. Mixamo helps humanoids more than rabbits/wolves — animal packs with animations are the faster MVP path |

**Documented decision:** **Blender is not required on Benny’s machine for MVP** if animated GLB packs cover the species list. Budget a **light Blender pass** (or freelance) for scale/orientation/clip cleanup. Treat Blender as **required for original IP art** post-MVP.

### 4.3 Alternatives considered

| Option | Verdict |
|---|---|
| **Unity 6** | **Demoted** — strong 3D/mobile fit, but **not for MVP** (no Unity on machine; Benny) |
| **Godot** | Alt if leaving JS; not chosen |
| **Pure PWA only** | Demoted — mobile app stores / shell required |
| **Capacitor + Three** | Viable alt to Expo; Expo wins for RN ecosystem + EAS |
| **expo-three first** | Good if WebView perf fails; slightly more native friction |
| **RN + native SceneKit/Filament** | Overkill rewrite |

### 4.4 Food model & Health (P1 design)

| Piece | Approach |
|---|---|
| Food ML | On-device (TFLite / Core ML / MediaPipe-class) or small on-device classifier; output → `AttributeVector` |
| Health | iOS HealthKit; Android Health Connect; map steps/workouts → `energy` / `recovery` attributes |
| Permissions | Request only when user enables real mode (P1), not for MVP mock |
| Privacy | On-device preferred for photos; no upload in default design |

### 4.5 Tooling

| Tool | Use |
|---|---|
| Node + pnpm/npm | Packages |
| TypeScript strict | App + sim |
| Vitest | Pure sim unit tests |
| Playwright / Maestro | Smoke later |
| Expo EAS | iOS/Android binaries |
| optional glTF-Transform | Compress GLBs |

---

## 5. Technical design end-to-end

### 5.1 Architecture

```mermaid
flowchart TB
  subgraph App["Expo React Native App"]
    RNUI[RN Chrome: sheets bridge / permissions later]
    WV[WebView: Three.js + React overlay]
    SaveNative[MMKV / AsyncStorage single save]
  end

  subgraph WebBundle["Three.js bundle"]
    Input[Diet / Food mock / Health mock]
    Attr[AttributeVector merge]
    Sim[Sim Engine Worker]
    Scene[Three Scene: Sphere + GLB agents]
    Insights[Insights + Charts]
    SaveWV[Autosave serializer]
  end

  RNUI <--> WV
  Input --> Attr --> Sim
  Sim --> Scene
  Sim --> Insights
  Sim --> SaveWV --> SaveNative

  Packs[GLB low-poly animated packs] --> Scene
  Config[JSON balance / species defs] --> Sim
```

### 5.2 Domain model

```mermaid
classDiagram
  class GameSession {
    uint worldSeed
    float simTime
    AttributeVector attributes
    EcosystemState state
    InsightLog insights
  }
  class AttributeVector {
    float landIntensity
    float waterDemand
    float trophicPressure
    float pollution
    float recovery
    float energy
  }
  class EcosystemState {
    Map speciesId PopulationStock
    LandCover cover
  }
  class PopulationStock {
    float count
    float hunger
    float birthRate
    float deathRate
  }
  class LandCover {
    float forestArea
    float treeArea
    float waterArea
    float dirtArea
    float lavaArea
    float flowerArea
  }
  class AgentView {
    string speciesId
    AnimationState anim
    Vector3 localPos
  }
  GameSession --> AttributeVector
  GameSession --> EcosystemState
  EcosystemState --> PopulationStock
  EcosystemState --> LandCover
  EcosystemState --> AgentView : spawns capped views
```

### 5.3 Simulation engine

**Tick (fixed dt):**

1. Merge attribute providers → `AttributeVector`.  
2. Update land-cover targets from attributes; integrate cover areas.  
3. For each species: compute food intake from prey/plants stocks; update hunger; apply birth/death; clamp to carrying capacity (habitat-dependent).  
4. Predator–prey coupling (Lotka–Volterra–inspired discrete steps or simpler ratio rules — prefer explainable).  
5. Emit time-series samples for charts; threshold insights.  
6. Sync **AgentView** count/animations to stocks (pool instances).

**Cascades:** documented in balance JSON (who eats whom matrix).

### 5.4 Rendering pipeline

| Concern | Approach |
|---|---|
| Planet | Large `SphereGeometry` or icosphere; texture/vertex color biomes **or** instanced surface props |
| Placement | Spherical UV / local tangent frames |
| Agents | `GLTFLoader` + `AnimationMixer`; instancing where possible; **pool** by species |
| LOD / budget | Cap visible agents (e.g. 40–80 total); impostors/hide beyond distance; lower pixel ratio on Low quality |
| Camera | Rig above surface; yaw/pitch limits so view stays “flat patch” |
| Perf | Draco/meshopt GLBs; shared materials; shadow toggle |

### 5.5 Data flow

```text
Diet UI / Food mock / Health mock
  → AttributeVector
  → Sim worker tick
  → EcosystemState + time series
  → Three.js visual sync + Insights charts
  → debounced autosave (single blob)
```

### 5.6 Persistence — **single autosave**

- **Exactly one** `GameSession` per install/device.  
- Autosave every N seconds + on attribute apply + on `AppState` background.  
- On launch: always load that session (or create new on first run).  
- **No** slot UI. Optional later: “Reset world” in settings (destructive).  
- Schema includes `saveVersion` for migrations.

### 5.7 Folder / module layout (greenfield)

```text
EcoBite/
  README.md
  apps/
    mobile/                 # Expo RN shell (WebView, native save bridge, EAS)
    web-world/              # Three.js + React overlay (loaded by WebView)
  packages/
    sim/                    # pure TS ecosystem engine + tests
    attributes/             # AttributeVector, Diet/Random/Food/Health providers
    save/                   # serialize/deserialize GameSession
    config/                 # species, diet, balance JSON
  assets/
    models/                 # GLB low-poly animated
    textures/
  docs/                     # optional mirror
  .github/workflows/
```

### 5.8 Phased roadmap

| Milestone | Shippable increment |
|---|---|
| **M0** | Monorepo: Expo app + WebView loads hello Three sphere; TS; CI lint/test |
| **M1** | Sphere camera “flat patch”; land color regions (forest/water/dirt/lava); autosave stub |
| **M2** | `packages/sim` food web + Vitest; debug overlays; charts data API |
| **M3** | GLB animals/plants animated; agent pooling; diversity pass |
| **M4** | Diet + Food mock + Health mock → attributes; insights UI with counts/areas/charts |
| **M5** | Onboarding, settings, perf tiers, internal TestFlight / Play track |
| **M6 (P1)** | On-device food model provider; HealthKit / Health Connect provider (swap flags) |

---

## 6. Decision log

| Decision | Recommended default | Alternatives | Notes |
|---|---|---|---|
| Platform | Mobile iOS + Android | Web-first | Benny |
| 3D engine MVP | **Three.js** | Unity, Godot | **Unity demoted** |
| Mobile shell | **Expo + WebView** | Capacitor; expo-gl | Revisit on perf |
| Saves | **Single constant autosave** | Multi slots | Benny |
| Art style | Low-poly **animated** GLB | Static meshes | Anims required |
| World | Large sphere, flat-looking patch | Flat plane; tiny marble | Benny |
| Blender | **Optional for MVP** if packs cover needs | Required for custom IP | See §4.2 |
| Food / Health MVP | **UI real, values random** | Hide until P1 | Swap via providers |
| Sim | Full food web stocks + agent views | Aesthetic-only | P0 |
| Insights | Counts, areas, growth charts | HUD-only | P0 |
| Multiplayer | No | — | Later |
| Ads | No in MVP | AdMob later | |
| Language | English only | — | |
| Name | EcoBite | — | Canonical; keep README/docs consistent |

---

## 7. Assumptions checklist

- [ ] Expo + WebView default accepted (or Benny picks Capacitor / expo-gl).  
- [ ] Animated GLB asset packs acceptable for MVP look.  
- [ ] Single save with optional Reset is OK (no slots).  
- [ ] Mock food/health may use placeholder imagery without real camera/Health permissions.  
- [ ] Aggregate population sim + capped animated agents meets “full ecosystem” bar.  
- [ ] English-only, no ads, single player confirmed.  

---

## 8. Next actions

1. Resolve remaining Q1–Q5 (name, age, shell confirm, asset source, devices).  
2. Bootstrap monorepo M0.  
3. Greybox sphere + camera ratio; lock “flat read.”  
4. Acquire/license first animated GLB set matching species list.  
5. Implement `packages/sim` + RandomAttributeProvider before heavy polish.

---

*Source of truth: Agent Store `docs/ecobite-prd-and-tech-design.md`. No Unity MVP. Prefer this path over in-repo docs unless Benny wants a mirror commit.*
