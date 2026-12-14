# judicial-system-web — public frontend (ECS/Fargate), PROD.
#
# Source: island.is apps/judicial-system/web/infra/judicial-system-web.ts
# Single-host path split: web is the "/*" catch-all at listener priority 100,
# evaluated AFTER api's /api/* rule (10). Same-origin with api (no CORS).
# Exception: web's own Next.js API routes (/api/geoLocation/*,
# /api/nationalRegistry/*) are sent to web at priority 5 (rule at the bottom).
#
#   API_URL          = https://rettarvorslugatt.is (apex, browser)
#   INTERNAL_API_URL = http://judicial-system-api.judicial-dmr.local:3333   (server-side, CloudMap)

locals {
  judicial_web_service_name = "judicial-system-web"
  judicial_web_image        = "${local.shared_ecr_registry}/judicial-system-web:${local.judicial_web_image_tag}"
  judicial_web_dd_version   = split("_", local.judicial_web_image_tag)[1]
  judicial_web_health       = "/liveness"

  # Public host for the frontend + api = the APEX, fronted by CloudFront
  # (cloudfront_alb) which forwards the viewer Host to the ALB. The ALB
  # host-based listener rules (below + in judicial_api.tf) match this apex, and
  # the app's auth config (AUTH_IDS_REDIRECT_URI etc.) uses it, so the browser
  # host, the IDS redirect_uri and the host-only auth cookies are all the same
  # host and login completes on the apex. (Same apex-login arrangement as dev;
  # the ALB "judicial-system" subdomain record is only CloudFront's origin DNS.)
  judicial_host    = local.domain
  api_internal_url = "http://judicial-system-api.${local.internal_domain}:3333"
}

module "judicial_web" {
  # NOTE: module source must be a string literal (no locals/vars). Bump the
  # version here + in judicial_api.tf + judicial_backend.tf together. Kept in
  # sync with dev (v3.26.1 — first line exposing `paths` + `listener_rule_priority`).
  source = "s3::https://apro-terraform-modules.s3.eu-west-1.amazonaws.com/v3.26.1/ecs_service.zip"

  service_name = local.judicial_web_service_name
  env          = local.env

  cluster_name          = module.infra_outputs.ecs_cluster_name
  vpc_id                = module.infra_outputs.vpc_id
  subnet_ids            = module.infra_outputs.private_subnets
  security_group_ids    = [module.infra_outputs.services_shared_sg_id]
  service_discovery_id  = module.infra_outputs.ecs_namespace_id
  alb_listener          = module.infra_outputs.alb_https_listener_arn
  alb_security_group_id = module.infra_outputs.alb_security_group_id

  # Required by the module unconditionally; only used when create_record = true
  # (it is false here — foundation/CloudFront own the DNS records).
  hosted_zone_name = module.infra_outputs.hosted_zone_name
  alb_dns_name     = module.infra_outputs.alb_dns_name
  alb_zone_id      = module.infra_outputs.hosted_zone_id

  container_image  = local.judicial_web_image
  cpu_architecture = "X86_64"
  container_cpu    = 512
  container_memory = 512
  service_port     = 3333

  desired_count            = 2
  enable_autoscaling       = true
  autoscaling_min_capacity = 2
  autoscaling_max_capacity = 4

  # Single-host path split — web catch-all at LOWER priority than api (10).
  # hosts = the apex; CloudFront forwards the viewer Host so the ALB matches it.
  # No Route 53 record created here (CloudFront owns the apex A/AAAA alias; the
  # foundation alb unit owns the judicial-system origin record).
  create_record          = false
  create_listener_rule   = true
  hosts                  = [local.judicial_host]
  paths                  = ["/*"]
  listener_rule_priority = 100

  healthcheck_path    = local.judicial_web_health
  healthcheck_matcher = "200-399"

  dd_enabled                     = true
  dd_apm_ignore_resources_string = "GET ${local.judicial_web_health}"
  dd_service_name                = local.judicial_web_service_name
  dd_tags = {
    service = local.judicial_web_service_name
    version = local.judicial_web_dd_version
  }

  environment_variables = {
    PORT         = "3333"
    NODE_OPTIONS = "--max-old-space-size=384"
    LOG_LEVEL    = "info"

    DD_ENV     = local.env
    DD_SERVICE = local.judicial_web_service_name
    DD_VERSION = local.judicial_web_dd_version

    # --- service-defined env (web .ts) ---
    API_URL          = "https://${local.judicial_host}"
    INTERNAL_API_URL = local.api_internal_url
    ENVIRONMENT      = local.env
    APP_VERSION      = local.judicial_web_dd_version
  }

  # All app secrets come from SSM Parameter Store (judicial_ssm_secrets). The
  # app reads them by env-var name; the ecs_service module auto-grants the
  # execution role ssm:GetParameters on these param ARNs.
  parameter_store_secret_names = {
    DD_LOGS_CLIENT_TOKEN      = module.infra_outputs.parameter_names["shared/DD_LOGS_CLIENT_TOKEN"]
    NATIONAL_REGISTRY_API_KEY = module.infra_outputs.parameter_names["web/NATIONAL_REGISTRY_API_KEY"]
    LAWYERS_ICELAND_API_KEY   = module.infra_outputs.parameter_names["shared/LAWYERS_ICELAND_API_KEY"]
    SUPPORT_EMAIL             = module.infra_outputs.parameter_names["web/SUPPORT_EMAIL"]
    CONFIGCAT_SDK_KEY         = module.infra_outputs.parameter_names["shared/CONFIGCAT_SDK_KEY"]
    AUTH_JWT_SECRET           = module.infra_outputs.parameter_names["shared/AUTH_JWT_SECRET"]
  }
}

# web's own Next.js API routes (pages/api/geoLocation, pages/api/nationalRegistry)
# live under /api/*, which api's rule (priority 10, judicial_api.tf) would
# otherwise claim -> api answered "Cannot GET /api/geoLocation/getCountryCode"
# (404). island.is only routed api's own prefixes (/api/graphql, /api/auth,
# /api/case, /api/feature, /api/defender) to api and left the rest on web; this
# rule restores that for web's routes by matching them BEFORE api (priority 5).
resource "aws_lb_listener_rule" "judicial_web_nextjs_api_routes" {
  listener_arn = module.infra_outputs.alb_https_listener_arn
  priority     = 5

  action {
    type             = "forward"
    target_group_arn = module.judicial_web.service_target_group_arn
  }

  condition {
    host_header {
      values = [local.judicial_host]
    }
  }

  condition {
    path_pattern {
      values = ["/api/geoLocation/*", "/api/nationalRegistry/*"]
    }
  }

  tags = {
    Name = "judicial-system-web-nextjs-api-routes"
  }
}

# The rule was first created by hand with the AWS CLI during cutover
# (2026-12-08) to verify the fix. Adopt it into state instead of creating a
# duplicate at the same priority. Safe to delete this block after the first apply.
import {
  to = aws_lb_listener_rule.judicial_web_nextjs_api_routes
  id = "arn:aws:elasticloadbalancing:eu-west-1:141145165006:listener-rule/app/ecs-alb-prod-dmr-judicial/b9edf8a0f60c5446/4835ad2545c15a12/6d26760cf96bcdfe"
}
