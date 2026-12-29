locals {
  database_roles = { api = "app", worker = "app", report = "report", migrate = "migrate" }
  task_secrets = { for k, role in local.database_roles : k => merge(
    { NBBH_ECS_CA = aws_secretsmanager_secret.runtime["db_ca"].arn,
    NBBH_ECS_PASSWORD = aws_secretsmanager_secret.runtime["password_${role}"].arn },
    k == "api" ? { NBBH_ECS_MFA_KEY = aws_secretsmanager_secret.runtime["mfa_key"].arn } : {},
    local.prod ? { NBBH_ECS_APPROVAL = aws_secretsmanager_secret.runtime["approval"].arn } : {}
  ) }
  jobs     = toset(["api", "customer", "worker", "admin", "migrate", "report"])
  services = toset(["api", "worker", "admin", "customer"])
  trust    = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "ecs-tasks.amazonaws.com" }, Action = "sts:AssumeRole", Condition = { StringEquals = { "aws:SourceAccount" = var.account } } }] })
}
# Provision values independently. No secret versions in Terraform state.
resource "aws_secretsmanager_secret" "runtime" {
  for_each   = toset(concat(["db_ca", "password_app", "password_migrate", "password_report", "mfa_key"], local.prod ? ["approval"] : []))
  name       = "${local.name}/runtime/${each.key}"
  kms_key_id = aws_kms_key.main.arn
  lifecycle { prevent_destroy = true }
}
resource "aws_ecr_repository" "repo" {
  for_each             = local.jobs
  name                 = "${local.name}-${each.key}"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration { encryption_type = "AES256" }
  lifecycle { prevent_destroy = true }
}
resource "aws_ecs_cluster" "main" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}
resource "aws_cloudwatch_log_group" "svc" {
  for_each          = local.jobs
  name              = "/ecs/${local.name}/${each.key}"
  retention_in_days = 30
}
resource "aws_iam_role" "exec" {
  for_each           = local.jobs
  name               = "${local.name}-pull-${each.key}"
  assume_role_policy = local.trust
}
resource "aws_iam_role" "task" {
  for_each           = local.jobs
  name               = "${local.name}-run-${each.key}"
  assume_role_policy = local.trust
}
resource "aws_iam_role_policy" "exec" {
  for_each = local.jobs
  role     = aws_iam_role.exec[each.key].id
  policy = jsonencode({
    Version = "2012-10-17",
    Statement = concat([
      { Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
      { Effect = "Allow", Action = ["ecr:BatchCheckLayerAvailability", "ecr:GetDownloadUrlForLayer", "ecr:BatchGetImage"], Resource = aws_ecr_repository.repo[each.key].arn },
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.svc[each.key].arn}:*" }
      ], contains(keys(local.hosts), each.key) ? [] : [
      { Effect = "Allow", Action = "secretsmanager:GetSecretValue", Resource = values(local.task_secrets[each.key]) },
      { Effect = "Allow", Action = "kms:Decrypt", Resource = aws_kms_key.main.arn, Condition = { StringEquals = { "kms:ViaService" = "secretsmanager.${var.region}.amazonaws.com" } } }
    ])
  })
}
resource "aws_ecs_task_definition" "svc" {
  for_each                 = local.jobs
  family                   = "${local.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "512"
  memory                   = "1024"
  execution_role_arn       = aws_iam_role.exec[each.key].arn
  task_role_arn            = aws_iam_role.task[each.key].arn
  skip_destroy             = true
  container_definitions = jsonencode([{
    name                   = each.key
    image                  = var.images[each.key]
    essential              = true
    readonlyRootFilesystem = true
    stopTimeout            = 60
    environment = concat([
      { name = "APP_ENV", value = var.environment },
      { name = "SERVICE", value = each.key },
      { name = "NBBH_RELEASE_ID", value = var.release },
      { name = "STAFF_HOST", value = var.staff },
      { name = "GUEST_HOST", value = var.guest },
      { name = "CONTAINER", value = "yes" },
      { name = "NBBH_WEB_API", value = "http://api.nbbh.internal:4100" },
      { name = "API_ORIGIN", value = "http://api.${aws_service_discovery_private_dns_namespace.mesh.name}:4100" }
      ], contains(keys(local.database_roles), each.key) ? [
      { name = "DB_PROVIDER", value = "ecs" },
      { name = "DB_ROLE", value = local.database_roles[each.key] },
      { name = "DB_HOST", value = aws_db_instance.db.address }
    ] : [])
    secrets      = [for name, arn in try(local.task_secrets[each.key], {}) : { name = name, valueFrom = arn }]
    portMappings = contains(keys(local.ports), each.key) ? [{ containerPort = local.ports[each.key], protocol = "tcp" }] : []
    healthCheck  = each.key == "api" ? { command = ["CMD", "node", "-e", "fetch('http://127.0.0.1:4100/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"], interval = 20, timeout = 8, retries = 3, startPeriod = 30 } : null
    logConfiguration = {
      logDriver = "awslogs"
      options   = { "awslogs-region" = var.region, "awslogs-group" = aws_cloudwatch_log_group.svc[each.key].name, "awslogs-stream-prefix" = each.key }
    }
  }])
}
resource "aws_ecs_service" "svc" {
  for_each                           = local.services
  name                               = "${local.name}-${each.key}"
  cluster                            = aws_ecs_cluster.main.id
  task_definition                    = aws_ecs_task_definition.svc[each.key].arn
  launch_type                        = "FARGATE"
  desired_count                      = 0
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = local.private
    security_groups  = [aws_security_group.group[contains(keys(local.hosts), each.key) ? "web" : "core"].id]
    assign_public_ip = false
  }
  dynamic "load_balancer" {
    for_each = contains(keys(local.ports), each.key) ? [each.key] : []
    content {
      target_group_arn = each.key == "api" ? aws_lb_target_group.api.arn : aws_lb_target_group.web[each.key].arn
      container_name   = each.key
      container_port   = local.ports[each.key]
    }
  }
  dynamic "service_registries" {
    for_each = each.key == "api" ? [1] : []
    content { registry_arn = aws_service_discovery_service.api.arn }
  }
  # Rolling updates use reviewed task revisions after migration, never implicit plan rollouts.
  lifecycle {
    ignore_changes  = [desired_count, task_definition]
    prevent_destroy = true
  }
  depends_on = [aws_lb_listener_rule.web, aws_lb_listener_rule.guest_api, aws_lb_listener_rule.staff_api, aws_iam_role_policy.exec, aws_wafv2_web_acl_association.edge]
}
output "rollout" {
  value = {
    cluster      = aws_ecs_cluster.main.name,
    tasks        = { for k, r in aws_ecs_task_definition.svc : k => r.arn },
    services     = { for k, r in aws_ecs_service.svc : k => r.name },
    network      = { awsvpcConfiguration = { subnets = local.private, securityGroups = [aws_security_group.group["core"].id], assignPublicIp = "DISABLED" } },
    database     = aws_db_instance.db.identifier,
    databaseHost = aws_db_instance.db.address,
    hosts        = local.hosts
  }
}
