import './style.css'
import { bearing, blank, exifFields, heading, label, normalize, type Mark, type Shot } from './model'
import { instruments, openCamera, capture, inspect } from './camera'
import { archive } from './archive'
import { fieldMap, followUp, followUps, plannedBearing, station, stations } from './field-map'
import { el, library } from './library'

const store = archive()
const backup = new Map<string, Blob>()
const photos: Shot[] = []
const sensors = instruments()
const video = document.querySelector('video')!
const photo = el<HTMLImageElement>('full')
const point = el<HTMLSelectElement>('station')
const floor = el<HTMLSelectElement>('floor')
const input = (id: string) => el<HTMLInputElement>(id)
const details = document.querySelector<HTMLElement>('.details')!
const settings = input('sensors')
const guide = el<HTMLAnchorElement>('guide')
const context: Mark = blank()
let mark = context,
  editing: Shot | null = null
let stream: MediaStream | null = null,
  session = 0,
  pending = false,
  saving = false
let showMedia = false,
  mode: 'pin' | 'aim' = 'pin',
  timer = 0,
  pulse = 0
let available = true
const load = async (id: string) => backup.get(id) ?? (await store.photo(id))
const showLibrary = library(load, openShot)
const localWarning = '无法写入本机存储，未持久保存的照片关页即丢失。请立即打包下载。'

function toast(message: string) {
  clearTimeout(timer)
  el('toast').textContent = message
  el('toast').hidden = false
  timer = window.setTimeout(() => {
    el('toast').hidden = true
  }, 3000)
}
function notice(message = '') {
  el('notice').hidden = !message
  el('notice').textContent = message
  if (message) details.scrollTop = 0
}
function count() {
  el('count').textContent = String(photos.length)
  el('recent').textContent = '已拍 ' + photos.length + ' 张'
  el('recent').disabled = !photos.length || saving
  if (!available || backup.size) notice(localWarning)
}

const map = fieldMap(document.querySelector<SVGSVGElement>('#map')!, (p) => {
  if (mode === 'pin') {
    mark.positionSource = 'tap'
    mark.position = p
    if (mark.target) mark.manualDeg = null
    mark.target = null
    mode = 'aim'
  } else if (!mark.position) {
    toast('请先点选你站的位置')
    return
  } else {
    if (bearing(mark.position, p) === null) {
      toast('请点离站位远一些的目标')
      return
    }
    mark.target = p
    mark.manualDeg = null
    input('degrees').value = ''
  }
  refresh()
})

function refresh() {
  const live = sensors.read(Date.now())
  const fix = editing ? editing.fix : live.fix
  const sensor = editing ? editing.direction : live.direction
  const current = heading(mark, sensor)
  el('gps').textContent = fix
    ? fix.accuracyM == null
      ? '有经纬度'
      : '±' + Math.ceil(fix.accuracyM) + ' m'
    : editing
      ? '未记录'
      : stream
        ? live.gps
        : '未开启'
  el('gps').classList.toggle('weak', (fix?.accuracyM ?? 0) > 30)
  el('direction-title').textContent =
    current?.source === 'target'
      ? '图上朝向'
      : current?.source === 'manual'
        ? '手动朝向'
        : current?.source === 'exif'
          ? '原图方向'
          : current
            ? (sensor?.accuracyDeg ?? 0) > 20
              ? '指南针偏差大'
              : '指南针估计'
            : '镜头朝向'
  el('heading').textContent = current
    ? label(current.degrees)
    : editing
      ? '缺朝向'
      : stream
        ? live.compass
        : '待记录'
  el('gps-title').textContent = (fix?.accuracyM ?? 0) > 30 ? '定位偏差大' : '定位精度'
  el('position-title').textContent = mark.positionSource === 'station' ? '采用建议点' : '地图站位'
  el('position').textContent = mark.position ? mark.position.map((n) => Math.round(n)).join(', ') : '未标记'
  el('pin').setAttribute('aria-pressed', String(mode === 'pin'))
  el('aim').setAttribute('aria-pressed', String(mode === 'aim'))
  el('clear-pin').disabled = !mark.position
  el('auto').disabled = mark.manualDeg === null && !mark.target && !input('degrees').value
  const ref = station(mark.station)
  el('hint').textContent =
    mode === 'pin'
      ? ref && !mark.position
        ? '虚线是建议点 · 点图标记站位'
        : '点图标记你站的位置'
      : !mark.position
        ? '请先标站位'
        : mark.target
          ? '已标朝向 · 点图调整目标'
          : '点图选择镜头对准的位置'
  const task = followUp(mark.station)
  el('recommended').hidden = !ref && !task
  el('use-plan').hidden = !ref
  if (ref) el('plan').textContent = '建议朝' + label(plannedBearing(ref)) + ' · ' + ref.aim
  if (task) el('plan').textContent = '补拍 · ' + task.aim
  map.mark(mark.station, mark.position, mark.target, current?.degrees ?? null)
  guide.href = './survey/index.html' + (ref ? '#' + ref.id : '')
  const info = [
    mark.station,
    mark.floor,
    mark.target || mark.manualDeg !== null
      ? '已锁定手动朝向，转身请改标'
      : mark.position
        ? '已固定站位，移动请改标'
        : '',
  ].filter(Boolean)
  el('live-mark').hidden = !stream || !info.length
  el('live-mark').textContent = info.join(' · ')
  el('shutter').disabled = saving || !stream || video.readyState < 2 || !showMedia
}
function display(media: boolean) {
  showMedia = media
  el('map-panel').hidden = media
  el('media').hidden = !media
  el('switch-view').hidden = !editing && !stream
  el('switch-view').textContent = media ? '标注地图' : editing ? '看照片' : '回到取景'
  el('idle').hidden = !!stream || !!editing
  el('live').hidden = !stream
  el('edit').hidden = !editing
  el('permission').hidden = el('privacy').hidden = !!editing || !!stream
  el('record').hidden = !editing
  el('stop').hidden = video.hidden = !!editing
  photo.hidden = !editing
  document.querySelector<HTMLElement>('.reticle')!.hidden = !!editing
  document.body.classList.toggle('shooting', !!stream && media)
  refresh()
}
function fill() {
  point.value = mark.station
  floor.value = mark.floor
  input('note').value = mark.note
  input('degrees').value = mark.manualDeg === null ? '' : String(mark.manualDeg)
  mode = mark.position ? 'aim' : 'pin'
  details.scrollTop = 0
  refresh()
  map.reset()
}
const extra = document.createElement('optgroup')
extra.label = '补拍任务 · 请现场标记站位'
for (const s of followUps) extra.append(new Option(s.id + ' · ' + s.loc, s.id))
point.add(extra)
for (const s of stations) point.add(new Option(s.id + ' · ' + s.loc, s.id))
for (let i = 1; i <= 15; i++) floor.add(new Option(i + 'F'))
point.onchange = () => {
  mark.station = point.value
  mode = 'pin'
  if (!editing || mark.positionSource === 'station') {
    mark.positionSource = null
    mark.position = mark.target = null
    mark.manualDeg = null
    input('degrees').value = ''
  }
  refresh()
  map.reset()
}
floor.onchange = () => {
  mark.floor = floor.value
  refresh()
}
input('note').oninput = () => {
  mark.note = input('note').value
}
input('degrees').oninput = () => {
  const field = input('degrees')
  mark.manualDeg = field.value !== '' && field.validity.valid ? normalize(field.valueAsNumber) : null
  mark.target = null
  refresh()
}
el('use-plan').onclick = () => {
  const ref = station(mark.station)
  if (!ref) return
  mark.positionSource = 'station'
  mark.position = [ref.x, ref.y]
  mark.target = null
  mode = 'aim'
  refresh()
  map.reset()
}
el('auto').onclick = () => {
  mark.target = null
  mark.manualDeg = null
  input('degrees').value = ''
  refresh()
}
el('clear-pin').onclick = () => {
  mark.positionSource = null
  mark.position = mark.target = null
  mode = 'pin'
  refresh()
}
el('switch-view').onclick = () => {
  if (!showMedia && !input('degrees').reportValidity()) return
  display(!showMedia)
}
el('fit').onclick = () => map.reset()
el('zoom-in').onclick = () => map.zoom(1.45)
el('zoom-out').onclick = () => map.zoom(1 / 1.45)
el('pin').onclick = () => {
  mode = 'pin'
  refresh()
}
el('aim').onclick = () => {
  if (!mark.position) {
    toast('先点图标记你的站位')
    mode = 'pin'
  } else mode = 'aim'
  refresh()
}
el('help').onclick = () => el<HTMLDialogElement>('manual').showModal()
document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach((b) => {
  b.onclick = () => b.closest('dialog')!.close()
})

function stop() {
  session++
  sensors.stop()
  clearInterval(pulse)
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  video.srcObject = null
  pending = false
  el('start').disabled = el('album').disabled = el('import').disabled = saving
  display(false)
}
el('start').onclick = async () => {
  if (pending || saving || stream || !input('degrees').reportValidity()) return
  if (!navigator.mediaDevices?.getUserMedia) {
    notice('当前浏览器无法打开相机。请用 Safari 或 Chrome 在 HTTPS 下打开，也可以直接导入照片。')
    return
  }
  pending = true
  const id = ++session
  el('start').disabled = el('import').disabled = true
  notice('请允许使用相机。定位和方向不可用时，可在地图上手动标记。')
  sensors.start(settings.checked)
  try {
    const cam = await openCamera()
    if (session !== id || document.hidden) {
      cam.stream.getTracks().forEach((t) => t.stop())
      if (session === id) stop()
      return
    }
    stream = cam.stream
    sensors.setRear(cam.rear)
    stream.getVideoTracks()[0].onended = () => {
      if (id === session) stop()
    }
    notice()
    display(true)
    video.srcObject = stream
    await video.play()
    if (session !== id) return
    pulse = window.setInterval(refresh, 350)
    refresh()
    if (!cam.rear) toast('无法确认后置镜头，请手动标记朝向')
    else if (mark.manualDeg !== null || mark.target) toast('当前使用手动朝向，转身后请重新标记')
  } catch {
    if (id !== session) return
    stop()
    notice('相机未能开启，请检查浏览器相机权限，或用系统相机拍照后导入。')
  }
}
el('stop').onclick = () => stop()
el('finish').onclick = () => {
  stop()
  if (photos.length) showLibrary(photos)
}
window.addEventListener('pagehide', () => {
  if (pending || stream) stop()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && stream) stop()
})
function busy(v: boolean) {
  saving = v
  el('album').disabled = el('finish').disabled = v
  el('import').disabled = el('start').disabled = v || pending
  el('save').disabled = el('remove').disabled = el('cancel').disabled = v
  count()
  refresh()
}

async function persist(s: Shot, blob?: Blob) {
  try {
    if (!available) throw Error()
    await store.save(s, blob ?? backup.get(s.id))
    backup.delete(s.id)
  } catch {
    if (blob) backup.set(s.id, blob)
    else if (!backup.has(s.id)) throw Error('保存修改失败')
    if (stream) stop()
    notice(localWarning)
  }
  const index = photos.findIndex((v) => v.id === s.id)
  if (index < 0) photos.unshift(s)
  else photos[index] = s
  count()
}

async function saveNew(blob: Blob, s: Omit<Shot, 'bytes' | 'thumbnail' | 'width' | 'height' | 'type' | 'id'>) {
  const info = await inspect(blob)
  const shot: Shot = { ...s, ...info, bytes: blob.size, type: blob.type, id: crypto.randomUUID() }
  await persist(shot, blob)
  return shot
}
el('shutter').onclick = async () => {
  if (!stream || saving || !showMedia || !input('degrees').reportValidity()) return
  const now = Date.now()
  const { fix, direction } = sensors.read(now)
  const data = structuredClone(mark)
  const time = new Date(now).toISOString()
  busy(true)
  try {
    const image = await capture(video)
    await saveNew(image, {
      ...data,
      source: 'camera',
      capturedAt: time,
      recordedAt: time,
      fix,
      direction,
      originalName: '',
    })
    const missing = [!fix && !data.position && '位置', !heading(data, direction) && '朝向'].filter(Boolean)
    toast(
      backup.size
        ? localWarning
        : missing.length
          ? '已拍 · 请补标' + missing.join('和')
          : '已保存到本机 · 第 ' + photos.length + ' 张',
    )
  } catch {
    toast('拍摄失败，请重试或从相册导入')
  } finally {
    busy(false)
  }
}

el('import').onclick = () => input('file').click()
input('file').onchange = async () => {
  const f = input('file').files?.[0]
  input('file').value = ''
  if (!f || saving || stream) return
  if (!/^image\/(jpeg|png|webp|heic|heif|avif)$/i.test(f.type)) {
    notice('请选择 JPEG、PNG、WebP 或设备支持的 HEIC 照片。')
    return
  }
  busy(true)
  try {
    const { parse } = await import('exifr')
    const meta = await parse(f, { gps: true, exif: true, translateValues: false, reviveValues: false }).catch(
      () => null,
    )
    const shot = await saveNew(f, {
      ...blank(),
      station: context.station,
      recordedAt: new Date().toISOString(),
      source: 'file',
      originalName: f.name,
      ...exifFields(meta ?? {}),
    })
    await openShot(shot)
    toast('已导入本机，可点「标注地图」补充站位')
  } catch {
    notice('照片解码失败。请换一张浏览器能显示的照片，或转为 JPEG 后再试。')
  } finally {
    busy(false)
  }
}

function leaveEdit() {
  editing = null
  mark = context
  if (photo.src) URL.revokeObjectURL(photo.src)
  photo.removeAttribute('src')
  notice()
  display(false)
  fill()
  count()
}

async function openShot(s: Shot) {
  if (stream || pending) stop()
  try {
    const blob = await load(s.id)
    if (!blob) throw Error()
    photo.src = URL.createObjectURL(blob)
    editing = s
    mark = {
      positionSource: s.positionSource,
      station: s.station,
      floor: s.floor,
      note: s.note,
      position: s.position,
      target: s.target,
      manualDeg: s.manualDeg,
    }
    const source = s.source === 'camera' ? '网页拍摄' : '相册导入'
    const gps = s.fix ? '经纬度 ' + s.fix.longitude.toFixed(6) + ', ' + s.fix.latitude.toFixed(6) : '无经纬度'
    const angle = s.direction
      ? '原始朝向 ' +
        label(s.direction.degrees) +
        (s.direction.pitchDeg === null ? '' : ' · 俯仰 ' + s.direction.pitchDeg + '°')
      : '无原始方向'
    el('record').textContent =
      source +
      ' · ' +
      s.width +
      ' × ' +
      s.height +
      ' · ' +
      (s.capturedAt ? new Date(s.capturedAt).toLocaleString('zh-CN', { hour12: false }) : '拍摄时间未知') +
      '\n' +
      gps +
      ' · ' +
      angle
    notice(backup.has(s.id) ? localWarning : '')
    display(true)
    fill()
  } catch {
    toast('无法读取本机照片')
  }
}
el('save').onclick = async () => {
  if (!editing || saving || !input('degrees').reportValidity()) return
  busy(true)
  try {
    await persist({ ...editing, ...mark })
    leaveEdit()
    showLibrary(photos)
  } catch {
    notice('保存失败，请检查设备空间再重试。')
  } finally {
    busy(false)
  }
}
el('cancel').onclick = () => {
  leaveEdit()
  showLibrary(photos)
}
el('remove').onclick = async () => {
  if (!editing || !confirm('从本机取景器删除这张照片和标注？删除后不能恢复。')) return
  const id = editing.id
  busy(true)
  try {
    if (!backup.has(id)) await store.remove(id)
    backup.delete(id)
    photos.splice(
      photos.findIndex((s) => s.id === id),
      1,
    )
    leaveEdit()
    showLibrary(photos)
  } catch {
    notice('删除失败，照片仍保留。')
  } finally {
    busy(false)
  }
}
el('album').onclick = el('recent').onclick = () => {
  if (saving) return
  if (editing) {
    if (!confirm('放弃尚未保存的标注并返回照片列表？')) return
    leaveEdit()
  }
  if (stream || pending) stop()
  showLibrary(photos)
}
window.addEventListener('beforeunload', (e) => {
  if (backup.size || saving) {
    e.preventDefault()
    e.returnValue = true
  }
})

const initial = new URLSearchParams(location.search).get('station')?.toUpperCase() ?? ''
context.station = (station(initial) ?? followUp(initial))?.id ?? ''
fill()
display(false)
busy(true)
store
  .list()
  .then((list) => {
    photos.push(...list.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)))
  })
  .catch(() => {
    available = false
  })
  .finally(() => busy(false))
