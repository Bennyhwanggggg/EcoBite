output "cloud_resource_inventory" {
  description = "Current cloud/deploy resource inventory based on repository-declared configuration."
  value       = local.cloud_resource_inventory
}

output "managed_github_actions_variables" {
  description = "Names of non-secret GitHub Actions repository variables managed by this Terraform root."
  value       = keys(github_actions_variable.repository)
}
