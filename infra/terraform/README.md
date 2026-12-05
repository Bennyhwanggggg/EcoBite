# EcoBite Terraform

This scaffold gives EcoBite a safe Terraform starting point for cloud resources that are actually declared by the repository today.

EcoBite is currently a **mobile-only Expo app**. The repo does not declare a hosted web app, backend, database, Netlify site, or production cloud account. This Terraform root therefore stays focused on GitHub repository operations and is empty-by-default: a fresh plan should not create, update, or delete production resources.

## Current-state inventory

### Confirmed from repo config

| Surface | Evidence | Terraform stance |
| --- | --- | --- |
| GitHub Actions CI | `.github/workflows/mobile-ci.yml` runs mobile install, world build, lint, typecheck, unit, fuzz, and journey tests. | Workflow files are already managed as code in git, not Terraform. |
| GitHub Actions agent-context updater | `.github/workflows/agent-context-update.yml` runs after merged PRs and can use optional LLM secrets. | Workflow file is git-managed. Optional non-secret repository variables can be added here later. |
| GitHub Actions automatic token | `secrets.GITHUB_TOKEN` is referenced by the updater workflow. | GitHub creates this automatically; do not manage it with Terraform. |
| Optional GitHub Actions secrets | `AGENT_CONTEXT_OPENAI_API_KEY` and `OPENAI_API_KEY` are referenced in `.github/workflows/agent-context-update.yml`. | Likely external repo secrets. Do not store secret values in Terraform state unless Benny explicitly accepts that state-management risk. |
| Expo mobile app config | `mobile/app.json` declares the Expo app name, slug, scheme, bundle identifier, and Android package. | App identity lives in Expo config. EAS cloud resources are not declared in Terraform. |
| Mobile-only local Three.js world | `mobile/README.md` and `docs/development.md` describe an embedded local world bundle. | No cloud resource to manage. |
| On-device food recognition | `mobile/src/ui/sheets/FoodSheet.tsx` calls `mobile/src/adapters/foodScanAdapter.ts`, which classifies local photo bytes with `mobile/assets/models/food101/`. | No upload, backend, storage, nutrition API, or secret to manage. |

### Likely external but not confirmable without account access

| Surface | Why it is likely | What Benny must confirm |
| --- | --- | --- |
| GitHub repository settings / branch protection | The repo exists and has workflows, but settings are not represented in code. | Whether Terraform should import and manage repo settings or leave them in GitHub UI. |
| GitHub Actions secrets | Optional workflow secret names are referenced, but values/existence cannot be inspected from the repo. | Which secrets exist, who owns them, and whether they remain manually managed. |
| Expo/EAS project, builds, updates, and credentials | The app is Expo-based and docs name EAS as the future store-build path. No `eas.json` or EAS project ID is checked in. | Expo account owner, project ID, EAS profiles, credentials owner, and whether any EAS resources already exist. |
| Apple Developer / App Store Connect app | Future iOS distribution needs it, but there is no account or store config here. | Team ID, bundle ID ownership, signing approach, and manual vs automated release workflow. |
| Google Play Console app | Future Android distribution needs it, but there is no account or store config here. | Package ownership, signing key custody, service account policy, and release workflow. |

### Absent from the repo

The audit found no active repo declaration for:

- Netlify config or resources: no `netlify.toml`, `_redirects`, `_headers`, `netlify/` functions, Netlify env vars, Image CDN, Identity, Database, Blobs, or deploy setup.
- Web hosting for EcoBite as a product surface.
- Backend/API service.
- Database.
- Object or file storage.
- Serverless functions.
- Image upload or nutrition analysis service.
- Custom domains or DNS records.
- Analytics provider.
- Checked-in `.env` files or required local API keys.

## Netlify audit result

Netlify appears to be a stale/irrelevant assumption for this repository. EcoBite is mobile-only, and the repo has no active Netlify build, hosting, redirects, functions, environment variables, Image CDN, Identity, Database, Blobs, or deploy configuration. The mobile app does not require Netlify today, so this scaffold intentionally includes **no Netlify provider or resources**.

If a future PR adds a concrete Netlify surface, add it to the inventory first and then decide whether Terraform is the right management path.

## What this Terraform root manages today

By default, nothing is created.

The only resource type scaffolded today is optional management of **non-secret** GitHub Actions repository variables:

```hcl
manage_github_actions_variables = true
github_actions_variables = {
  EXAMPLE_NON_SECRET = "value"
}
```

This is intentionally narrow because the repo currently confirms GitHub Actions workflows but does not confirm any cloud account IDs, deploy targets, or non-secret repo variables.

## What this Terraform root does not manage

- **GitHub Actions workflow YAML:** keep managing these files in git.
- **GitHub Actions secrets:** avoid putting secret values into Terraform state. Prefer GitHub UI/CLI, organization secret policy, or a secrets manager integration. If Terraform-managed secrets become necessary, first move state to an encrypted remote backend with access controls and document the rotation path.
- **Expo/EAS:** there is no checked-in `eas.json`, EAS project ID, or official Terraform provider surface in this repo. Manage EAS with `npx eas-cli@latest`, the Expo dashboard, and documented account controls until there is a concrete, supported Terraform path.
- **Apple/Google store records:** manage in App Store Connect and Google Play Console until release automation is explicitly introduced.
- **Netlify:** not used by this mobile-only repo today.
- **Backend/API/database/storage/functions/domains/analytics:** absent from repo config today.
- **Food image analysis:** the current flow is local and simulated. It uses no on-device model, image bytes, backend, API key, or nutrition database. Mock `camera` / `library` URIs are hashed into deterministic random seeds, then `RandomAttributeProvider('food')` rolls app-side attributes. A real image-to-nutrition pipeline would need a product decision on on-device vs cloud inference, plus any selected API/functions/server, temporary image storage, nutrition/ML provider credentials, privacy/data-retention controls, and monitoring before Terraform can honestly manage those resources.

## Prerequisites for local validation

- Terraform 1.6 or newer.
- No provider credentials are needed for `terraform fmt` or `terraform validate`.
- For planning real GitHub changes later, set a GitHub token outside the repo:

```bash
export GITHUB_TOKEN="..."
```

Use a token with the minimum repository permissions needed for the specific resource being planned. Do not commit tokens or real `*.tfvars` files.

## Safe local commands

Run from the repository root:

```bash
terraform -chdir=infra/terraform init -backend=false
terraform -chdir=infra/terraform fmt -check -recursive
terraform -chdir=infra/terraform validate
```

For a dry plan that should be empty by default:

```bash
cp infra/terraform/envs/dev.tfvars.example infra/terraform/envs/dev.tfvars
terraform -chdir=infra/terraform plan -var-file=envs/dev.tfvars
```

Do not run `terraform apply` against production unless Benny has confirmed credentials, imports, state storage, and expected changes.

## Import and adoption checklist

Before Terraform manages any existing GitHub resource:

1. Confirm the resource owner, desired source of truth, and rollback path.
2. Move state to an encrypted shared backend if more than one person will operate it.
3. Add the matching Terraform resource with safe defaults.
4. Import the existing remote resource.
5. Run `terraform plan` and require a no-op or intentionally reviewed diff.
6. Only then enable the relevant management flag in `*.tfvars`.

Example import pattern for a future non-secret repository variable:

```bash
terraform -chdir=infra/terraform import \
  'github_actions_variable.repository["EXAMPLE_NON_SECRET"]' \
  EcoBite:EXAMPLE_NON_SECRET
```

Keep secrets out of import examples unless state security and value sourcing have been explicitly designed.
