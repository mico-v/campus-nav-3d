import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = process.env.CAMPUS_TEST_URL ? null : await preview({
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
})
const base = process.env.CAMPUS_TEST_URL ?? 'http://127.0.0.1:4173'
const browser = await chromium.launch({
  ...(process.env.CAMPUS_CHROME_EXECUTABLE ? { executablePath: process.env.CAMPUS_CHROME_EXECUTABLE } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const shots = process.env.CAMPUS_SCREENSHOTS
const issues = []
const watch = (page) => page.on('pageerror', (error) => issues.push(error.message))
try {
  if (shots) await mkdir(shots, { recursive: true })
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
  watch(phone)
  await phone.goto(`${base}/demo.html?view=2d`)
  await phone.getByRole('heading', { name: '石湖校区' }).waitFor()
  const search = phone.getByRole('searchbox', { name: '找建筑、教室或地标' })
  await search.fill('二号门')
  await phone.getByRole('list', { name: '搜索结果' }).getByRole('button', { name: /二号门/ }).first().click()
  await phone.getByRole('button', { name: '设为起点' }).click()
  await search.fill('C4-302')
  await phone.getByRole('list', { name: '搜索结果' }).getByRole('button', { name: /C4-302/ }).first().click()
  await phone.getByRole('button', { name: '去这里' }).click()
  const result = phone.getByRole('region', { name: '步行路线结果' })
  await result.getByText('路线仅到建筑附近', { exact: false }).waitFor()
  assert.ok(await phone.locator('#flat-route .flat-route-line').isVisible(), 'mobile route visible')
  assert.ok(phone.url().includes('from=place-02') && phone.url().includes('to=place-03'), 'share state retained')
  const move = result.locator('[data-step]').first()
  await move.click()
  assert.equal(await move.getAttribute('aria-current'), 'step')
  assert.ok(await phone.locator('.flat-active-step').isVisible(), 'current step visible')
  const canvas = phone.getByRole('group', { name: '校园示意图' })
  const previous = await canvas.getAttribute('viewBox')
  await phone.getByRole('button', { name: '放大' }).click()
  assert.notEqual(await canvas.getAttribute('viewBox'), previous)
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 390, 'no horizontal overflow')
  await phone.getByRole('button', { name: '切换深浅主题' }).click()
  if (shots) await phone.screenshot({ path: `${shots}/石湖-手机路线.png` })
  await phone.getByRole('button', { name: '下一步' }).click()
  await phone.locator('#current-step').getByText(/范公桥/).waitFor({timeout:4000})
  assert.equal(new URL(phone.url()).searchParams.get('step'), '1')
  await phone.reload()
  await phone.locator('#current-step').getByText(/范公桥/).waitFor({timeout:4000})
  await phone.locator('#indoor').click({timeout:4000})
  for (let level = 1; level < 3; level++) await phone.locator('#draft .flat-primary').click()
  await phone.locator('#draft').getByText(/3F .*C4-302/).waitFor({timeout:4000})
  assert.ok(await phone.locator('#draft .target-room').isVisible())
  if (shots) await phone.screenshot({path: `${shots}/石湖-室内推测.png`})
  await phone.locator('#draft .flat-primary').click()
  await phone.locator('#edit-trip').click()
  await search.fill('学行楼')
  await phone.getByRole('list', { name: '搜索结果' }).getByRole('button', { name: /C6教学楼/ }).first().click({timeout:4000})
  await phone.locator('[data-level="2"]').click()
  await phone.locator('[data-room="c6-302"]').click()
  await phone.locator('[data-end=to]').click()
  await phone.locator('#indoor').waitFor({timeout:4000})
  await phone.goto(`${base}/demo.html?view=2d&campus=shihu&from=west-hall-3&to=west-hall-5`)
  // The path is vertical. Its SVG bounds have zero width even with a painted stroke.
  await phone.locator('.flat-route-line').waitFor({ state: 'attached' })
  const west = await phone.evaluate(() => {
    const rect = el => el.getBoundingClientRect()
    const stage = rect(document.querySelector('#flat-canvas'))
    const reserved = [...document.querySelectorAll('.flat-controls,.flat-caption,.flat-pin')].map(rect)
    const labels = [...document.querySelectorAll('.flat-labels text')]
      .filter(el => getComputedStyle(el).visibility === 'visible' && /组团|看台|二食堂|驿站/.test(el.textContent))
    const overlaps = labels.filter(el => {
      const b = rect(el)
      return b.left < stage.left || b.right > stage.right || b.top < stage.top || b.bottom > stage.bottom ||
        reserved.some(r => b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top)
    })
    return { overlaps: overlaps.map(el => el.textContent), halls: labels.filter(el => /[35]组团.*大厅/.test(el.textContent)).length }
  })
  assert.ok(west.halls >= 2, 'west access points remain labelled')
  assert.deepEqual(west.overlaps, [], 'west labels clear of controls and route pins')
  if (shots) await phone.screenshot({ path: `${shots}/石湖-二食堂穿行.png` })
  await phone.goto(`${base}/demo.html?view=2d&campus=shihu&from=place-02&to=place-33`)
  await phone.locator('.flat-pin--origin').waitFor()
  const gate = phone.locator('.flat-labels text').filter({ hasText: /^二号门$/ })
  const gateBox = await gate.boundingBox()
  const pinBox = await phone.locator('.flat-pin--origin').boundingBox()
  assert.ok(gateBox && pinBox && gateBox.y + gateBox.height < pinBox.y, 'gate name clears origin pin')
  const courtBox = await phone.locator('.teaching-court').filter({ hasText: 'C6教学楼' }).boundingBox()
  const mapBox = await phone.locator('#flat-canvas').boundingBox()
  assert.ok(courtBox && mapBox && courtBox.x + courtBox.width <= mapBox.x + mapBox.width,
    'Gate 2 route includes the full C6 court and its east gallery')
  if (shots) await phone.screenshot({ path: `${shots}/石湖-二号门至C6.png` })
  await phone.close()
  const noGpu = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  // Mimic a device that does not expose WebGL; do not change production browser behavior.
  await noGpu.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type.includes('webgl') ? null : original.call(this, type, ...args)
    }
  })
  watch(noGpu)
  await noGpu.goto(`${base}/demo.html?from=place-02&to=place-03`)
  await noGpu.getByText('当前设备未能启动三维地图', { exact: false }).waitFor()
  assert.ok(await noGpu.locator('#flat-route .flat-route-line').isVisible(), 'deep link after WebGL fallback')
  if (shots) await noGpu.screenshot({ path: `${shots}/石湖-桌面路线.png` })
  await noGpu.close()
  const webgl = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  watch(webgl)
  await webgl.goto(`${base}/demo.html?view=3d&from=place-02&to=place-03`)
  await webgl.locator('#scene canvas').waitFor({ timeout: 12000 })
  await webgl.getByText('未配准，不显示距离与用时', { exact: false }).waitFor()
  if (shots) await webgl.screenshot({ path: `${shots}/石湖-三维路线.png` })
  await webgl.locator('.walk-controls button').last().click({timeout:7000})
  assert.equal(new URL(webgl.url()).searchParams.get('step'), '0')
  if (shots) await webgl.screenshot({ path: `${shots}/石湖-三维引导.png` })
  await webgl.getByRole('link', { name: '二维地图' }).click()
  await webgl.locator('#flat-route .flat-route-line').waitFor()
  await webgl.locator('#current-step').getByText(/二号门/).waitFor({timeout:5000})
  await webgl.getByRole('button', { name: '自动预览' }).click()
  await webgl.waitForURL(url => url.searchParams.get('step') === '1')
  await webgl.getByRole('button', { name: '暂停预览' }).click()
  assert.equal(await webgl.getByRole('button', { name: '自动预览' }).getAttribute('aria-pressed'), 'false')
  const modelResponse = webgl.waitForResponse(r => r.url().endsWith('/courts/c4.glb'), { timeout: 15000 })
  await webgl.goto(`${base}/demo.html?view=3d&building=place-03`)
  assert.ok((await modelResponse).ok(), 'C4 close detail model served')
  await webgl.locator('#scene canvas').waitFor()
  if (shots) await webgl.screenshot({path: `${shots}/石湖-C4.png`})
  await webgl.goto(`${base}/demo.html?campus=shihu&view=3d&building=place-03&level=2&draftRoom=c4-302`)
  await webgl.locator('#details').getByText(/推测室内布局/).waitFor({timeout:7000})
  if (shots) await webgl.screenshot({path: `${shots}/石湖-C4三楼.png`})
  assert.deepEqual(issues, [], 'no unexpected page errors')
  console.log('PASS Shihu: 390 px room search, route, step, zoom, share/deep link, theme, WebGL fallback and 3D-to-2D.')
} finally {
  await browser.close()
  if (server) await new Promise((resolve) => server.httpServer.close(resolve))
}
