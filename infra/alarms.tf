resource "aws_sns_topic" "ops" { name = local.name }
resource "aws_sns_topic_subscription" "ops" {
  topic_arn = aws_sns_topic.ops.arn
  protocol  = "email"
  endpoint  = var.ops_email
}
resource "aws_cloudwatch_metric_alarm" "alarms" {
  for_each = {
    errors      = ["AWS/ApplicationELB", "HTTPCode_Target_5XX_Count", "Sum", 1, "LoadBalancer", aws_lb.edge.arn_suffix],
    cpu         = ["AWS/RDS", "CPUUtilization", "Average", 85, "DBInstanceIdentifier", aws_db_instance.db.identifier],
    storage     = ["AWS/RDS", "FreeStorageSpace", "Minimum", 5368709120, "DBInstanceIdentifier", aws_db_instance.db.identifier],
    latency     = ["AWS/ApplicationELB", "TargetResponseTime", "Average", 2, "LoadBalancer", aws_lb.edge.arn_suffix],
    expiry      = ["AWS/CertificateManager", "DaysToExpiry", "Minimum", 21, "CertificateArn", aws_acm_certificate.tls["customer"].arn],
    staffexpiry = ["AWS/CertificateManager", "DaysToExpiry", "Minimum", 21, "CertificateArn", aws_acm_certificate.tls["admin"].arn]
  }
  alarm_name          = "${local.name}-${each.key}"
  namespace           = each.value[0]
  metric_name         = each.value[1]
  statistic           = each.value[2]
  threshold           = each.value[3]
  dimensions          = { (each.value[4]) = each.value[5] }
  comparison_operator = contains(["storage", "expiry", "staffexpiry"], each.key) ? "LessThanThreshold" : "GreaterThanOrEqualToThreshold"
  period              = endswith(each.key, "expiry") ? 86400 : 300
  evaluation_periods  = 1
  treat_missing_data  = "missing"
  alarm_actions       = [aws_sns_topic.ops.arn]
}
resource "aws_budgets_budget" "monthly" {
  name         = "${local.name}-account-budget"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.ops_email]
  }
}
