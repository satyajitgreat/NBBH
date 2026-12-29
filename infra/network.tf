data "aws_availability_zones" "live" { state = "available" }
resource "aws_vpc" "main" {
  cidr_block           = "10.38.0.0/16"
  enable_dns_hostnames = true
  enable_dns_support   = true
}
resource "aws_internet_gateway" "internet" { vpc_id = aws_vpc.main.id }
resource "aws_subnet" "zone" {
  count             = 4
  vpc_id            = aws_vpc.main.id
  availability_zone = data.aws_availability_zones.live.names[count.index % 2]
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index)
}
locals {
  public  = slice(aws_subnet.zone[*].id, 0, 2)
  private = slice(aws_subnet.zone[*].id, 2, 4)
  ports   = { api = 4100, admin = 4101, customer = 4102 }
}
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.internet.id
  }
}
resource "aws_route_table_association" "public" {
  count          = 2
  subnet_id      = local.public[count.index]
  route_table_id = aws_route_table.public.id
}
resource "aws_route_table" "private" { vpc_id = aws_vpc.main.id }
resource "aws_route_table_association" "private" {
  count          = 2
  subnet_id      = local.private[count.index]
  route_table_id = aws_route_table.private.id
}
resource "aws_security_group" "group" {
  for_each = toset(["edge", "web", "core", "db", "endpoints"])
  name     = "${local.name}-${each.key}"
  vpc_id   = aws_vpc.main.id
}
locals {
  routes = {
    webadmin = ["edge", "web", 4101], webguest = ["edge", "web", 4102], api = ["web", "core", 4100], edgeapi = ["edge", "core", 4100],
    pg       = ["core", "db", 5432], webtls = ["web", "endpoints", 443], coretls = ["core", "endpoints", 443]
  }
}
resource "aws_vpc_security_group_ingress_rule" "in" {
  for_each                     = local.routes
  security_group_id            = aws_security_group.group[each.value[1]].id
  referenced_security_group_id = aws_security_group.group[each.value[0]].id
  ip_protocol                  = "tcp"
  from_port                    = each.value[2]
  to_port                      = each.value[2]
}
resource "aws_vpc_security_group_egress_rule" "out" {
  for_each                     = local.routes
  security_group_id            = aws_security_group.group[each.value[0]].id
  referenced_security_group_id = aws_security_group.group[each.value[1]].id
  ip_protocol                  = "tcp"
  from_port                    = each.value[2]
  to_port                      = each.value[2]
}
resource "aws_vpc_security_group_ingress_rule" "public" {
  security_group_id = aws_security_group.group["edge"].id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}
resource "aws_vpc_endpoint" "access" {
  for_each            = toset(["ecr.api", "ecr.dkr", "logs", "secretsmanager"])
  vpc_id              = aws_vpc.main.id
  service_name        = "com.amazonaws.${var.region}.${each.key}"
  vpc_endpoint_type   = "Interface"
  private_dns_enabled = true
  subnet_ids          = local.private
  security_group_ids  = [aws_security_group.group["endpoints"].id]
}
resource "aws_vpc_endpoint" "s3" {
  vpc_id          = aws_vpc.main.id
  service_name    = "com.amazonaws.${var.region}.s3"
  route_table_ids = [aws_route_table.private.id]
}
resource "aws_vpc_security_group_egress_rule" "s3" {
  for_each          = toset(["web", "core"])
  security_group_id = aws_security_group.group[each.key].id
  prefix_list_id    = aws_vpc_endpoint.s3.prefix_list_id
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}
resource "aws_service_discovery_private_dns_namespace" "mesh" {
  name = "nbbh.internal"
  vpc  = aws_vpc.main.id
}
resource "aws_service_discovery_service" "api" {
  name = "api"
  dns_config {
    namespace_id   = aws_service_discovery_private_dns_namespace.mesh.id
    routing_policy = "MULTIVALUE"
    dns_records {
      type = "A"
      ttl  = 10
    }
  }
}
