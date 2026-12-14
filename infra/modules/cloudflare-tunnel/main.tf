terraform {
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.29"
    }
  }
}

variable "tunnel" {
  type = object({
    account_id = string
    zone_id    = string
    hostname   = string
  })
}

variable "api_only" {
  type = bool
}

resource "cloudflare_zero_trust_tunnel_cloudflared" "app" {
  account_id = var.tunnel.account_id
  name       = var.tunnel.hostname
  config_src = "cloudflare"
}

resource "cloudflare_zero_trust_tunnel_cloudflared_config" "app" {
  account_id = var.tunnel.account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.app.id
  config = {
    ingress = [
      {
        hostname = var.tunnel.hostname
        path     = var.api_only ? "^/api/.*" : null
        service  = "http://app:3100"
      },
      { service = "http_status:404" }
    ]
  }
}

resource "cloudflare_dns_record" "app" {
  zone_id = var.tunnel.zone_id
  name    = var.tunnel.hostname
  type    = "CNAME"
  content = "${cloudflare_zero_trust_tunnel_cloudflared.app.id}.cfargotunnel.com"
  proxied = true
  ttl     = 1
}

output "id" {
  value = cloudflare_zero_trust_tunnel_cloudflared.app.id
}
