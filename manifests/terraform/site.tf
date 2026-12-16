# ============================================================
# 站点（spider.game.quanttide.com）—— OSS 静态网站桶 + CDN + DNS
#
# 现状（2026-12-16 补录）：桶、CDN 域名、CDN 规则与 DNS 记录先以 CLI 建好，
# 本文件把它们写回 terraform 并 import 进同一份远程状态，之后改动走 terraform，
# 不再手工点控制台 / 敲 CLI。
#
# 说明：
#   - 桶私有 + 静态网站托管（index.html），CDN 侧开 l2_oss_key 私有回源。
#   - SPA 回退改写只作用于回源 404：未知路径回 /index.html。
#   - 证书由 acme.sh 签发并绑定（terraform 不管私钥），续期后重跑绑定脚本。
#   - 前置：quanttide.com 已完成 ICP 备案。
# ============================================================

resource "alicloud_oss_bucket" "site" {
  bucket = "qtgame-spider-site"

  tags = {
    project     = var.project
    environment = var.environment
  }

  website {
    index_document = "index.html"
    error_document = "index.html"
  }
}

resource "alicloud_cdn_domain_new" "site" {
  domain_name = "spider.game.quanttide.com"
  cdn_type    = "web"

  sources {
    content  = "qtgame-spider-site.oss-cn-hangzhou.aliyuncs.com"
    type     = "oss"
    port     = 80
    priority = 20
  }
}

# 私有 Bucket 回源开关（l2_oss_key：private_oss_auth=on）
resource "alicloud_cdn_domain_config" "site_private_back" {
  domain_name   = alicloud_cdn_domain_new.site.domain_name
  function_name = "l2_oss_key"
  function_args {
    arg_name  = "private_oss_auth"
    arg_value = "on"
  }
}

# SPA 回退改写：未知路径回 /index.html（规则只在回源 404 时生效，不影响真实产物）
resource "alicloud_cdn_domain_config" "site_spa_fallback" {
  domain_name   = alicloud_cdn_domain_new.site.domain_name
  function_name = "back_to_origin_url_rewrite"
  function_args {
    arg_name  = "source_url"
    arg_value = "^/.*"
  }
  function_args {
    arg_name  = "target_url"
    arg_value = "/index.html"
  }
  function_args {
    arg_name  = "flag"
    arg_value = "break"
  }
  # 服务端会补 sequence（规则顺序），写进配置避免每次 plan 都想删掉它
  function_args {
    arg_name  = "sequence"
    arg_value = "1"
  }
}

# 强制 HTTPS：HTTP 301 跳 HTTPS
resource "alicloud_cdn_domain_config" "site_https_force" {
  domain_name   = alicloud_cdn_domain_new.site.domain_name
  function_name = "https_force"
  function_args {
    arg_name  = "enable"
    arg_value = "on"
  }
}

# DNS：CNAME 接入
resource "alicloud_alidns_record" "site" {
  domain_name = "quanttide.com"
  rr          = "spider.game"
  type        = "CNAME"
  value       = alicloud_cdn_domain_new.site.cname
  ttl         = 600
}
