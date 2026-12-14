terraform {
  required_version = ">= 1.9, < 2.0"

  required_providers {
    vercel = {
      source  = "vercel/vercel"
      version = "~> 5.26"
    }

    # Uncomment when this environment manages Google Cloud resources.
    # google = {
    #   source  = "hashicorp/google"
    #   version = "~> 8.11"
    # }

    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.29"
    }
  }

  # State lives outside Git. Pass the path with
  #   terraform init -backend-config=<state dir>/backend.hcl
  # where <state dir> comes from
  #   vertile-iac context --stack=app --environment=<env>
  # See ../../backend.hcl.example.
  backend "local" {}
}
