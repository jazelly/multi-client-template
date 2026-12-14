terraform {
  required_version = ">= 1.9, < 2.0"

  required_providers {
    vercel = {
      source  = "vercel/vercel"
      version = "~> 5.26"
    }
  }
}
