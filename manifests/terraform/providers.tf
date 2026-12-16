# 阿里云凭证通过环境变量注入（不在代码里写死）：
#   export ALICLOUD_ACCESS_KEY=...
#   export ALICLOUD_SECRET_KEY=...
provider "alicloud" {
  region = var.region
}

# 远程状态放 OSS，本机与 CI 共用一份。初始化时用 -backend-config 指定：
#   terraform init \
#     -backend-config="bucket=quanttide-terraform-state" \
#     -backend-config="key=qtgame-spider/site.tfstate" \
#     -backend-config="region=cn-hangzhou"
terraform {
  backend "oss" {}
}
