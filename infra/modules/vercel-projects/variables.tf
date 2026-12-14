variable "name_prefix" {
  description = "Prefix for every Vercel project name, for example multi-client-template."
  type        = string
}

variable "name_suffix" {
  description = "Optional suffix, for example -staging when an environment needs its own projects."
  type        = string
  default     = ""
}

variable "node_version" {
  description = "Node.js version used by Vercel builds and functions."
  type        = string
  default     = "24.x"
}

variable "deploy_server" {
  description = "Create the Hono project when Lima is not serving the API."
  type        = bool
}
