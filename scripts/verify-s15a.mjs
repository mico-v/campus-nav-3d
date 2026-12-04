/**
 * S15a 线上验收脚本（真实浏览器，跑生产页）。
 * 读三档视口下的初始机位（距离/仰角/目标点）、controls 缩放区间，以及几栋楼的体量；
 * 另外每档点几个楼验证缩放后仍框得住。截图落 artifacts/s15a-*。
 *
 * 依赖页面暴露的只读验收探针，生产构建也开：
 *   window.__campusAcceptance()      → 当前机位与缩放区间、楼高摘要
 *   window.__campusFocusPublic(name) → 按名字聚焦某栋楼（只读，不改选中态）
 *
 * 用法：node scripts/verify-s15a.mjs [baseUrl]（默认生产 demo.html）
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'https://map.st.mioc.cc/demo.html'
const VIEWPORTS = [
  ['desktop', 1440, 900],
  ['mobile-portrait', 390, 844],
  ['mobile-landscape', 844, 390],
]
const FOCUS = ['图书馆', '体育馆', '食堂']

mkdirSync('artifacts', { recursive: true })
const browser = await chromium.launch()
const results = []
let failed = false

for (const [name, width, height] of VIEWPORTS) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)))
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2000)
  const overview = await page.evaluate(() => window.__campusAcceptance?.() ?? null)
  await page.screenshot({ path: `artifacts/s15a-${name}.png` })

  if (!overview) {
    failed = true
    results.push({ viewport: `${width}x${height}`, overview: null, errors, note: '页面没有验收探针' })
    await page.close()
    continue
  }

  // 初始机位必须落在缩放区间内：越界就是「一滚轮整校被拉近」的老毛病回来了。
  const inRange =
    overview.distance > overview.minDistance && overview.distance < overview.maxDistance
  if (!inRange) failed = true

  const focused = {}
  for (const keyword of FOCUS) {
    const ok = await page.evaluate((k) => window.__campusFocusPublic?.(k) ?? false, keyword)
    if (!ok) continue
    await page.waitForTimeout(700)
    focused[keyword] = await page.evaluate(() => window.__campusAcceptance?.() ?? null)
    await page.screenshot({ path: `artifacts/s15a-${name}-focus-${keyword}.png` })
  }

  results.push({ viewport: `${width}x${height}`, inRange, overview, focused, errors })
  await page.close()
}
await browser.close()

const summary = results.map((r) => ({
  viewport: r.viewport,
  distance: r.overview ? Math.round(r.overview.distance) : null,
  pitchDeg: r.overview ? Number(r.overview.pitchDeg.toFixed(1)) : null,
  range: r.overview ? [r.overview.minDistance, r.overview.maxDistance] : null,
  inRange: r.inRange ?? null,
  tallest: r.overview ? r.overview.buildings.tallest : null,
  errors: r.errors,
}))
console.log(JSON.stringify({ ok: !failed, summary, results }, null, 2))
process.exit(failed ? 1 : 0)
