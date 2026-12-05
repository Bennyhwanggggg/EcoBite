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
- **On-device food recognition** — `mobile/src/ui/sheets/FoodSheet.tsx` calls `mobile/src/adapters/foodScanAdapter.ts`, which classifies photo bytes with the bundled Food-101 model in `mobile/assets/models/food101/`. No image upload, nutrition API, or API key.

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
- **Image upload or nutrition analysis service:** no image upload endpoint, object bucket, cloud ML API, nutrition database API, or API key is configured. Meal recognition runs on device from `mobile/assets/models/food101/`.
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

Meal photos are recognized **on device**. The app does not upload an image, call a backend, or use an API key.

### Files involved

- `mobile/src/ui/sheets/FoodSheet.tsx` — shutter calls `startScan('camera')`, "Pick Meal Photo" calls `startScan('library')`, and "Scan Sample Meal" calls `startScan('sample')`.
- `mobile/src/adapters/foodScanAdapter.ts` — asks for the existing camera or library permission, reads image bytes, and maps a recognized Food-101 class through `dietToAttributes`. A model failure or confidence below 0.30 returns one neutral meal estimate. That estimate does not hash the URI.
- `mobile/src/foodRecognition/` — JPEG decode, 224×224 preprocess, and the TypeScript MobileNetV2 runtime.
- `mobile/assets/models/food101/food101-mobilenet-v2.bin` — Apache-2.0 quantized weights, about 2.3 MiB. See `NOTICE.md` in that folder.
- `mobile/src/state/useGameController.ts` — still blends the resulting `AttributeVector` into the local world and autosave. Nothing leaves the device.

Sample Meal Scan is still a no-photo simulation. It is labeled as a sample in the sheet and does not pretend to be recognition.

### Whether the image leaves the device

No. `expo-image-picker` selects a local photo, `expo-image-manipulator` resizes it on device, and the bundled model reads those pixels. There is no `fetch`, upload client, object bucket, nutrition API, or cloud inference step.

### Backend/cloud/API keys used

None for food recognition. Terraform should not add a food-recognition function, bucket, or secret for the current app. If a later product decision moves recognition to the cloud, update this inventory before adding provider resources.

### Attributes produced

A confident class becomes diet shares (plants, meat, dairy, seafood, processed) and then the existing `AttributeVector` (`landIntensity`, `waterDemand`, `trophicPressure`, `pollution`, `recovery`, `energy`). Chips include the dish name plus the food groups that drive those shares. The neutral fallback uses the balanced diet preset and the chip `Unrecognized meal`.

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
