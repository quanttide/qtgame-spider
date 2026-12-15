# 变更记录

## v0.1.0

首版：单文件蜘蛛纸牌上线 spider.game.quanttide.com。

- 仓库初始化：单文件 `src/index.html` 蜘蛛纸牌，零依赖、无构建，浏览器直接打开即玩。
- 对局：104 张牌十列、五轮发牌、同花色递减可整串移动、空列可放、自动翻牌、同花色 K→A 自动收摞（8 摞通关）。
- 难度三档：单花色（默认）、两种花色、四种花色；起始 500 分、每步 −1、收摞 +100。
- 辅助：提示、撤销（含收牌，上限 200 步）、声音开关、本地存档续玩、开始菜单与规则说明、通关结算。
- 发布：打 `v*` tag → OSS 桶 `qtgame-spider-site` → CDN `spider.game.quanttide.com`；不上 TapTap。
- 许可：Apache License 2.0（`LICENSE`，Copyright 2026 QuantTide）。
