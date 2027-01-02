import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { unzipSync, strFromU8 } from 'fflate'

// Minimal EXIF APP1 segment for the fake camera's JPEG. No real photo or GPS data.
function taggedJpeg(jpeg) {
  const tiff = Buffer.alloc(210)
  tiff.write('II')
  tiff.writeUInt16LE(42, 2)
  tiff.writeUInt32LE(8, 4)
  function directory(start, entries) {
    tiff.writeUInt16LE(entries.length, start)
    entries.forEach(([tag, type, count, value], i) => {
      const at = start + 2 + i * 12
      tiff.writeUInt16LE(tag, at)
      tiff.writeUInt16LE(type, at + 2)
      tiff.writeUInt32LE(count, at + 4)
      tiff.writeUInt32LE(value, at + 8)
    })
  }
  directory(8, [
    [0x8769, 4, 1, 38],
    [0x8825, 4, 1, 56],
  ])
  directory(38, [[0x9003, 2, 20, 134]])
  directory(56, [
    [1, 2, 2, 78],
    [2, 5, 3, 154],
    [3, 2, 2, 69],
    [4, 5, 3, 178],
    [16, 2, 2, 84],
    [17, 5, 1, 202],
  ])
  tiff.write('2026:05:22 09:01:10', 134)
  const values = [31, 15, 0, 120, 30, 0, 135]
  values.forEach((n, i) => {
    tiff.writeUInt32LE(n, 154 + i * 8)
    tiff.writeUInt32LE(1, 158 + i * 8)
  })
  const header = Buffer.from([255, 225, 0, 0, 69, 120, 105, 102, 0, 0])
  header.writeUInt16BE(tiff.length + 8, 2)
  return Buffer.concat([jpeg.slice(0, 2), header, tiff, jpeg.slice(2)])
}

const remote = process.env.CAMPUS_TEST_URL
const server = remote ? null : await preview({ preview: { host: '127.0.0.1', port: 4189, strictPort: true } })
const base = remote ?? 'http://127.0.0.1:4189'
const output = process.env.CAMPUS_SCREENSHOTS
const browser = await chromium.launch({
  executablePath: process.env.CAMPUS_CHROME_EXECUTABLE,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
try {
  const p = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true })
  p.setDefaultTimeout(10000)
  const issues = []
  p.on('pageerror', (err) => issues.push(err.message))
  p.on('request', (req) => {
    if (!['GET', 'HEAD'].includes(req.method())) issues.push(req.method() + ' ' + req.url())
  })
  await p.addInitScript(() => {
    // Fixed simulated readings. Never request a real location or camera.
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        watchPosition(fn) {
          window.geoActive = true
          fn({ coords: { latitude: 31.25, longitude: 120.57, accuracy: 7, altitude: 11 }, timestamp: Date.now() })
          return 0
        },
        clearWatch() {
          window.geoActive = false
        },
      },
    })
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (options) => {
      if (window.rejectCamera) throw new DOMException('denied', 'NotAllowedError')
      const result = await original({ video: { width: 640, height: 480 }, audio: false })
      const track = result.getVideoTracks()[0]
      const settings = track.getSettings()
      track.getSettings = () => ({ ...settings, facingMode: 'environment' })
      window.track = track
      return result
    }
  })
  const get = (id) => p.locator('#' + id)
  const tap = (id) => get(id).tap()
  const snap = async (name) => {
    await p.waitForTimeout(120)
    if (output) {
      await mkdir(output, { recursive: true })
      await p.screenshot({ path: output + '/' + name + '.png' })
    }
    assert.equal(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth > innerWidth ||
          document.getElementById('controls').getBoundingClientRect().bottom > innerHeight + 1,
      ),
      false,
    )
  }
  await p.goto(base + '/survey/index.html#B05')
  await p.locator('#camera[href]').tap()
  // A visible HTML shell can arrive before the module and the local photo index on Pages.
  await p.locator('#start:enabled').waitFor()
  await snap('station')
  assert.equal(await get('station').inputValue(), 'B05')
  assert.equal(await get('position').innerText(), '未标记')
  await get('floor').selectOption('2F')
  await get('note').fill('=C5，门厅')
  await tap('start')
  await p.waitForFunction(() => !document.querySelector('#shutter').disabled)
  await p.evaluate(() => {
    const e = new Event('deviceorientation')
    Object.assign(e, { webkitCompassHeading: 73, webkitCompassAccuracy: 6, beta: 90, gamma: 0 })
    window.dispatchEvent(e)
  })
  await p.waitForFunction(() => document.querySelector('#heading').textContent.includes('73°'))
  await snap('camera')
  await tap('shutter')
  await get('count').getByText('1', { exact: true }).waitFor()
  await tap('finish')
  assert.equal(await p.evaluate(() => window.geoActive || window.track.readyState !== 'ended'), false)
  await p.reload()
  await get('count').getByText('1', { exact: true }).waitFor()
  await tap('album')
  await p.locator('.item button').first().tap()
  await tap('switch-view')
  const box = await get('map').boundingBox()
  await p.touchscreen.tap(box.x + 150, box.y + 150)
  await p.touchscreen.tap(box.x + 245, box.y + 150)
  await snap('two-points')
  assert.match(await get('heading').innerText(), /东 90°/)
  await tap('save')
  await get('library').locator('[data-close]').tap()
  // A plain image has neither EXIF time nor GPS. Reusing the live readings would be wrong.
  const bytes = await p.screenshot()
  await get('file').setInputFiles({ name: 'no-gps.png', mimeType: 'image/png', buffer: bytes })
  await get('save').waitFor()
  assert.equal(await get('gps').innerText(), '未记录')
  assert.equal(await get('heading').innerText(), '缺朝向')
  await get('degrees').fill('0')
  await tap('save')
  await snap('library')
  await tap('pack')
  const [download] = await Promise.all([p.waitForEvent('download'), tap('download')])
  const files = unzipSync(new Uint8Array(await readFile(await download.path())))
  const { photos } = JSON.parse(strFromU8(files['manifest.json']))
  assert.equal(photos.length, 2)
  const [first, second] = photos
  assert.equal(first.fix.accuracyM, 7)
  assert.equal(first.direction.degrees, 73)
  assert.equal(first.heading.degrees, 90)
  assert.equal(first.heading.source, 'target')
  assert.equal(first.floor, '2F')
  assert.equal(first.positionSource, 'tap')
  assert.equal(first.station, 'B05')
  assert.equal(first.width, 640)
  assert.ok(files[first.file].length > 1000)
  assert.equal(second.fix, null)
  assert.equal(second.capturedAt, null)
  assert.equal(second.heading.degrees, 0)
  assert.deepEqual(Buffer.from(files[second.file]), bytes)
  assert.ok(strFromU8(files['photos.csv']).includes("'=C5"))
  assert.deepEqual(
    JSON.parse(strFromU8(files['gps.geojson'])).features.map((f) => f.geometry.coordinates),
    [[120.57, 31.25]],
  )
  const svg = strFromU8(files['positions.svg'])
  assert.ok(svg.includes('rotate(90)'))
  assert.equal(
    await p.evaluate((s) => new DOMParser().parseFromString(s, 'image/svg+xml').documentElement.localName, svg),
    'svg',
  )
  await p.locator('.item button').first().tap()
  p.once('dialog', (d) => d.accept())
  await tap('remove')
  await get('library').locator('[data-close]').tap()
  await p.evaluate(() => {
    window.rejectCamera = true
  })
  await tap('start')
  await get('notice').filter({ hasText: '相机未能' }).waitFor()
  assert.equal(await p.evaluate(() => window.geoActive), false)
  await p.goto(base + '/capture.html')
  await get('count').getByText('1', { exact: true }).waitFor()
  await get('file').setInputFiles({
    name: 'tagged.jpg',
    mimeType: 'image/jpeg',
    buffer: taggedJpeg(files[first.file]),
  })
  await get('save').waitFor()
  assert.equal(await get('gps').innerText(), '有经纬度')
  assert.match(await get('heading').innerText(), /东南 135°/)
  assert.match(await get('record').innerText(), /2026.*120.500000, 31.250000/s)
  await tap('save')
  await get('library').locator('[data-close]').tap()
  await p.goto(base + '/capture.html?station=B17')
  await get('count').getByText('2', { exact: true }).waitFor()
  assert.equal(await get('station').inputValue(), 'B17')
  assert.equal(await get('position').innerText(), '未标记')
  assert.ok(await get('use-plan').isHidden())
  await snap('b17')
  await get('station').selectOption('')
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
    [1366, 820],
  ]) {
    await p.setViewportSize({ width, height })
    await snap('free-' + width)
  }
  assert.deepEqual(issues, [])
  console.log('PASS photo capture, map correction, local storage, import, ZIP, denial and responsive layout')
} finally {
  await browser.close()
  if (server) await new Promise((resolve) => server.httpServer.close(resolve))
}
