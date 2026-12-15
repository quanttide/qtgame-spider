# AI 协作约定

## 形态约束

- 代码仓必带 `LICENSE`：统一 Apache License 2.0（Copyright 2026 QuantTide），从既有仓的 `LICENSE` 复制，不要手写或改成别的许可。
- 整局游戏只放在 `src/index.html` 一个文件里，CSS 与 JS 内联，零外部依赖、无构建步骤。要拆文件先问，别自行引入打包器。
- 发布即打 tag（`v*`）：官网走 OSS + CDN 一条流水线，push main 不上线。不要再加手动触发的 workflow。
- TapTap 走 H5 小游戏通道：`scripts/pack-taptap.mjs` 把 `src/index.html` 搬进 `qtgame-spider/` 打 zip（根下只能有一个文件夹），`scripts/intro.mjs` 出上架素材；两个脚本与 `tests/` 共用 `playwright-core`，只在开发期用，不进游戏运行时。
- 商店名归用户：定稿后改 `scripts/intro.mjs` 顶部的 `BRAND` 重出宣传图；创建应用、上传包体与提审都要用户点头，agent 不自行上架。

## 动手前

- 改一个文件能解决的事直接做；要动目录结构或改文件名先问（命名归用户）。
- 改动前先看 `git status` 与 `git diff`，提交只带本次相关路径。
- 对局规则改动（十列发牌、同花色递减整串移动、空列可放、K→A 自动收摞、8 摞通关、三档难度）等于改玩法，动之前先说清改的是什么。

## 交付前

- 跑 `npm test`（依赖 `playwright-core` 与系统 Chrome，路径可用 `CHROME_PATH` 指定）：覆盖发牌/撤销、收摞计分、拖拽与回弹、点选、刷新续玩、桌面顶栏与窄屏底栏布局，且控制台无报错。
- 界面一改，`docs/intro/` 的截图与录屏就作废：先定稿再 `npm run intro` 重出，然后才提审；`npm run intro:check` 核规格。
- 同步更新 `CHANGELOG.md`。
