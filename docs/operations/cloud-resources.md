# EcoBite cloud resources and Terraform guide

EcoBite is currently a **mobile-only Expo app**. This audit did not find an active hosted web app, backend/API service, database, Netlify site, analytics provider, domain, or checked-in environment-variable setup.

Terraform scaffolding lives in [`infra/terraform/`](../../infra/terraform/). It is intentionally narrow and empty-by-default so it can be formatted and validated without secrets and without touching production.

## Current-state inventory

### Resources confirmed from repo config

- **GitHub Actions: mobile CI** — `.github/workflows/mobile-ci.yml` runs dependency install, embedded world build, lint, typecheck, unit tests, fuzz tests, and journey tests for mobile paths.
- **GitHub Actions: agent-context updater** — `.github/workflows/agent-context-update.yml` updates agent changelog/component notes after merged PRs.
- **GitHub automatic workflow token** — `secrets.GITHUB_TOKEN` is referenced by the updater workflow and is supplied by GitHub, not by repo secrets.
- **Optional GitHub Actions secret names** — `AGENT_CONTEXT_OPENAI_API_KEY` and `OPENAI_API_KEY` are referenced by the updater workflow for optional LLM summaries.
- **Expo app config** — `mobile/app.json` declares app identity (`EcoBite`, `ecobite`, `com.ecobite.app`) and mobile assets/plugins.
- **Local mobile world bundle** — `mobile/README.md` and `docs/development.md` document the embedded Three.js world used by the mobile app.
- **Mock food image flow** — `mobile/src/ui/sheets/FoodSheet.tsx` calls `mobile/src/adapters/foodScanAdapter.ts`, which creates mock local URIs and simulated food attributes.

### Resources likely external but not confirmable without account access

- **GitHub repository settings and branch protection** may exist in GitHub UI but are not represented in repo config.
- **GitHub Actions repository secrets** may exist for the optional updater keys, but secret existence/values are not visible from the repo.
- **Expo/EAS project, builds, updates, and credentials** are likely future or external because the app is Expo-based, but there is no checked-in `eas.json`, EAS project ID, or EAS account binding.
- **Apple Developer / App Store Connect app** may be needed for iOS release but is not represented here.
- **Google Play Console app** may be needed for Android release but is not represented here.

### Resources absent from the repo

- **Netlify:** no `netlify.toml`, `_redirects`, `_headers`, `netlify/` functions, Netlify env vars, Image CDN, Identity, Database, Blobs, or deploy setup.
- **Web hosting:** no product web deployment is declared; Expo/browser URLs are development tooling only.
- **Backend/API:** no server, API routes, services, functions, or backend deploy config.
- **Database/storage:** no database migrations, object storage config, buckets, or persistence service; MVP persistence is local autosave.
- **Image upload or nutrition analysis service:** no image upload endpoint, object bucket, ML model API, nutrition database API, or API key is configured.
- **Domains/DNS:** no custom domain or DNS config.
- **Analytics:** no analytics SDK/provider config found.
- **Required env vars:** no checked-in `.env` file and `docs/development.md` says no required API keys for local development.
- **Secrets:** no secrets are committed; mobile `.gitignore` excludes local env files and signing artifacts.

## Netlify decision

Netlify is not currently used by this repo. It appears to be a stale or irrelevant assumption for EcoBite at this stage.

The mobile app does not require Netlify today, and Terraform should not include Netlify providers or resources unless a future change adds a concrete Netlify surface such as hosting, redirects, functions, environment variables, Image CDN, Identity, Database, Blobs, or deploy configuration.

## Terraform scope today

The Terraform root currently provides:

- GitHub provider configuration for the `Bennyhwanggggg/EcoBite` repository.
- Optional, disabled-by-default management of **non-secret** GitHub Actions repository variables.
- Example dev/prod tfvars files that keep management disabled until Benny confirms credentials, imports, and state storage.

Terraform does **not** manage workflow YAML, GitHub Actions secrets, Expo/EAS, Apple/Google store records, Netlify, backend/API, database, storage, functions, domains, or analytics today.

## Food image flow today

Benny's current "food image" path is a local MVP simulation. It does not upload an image, read real image bytes, call a backend, or use an API key.

### Files and functions involved

- `mobile/src/ui/sheets/FoodSheet.tsx`
  - `FoodSheet` renders the "What you ate" bottom sheet.
  - `startScan(source)` calls `runFoodScanSafely(adapter, source, { seed })`.
  - The shutter button calls `startScan('camera')`.
  - "Pick Photo (Simulated)" calls `startScan('library')`.
  - "Scan Sample Meal" calls `startScan('sample')`.
  - On success, "Apply to Today" calls `onApply(attrs, chips)`.
- `mobile/src/adapters/foodScanAdapter.ts`
  - `createDefaultFoodScanAdapter()` builds the default mock adapter.
  - `captureCamera()` creates a synthetic URI like `ecobite-mock://camera/meal-123456.jpg`.
  - `pickFromLibrary()` creates a synthetic URI like `ecobite-mock://library/plate-123456.jpg`.
  - `analyzeUri(uri, source, seed)` validates the URI string, hashes it with `hashStringToSeed`, and returns a simulated scan result.
  - `buildSimulatedScanResult(seed, source, uri)` uses `RandomAttributeProvider('food', seed)` plus `randomFoodChips(seed)`.
  - `runFoodScanSafely()` catches adapter errors and sanitizes attributes/chips so the UI never receives malformed output.
- `mobile/src/attributes/random.ts`
  - `RandomAttributeProvider('food')` produces the mock food attribute vector.
  - `randomFoodChips()` selects 2-4 labels from a fixed local pool.
  - `formatAttributeLabel()` formats attribute names in the sheet.
- `mobile/src/attributes/types.ts`
  - Defines the `AttributeVector` fields used by the food scan result.
- `mobile/src/state/useGameController.ts`
  - `applyMockAttributes(attrs, 'food')` blends food attributes into the current world attributes.
  - `pushAttributes(..., source: 'food')` posts `shell:setAttributes` to the embedded world and persists the local autosave.
  - `scanFood()` exists for controller/test flows and can auto-apply results.
- `mobile/src/app/index.tsx`
  - Wires `FoodSheet.onApply` to `applyMockAttributes(attrs, 'food')`.
- `mobile/src/__tests__/journeys/mobileUserJourneys.test.tsx`
  - Covers permission denied, canceled picker, corrupt/error fallback, successful scan, and apply behavior using a controlled test adapter.

### Whether the image leaves the device/local app

No. In the default app path there is no real image selection or capture yet:

- no `expo-image-picker`, camera module, upload client, `fetch`, `FormData`, nutrition SDK, or image-analysis API is used in the food scan adapter;
- `camera` and `library` sources create `ecobite-mock://...jpg` strings, not real image files;
- `analyzeUri()` validates and hashes the URI string only;
- the generated attributes are sent to the local embedded world and local autosave path.

There is also no on-device food-recognition model. The adapter does not load TensorFlow Lite, Core ML, ML Kit, Vision, ONNX, or any bundled model file. The "scan" is app-side mock logic.

### Backend/cloud/API keys used

None. The food image flow uses local TypeScript code only. There is no backend, storage bucket, function, ML API, nutrition API, or required environment variable for food scans today.

### Attributes produced

Successful scans produce:

- `attrs: AttributeVector`
  - `landIntensity`
  - `waterDemand`
  - `trophicPressure`
  - `pollution`
  - `recovery`
  - `energy`
- `chips: string[]` from a local food-label pool:
  - `Leafy greens`
  - `Whole grains`
  - `Legumes`
  - `Dairy`
  - `Poultry`
  - `Red meat`
  - `Fish`
  - `Fruit`
  - `Processed snack`
  - `Nuts`
- `source: 'sample' | 'camera' | 'library'`
- optional `uri` containing the mock URI string

The UI also derives display-only estimates from the attributes:

- estimated calories: `360 + energy * 340`
- estimated protein: `12 + trophicPressure * 24`
- estimated fiber: `6 + recovery * 16`
- recovery index percentage: `recovery * 100`

### Exact mock inference/mapping logic

The current implementation is **not static** and **not image-byte derived**. It is deterministic/randomized mock data:

1. `FoodSheet.startScan(source)` calls `runFoodScanSafely()` with a seed based on `Date.now() + reqId * 31`.
2. For `source === 'sample'`, `scanSample(seed)` passes that seed straight to `buildSimulatedScanResult(seed, 'sample')`.
3. For `source === 'camera'`, `captureCamera(seed)`:
   - creates a Mulberry32 RNG with `createRng(seed)`;
   - builds a synthetic URI: `ecobite-mock://camera/meal-${Math.floor(rng() * 1_000_000)}.jpg`;
   - sends that URI to `analyzeUri(mockUri, 'camera', seed)`.
4. For `source === 'library'`, `pickFromLibrary(seed)`:
   - creates a Mulberry32 RNG with `createRng(seed ^ 0x55aa_1234)`;
   - builds a synthetic URI: `ecobite-mock://library/plate-${Math.floor(rng() * 1_000_000)}.jpg`;
   - sends that URI to `analyzeUri(mockUri, 'library', seed)`.
5. `analyzeUri(uri, source, seed)`:
   - validates that the string is 8-2048 chars, has no control characters, does not contain `corrupt`, `invalid`, `broken`, or `truncated`, and matches an allowed URI scheme (`file`, `content`, `ph`, `assets-library`, `data`, or `ecobite-mock`);
   - hashes `uri.trim()` into a numeric seed with `hashStringToSeed()`, starting from `(fallbackSeed >>> 0) ^ 0x811c9dc5`, XORing each character code, and multiplying by `0x01000193`.
6. `buildSimulatedScanResult(resolvedSeed, source, uri)`:
   - converts the seed to an unsigned 32-bit `safeSeed` or falls back to `0xf00d_a11e`;
   - creates `new RandomAttributeProvider('food', safeSeed)`;
   - calls `provider.reroll()` and clamps/merges the result over `DEFAULT_ATTRIBUTES`;
   - calls `randomFoodChips(safeSeed)`.
7. `RandomAttributeProvider('food')` rolls these ranges using the seeded Mulberry32 RNG:
   - `landIntensity`: `0.2 + r() * 0.6`
   - `waterDemand`: `0.15 + r() * 0.55`
   - `trophicPressure`: `0.1 + r() * 0.7`
   - `pollution`: `0.05 + r() * 0.5`
   - `recovery`: `0.1 + r() * 0.7`
   - `energy`: `0.2 + r() * 0.5`
   - each value is clamped to `[0, 1]`.
8. `randomFoodChips(safeSeed)` uses the same seeded RNG style to pick 2-4 labels from the local fixed food-label pool.
9. `runFoodScanSafely()` sanitizes the outcome again by clamp-merging attributes with `DEFAULT_ATTRIBUTES`, limiting chips to six non-empty strings, and substituting random chips if none are returned.

So: same seed/URI string means the same attributes and chips; different time seeds or generated mock URIs produce different-looking mock results. No model, API, nutrition database, EXIF, pixels, or image bytes participate in the calculation.

### What a real image-to-nutrition pipeline would need

A real pipeline would be a product and infrastructure expansion, not a Terraform resource that exists today. It would require decisions about:

1. **On-device vs cloud inference** — on-device keeps images local but needs a packaged model and mobile performance budget; cloud inference requires upload, auth, storage/privacy controls, and network fallback.
2. **Image capture/selection** — likely Expo image/camera permissions, file-size bounds, HEIC/JPEG handling, and user consent copy.
3. **Nutrition/food recognition source** — ML model, third-party food-recognition API, nutrition database, or a hybrid.
4. **Backend contract if cloud-based** — upload endpoint, signed URLs or direct upload, result schema, retries, rate limiting, and abuse protection.
5. **Cloud resources if cloud-based** — API/functions or server, object storage for temporary images if needed, secret manager/API keys, monitoring/logging, data retention/deletion policy, and possibly a database for audit/history.
6. **Mobile safety** — offline fallback to the current mock/sample scan, transparent "estimated" copy, and no clinical nutrition claims.

Terraform scope should stay unchanged until those choices are made. If Benny chooses a cloud pipeline later, the Terraform inventory should be updated to include the selected provider, storage, API/function layer, secrets handling, and import/state plan.

## Safe operating guide

From the repository root:

```bash
terraform -chdir=infra/terraform init -backend=false
terraform -chdir=infra/terraform fmt -check -recursive
terraform -chdir=infra/terraform validate
```

For a dry local plan:

```bash
cp infra/terraform/envs/dev.tfvars.example infra/terraform/envs/dev.tfvars
terraform -chdir=infra/terraform plan -var-file=envs/dev.tfvars
```

Do not run `terraform apply` against production until Benny confirms:

1. the cloud account owner and desired source of truth;
2. provider credentials and least-privilege permissions;
3. encrypted shared state storage;
4. imports for any existing resources;
5. a reviewed plan showing only expected changes.

Keep secrets in GitHub Actions, Expo/EAS, Apple, Google, or a dedicated secret manager rather than in committed files or unprotected Terraform state.
