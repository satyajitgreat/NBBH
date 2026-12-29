terraform {
  required_version = "=1.12.2"
  backend "s3" {
    encrypt      = true
    use_lockfile = true
  }
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "=6.20.0"
    }
  }
}
variable "account" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account))
    error_message = "An account ID is required."
  }
}
variable "environment" {
  type = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "Cloud environments only."
  }
}
variable "region" {
  type    = string
  default = "ap-south-1"
  validation {
    condition     = var.region == "ap-south-1"
    error_message = "Hosted database connections require Mumbai."
  }
}
variable "zone_id" { type = string }
variable "guest" { type = string }
variable "staff" {
  type = string
  validation {
    condition     = var.guest == (var.environment == "production" ? "nbbh.shop" : "staging.nbbh.shop") && var.staff == "staff.${var.guest}"
    error_message = "Use the nbbh.shop customer and staff hosts for the selected environment."
  }
}
variable "ops_email" { type = string }
variable "monthly_usd" {
  type = number
  validation {
    condition     = var.monthly_usd > 0
    error_message = "Approved budget required."
  }
}
variable "release" { type = string }
variable "images" {
  type = map(string)
  validation {
    condition     = alltrue([for k in ["admin", "customer", "api", "worker", "migrate", "report"] : can(regex("^${var.account}[.]dkr[.]ecr[.]${var.region}[.]amazonaws[.]com/nbbh-${var.environment}-${k}@sha256:[a-f0-9]{64}$", var.images[k]))])
    error_message = "Use immutable target ECR digests."
  }
}
provider "aws" {
  region              = var.region
  allowed_account_ids = [var.account]
  default_tags {
    tags = { Application = "NBBH", Environment = var.environment }
  }
}
locals {
  name = "nbbh-${var.environment}"
  prod = var.environment == "production"
}
