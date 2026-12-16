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
  await page.goto(base + '/demo.html?campus=tianping&building=place-03&level=1&view=3d')
  await page.locator('#open-shihu').waitFor()
  assert.equal(await page.locator('canvas, #flat-canvas, #entity-search').count(), 0)
  assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
    .some(entry => /api\/campus|models\/shihu|three-vendor|campus-data/.test(entry.name))), false)
  await check('tianping', 'tianping')
  await select.selectOption('shihu')
  await page.locator('#scene canvas').waitFor()
  assert.equal(new URL(page.url()).search, '?campus=shihu&view=3d')
  await check('shihu-3d', 'shihu')
  await page.setViewportSize({ width: 320, height: 568 })
  await check('compact-3d', 'shihu')
  await select.selectOption('tianping')
  await page.locator('#open-shihu').waitFor()
  await page.reload()
  await check('compact-waiting', 'tianping')
  await page.goto(base + '/demo.html?campus=shihu&view=2d&from=place-02&to=place-03&shell=1')
  await page.locator('#flat-route .flat-route-line').waitFor()
  await check('compact-2d', 'shihu')
  await select.selectOption('tianping')
  await page.locator('#open-shihu').waitFor()
  assert.equal(new URL(page.url()).search, '?campus=tianping&view=2d&shell=1')
  await page.setViewportSize({ width: 1360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await check('waiting-dark', 'tianping')
  await page.locator('#open-shihu').click()
  await page.locator('#flat-canvas').waitFor()
  assert.equal(new URL(page.url()).search, '?campus=shihu&view=2d&shell=1')
  await check('shihu-2d', 'shihu')
  await page.goto(base + '/demo.html?campus=unknown')
  await page.getByRole('heading', { name: '未找到该校区' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS campus picker, pending isolation, 2D/3D, small screens, deep links and theme')
} finally {
  await browser.close()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
}
