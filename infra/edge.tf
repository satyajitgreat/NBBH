locals {
  hosts = { customer = var.guest, admin = var.staff }
}
resource "aws_acm_certificate" "tls" {
  for_each          = local.hosts
  domain_name       = each.value
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}
resource "aws_route53_record" "proof" {
  for_each = aws_acm_certificate.tls
  zone_id  = var.zone_id
  name     = one(each.value.domain_validation_options).resource_record_name
  type     = one(each.value.domain_validation_options).resource_record_type
  records  = [one(each.value.domain_validation_options).resource_record_value]
  ttl      = 60
}
resource "aws_acm_certificate_validation" "tls" {
  for_each                = aws_acm_certificate.tls
  certificate_arn         = each.value.arn
  validation_record_fqdns = [aws_route53_record.proof[each.key].fqdn]
}
resource "aws_lb" "edge" {
  name                       = local.name
  security_groups            = [aws_security_group.group["edge"].id]
  subnets                    = local.public
  drop_invalid_header_fields = true
  desync_mitigation_mode     = "strictest"
  enable_deletion_protection = local.prod
  access_logs {
    bucket  = aws_s3_bucket.data["access"].id
    enabled = true
  }
  depends_on = [aws_s3_bucket_policy.data, aws_internet_gateway.internet]
}
resource "aws_lb_listener" "tls" {
  load_balancer_arn = aws_lb.edge.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.tls["customer"].certificate_arn
  default_action {
    type = "fixed-response"
    fixed_response {
      content_type = "text/plain"
      status_code  = "404"
    }
  }
}
resource "aws_lb_listener_certificate" "staff" {
  listener_arn    = aws_lb_listener.tls.arn
  certificate_arn = aws_acm_certificate_validation.tls["admin"].certificate_arn
}
resource "aws_lb_target_group" "web" {
  for_each    = local.hosts
  name        = "${local.name}-${each.key}"
  port        = local.ports[each.key]
  protocol    = "HTTP"
  vpc_id      = aws_vpc.main.id
  target_type = "ip"
  health_check {
    path                = "/"
    matcher             = "200"
    interval            = 20
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}
resource "aws_lb_listener_rule" "web" {
  for_each     = local.hosts
  listener_arn = aws_lb_listener.tls.arn
  priority     = each.key == "admin" ? 20 : 30
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.web[each.key].arn
  }
  condition {
    host_header { values = [each.value] }
  }
}
resource "aws_route53_record" "host" {
  for_each = local.hosts
  zone_id  = var.zone_id
  name     = each.value
  type     = "A"
  alias {
    name                   = aws_lb.edge.dns_name
    zone_id                = aws_lb.edge.zone_id
    evaluate_target_health = true
  }
}
variable "per_ip_limit" {
  type = number
  validation {
    condition     = var.per_ip_limit >= 10
    error_message = "Review rate limit against school NAT traffic."
  }
}
resource "aws_wafv2_web_acl" "edge" {
  scope = "REGIONAL"
  name  = local.name
  default_action {
    allow {}
  }
  rule {
    name     = "RequestLimit"
    priority = 10
    action {
      block {}
    }
    statement {
      rate_based_statement {
        limit              = var.per_ip_limit
        aggregate_key_type = "IP"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "RequestLimit"
      sampled_requests_enabled   = false
    }
  }
  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = local.name
    sampled_requests_enabled   = false
  }
}
resource "aws_wafv2_web_acl_association" "edge" {
  resource_arn = aws_lb.edge.arn
  web_acl_arn  = aws_wafv2_web_acl.edge.arn
}
resource "aws_lb_target_group" "api" {
  name        = "${local.name}-api"
  port        = local.ports.api
  protocol    = "HTTP"
  vpc_id      = aws_vpc.main.id
  target_type = "ip"
  health_check {
    path                = "/readyz"
    matcher             = "200"
    interval            = 20
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}
# Route directly so hosted requests retain their public Host and client IP.
resource "aws_lb_listener_rule" "staff_api" {
  listener_arn = aws_lb_listener.tls.arn
  priority     = 4
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
  condition {
    host_header { values = [var.staff] }
  }
  condition {
    path_pattern { values = ["/api/v1/*"] }
  }
}
resource "aws_lb_listener_rule" "guest_api" {
  listener_arn = aws_lb_listener.tls.arn
  priority     = 1
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
  condition {
    host_header { values = [var.guest] }
  }
  condition {
    path_pattern { values = ["/api/v1/public/*", "/api/v1/guest/*"] }
  }
}
resource "aws_lb_listener_rule" "separate" {
  for_each     = local.hosts
  listener_arn = aws_lb_listener.tls.arn
  priority     = each.key == "admin" ? 2 : 3
  action {
    type = "fixed-response"
    fixed_response {
      content_type = "text/plain"
      status_code  = "404"
    }
  }
  condition {
    host_header { values = [each.value] }
  }
  condition {
    path_pattern { values = each.key == "admin" ? ["/api/v1/guest/*", "/api/v1/public/*"] : ["/api/*"] }
  }
}
