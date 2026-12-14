output "project_ids" {
  description = "Vercel project IDs keyed by app key in iac.json."
  value = merge(
    { web = vercel_project.web.id },
    { for project in vercel_project.server : "server" => project.id }
  )
}
