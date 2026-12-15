# tests

## 交互回归

```bash
npm ci
npm test
```

`tests/ui.mjs` 用 playwright-core 驱动系统 Chrome，在只喂 `src/index.html` 的本地服务里逐项检查：初始发牌张数与统计、发牌/撤销、刷新续玩、同花色 K→A 自动收摞与计分、拖拽放牌（跟手层、源位虚影、绿/红落点框、松手生效、放错回弹）、点选方式、桌面顶栏与窄屏底部固定栏的布局切换。每个用例独立浏览器上下文，不读写个人浏览器进度，并断言控制台无报错。

浏览器路径：macOS 默认系统 Google Chrome，Linux 默认 `/usr/bin/google-chrome`；其他位置用 `CHROME_PATH` 指定，例如：

```bash
CHROME_PATH=~/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell npm test
```
