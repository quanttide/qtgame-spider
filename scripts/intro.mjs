// 上架素材生成：图标、16:9 宣传图、1:1 宣传图、实机截图 ×4、实机录屏，产物直接写进 docs/intro/。
//
//   node scripts/intro.mjs           五种一起出
//   node scripts/intro.mjs poster    只出图标与两张宣传图
//   node scripts/intro.mjs shots     只截 4 张（540×960 @2x → 1080×1920）
//   node scripts/intro.mjs video     只录（720×1280，H.264，约 21 秒）
//   node scripts/intro.mjs check     只核对规格，不动文件（CI 也跑这一条）
//
// 依赖系统 Chrome 与 ffmpeg：CHROME_PATH 可指定 Chrome 路径，默认 /usr/bin/google-chrome。
// 素材随界面变（牌面、底栏一改，旧图旧片就作废），所以每次改完玩法都要重跑一遍，再提审。
//
// 商店名定稿后改 BRAND 一行重出宣传图：预检会核标题文字，只写「蜘蛛纸牌」会被判「缺量潮」
// （qtgame-onet 首轮就栽在这里）。
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const ROOT = resolve(import.meta.dirname, '..')
const SRC = join(ROOT, 'src')
const OUT = join(ROOT, 'docs/intro')
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const MIME = { '.html': 'text/html', '.png': 'image/png', '.svg': 'image/svg+xml' }

// 商店名分两行；命名归用户，定稿后改这里
const BRAND = ['量潮', '蜘蛛纸牌']

const only = (process.argv[2] || 'all').toLowerCase()

// file:// 下 localStorage 与截图时机都不稳，素材一律走本地 http
function serve() {
  const server = createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0])
    if (url === '/favicon.ico') { res.writeHead(204); res.end(); return }   // 浏览器自动要，别把它记成报错
    const path = join(SRC, url === '/' ? 'index.html' : url)
    if (!path.startsWith(SRC) || !existsSync(path)) { res.writeHead(404); res.end('404'); return }
    res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream' })
    res.end(readFileSync(path))
  })
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)))
}

// ---- 局面读取与合法着法：与 src/index.html 同一套规则，用来驱动截图与录屏 ----
const RANK = { A: 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13 }
const SUIT = { '♠': 0, '♥': 1, '♦': 2, '♣': 3 }

const readBoard = (page) => page.evaluate(() => {
  const cols = []
  document.querySelectorAll('#board .slot').forEach((slot) => {
    const cards = []
    slot.querySelectorAll('.card').forEach((el) => {
      if (el.classList.contains('back')) cards.push({ up: false })
      else cards.push({ up: true, r: el.querySelector('.r').textContent, s: el.querySelector('.s').textContent })
    })
    cols.push(cards)
  })
  return cols
})

// 列尾可整串移动的起点：同花色、从大到小连到顶（对应游戏里的 isRun）
function runStart(col) {
  let i = col.length - 1
  while (i >= 0 && !col[i].up) i--
  if (i < 0) return -1
  let st = i
  while (st - 1 >= 0 && col[st - 1].up
    && SUIT[col[st - 1].s] === SUIT[col[st].s] && RANK[col[st - 1].r] === RANK[col[st].r] + 1) st--
  return st
}

function findMove(cols, { minRun = 1, avoidEmpty = true } = {}) {
  for (let from = 0; from < cols.length; from++) {
    const st = runStart(cols[from])
    if (st < 0) continue
    const runLen = cols[from].length - st
    if (runLen < minRun) continue
    const moving = RANK[cols[from][st].r]
    for (let to = 0; to < cols.length; to++) {
      if (to === from) continue
      const dest = cols[to]
      if (!dest.length) { if (avoidEmpty) continue; return { from, idx: st, to, runLen } }
      if (RANK[dest[dest.length - 1].r] === moving + 1) return { from, idx: st, to, runLen }
    }
  }
  return null
}

// 一步拖拽走到目标列上方（不松手），调用方截图后再 mouse.up()
async function dragMove(page, { from, idx, to }) {
  const slots = page.locator('#board .slot')
  const box = await slots.nth(from).locator('.card').nth(idx).boundingBox()
  const up = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--up')))
  const dst = await slots.nth(to).boundingBox()
  const sx = box.x + box.width / 2, sy = box.y + up / 2   // 抓牌露出的那一截，别抓到被上面牌盖住的地方
  const tx = dst.x + dst.width / 2, ty = dst.y + Math.min(dst.height / 2, 120)
  await page.mouse.move(sx, sy)
  await page.mouse.down()
  await page.mouse.move(sx + 16, sy + 8, { steps: 3 })
  await page.waitForTimeout(60)
  await page.mouse.move(tx, ty, { steps: 8 })
  await page.waitForTimeout(90)
}

// 点「提示」后从高亮里读出这一步：.card.hint 是要搬的牌，.slot.target 是绿框那列
const hintedMove = (page) => page.evaluate(() => {
  const hint = document.querySelector('.card.hint')
  const target = document.querySelector('.slot.target')
  if (!hint || !target) return null
  const slots = [...document.querySelectorAll('#board .slot')]
  return {
    from: slots.findIndex((s) => s.contains(hint)),
    idx: parseInt(hint.getAttribute('data-i'), 10),
    to: slots.indexOf(target)
  }
})

const openFresh = async (page) => {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForSelector('#startOverlay.on')
  await page.click('[data-diff="1"]')
  await page.waitForSelector('#board .slot')
  await page.waitForTimeout(700)
}

// 局面构造器：十列各垫底牌，再按需覆盖——只给「收满 8 摞」那张结算卡用
const card = (rank, suit = 0, up = true) => ({ rank, suit, up })
function winState() {
  const cols = []
  for (let c = 0; c < 10; c++) {
    const col = []
    for (let i = 0; i < 5; i++) col.push(card(2 + ((c + i) % 12), 0, i === 4))
    cols.push(col)
  }
  cols[0] = []                                  // 列 0：K→2 已排好，就差一张 A
  for (let r = 13; r >= 2; r--) cols[0].push(card(r))
  cols[1] = [card(4, 0, false), card(1)]        // 列 1：翻开的 A，放上去就收满 8 摞
  const stock = []
  for (let i = 0; i < 20; i++) stock.push(card(1 + (i % 13), 0, false))
  return { diff: 1, cols, stock, found: 7, moves: 87, score: 1113 }
}

// ---- 图标与两张宣传图：用牌背与黑桃拼，除游戏名外不放任何文字 ----
const BASE_CSS = `
  *{box-sizing:border-box}
  body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;overflow:hidden;
    background:radial-gradient(circle at 50% 0,#0b6e4f 0,#09553d 100%);
    font-family:"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;color:#fbfaf6}
`

const backStyle = (w, h) => `width:${w}px;height:${h}px;border-radius:${Math.round(w * .1)}px;
  background:repeating-linear-gradient(45deg,#274b8a 0 6px,#1d3a6b 6px 12px);
  border:${Math.max(2, Math.round(w * .045))}px solid #fff;
  box-shadow:0 ${Math.round(h * .04)}px ${Math.round(h * .1)}px rgba(0,0,0,.35);position:relative`

const faceStyle = (w, h) => `width:${w}px;height:${h}px;border-radius:${Math.round(w * .1)}px;
  background:#fbfaf6;color:#1d2430;border:1px solid rgba(0,0,0,.15);
  box-shadow:0 ${Math.round(h * .04)}px ${Math.round(h * .1)}px rgba(0,0,0,.35);position:relative;overflow:hidden`

function faceCard(w, h) {
  return `<div style="${faceStyle(w, h)}">
    <span style="position:absolute;top:${Math.round(h * .04)}px;left:${Math.round(w * .07)}px;
      font-size:${Math.round(w * .3)}px;line-height:1">♠</span>
    <span style="position:absolute;right:${Math.round(w * .06)}px;bottom:${Math.round(h * .03)}px;
      font-size:${Math.round(w * .58)}px;line-height:1;opacity:.9">♠</span>
  </div>`
}

function posterHtml(kind, width, height) {
  if (kind === 'icon') {
    // 图标：满幅不透明、无文字、不留圆角，平台自己裁
    const w = Math.round(width * .3)
    const h = Math.round(w * 1.38)
    return `<style>${BASE_CSS}</style>
      <div style="width:${width}px;height:${height}px;display:flex;align-items:center;justify-content:center;
        background:radial-gradient(75% 75% at 50% 25%,#0d7a58 0%,#09553d 70%)">
        <div style="position:relative;width:${Math.round(w * 2.1)}px;height:${Math.round(h * 1.3)}px">
          <div style="${backStyle(w, h)};position:absolute;left:0;top:${Math.round(h * .16)}px;transform:rotate(-9deg)"></div>
          <div style="position:absolute;right:0;top:0;transform:rotate(7deg)">${faceCard(w, h)}</div>
        </div>
      </div>`
  }

  // 16:9 与 1:1 宣传图：左边两行游戏名，右边是十列牌局本身（牌背为主，顶牌翻开）
  const scale = height / 1080
  const pad = Math.round(80 * scale)
  const gap = Math.round(56 * scale)
  const nameSize = Math.round(Math.min(height * 0.16, (width * 0.3) / 4.2))
  const nameW = Math.round(nameSize * 4.3)
  const cols = kind === 'square' ? 3 : 4
  const rows = 6
  const areaW = width - pad * 2 - nameW - gap
  const gridGap = Math.round(20 * scale)
  const cardW = Math.floor((areaW - (cols - 1) * gridGap) / cols)
  const cardH = Math.round(cardW * 1.38)
  const step = Math.round(cardH * .3)          // 每张牌往下错开的距离，露出牌背花纹
  const colH = cardH + (rows - 1) * step

  const column = (c) => {
    const cards = []
    for (let i = 0; i < rows; i++) {
      const isTop = i === rows - 1
      const inner = isTop ? faceCard(cardW, cardH) : `<div style="${backStyle(cardW, cardH)}"></div>`
      cards.push(`<div style="position:absolute;left:0;top:${i * step}px">${inner}</div>`)
    }
    return `<div style="position:relative;width:${cardW}px;height:${colH}px;
      transform:rotate(${(c % 2 ? 1 : -1) * (1 + (c % 3)) * 0.6}deg)">${cards.join('')}</div>`
  }

  // 标题排版：品牌行 + 金底描边大字 + 金线——机审会判「标题直接用默认字体、美术设计不足」，
  // 所以描边、投影、分层与金线一起上，不能只摆一行白字
  const o = Math.max(3, Math.round(nameSize * .05))
  const kicker = Math.round(nameSize * .32)
  const outline = [[o, o], [-o, o], [o, -o], [-o, -o], [0, o], [0, -o], [o, 0], [-o, 0]]
    .map(([x, y]) => `${x}px ${y}px 0 #4a3200`).join(',')
  const titleShadow = `${outline},0 ${Math.round(nameSize * .05)}px 0 rgba(0,0,0,.45),0 ${Math.round(nameSize * .16)}px ${Math.round(nameSize * .22)}px rgba(0,0,0,.55)`
  const hair = Math.max(3, Math.round(7 * scale))

  return `<style>${BASE_CSS}</style>
    <div style="width:${width}px;height:${height}px;display:flex;align-items:center;
      gap:${gap}px;padding:${pad}px">
      <div style="flex:0 0 ${nameW}px;position:relative;align-self:stretch;display:flex;flex-direction:column;justify-content:center">
        <div style="position:absolute;inset:${-Math.round(pad * .7)}px;
          background:radial-gradient(78% 88% at 42% 50%,rgba(3,26,18,.72) 0%,rgba(3,26,18,0) 74%)"></div>
        <div style="position:relative">
          <div style="display:flex;align-items:center;gap:${Math.round(16 * scale)}px;margin-bottom:${Math.round(14 * scale)}px">
            <span style="font-size:${kicker}px;font-weight:800;letter-spacing:${Math.round(12 * scale)}px;color:#fbfaf6">${BRAND[0]}</span>
            <span style="flex:1;height:${hair}px;border-radius:99px;
              background:linear-gradient(90deg,#f4c04f 0%,rgba(244,192,79,.55) 55%,rgba(244,192,79,0) 100%)"></span>
          </div>
          <div style="font-size:${nameSize}px;font-weight:900;line-height:1.12;
            letter-spacing:${Math.round(6 * scale)}px;color:#f7cf62;text-shadow:${titleShadow}">${BRAND[1]}</div>
          <div style="margin-top:${Math.round(20 * scale)}px;display:flex;gap:${Math.round(10 * scale)}px;align-items:center">
            <span style="width:${Math.round(nameSize * 1.15)}px;height:${Math.max(5, Math.round(10 * scale))}px;border-radius:99px;
              background:linear-gradient(90deg,#f4c04f,#e0a52c);box-shadow:0 ${Math.round(4 * scale)}px ${Math.round(12 * scale)}px rgba(0,0,0,.45)"></span>
            <span style="width:${Math.round(nameSize * .34)}px;height:${Math.max(5, Math.round(10 * scale))}px;border-radius:99px;
              background:rgba(251,250,246,.6)"></span>
          </div>
        </div>
      </div>
      <div style="flex:1;display:flex;justify-content:space-between;align-items:center;height:${colH}px">
        ${Array.from({ length: cols }, (_, c) => column(c)).join('')}
      </div>
    </div>`
}

async function poster() {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] })
  const jobs = [
    ['icon.png', 'icon', 1024, 1024],
    ['banner-4.png', 'banner', 1920, 1080],
    ['square-promo.png', 'square', 1440, 1440]
  ]
  for (const [name, kind, w, h] of jobs) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
    await page.setContent(`<html><body style="margin:0">${posterHtml(kind, w, h)}</body></html>`, { waitUntil: 'load' })
    await page.waitForTimeout(300)
    await page.screenshot({ path: join(OUT, name) })
    await page.close()
    console.log(`${name}  ${w}×${h}  ${(statSync(join(OUT, name)).size / 1024).toFixed(0)} KB`)
  }
  await browser.close()
}

// ---- 实机截图 ×4：① 开局满盘 ② 拖一串牌、落点亮绿框 ③ 提示高亮 ④ 收满 8 摞的结算卡 ----
async function shots(url) {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] })
  const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

  // ① 开局满盘
  await openFresh(page)
  await page.screenshot({ path: join(OUT, 'screenshot-1.png') })

  // ② 拖一整串同花色连牌：跟手层、源位虚影、目标列绿框都在
  let mv = findMove(await readBoard(page), { minRun: 2 })
  if (!mv) mv = findMove(await readBoard(page))
  if (!mv) throw new Error('开局找不到可走的一步，换个局面再截')
  await dragMove(page, mv)
  await page.screenshot({ path: join(OUT, 'screenshot-2.png') })
  await page.mouse.up()
  await page.waitForTimeout(500)

  // ③ 提示：要搬的牌绿光脉冲、目标列虚线绿框（等 toast 退场再截，不留半截飘字）
  await page.click('#hintBtn')
  await page.waitForTimeout(1700)
  await page.screenshot({ path: join(OUT, 'screenshot-3.png') })

  // ④ 收满 8 摞的结算卡：把最后一张 A 放到 2 上，13 张同花色自动收走
  await page.evaluate((v) => localStorage.setItem('qtgame-spider-save', JSON.stringify(v)), winState())
  await page.reload({ waitUntil: 'load' })
  await page.waitForTimeout(600)
  const slots = page.locator('#board .slot')
  await slots.nth(1).locator('.card.face').last().click()
  await page.waitForTimeout(120)
  await slots.nth(0).locator('.card.face').last().click()
  await page.waitForSelector('#winOverlay.on')
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(OUT, 'screenshot-4.png') })

  await browser.close()
  if (errors.length) throw new Error('页面报错：' + errors.join(' | '))
  for (let i = 1; i <= 4; i++) {
    const f = join(OUT, `screenshot-${i}.png`)
    console.log(`screenshot-${i}.png  ${(statSync(f).size / 1024).toFixed(0)} KB`)
  }
}

// ---- 实机录屏：难度菜单 → 开局 → 提示连拖三步 → 发牌 → 撤销 → 收满 8 摞结算，约 21 秒 ----
async function video(url) {
  const raw = join(OUT, '.raw')
  rmSync(raw, { recursive: true, force: true })
  mkdirSync(raw, { recursive: true })
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] })
  // 录制尺寸必须与视口一致，否则成交出去的画面只占一角（等比放大反而更糊）
  const page = await browser.newPage({
    viewport: { width: 720, height: 1280 },
    recordVideo: { dir: raw, size: { width: 720, height: 1280 } }
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

  await page.goto(url, { waitUntil: 'load' })
  await page.waitForSelector('#startOverlay.on')
  await page.waitForTimeout(2000)                       // 三档难度先露脸
  await page.click('[data-diff="1"]')
  await page.waitForTimeout(1400)                       // 开局满盘

  for (let i = 0; i < 3; i++) {                          // 提示 → 按提示拖过去
    await page.click('#hintBtn')
    await page.waitForTimeout(700)
    const hint = await hintedMove(page)
    if (hint) {
      await dragMove(page, hint)
      await page.waitForTimeout(350)
      await page.mouse.up()
      await page.waitForTimeout(850)
    } else {
      break
    }
  }

  const deal = page.locator('.dealbtn')
  if (await deal.count()) {                               // 发一轮牌
    await deal.first().click()
    await page.waitForTimeout(1500)
  }
  await page.click('#undoBtn')                            // 撤销整轮，展示走错能回退
  await page.waitForTimeout(1100)

  await page.evaluate((v) => localStorage.setItem('qtgame-spider-save', JSON.stringify(v)), winState())
  await page.reload({ waitUntil: 'load' })                // 收满 8 摞的最后一步
  await page.waitForTimeout(900)
  const slots = page.locator('#board .slot')
  await slots.nth(1).locator('.card.face').last().click()
  await page.waitForTimeout(200)
  await slots.nth(0).locator('.card.face').last().click()
  await page.waitForSelector('#winOverlay.on')
  await page.waitForTimeout(4500)                         // 结算卡留足时长，别在动画中途切掉

  await page.close()
  await browser.close()
  if (errors.length) throw new Error('页面报错：' + errors.join(' | '))

  const webm = join(raw, readdirSync(raw).find((f) => f.endsWith('.webm')))
  const mp4 = join(OUT, 'gameplay-demo.mp4')
  const ff = spawnSync('ffmpeg', [
    '-y', '-i', webm,
    '-vf', 'scale=720:1280',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-r', '30',
    '-movflags', '+faststart', '-an',     // 无配音：平台要求不得有人声与字幕
    mp4
  ], { stdio: 'inherit' })
  rmSync(raw, { recursive: true, force: true })
  if (ff.status !== 0) throw new Error('ffmpeg 转码失败')

  const info = mp4Info(mp4)
  console.log(`gameplay-demo.mp4  ${info.width}×${info.height}  ${info.codec}  ${info.duration.toFixed(1)}s`)
}

// MP4 的尺寸、时长、编码直接从容器盒子里读：CI 镜像不保证装 ffprobe
function mp4Info(file) {
  const b = readFileSync(file)
  const i = b.indexOf('mvhd')
  const t = b.indexOf('tkhd')
  if (i < 0 || t < 0) throw new Error(`${file} 不是 MP4（找不到 mvhd/tkhd）`)
  const timescale = b.readUInt32BE(b[i + 4] === 1 ? i + 24 : i + 16)
  const duration = b[i + 4] === 1 ? Number(b.readBigUInt64BE(i + 28)) : b.readUInt32BE(i + 20)
  const wOff = t + 4 + (b[t + 4] === 1 ? 88 : 76)
  const codec = b.includes(Buffer.from('avc1')) ? 'h264' : b.includes(Buffer.from('hvc1')) ? 'hevc' : 'unknown'
  return { width: b.readUInt32BE(wOff) / 65536, height: b.readUInt32BE(wOff + 4) / 65536, duration: duration / timescale, codec }
}

// PNG 宽高直接读 IHDR，免得为了核对尺寸拉一个图像库
function pngSize(file) {
  const b = readFileSync(file)
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
}

// 平台红线：图标 1024²、横版宣传图 1920×1080、1:1 宣传图 1440²；
// 截图竖版 1080×1920 且单张 ≤2MB，四张不重复；录屏竖版 720×1280、H.264、15 秒起、≤500MB。
function check() {
  const rules = [
    ['icon.png', 1024, 1024, 4],
    ['banner-4.png', 1920, 1080, 4],
    ['square-promo.png', 1440, 1440, 4],
    ['screenshot-1.png', 1080, 1920, 2],
    ['screenshot-2.png', 1080, 1920, 2],
    ['screenshot-3.png', 1080, 1920, 2],
    ['screenshot-4.png', 1080, 1920, 2]
  ]
  let bad = 0
  const seen = new Map()
  for (const [name, w, h, maxMB] of rules) {
    const file = join(OUT, name)
    if (!existsSync(file)) { console.error(`缺 ${name}`); bad++; continue }
    const { width, height } = pngSize(file)
    const mb = statSync(file).size / 1024 / 1024
    const dup = seen.get(md5(file))
    if (name.startsWith('screenshot')) seen.set(md5(file), name)
    const ok = width === w && height === h && mb <= maxMB && !dup
    console.log(`${ok ? '✓' : '✗'} ${name}  ${width}×${height}  ${mb.toFixed(1)} MB${dup ? `（与 ${dup} 重复）` : ''}`)
    if (!ok) bad++
  }
  const mp4 = join(OUT, 'gameplay-demo.mp4')
  if (!existsSync(mp4)) { console.error('缺 gameplay-demo.mp4'); bad++ } else {
    const { width: w, height: h, duration: dur, codec } = mp4Info(mp4)
    const mb = statSync(mp4).size / 1024 / 1024
    const ok = w === 720 && h === 1280 && codec === 'h264' && dur >= 15 && dur <= 1800 && mb <= 500
    console.log(`${ok ? '✓' : '✗'} gameplay-demo.mp4  ${w}×${h}  ${codec}  ${dur.toFixed(1)}s  ${mb.toFixed(1)} MB`)
    if (!ok) bad++
  }
  if (bad) { console.error(`${bad} 项不合规`); process.exit(1) }
  console.log('素材齐、规格对')
}

function md5(file) {
  return createHash('md5').update(readFileSync(file)).digest('hex')
}

if (only === 'check') { check(); process.exit(0) }

mkdirSync(OUT, { recursive: true })
const server = await serve()
const url = `http://127.0.0.1:${server.address().port}/`
try {
  if (only === 'all' || only === 'poster') await poster()
  if (only === 'all' || only === 'shots') await shots(url)
  if (only === 'all' || only === 'video') await video(url)
} finally {
  server.close()
}
