output "vercel_project_ids" {
  description = "Projects managed by this state, keyed by app."
  value       = var.manage_vercel_projects ? module.vercel_projects[0].project_ids : null
}

output "tunnel_id" {
  description = "Connector ID only. Get its token from Cloudflare outside Terraform."
  value       = one(module.cloudflare_tunnel[*].id)
}
