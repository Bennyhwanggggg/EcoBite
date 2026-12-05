variable "github_owner" {
  description = "GitHub owner or organization for this repository."
  type        = string
  default     = "Bennyhwanggggg"
}

variable "github_repository" {
  description = "GitHub repository name for EcoBite."
  type        = string
  default     = "EcoBite"
}

variable "manage_github_actions_variables" {
  description = "Set true only after GitHub provider credentials and import/review steps are complete."
  type        = bool
  default     = false
}

variable "github_actions_variables" {
  description = "Non-secret GitHub Actions repository variables to manage. Do not place secret values here."
  type        = map(string)
  default     = {}
}
