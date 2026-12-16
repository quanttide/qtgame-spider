output "site_bucket" {
  description = "站点桶名"
  value       = alicloud_oss_bucket.site.bucket
}

output "cdn_domain" {
  description = "CDN 加速域名"
  value       = alicloud_cdn_domain_new.site.domain_name
}

output "cdn_cname" {
  description = "CDN 分配的 CNAME"
  value       = alicloud_cdn_domain_new.site.cname
}
