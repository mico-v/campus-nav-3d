import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = process.env.CAMPUS_TEST_URL ? null : await preview({
  preview: { host: '127.0.0.1', port: 4192, strictPort: true },
})
const base = process.env.CAMPUS_TEST_URL ?? 'http://127.0.0.1:4192'
const dir = process.env.CAMPUS_SCREENSHOTS
const browser = await chromium.launch({
  executablePath: process.env.CAMPUS_CHROME_EXECUTABLE,
  args: ['--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  if (dir) await mkdir(dir, { recursive: true })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', err => { console.error(err); errors.push(err.message) })
  const select = page.getByRole('combobox', { name: '切换校区' })
  async function check(name, value) {
    assert.equal(await select.inputValue(), value)
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth - innerWidth,
      header: document.querySelector('header').scrollWidth - innerWidth,
      picker: document.querySelector('.campus-picker').getBoundingClientRect().width,
    }))
    assert.ok(layout.width <= 0 && layout.header <= 0 && layout.picker >= 44, name + JSON.stringify(layout))
    if (dir) await page.screenshot({ path: dir + '/' + name + '.png' })
  }
  async function switchCampus(key, view, shell = '') {
    await select.selectOption(key)
    await page.waitForURL(url => url.search === '?campus=' + key + '&view=' + view + shell)
    await page.locator(view === '2d' ? '#flat-canvas' : '#scene canvas').waitFor()
  }
  async function isolated() {
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
      .some(entry => /api\/campus|models\/shihu/.test(entry.name))), false)
  }
  await page.goto(base + '/demo.html?campus=tianping&view=2d&from=tp-west-gate&to=tp-dorm-16&shell=1')
  await page.locator('#flat-route .flat-route-line').waitFor()
  assert.match(await page.locator('#flat-summary').innerText(), /西门.*学生宿舍16号楼/)
  const end = await page.locator('.flat-pin--destination').boundingBox()
  const controls = await page.locator('.flat-controls').boundingBox()
  assert.ok(end.y + end.height < controls.y)
  await isolated()
  await check('route', 'tianping')
  await switchCampus('shihu', '2d', '&shell=1')
  assert.equal(await page.locator('#flat-summary').isVisible(), false)
  await check('shihu-2d', 'shihu')
  await switchCampus('tianping', '2d', '&shell=1')
  assert.equal(await page.locator('#flat-summary').isVisible(), false)
  await check('mobile2d', 'tianping')
  await page.setViewportSize({ width: 320, height: 568 })
  await check('compact-2d', 'tianping')
  await page.locator('#flat-search').fill('一教')
  await page.locator('#flat-results button').filter({ hasText: '第一教学楼' }).first().click()
  assert.match(await page.locator('#flat-place').innerText(), /第一教学楼/)
  await page.setViewportSize({ width: 1360, height: 820 })
  await page.goto(base + '/demo.html?campus=tianping&view=2d')
  await check('plan', 'tianping')
  const dorms = await page.locator('.flat-labels text:visible').allTextContents()
  assert.equal(dorms.filter(t => /舍/.test(t)).length, 16)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await check('plan-dark', 'tianping')
  await page.emulateMedia({ colorScheme: 'light' })
  assert.match(await page.locator('#flat-3d').getAttribute('href'), /campus=tianping/)
  await page.setViewportSize({ width: 390, height: 844 })
  const library = page.waitForResponse(r => r.url().endsWith('/tianping/library.glb'))
  await page.locator('#flat-3d').click()
  await page.locator('#scene canvas').waitFor()
  assert.ok((await library).ok())
  assert.equal(await page.locator('#nav-modes button:disabled').count(), 2)
  assert.equal(await page.locator('[data-outdoor]').count(), 6)
  await isolated()
  await check('phone', 'tianping')
  await page.locator('#fit-camera').click()
  await check('full', 'tianping')
  await page.setViewportSize({ width: 320, height: 568 })
  await check('compact-3d', 'tianping')
  await switchCampus('shihu', '3d')
  await check('shihu-3d', 'shihu')
  await switchCampus('tianping', '3d')
  await page.reload()
  await page.locator('#scene canvas').waitFor()
  await check('reload-3d', 'tianping')
  await page.goto(base + '/demo.html?campus=unknown')
  await page.getByRole('heading', { name: '未找到该校区' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS campus picker, Tianping routes and models, pack isolation, 2D/3D, small screens, deep links and theme')
} finally {
  await browser.close()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
}
