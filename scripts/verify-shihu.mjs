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
  await webgl.getByRole('link', { name: '二维地图' }).click()
  await webgl.locator('#flat-route .flat-route-line').waitFor()
  assert.deepEqual(issues, [], 'no unexpected page errors')
  console.log('PASS Shihu: 390 px room search, route, step, zoom, share/deep link, theme, WebGL fallback and 3D-to-2D.')
} finally {
  await browser.close()
  if (server) await new Promise((resolve) => server.httpServer.close(resolve))
}
