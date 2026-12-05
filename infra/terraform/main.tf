locals {
  cloud_resource_inventory = {
    confirmed_from_repo = [
      "GitHub Actions workflow: .github/workflows/mobile-ci.yml",
      "GitHub Actions workflow: .github/workflows/agent-context-update.yml",
      "Expo app config: mobile/app.json",
      "Mobile-only Expo/React Native app with local embedded Three.js world",
      "Mock local food image flow in mobile/src/adapters/foodScanAdapter.ts",
    ]

    likely_external_unconfirmed = [
      "GitHub repository settings and branch protection",
      "GitHub Actions repository secrets referenced by the agent-context workflow: AGENT_CONTEXT_OPENAI_API_KEY and OPENAI_API_KEY",
      "Expo/EAS account, project, builds, updates, and store credentials once Benny configures them outside this repo",
      "Apple Developer and Google Play Console records for future mobile releases",
    ]

    absent_from_repo = [
      "Netlify site/config",
      "Backend/API service",
      "Database",
      "Object/file storage",
      "Serverless functions",
      "Image upload or nutrition analysis service",
      "Custom domains/DNS",
      "Analytics provider",
      "Checked-in .env files or required local API keys",
    ]
  }
}

resource "github_actions_variable" "repository" {
  for_each = var.manage_github_actions_variables ? var.github_actions_variables : {}

  repository    = var.github_repository
  variable_name = each.key
  value         = each.value
}
