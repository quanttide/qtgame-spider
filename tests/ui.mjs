import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const ROOT = resolve(import.meta.dirname, '..')
const CHROME = process.env.CHROME_PATH || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome')
let browser, server, url

before(async () => {
  const html = await readFile(resolve(ROOT, 'src/index.html'))
  server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(html)
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  url = `http://127.0.0.1:${server.address().port}/`
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] })
})

after(async () => {
  await browser?.close()
  if (server) await new Promise((ok) => server.close(ok))
})

const card = (rank, suit = 0, up = true) => ({ rank, suit, up })

// 局面构造器：十列各垫两张盖牌，再按需覆盖
function makeState(cols) {
  const base = []
  for (let i = 0; i < 10; i++) base.push([card(2, 0, false), card(3, 0, false)])
  cols?.forEach(([col, cards]) => { base[col] = cards })
  return { diff: 1, cols: base, stock: [], found: 0, moves: 0, score: 500 }
}

async function openGame(t, { viewport = { width: 1100, height: 800 }, state = null, fresh = false, pickDiff = false } = {}) {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto(url)
  if (fresh) await page.evaluate(() => localStorage.removeItem('qtgame-spider-save'))
  if (state) await page.evaluate((v) => localStorage.setItem('qtgame-spider-save', JSON.stringify(v)), state)
  if (fresh || state) await page.reload()
  await page.waitForTimeout(120)
  if (pickDiff) { await page.locator('[data-diff="1"]').click(); await page.waitForTimeout(150) }
  return { page, errors, close: () => context.close() }
}

const stats = (page) => page.evaluate(() => ({
  cards: document.querySelectorAll('#board .card').length,
  faceup: document.querySelectorAll('#board .card.face').length,
  facedown: document.querySelectorAll('#board .card.back').length,
  moves: document.getElementById('moves').textContent,
  found: document.getElementById('found').textContent,
  score: document.getElementById('score').textContent,
  dealText: (document.getElementById('toprow').querySelector('.dealbtn')
    || document.getElementById('dockbar').querySelector('.dealbtn'))?.textContent.trim() || ''
}))

test('初始发牌：54 张十列、10 明 44 盖、统计与发牌次数', async (t) => {
  const { page, errors, close } = await openGame(t, { fresh: true, pickDiff: true })
  const s = await stats(page)
  assert.equal(s.cards, 54)
  assert.equal(s.faceup, 10)
  assert.equal(s.facedown, 44)
  assert.equal(s.moves, '0')
  assert.equal(s.found, '0')
  assert.equal(s.score, '500')
  assert.ok(s.dealText.includes('5'), 'deal button shows 5 deals, got ' + s.dealText)
  assert.deepEqual(errors, [])
  await close()
})

test('发牌加一轮、撤销整轮退回', async (t) => {
  const { page, errors, close } = await openGame(t, { fresh: true, pickDiff: true })
  await page.locator('#toprow .dealbtn').click()
  await page.waitForTimeout(100)
  let s = await stats(page)
  assert.equal(s.cards, 64)
  assert.equal(s.moves, '1')
  await page.locator('#undoBtn').click()
  await page.waitForTimeout(100)
  s = await stats(page)
  assert.equal(s.cards, 54)
  assert.equal(s.moves, '0')
  assert.deepEqual(errors, [])
  await close()
})

test('刷新后自动续玩本地存档', async (t) => {
  const { page, errors, close } = await openGame(t, { fresh: true, pickDiff: true })
  await page.reload()
  await page.waitForTimeout(120)
  const s = await stats(page)
  assert.equal(await page.evaluate(() => document.getElementById('startOverlay').classList.contains('on')), false)
  assert.equal(s.cards, 54)
  assert.deepEqual(errors, [])
  await close()
})

test('同花色 K→A 自动收摞并计分，撤销可退回', async (t) => {
  const run = []
  for (let r = 13; r >= 2; r--) run.push(card(r))
  const state = makeState([[0, run], [1, [card(7, 0, false), card(1)]]])
  const { page, errors, close } = await openGame(t, { state })
  const slots = page.locator('#board .slot')
  await slots.nth(1).locator('.card.face').last().click() // 选中 A
  await page.waitForTimeout(60)
  await slots.nth(0).locator('.card.face').last().click() // 放到 2 上
  await page.waitForTimeout(150)
  const s = await stats(page)
  assert.equal(s.found, '1')
  assert.equal(s.score, '599')
  await page.locator('#undoBtn').click()
  await page.waitForTimeout(120)
  const u = await stats(page)
  assert.equal(u.found, '0')
  assert.deepEqual(errors, [])
  await close()
})

test('拖拽放牌：跟手层、落点高亮、松手生效', async (t) => {
  const state = makeState([[0, [card(5, 0, false), card(9)]], [1, [card(6, 0, false), card(10)]]])
  const { page, errors, close } = await openGame(t, { state })
  const slots = page.locator('#board .slot')
  const src = await slots.nth(0).locator('.card.face').last().boundingBox()
  const dst = await slots.nth(1).boundingBox()
  const sx = src.x + src.width / 2, sy = src.y + src.height / 2
  const tx = dst.x + dst.width / 2, ty = dst.y + dst.height / 2
  await page.mouse.move(sx, sy)
  await page.mouse.down()
  await page.mouse.move(sx + 20, sy + 10, { steps: 3 })
  await page.waitForTimeout(50)
  const mid = await page.evaluate(() => ({
    layer: !!document.querySelector('.drag-layer'),
    dragging: document.body.classList.contains('dragging'),
    srcGhost: document.querySelectorAll('.card.drag-src').length
  }))
  assert.equal(mid.layer, true, 'drag layer appears')
  assert.equal(mid.dragging, true, 'body gets dragging class')
  assert.equal(mid.srcGhost, 1, 'source cards turn ghost')
  await page.mouse.move(tx, ty, { steps: 6 })
  await page.waitForTimeout(50)
  assert.equal(await page.evaluate(() => document.querySelectorAll('.slot.drop-ok').length), 1, 'valid target highlighted')
  await page.mouse.up()
  await page.waitForTimeout(120)
  const s = await stats(page)
  assert.equal(await page.evaluate(() => !!document.querySelector('.drag-layer')), false, 'drag layer cleaned')
  assert.equal(s.moves, '1')
  assert.equal(s.score, '499')
  assert.equal(await page.evaluate(() => document.querySelectorAll('#board .slot:nth-child(2) .card.face').length), 2, 'card landed on target')
  assert.deepEqual(errors, [])
  await close()
})

test('拖到放不下的列：红框提示、松手弹回原位', async (t) => {
  const state = makeState([[0, [card(5, 0, false), card(9)]], [2, [card(4, 0, false), card(3)]]])
  const { page, errors, close } = await openGame(t, { state })
  const slots = page.locator('#board .slot')
  const src = await slots.nth(0).locator('.card.face').last().boundingBox()
  const bad = await slots.nth(2).boundingBox()
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2)
  await page.mouse.down()
  await page.mouse.move(bad.x + bad.width / 2, bad.y + bad.height / 2, { steps: 8 })
  await page.waitForTimeout(50)
  assert.equal(await page.evaluate(() => document.querySelectorAll('.slot.drop-bad').length), 1, 'invalid target flagged')
  await page.mouse.up()
  await page.waitForTimeout(120)
  const s = await stats(page)
  assert.equal(s.moves, '0', 'no move counted')
  assert.equal(await page.evaluate(() => document.querySelectorAll('#board .slot:nth-child(1) .card.face').length), 1, 'card rebound in place')
  assert.equal(await page.evaluate(() => !!document.querySelector('.drag-layer')), false)
  assert.deepEqual(errors, [])
  await close()
})

test('点选方式保留：点选中、点目标放下', async (t) => {
  const state = makeState([[0, [card(5, 0, false), card(9)]], [1, [card(6, 0, false), card(10)]]])
  const { page, errors, close } = await openGame(t, { state })
  const slots = page.locator('#board .slot')
  await slots.nth(0).locator('.card.face').last().click()
  await page.waitForTimeout(60)
  assert.equal(await page.locator('#board .card.sel').count(), 1, 'card selected by click')
  await slots.nth(1).locator('.card.face').last().click()
  await page.waitForTimeout(100)
  const s = await stats(page)
  assert.equal(s.moves, '1')
  assert.deepEqual(errors, [])
  await close()
})

test('桌面发牌在顶栏、底栏隐藏', async (t) => {
  const { page, errors, close } = await openGame(t, { fresh: true, pickDiff: true })
  const s = await page.evaluate(() => ({
    dockVisible: getComputedStyle(document.getElementById('dockbar')).display !== 'none',
    topDeal: !!document.getElementById('toprow').querySelector('.dealbtn'),
    hintInDock: document.getElementById('dockbar').contains(document.getElementById('hintBtn'))
  }))
  assert.equal(s.dockVisible, false)
  assert.equal(s.topDeal, true)
  assert.equal(s.hintInDock, false)
  assert.deepEqual(errors, [])
  await close()
})

test('窄屏发牌与提示/撤销移到屏幕底部固定栏，点按生效', async (t) => {
  const { page, errors, close } = await openGame(t, {
    fresh: true, pickDiff: true, viewport: { width: 390, height: 844 }
  })
  const s = await page.evaluate(() => {
    const dock = document.getElementById('dockbar')
    const deal = dock.querySelector('.dealbtn')
    const r = deal.getBoundingClientRect()
    return {
      dockVisible: getComputedStyle(dock).display !== 'none',
      dealInDock: !!deal,
      hintInDock: dock.contains(document.getElementById('hintBtn')),
      undoInDock: dock.contains(document.getElementById('undoBtn')),
      onScreen: r.bottom <= window.innerHeight + 1 && r.top >= 0,
      topDealGone: !document.getElementById('toprow').querySelector('.dealbtn')
    }
  })
  assert.equal(s.dockVisible, true)
  assert.equal(s.dealInDock, true)
  assert.equal(s.hintInDock, true)
  assert.equal(s.undoInDock, true)
  assert.equal(s.onScreen, true, 'deal button within viewport')
  assert.equal(s.topDealGone, true)
  await page.locator('#dockbar .dealbtn').click()
  await page.waitForTimeout(100)
  const after = await stats(page)
  assert.equal(after.moves, '1')
  assert.equal(after.cards, 64)
  assert.deepEqual(errors, [])
  await close()
})
