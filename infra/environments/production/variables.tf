variable "vercel_team" {
  default     = null
  description = "Vercel team slug or ID that owns the projects."
  type        = string
}

variable "name_prefix" {
  description = "Prefix for resource names. Rename together with iac.json apps[].name."
  type        = string
  default     = "multi-client-template"
}

# variable "google_project_id" {
#   description = "Google Cloud project that holds the Maps API key."
#   type        = string
# }

variable "manage_vercel_projects" {
  description = "Manage Vercel projects. Disable for a Lima-only installation."
  type        = bool
  default     = true
}

variable "tunnel" {
  description = "Cloudflare route to Lima. Leave null to run the API on Vercel."
  type = object({
    account_id = string
    zone_id    = string
    hostname   = string
  })
  default = null
}
