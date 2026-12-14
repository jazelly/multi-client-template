# Owns the Vercel projects and their build settings.
# Environment variables stay with `vertile-iac env` so secret values never
# enter Terraform state. See infra/README.md for the ownership table.

resource "vercel_project" "web" {
  name             = "${var.name_prefix}-web${var.name_suffix}"
  framework        = "vite"
  root_directory   = "apps/web"
  build_command    = "pnpm build"
  output_directory = "dist"
  node_version     = var.node_version
}

resource "vercel_project" "server" {
  count          = var.deploy_server ? 1 : 0
  name           = "${var.name_prefix}-server${var.name_suffix}"
  framework      = "hono"
  root_directory = "apps/server"
  node_version   = var.node_version
}

moved {
  from = vercel_project.server
  to   = vercel_project.server[0]
}
