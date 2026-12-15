import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 4197, strictPort: true } })
const base = 'http://127.0.0.1:4197'
const dir = process.env.CAMPUS_SCREENSHOTS
const errors = []
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.CAMPUS_CHROME_EXECUTABLE,
    args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],
  })
  if (dir) await mkdir(dir, {recursive:true})
  const page = await browser.newPage({viewport:{width:1100,height:735}})
  page.on('pageerror', e=>errors.push(e.message))
  const snap = async label => {
    await page.waitForTimeout(250)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth))
    if (dir) await page.screenshot({path:dir+'/'+label+'.png'})
    console.log(label)
  }
  await page.goto(base+'/structure.html?floor=3')
  await page.locator('canvas').waitFor()
  await snap('floor')
  for (const mode of ['stack','hall','court']) {
    await page.locator('[data-mode="'+mode+'"]').click()
    await snap(mode)
  }
  await page.locator('[data-mode=stack]').click()
  await page.locator('[data-jump="10"]').click()
  assert.match(await page.locator('#title').textContent(),/10F/)
  await snap('upper')
  await page.locator('#find').fill('美术展厅')
  assert.equal(await page.locator('#details button').count(),2)
  await page.locator('#details button').last().click()
  assert.match(await page.locator('#title').textContent(),/9F/)
  await page.locator('#top').click()
  await snap('top')
  await page.setViewportSize({width:393,height:696})
  await page.locator('[data-mode=stack]').click()
  await snap('mobile-stack')
  assert.equal(await page.locator('#markers button:visible').count(),11)
  await page.locator('[data-jump="5"]').click()
  for (let i=1;i<=11;i++) {
    await page.locator('[data-floor="'+i+'"]').click()
    assert.equal(await page.locator('#title').textContent(),i+'F · 图书馆')
    if (i===1 || i===11) await snap('mobile-'+i)
  }
  if (process.env.STANDALONE) {
    await page.goto('about:blank')
    await page.setContent(await readFile(process.env.STANDALONE,'utf8'))
    await page.locator('[data-mode=stack]').click()
    await page.locator('[data-jump="5"]').click()
    await page.locator('#markers button').last().click()
    assert.match(await page.locator('#details [aria-pressed=true]').textContent(),/数字文献/)
    await snap('offline')
  }
  await page.goto(base+'/demo.html?view=3d&building=place-05&level=9')
  await page.locator('.indoor-level-btn[data-level="10"]').click()
  await page.locator('.room-picker select').selectOption('lib-11f-journal')
  await page.locator('#place-name').getByText(/学报编辑部/).waitFor()
  await page.waitForTimeout(1000)
  await snap('map')
  await page.locator('#place-more').click()
  await page.locator('a[href*="structure.html"]').click()
  assert.match(await page.locator('#title').textContent(),/11F/)
  assert.deepEqual(errors,[])
  console.log('PASS structure')
} finally {
  await browser?.close()
  await new Promise(resolve=>server.httpServer.close(resolve))
}
