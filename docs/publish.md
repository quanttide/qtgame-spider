# 上线清单

首次发布 `spider.game.quanttide.com`：先在阿里云配好 OSS + CDN + DNS + 证书，再打 `v0.1.0` tag。发布流水线本身（`deploy-site.yml`）已经就绪——它只负责上传 `src/index.html` 和刷新 CDN，下面这些前置条件不会自动建，要手动配一次。

参数照抄 onet 的真实配置，只把域名和桶名换成 spider。

## 1. OSS 发布桶

建私有桶 `qtgame-spider-site`（杭州区），开静态网站托管，默认首页和 404 页都填 `index.html`。这三步在阿里云控制台「对象存储 OSS」里做最省事：

1. 创建桶 `qtgame-spider-site`，地域华东 1（杭州），读写权限**私有**。
2. 桶 → 基础设置 → 静态网站托管：开启，默认首页 `index.html`，默认 404 页 `index.html`。

本机 aliyun CLI 的 `oss website` 是简版、ossutil 又有配置权限问题，所以这步走控制台，别用命令行硬配。

私有桶 + CDN 私有回源配套，浏览器不能直接访问桶域名。

## 2. CDN 加速域名

AddCdnDomain，源站填 OSS 内网域名，`scope=domestic`。

```bash
"$ALIYUN" cdn add-cdn-domain \
  --domain-name spider.game.quanttide.com \
  --cdn-type web \
  --scope domestic \
  --sources '[{"type":"oss","content":"qtgame-spider-site.oss-cn-hangzhou.aliyuncs.com","port":80,"priority":"20","weight":"10"}]'
```

建完记下返回的 CNAME（`spider.game.quanttide.com.w.kunlunea.com`），下一步 DNS 要用。等域名 status 变 online 再继续。

## 3. DNS 解析

在 `quanttide.com` 下加 CNAME：`spider.game` → 上一步的 CDN CNAME（`spider.game.quanttide.com.w.kunlunea.com`）。

本机 aliyun CLI 未装 alidns 插件，用控制台加最省事：阿里云「云解析 DNS」→ `quanttide.com` → 添加记录 → 类型 CNAME、主机记录 `spider.game`、记录值填上面的 CNAME。要走命令行先装插件：`aliyun plugin install --names alidns`，再用 `aliyun alidns AddDomainRecord --DomainName quanttide.com --RR spider.game --Type CNAME --Value <CNAME>`。

## 4. HTTPS

证书用现成的通配符 `*.game.quanttide.com`（acme.sh 已签发，在 `~/.acme.sh/*.game.quanttide.com_ecc/`），不用新签。绑到 CDN：

```bash
PUB=$(cat "$HOME/.acme.sh/*.game.quanttide.com_ecc/fullchain.cer")
PRI=$(cat "$HOME/.acme.sh/*.game.quanttide.com_ecc/*.game.quanttide.com.key")
"$ALIYUN" cdn set-cdn-domain-ssl-certificate \
  --domain-name spider.game.quanttide.com \
  --ssl-protocol on --cert-type upload \
  --ssl-pub "$PUB" --ssl-pri "$PRI"
```

**关键**：把 spider 域名加进证书续期脚本的 `CDN_DOMAINS`，否则下次续期不会重新绑定，证书过期后 HTTPS 会挂：

```bash
# ~/.acme.sh/deploy-cdn-cert-tycoon.sh
CDN_DOMAINS=(... 2048.game.quanttide.com spider.game.quanttide.com)
```

（脚本里 `CDN_DOMAINS=(...)` 那行，在末尾追加上 `spider.game.quanttide.com`。）

## 5. CDN 功能配置

用 `batch-set-cdn-domain-config` 配四项，参数照 onet：

```bash
# 私有回源（RAM 角色已配，oss_auth 用 onet 同款）
"$ALIYUN" cdn batch-set-cdn-domain-config \
  --domain-names spider.game.quanttide.com \
  --functions '[{"functionName":"oss_auth","functionArgs":[{"argName":"oss_bucket_id","argValue":"qtgame-spider-site.oss-cn-hangzhou.aliyuncs.com"},{"argName":"oss_pri_buckets","argValue":"qtgame-spider-site.oss-cn-hangzhou.aliyuncs.com|qtgame-spider-site"}]}]'

# 强制 HTTPS
"$ALIYUN" cdn batch-set-cdn-domain-config \
  --domain-names spider.game.quanttide.com \
  --functions '[{"functionName":"https_force","functionArgs":[{"argName":"enable","argValue":"on"}]}]'

# TLS 1.3
"$ALIYUN" cdn batch-set-cdn-domain-config \
  --domain-names spider.game.quanttide.com \
  --functions '[{"functionName":"https_tls_version","functionArgs":[{"argName":"tls_version","argValue":"tls1.3"}]}]'

# 未知路径回 index.html（单页游戏刷新不 404）
"$ALIYUN" cdn batch-set-cdn-domain-config \
  --domain-names spider.game.quanttide.com \
  --functions '[{"functionName":"back_to_origin_url_rewrite","functionArgs":[{"argName":"source_url","argValue":"^/(?!index\\.html$).*"},{"argName":"target_url","argValue":"/index.html"},{"argName":"flag","argValue":"break"},{"argName":"sequence","argValue":"1"}]}]'
```

私有回源先把 `AliyunCDNAccessingPrivateOSSRole` 角色授权给桶（onet 已用该角色，新桶要单独授权一次）。

## 6. GitHub secrets

仓库 `Settings → Secrets → Actions` 里确认有两个（与 onet 共用同一套 RAM 凭证）：

- `ALIYUN_ACCESS_KEY_ID`
- `ALIYUN_ACCESS_KEY_SECRET`

## 7. 发布

前置条件齐了，打 tag 触发流水线：

```bash
git tag v0.1.0
git push origin v0.1.0
```

流水线会把 `src/index.html` 上传为桶根的 `index.html`（no-cache），再刷新 CDN。打开 <https://spider.game.quanttide.com> 验证。

## 验收

- `https://spider.game.quanttide.com` 能打开，点「简单」能发牌、能移动、能收摞。
- 刷新页面进度还在（本地存档）。
- 访问 `https://spider.game.quanttide.com/任意路径` 回首页，不 404。
- `curl -I https://spider.game.quanttide.com/` 看是 HTTPS、CDN 命中。
