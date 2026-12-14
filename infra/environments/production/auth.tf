# Optional non-secret input in auth.auto.tfvars.json. The shared module validates the shape.
variable "auth" {
  type    = any
  default = null
}

module "vertile_auth" {
  count       = var.auth == null ? 0 : 1
  source      = "../../modules/vertile-auth"
  environment = "production"
  auth        = var.auth
}

# Only attach explicitly requested domains to projects managed in this state.
resource "vercel_project_domain" "auth" {
  for_each = try(var.auth.attach_vercel_domains, false) && var.manage_vercel_projects ? merge(
    { web = var.auth.web_origin }, var.tunnel == null ? { server = var.auth.api_origin } : {}
  ) : {}
  domain     = trimprefix(each.value, "https://")
  project_id = module.vercel_projects[0].project_ids[each.key]
}

output "vertile_auth" {
  description = "Application env and registration details for the Vertile issuer. Contains no credentials."
  value       = one(module.vertile_auth[*].settings)
  precondition {
    condition = var.auth == null ? true : (
      (!var.manage_vercel_projects || var.auth.web_origin != var.auth.api_origin) &&
      (var.tunnel == null ? true : var.auth.api_origin == "https://${var.tunnel.hostname}" && (var.manage_vercel_projects || var.auth.web_origin == var.auth.api_origin))
    )
    error_message = "Vercel web needs a separate API origin. Match the API to the tunnel hostname and use that same origin for Lima-only hosting."
  }
}
