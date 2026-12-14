# Terraform modules

Modules owned by this repository. Each one is reused by the environment roots
in `../environments/<env>/` and never holds state itself.

- `vertile-auth/` — provider-free client registration details and public application env for each product.
- `vercel-projects/` — the web project and optional Hono server project.
- `cloudflare-tunnel/` — a remotely managed Lima tunnel, ingress rules and proxied DNS record.

To reuse a module shared across repositories instead, reference a tagged Git
source rather than copying it:

```hcl
module "example" {
  source = "git::https://github.com/vertile-ai/iac.git//terraform-modules/<name>?ref=<tag>"
}
```

Pin the `ref` to a tag; never point at a moving branch.
