import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = process.env.CAMPUS_TEST_URL ? null : await preview({
  preview: { host: '127.0.0.1', port: 4181, strictPort: true },
})
const base = process.env.CAMPUS_TEST_URL ?? 'http://127.0.0.1:4181'
const dir = process.env.CAMPUS_SCREENSHOTS
const errors = []
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.CAMPUS_CHROME_EXECUTABLE,
    args: ['--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
  if (dir) await mkdir(dir, { recursive: true })
  const page = await browser.newPage({
    viewport: { width: 393, height: 696 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  })
  page.on('pageerror', error => errors.push(error.message))

  async function snap(label) {
    // The longest camera flight takes 800 ms.
    await page.waitForTimeout(900)
    if (dir) await page.screenshot({ path: dir + '/' + label + '.png' })
    const m = await page.evaluate(() => {
      const box = selector => {
        const rect = document.querySelector(selector)?.getBoundingClientRect()
        return rect?.height ? rect.toJSON() : null
      }
      const hud = box('.camera-hud-inner')
      const covered = [...document.querySelectorAll('.map-label')].filter(el => {
        if (el.style.pointerEvents !== 'auto') return false
        const r = el.getBoundingClientRect()
        return r.left < hud.right && r.right > hud.left && r.bottom > hud.top && r.top < hud.bottom
      })
      return {
        height: innerHeight, overflow: document.documentElement.scrollWidth - innerWidth,
        canvas: box('#scene canvas'), header: box('.appbar'), footer: box('.status-bar'),
        detail: box('#detail-card'), levels: box('#indoor-levels'), menu: box('#sidebar'),
        summary: box('#nav-summary'), hud, covered: covered.map(el => el.textContent),
        drawer: document.querySelector('#sidebar').dataset.drawer,
      }
    })
    console.log(label, m.canvas.width, '×', m.canvas.height, 'px visible map')
    assert.equal(m.overflow, 0)
    assert.equal(m.header.bottom, m.canvas.top)
    assert.equal(m.drawer, 'peek')
    assert.equal(m.menu.top, m.footer.top)
    assert.ok(m.canvas.bottom <= (m.detail ?? m.summary ?? m.footer).top)
    assert.ok(m.hud.bottom <= m.canvas.bottom)
    assert.deepEqual(m.covered, [])
    assert.ok(!m.detail || !m.summary)
    if (m.detail) assert.ok(m.detail.bottom <= m.footer.top)
    if (m.levels) assert.ok(m.levels.bottom <= m.detail.bottom && m.levels.top >= m.detail.top)
    if (label === 'closed') assert.ok(!m.detail && !m.levels)
    if (label === 'route') assert.ok(m.summary && !m.detail)
    if (label === 'building') assert.ok(m.detail.height < 70)
    assert.ok(m.canvas.height / m.height >= (label === 'expanded' ? 0.38 : 0.54))
  }

  // Exercise the projected footprint and actual CSS at two camera distances.
  await page.goto(base + '/demo.html?view=3d')
  const c4 = page.locator('.building-label[aria-label="C4教学楼"]')
  await page.waitForFunction(() => document.querySelector('.building-label[aria-label="C4教学楼"]')?.style.opacity === '1')
  const homeSize = await c4.evaluate(el => parseFloat(getComputedStyle(el).fontSize))
  await page.locator('#fit-camera').tap()
  await page.waitForFunction(() => document.querySelector('.building-label[aria-label="C4教学楼"]')?.textContent === 'C4')
  assert.ok(await c4.evaluate(el => parseFloat(getComputedStyle(el).fontSize)) < homeSize)
  await page.locator('#reset-camera').tap()
  await page.waitForFunction(size => {
    const el = document.querySelector('.building-label[aria-label="C4教学楼"]')
    return el.style.opacity === '1' && parseFloat(getComputedStyle(el).fontSize) === size
  }, homeSize)

  await page.goto(base + '/demo.html?view=3d&building=place-32')
  await page.locator('#place-enter').waitFor()
  await page.locator('#detail-close').tap()
  await page.locator('.building-label').filter({ hasText: 'C5教学楼' }).tap()
  await snap('building')
  await page.locator('#place-more').tap()
  await snap('expanded')
  await page.locator('#place-more').tap()
  await page.locator('#place-enter').tap()
  await page.locator('.indoor-level-btn[data-level="2"]').tap()
  await snap('floor')
  await page.locator('.room-picker select').selectOption('c5-301')
  await page.locator('#place-name').getByText(/C5-301/).waitFor()
  await snap('room')
  await page.locator('#detail-close').tap()
  await snap('closed')
  await page.locator('#restore-place').tap()
  await page.setViewportSize({ width: 320, height: 568 })
  await page.locator('#theme-toggle').tap()
  await snap('small')
  await page.locator('#theme-toggle').tap()
  await page.setViewportSize({ width: 844, height: 390 })
  await snap('landscape')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.indoor-exit-btn').tap()
  await page.locator('#drawer-handle').tap()
  await page.locator('[data-showcase-building]').first().tap()
  await snap('menu-selection')
  await page.goto(base + '/demo.html?view=3d&from=place-02&to=place-03')
  await page.locator('.walk-controls button').last().tap()
  await snap('route')
  const gate = page.locator('.map-label').filter({ hasText: /^二号门$/ })
  assert.ok(await gate.count() > 0)
  assert.ok(await gate.evaluateAll(labels => labels.every(el => el.style.opacity === '0')),
    'the gate label must yield to the active navigation arrow')
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
}
