# Credentials come from the environment, never from variables or state:
#   VERCEL_API_TOKEN   <- credential slot "vercel-api-token" (see infra/README.md)
provider "vercel" {
  team = var.vercel_team
}

module "vercel_projects" {
  count  = var.manage_vercel_projects ? 1 : 0
  source = "../../modules/vercel-projects"

  name_prefix   = var.name_prefix
  deploy_server = var.tunnel == null
}

# --- Google Cloud example (Maps API key) ----------------------------------
# OAuth consent screen, OAuth clients and redirect URIs are NOT supported by
# the google provider; keep them in docs/operations/manual-config.md.
#
# provider "google" {
#   project = var.google_project_id
# }
#
# resource "google_project_service" "maps_js" {
#   service            = "maps-backend.googleapis.com"
#   disable_on_destroy = false
# }
#
# resource "google_apikeys_key" "maps_browser" {
#   name         = "${var.name_prefix}-maps-browser"
#   display_name = "${var.name_prefix} Maps (browser)"
#
#   restrictions {
#     browser_key_restrictions {
#       allowed_referrers = ["https://app.example.com/*"]
#     }
#     api_targets {
#       service = "maps-backend.googleapis.com"
#     }
#   }
# }

# A tunnel serves the complete app unless Vercel hosts the web client.
module "cloudflare_tunnel" {
  count    = var.tunnel == null ? 0 : 1
  source   = "../../modules/cloudflare-tunnel"
  tunnel   = var.tunnel
  api_only = var.manage_vercel_projects
}

# Preserve the project addresses when enabling optional hosting.
moved {
  from = module.vercel_projects
  to   = module.vercel_projects[0]
}
