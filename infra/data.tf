resource "aws_kms_key" "main" {
  enable_key_rotation     = true
  deletion_window_in_days = 30
  lifecycle { prevent_destroy = true }
}
resource "aws_db_subnet_group" "db" {
  name       = local.name
  subnet_ids = local.private
}
resource "aws_db_instance" "db" {
  identifier                      = local.name
  engine                          = "postgres"
  engine_version                  = "17"
  instance_class                  = local.prod ? "db.m7g.large" : "db.t4g.small"
  db_name                         = "nbbh"
  username                        = "bootstrap"
  manage_master_user_password     = true
  master_user_secret_kms_key_id   = aws_kms_key.main.arn
  allocated_storage               = 50
  max_allocated_storage           = 250
  storage_type                    = "gp3"
  storage_encrypted               = true
  kms_key_id                      = aws_kms_key.main.arn
  multi_az                        = local.prod
  publicly_accessible             = false
  vpc_security_group_ids          = [aws_security_group.group["db"].id]
  db_subnet_group_name            = aws_db_subnet_group.db.name
  backup_retention_period         = 35
  deletion_protection             = true
  copy_tags_to_snapshot           = true
  enabled_cloudwatch_logs_exports = ["postgresql", "upgrade"]
  lifecycle { prevent_destroy = true }
}
resource "aws_secretsmanager_secret" "url" {
  for_each   = toset(["api", "worker", "migrate", "report"])
  name       = "${local.name}/${each.key}/DATABASE_URL"
  kms_key_id = aws_kms_key.main.arn
}
resource "aws_s3_bucket" "data" {
  for_each            = toset(["audit", "documents", "quarantine", "exports", "access"])
  bucket              = "${local.name}-${var.account}-${var.region}-${each.key}"
  object_lock_enabled = each.key == "audit"
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket_versioning" "data" {
  for_each = aws_s3_bucket.data
  bucket   = each.value.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_public_access_block" "data" {
  for_each                = aws_s3_bucket.data
  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_server_side_encryption_configuration" "data" {
  for_each = aws_s3_bucket.data
  bucket   = each.value.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = each.key == "access" ? "AES256" : "aws:kms"
      kms_master_key_id = each.key == "access" ? null : aws_kms_key.main.arn
    }
  }
}
resource "aws_s3_bucket_object_lock_configuration" "archive" {
  bucket = aws_s3_bucket_versioning.data["audit"].bucket
  rule {
    default_retention {
      mode = "GOVERNANCE"
      days = 90
    }
  }
}
resource "aws_s3_bucket_policy" "data" {
  for_each = aws_s3_bucket.data
  bucket   = each.value.id
  policy = jsonencode({ Version = "2012-10-17", Statement = concat([
    { Effect = "Deny", Action = "s3:*", Principal = "*", Resource = [each.value.arn, "${each.value.arn}/*"], Condition = { Bool = { "aws:SecureTransport" = "false" } } }
  ], each.key == "access" ? [{ Effect = "Allow", Principal = { Service = "logdelivery.elasticloadbalancing.amazonaws.com" }, Action = "s3:PutObject", Resource = "${each.value.arn}/AWSLogs/${var.account}/*" }] : []) })
}
