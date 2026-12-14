# A provider-free description of one environment. No issuer or application secrets.
variable "environment" {
  type = string
}

variable "auth" {
  type = object({
    web_origin = string
    api_origin = string
    products = map(object({
      name          = string
      issuer        = string
      audience      = optional(string)
      callback      = optional(string)
      web_client_id = string
      secret_env    = optional(string)
      providers     = optional(set(string), ["email", "google"])
      signup        = optional(string, "open")
      mobile = optional(object({
        client_id  = string
        scheme     = string
        web_origin = optional(string)
      }))
    }))
  })

  validation {
    condition = alltrue([for origin in concat([var.auth.web_origin, var.auth.api_origin],
      [for p in var.auth.products : p.issuer],
      [for p in var.auth.products : p.audience if p.audience != null],
      [for p in var.auth.products : p.mobile.web_origin if try(p.mobile.web_origin, null) != null]) :
      can(regex("^https://[a-z0-9][a-z0-9.-]*[a-z0-9]$", origin))
    ])
    error_message = "Use HTTPS origins without paths, credentials, ports or trailing slashes."
  }

  validation {
    condition = length(var.auth.products) > 0 && alltrue([
      for id, p in var.auth.products :
      id != "local" && (p.callback == null || contains([
        "${var.auth.web_origin}/api/session/callback", "${var.auth.web_origin}/api/session/callback/${id}"
      ], coalesce(p.callback, "-"))) &&
      can(regex("^[a-z0-9][a-z0-9-]*$", id)) && trimspace(p.name) != "" &&
      length(p.providers) > 0 && length(setsubtract(p.providers, ["email", "google", "github", "apple", "microsoft"])) == 0 &&
      contains(["open", "closed"], p.signup) &&
      (p.secret_env == null || (can(regex("^CLIENT_SECRET_[A-Z0-9_]+$", p.secret_env)) && contains(p.providers, "email"))) &&
      (p.mobile == null || can(regex("^[a-z][a-z0-9+.-]*$", p.mobile.scheme)))
    ])
    error_message = "Use web-origin callbacks, named products with lowercase slug IDs, known providers, open or closed signup and a valid mobile scheme. Headless email requires email and a CLIENT_SECRET_* variable name."
  }

  validation {
    condition = alltrue([for ids in [
      [for p in var.auth.products : p.issuer],
      flatten([for p in var.auth.products : concat([p.web_client_id], p.mobile == null ? [] : [p.mobile.client_id])]),
      [for p in var.auth.products : p.secret_env if p.secret_env != null],
    ] : length(ids) == length(distinct(ids)) && alltrue([for id in ids : trimspace(id) != ""])])
    error_message = "Use distinct nonempty issuers, client IDs and secret variable names across products."
  }
}

locals {
  web      = var.auth.web_origin
  api      = var.auth.api_origin
  products = var.auth.products
  mobile   = { for id, p in local.products : id => p.mobile if p.mobile != null }

  callback = { for id, p in local.products : id => coalesce(p.callback, "${local.web}/api/session/callback/${id}") }
  audience = { for id, p in local.products : id => coalesce(p.audience, local.api) }

  # Deployed issuers use APP_ENV=production. Staging has separate origins and client IDs.
  common = { for id, p in local.products : id => {
    productId = id
    name      = p.name
    policy = {
      providers = sort(tolist(p.providers))
      signup    = p.signup
      sso       = "isolated"
      branding  = { name = p.name }
    }
    appUrl = { production = "${local.web}/?product=${id}" }
  } }
  clients = concat(
    [for id, p in local.products : merge(local.common[id], {
      clientId     = p.web_client_id
      type         = p.secret_env == null ? "public" : "confidential"
      redirectUris = { production = [local.callback[id]] }
      }, { for key, value in {
        secretEnv = p.secret_env
        verifyUrl = { production = "${local.web}/verify-email/${id}" }
        resetUrl  = { production = "${local.web}/reset-password/${id}" }
    } : key => value if p.secret_env != null })],
    [for id, m in local.mobile : merge(local.common[id], {
      clientId = m.client_id
      type     = "public"
      redirectUris = { production = concat(
        ["${m.scheme}://auth/callback"], m.web_origin == null ? [] : ["${m.web_origin}/auth/callback"]
      ) }
    })]
  )
  settings = {
    environment = var.environment
    issuers = { for id, p in local.products : id => {
      issuer                 = p.issuer
      clients                = [for c in local.clients : c if c.productId == id]
      product_clients        = { (id) = [for c in local.clients : c.clientId if c.productId == id] }
      add_to_valid_audiences = local.audience[id]
      provider_callbacks = { for provider in p.providers :
        provider => "${p.issuer}/api/auth/callback/${provider}" if provider != "email"
      }
    } }
    web = { API_ORIGIN = local.api }
    server = {
      WEB_ORIGIN      = local.web
      BETTER_AUTH_URL = local.api
      CLIENT_ORIGINS  = join(",", distinct(compact(concat([local.web], [for m in local.mobile : m.web_origin]))))
      VERTILE_PRODUCTS = jsonencode([for id, p in local.products : merge(
        { id = id, name = p.name, webClientId = p.web_client_id, issuer = p.issuer, audience = local.audience[id], callback = local.callback[id] },
        p.secret_env == null ? {} : { secretEnv = p.secret_env },
        p.mobile == null ? {} : { mobileClientId = p.mobile.client_id }
      )])
    }
    server_secret_names = concat(["BETTER_AUTH_SECRET"], compact([for p in local.products : p.secret_env]))
    mobile = { for id, m in local.mobile : id => {
      EXPO_PUBLIC_API_URL    = local.api
      EXPO_PUBLIC_PRODUCT_ID = id
    } }
  }
}

output "settings" {
  value = local.settings
}
