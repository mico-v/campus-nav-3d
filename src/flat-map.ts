import './flat-map.css'
import { createDataSource, toCampusData } from './data/adapter'
import { loadLiveCampusOrFallback } from './data/liveCampus'
import type { Building } from './data/campusData'
import { planRouteWithVia, resolveBuildingIndex, type RouteSummary } from './navigation/route'
import { guideSteps, type GuidePoint } from './navigation/guide'
import { escapeHtml, searchEntities } from './ui/panel'

type SearchResult = ReturnType<typeof searchEntities>[number]
type Box = [number, number, number, number]
const root = document.querySelector<HTMLElement>('#app')
if (!root) throw new Error('找不到地图容器')
const app: HTMLElement = root
const address = new URL(location.href)
const switchedFrom3D = address.searchParams.get('view') !== '2d'
const source = createDataSource({ kind: 'static' })
const data = await loadLiveCampusOrFallback(toCampusData(await source.load()))
const esc = escapeHtml
const round = (value: number) => String(Math.round(value * 10) / 10)
const coords = (points: GuidePoint[]) => points.map(([x, z]) => `${round(x)},${round(z)}`).join(' ')
const allPoints = data.buildings.flatMap((b) => b.footprint?.length ? b.footprint : [b.position])
  .concat(data.roads.flatMap((r) => r.points))
const fit = (points: GuidePoint[], minimum = 180): Box => {
  const finite = points.filter(([x, z]) => Number.isFinite(x) && Number.isFinite(z))
  if (finite.length === 0) return [-500, -300, 1000, 600]
  let [x1, z1] = finite[0]; let [x2, z2] = finite[0]
  for (const [x, z] of finite) {
    x1 = Math.min(x, x1); z1 = Math.min(z, z1); x2 = Math.max(x, x2); z2 = Math.max(z, z2)
  }
  const width = Math.max(minimum, (x2 - x1) * 1.2)
  const height = Math.max(minimum * 0.72, (z2 - z1) * 1.2)
  return [(x1 + x2 - width) / 2, (z1 + z2 - height) / 2, width, height]
}
const initialBox = fit(allPoints)
let box: Box = [...initialBox]
function encodeHref(view: '2d' | '3d'): string {
  const url = new URL(location.href)
  url.searchParams.set('view', view)
  return url.href
}
app.innerHTML = `
<main class="flat-app" aria-label="石湖校区地图">
  <header class="flat-bar">
    <a href="./index.html" class="flat-brand" aria-label="CampusNav 项目首页"><span class="flat-logo" aria-hidden="true">◇</span><span>CampusNav<small>${esc(data.name)}</small></span></a>
    <nav class="flat-mode" aria-label="地图视图"><span aria-current="page">二维</span><a id="flat-3d" href="${esc(encodeHref('3d'))}">三维</a></nav>
    <button id="flat-theme" class="flat-theme" type="button" aria-label="切换深浅主题">◐</button>
  </header>
  <section class="flat-stage" aria-label="地图画布">
    <svg id="flat-canvas" role="group" aria-label="校园示意图" tabindex="0" preserveAspectRatio="xMidYMid meet">
      <g class="flat-zone">${data.zones.filter((z) => z.footprint?.length).map((z) => `<polygon points="${coords(z.footprint!)}" />`).join('')}</g>
      <g class="flat-water">${data.waters.filter((w) => w.footprint?.length).map((w) => `<polygon points="${coords(w.footprint!)}" />`).join('')}</g>
      <g class="flat-field">${data.fields.filter((f) => f.footprint?.length).map((f) => `<polygon points="${coords(f.footprint!)}" />`).join('')}</g>
      <g class="flat-roads">${data.roads.filter((r) => r.kind !== 'canal').map((r) => `<polyline points="${coords(r.points)}" />`).join('')}</g>
      <g class="flat-buildings">${data.buildings.map((b, i) => {
        const [x, z] = b.position
        const shape = b.footprint && b.footprint.length >= 3
          ? `<polygon points="${coords(b.footprint)}" />`
          : `<rect x="${round(x - 7)}" y="${round(z - 7)}" width="14" height="14" />`
        return `<g data-place="${i}" data-category="${esc(b.category)}"><title>${esc(b.name)}</title>${shape}</g>`
      }).join('')}</g>
      <g class="flat-labels" aria-hidden="true">${data.buildings.filter((b) => b.category === 'gate' || b.category === 'library' || /^C[456]教学楼$|^教学2楼$|^(二|三)食堂$|^音乐厅$|^行政楼$|^塔影阁$/.test(b.name)).map((b) => `<text x="${round(b.position[0])}" y="${round(b.position[1])}">${esc(b.name)}</text>`).join('')}</g>
      <g id="flat-route" aria-hidden="true"></g>
    </svg>
    <div class="flat-controls" role="group" aria-label="地图缩放">
      <button id="flat-zoom-in" type="button" aria-label="放大">＋</button><button id="flat-zoom-out" type="button" aria-label="缩小">－</button><button id="flat-reset" type="button" aria-label="查看全校">◎</button>
    </div>
    <div class="flat-caption">校园示意图 · 未配准 GPS</div>
  </section>
  <aside class="flat-panel" aria-label="查地点和规划路线">
    <div class="flat-sheet-head"><div><p>校园地图</p><h1>${esc(data.name.replace(/^.* · /, ''))}</h1></div><button id="flat-collapse" type="button" aria-expanded="true" aria-controls="flat-sheet-body">收起</button></div>
    <div id="flat-sheet-body" class="flat-sheet-body">
      ${switchedFrom3D ? '<p class="flat-note" role="status">当前设备未能启动三维地图，已切换到二维。</p>' : ''}
      <label class="flat-label" for="flat-search">找建筑、教室或地标</label>
      <div class="flat-search"><input id="flat-search" type="search" autocomplete="off" enterkeyhint="search" placeholder="例如：二号门、C4-302"><ul id="flat-results" aria-label="搜索结果" hidden></ul></div>
      <div id="flat-place" class="flat-place" hidden></div>
      <form id="flat-plan" class="flat-plan">
        <p class="flat-section"><span>步行路线</span><button type="button" id="flat-swap" aria-label="互换起点与终点">交换 ⇄</button></p>
        <label class="flat-stop"><span class="flat-dot"></span><span>起点</span><select id="flat-from" aria-label="起点"><option value="">选择起点</option></select></label>
        <label class="flat-stop"><span class="flat-dot flat-dot--to"></span><span>终点</span><select id="flat-to" aria-label="终点"><option value="">选择终点</option></select></label>
        <button type="submit" class="flat-primary">规划步行路线</button>
      </form>
      <section id="flat-summary" aria-live="polite" aria-label="步行路线结果" hidden></section>
      <p class="flat-credit">轮廓参考 <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap 贡献者</a> · 部分点位和路线待实地核验</p>
    </div>
  </aside>
</main>`
const q = <T extends Element>(sel: string) => app.querySelector<T>(sel)!
const svg = q<SVGSVGElement>('#flat-canvas')
const overlay = q<SVGGElement>('#flat-route')
const search = q<HTMLInputElement>('#flat-search')
const results = q<HTMLUListElement>('#flat-results')
const place = q<HTMLDivElement>('#flat-place')
const from = q<HTMLSelectElement>('#flat-from')
const to = q<HTMLSelectElement>('#flat-to')
const summary = q<HTMLElement>('#flat-summary')
const collapse = q<HTMLButtonElement>('#flat-collapse')
const body = q<HTMLDivElement>('#flat-sheet-body')
let items: SearchResult[] = []
let selectedIndex: number | null = null
let selectedDetail = ''
let targetDetail = ''
let targetQuery = ''
let route: RouteSummary | null = null
let step = -1
let animation = 0
const setBox = (next: Box): void => {
  if (animation) { cancelAnimationFrame(animation); animation = 0 }
  box = next
  svg.setAttribute('viewBox', box.map(round).join(' '))
  const scale = Math.max(box[2] / (svg.clientWidth || 1), box[3] / (svg.clientHeight || 1))
  svg.style.setProperty('--flat-label-size', `${round(scale * 13)}px`)
  svg.style.setProperty('--flat-label-halo', `${round(scale * 2.5)}px`)
  svg.style.setProperty('--flat-pin-size', `${round(scale * 6)}px`)
  svg.style.setProperty('--flat-step-size', `${round(scale * 9)}px`)
}
const flyTo = (next: Box): void => {
  if (animation) { cancelAnimationFrame(animation); animation = 0 }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setBox(next); return }
  const start: Box = [...box]
  const started = performance.now()
  const tick = (now: number): void => {
    const t = Math.min(1, (now - started) / 260)
    const eased = 1 - (1 - t) ** 3
    animation = 0
    setBox(start.map((value, i) => value + (next[i] - value) * eased) as Box)
    if (t < 1) animation = requestAnimationFrame(tick)
  }
  animation = requestAnimationFrame(tick)
}
setBox(initialBox)
const zoom = (factor: number): void => {
  const nextWidth = Math.max(75, Math.min(initialBox[2] * 2, box[2] * factor))
  const nextHeight = box[3] * nextWidth / box[2]
  setBox([box[0] + (box[2] - nextWidth) / 2, box[1] + (box[3] - nextHeight) / 2, nextWidth, nextHeight])
}
const showPanel = (open: boolean): void => {
  body.hidden = !open
  collapse.setAttribute('aria-expanded', String(open))
  collapse.textContent = open ? '收起' : '展开'
}
const setSelection = (index: number | null, detail = '', level?: number): void => {
  selectedIndex = index
  selectedDetail = detail
  const building = index === null ? undefined : data.buildings[index]
  svg.querySelectorAll('[data-place]').forEach((g) => g.classList.toggle('is-active', g.getAttribute('data-place') === String(index)))
  place.hidden = !building
  if (!building) { place.replaceChildren(); return }
  const floor = level === undefined ? undefined : building.floors?.find((f) => f.level === level)
  place.innerHTML = `<div><strong>${esc(detail || building.name)}</strong>${detail ? `<p>${esc(building.name)}${floor?.name ? ` · ${esc(floor.name)}` : ''} · 室内样板，门点未核验</p>` : ''}</div><div class="flat-place-actions"><button type="button" data-end="from">设为起点</button><button type="button" data-end="to">去这里</button></div>`
  setBox(fit(building.footprint?.length ? building.footprint : [building.position], 270))
}
const ordered = data.buildings.map((building, index) => ({ building, index }))
  .sort((a, b) => Number(b.building.category === 'gate') - Number(a.building.category === 'gate') || a.building.name.localeCompare(b.building.name, 'zh-CN'))
const opts = ordered.map(({ building, index }) => `<option value="${index}">${esc(building.name)}</option>`).join('')
from.insertAdjacentHTML('beforeend', opts)
to.insertAdjacentHTML('beforeend', opts)
const selection = (value: string): number | null => value === '' ? null : Number(value)
const setEnd = (field: HTMLSelectElement, index: number, detail = ''): void => {
  field.value = String(index)
  if (field === to) { targetDetail = detail; targetQuery = detail ? search.value.trim() || detail : '' }
}
const shareState = (): void => {
  const url = new URL(location.href)
  url.searchParams.set('view', '2d')
  const i = selection(from.value), j = selection(to.value)
  for (const [key, index] of [['from', i], ['to', j]] as const) {
    if (index !== null && data.buildings[index]) url.searchParams.set(key, data.buildings[index].id)
    else url.searchParams.delete(key)
  }
  url.searchParams.delete('mode')
  if (targetQuery) url.searchParams.set('q', targetQuery)
  else if (search.value.trim()) url.searchParams.set('q', search.value.trim())
  else url.searchParams.delete('q')
  history.replaceState(null, '', url)
  q<HTMLAnchorElement>('#flat-3d').href = encodeHref('3d')
}

function renderSearch(): void {
  items = search.value.trim() ? searchEntities(data, search.value).slice(0, 8) : []
  results.hidden = !search.value.trim()
  results.innerHTML = items.length
    ? items.map((item, index) => `<li><button type="button" data-result="${index}">${esc(item.name)}${item.subtitle ? `<small>${esc(item.subtitle)}</small>` : ''}</button></li>`).join('')
    : '<li class="flat-empty">没有找到，试试楼名或门牌号</li>'
}
function selectResult(item: SearchResult): void {
  if (item.kind === 'room' && item.buildingIndex !== undefined) setSelection(item.buildingIndex, item.name, item.level)
  if (item.kind === 'building' && item.index !== undefined) setSelection(item.index)
  if (item.kind === 'poi') {
    const poi = data.pois.find((p) => p.id === item.id)
    if (!poi) return
    const index = poi.sourceBuildingId ? data.buildings.findIndex((b) => b.id === poi.sourceBuildingId) : -1
    if (index >= 0) setSelection(index, isIndoorPoi(data.buildings[index], poi.id) ? item.name : '', item.level)
    else {
      setSelection(null)
      place.hidden = false
      place.innerHTML = `<div><strong>${esc(item.name)}</strong><p>这一地标未接入路网</p></div>`
      setBox(fit([[poi.position[0], poi.position[2]]], 270))
    }
  }
  results.hidden = true
}
function isIndoorPoi(building: Building, id: string): boolean {
  return Boolean(building.floors?.some((f) => f.rooms?.some((r) => r.id === id)))
}
function routeMarkers(): void {
  if (!route) { overlay.replaceChildren(); return }
  const active = guideSteps(route)[step]?.at
  overlay.innerHTML = `<polyline class="flat-route-halo" points="${coords(route.geometry)}" /><polyline class="flat-route-line" points="${coords(route.geometry)}" />${route.stops.filter((item) => item.role !== 'via').map((item) => `<circle class="flat-pin flat-pin--${item.role}" cx="${round(item.position[0])}" cy="${round(item.position[1])}" r="11" />`).join('')}${active ? `<circle class="flat-active-step" cx="${round(active[0])}" cy="${round(active[1])}" r="17" />` : ''}`
}
function renderRoute(focus = true): void {
  route = null
  step = -1
  const a = selection(from.value), b = selection(to.value)
  shareState()
  if (a === null || b === null) {
    summary.hidden = true; summary.replaceChildren(); routeMarkers(); return
  }
  const result = planRouteWithVia(data, { originIndex: a, destinationIndex: b, via: [], mode: 'pedestrian' })
  summary.hidden = false
  if (!result.route) {
    summary.innerHTML = `<p class="flat-note">${esc(result.error?.message ?? '没有可用的步行路线')}</p>`
    routeMarkers(); return
  }
  route = result.route
  const steps = guideSteps(route)
  summary.innerHTML = `
    <div class="flat-trip"><div><p>步行路线 · 示意</p><h2>${esc(data.buildings[a].name)} → ${esc(data.buildings[b].name)}</h2></div><button type="button" id="flat-share">复制路线</button></div>
    <p class="flat-note">${targetDetail ? `<strong>${esc(targetDetail)}</strong>的室内门点未核验，路线仅到建筑附近。` : '路线只到建筑附近，不保证对应实际出入口。旧路网未配准，不显示实测距离或到达时间。'}</p>
    <details class="flat-steps" open><summary>路线预览 · 手动选择步骤</summary><ol>${steps.map((item, i) => `<li><button type="button" data-step="${i}">${esc(item.text)}</button></li>`).join('')}</ol></details>`
  routeMarkers()
  if (focus) flyTo(fit(route.geometry, 240))
}

search.addEventListener('input', renderSearch)
search.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') results.hidden = true
  if (event.key === 'Enter' && items[0] && !results.hidden) { event.preventDefault(); selectResult(items[0]) }
  if (event.key === 'ArrowDown') results.querySelector('button')?.focus()
})
results.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-result]')
  const item = button ? items[Number(button.dataset.result)] : undefined
  if (item) selectResult(item)
})
place.addEventListener('click', (event) => {
  const mode = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-end]')?.dataset.end
  if (!mode || selectedIndex === null) return
  setEnd(mode === 'from' ? from : to, selectedIndex, selectedDetail)
  if (from.value !== '' && to.value !== '') renderRoute()
  else (mode === 'from' ? to : from).focus()
})
q<HTMLFormElement>('#flat-plan').addEventListener('submit', (event) => {
  event.preventDefault()
  if (!from.value) { from.focus(); return }
  if (!to.value) { to.focus(); return }
  renderRoute()
  summary.scrollIntoView({ block: 'nearest' })
})
from.addEventListener('change', () => { if (route || !summary.hidden) renderRoute() })
to.addEventListener('change', () => { targetDetail = ''; targetQuery = ''; if (route || !summary.hidden) renderRoute() })
q('#flat-swap').addEventListener('click', () => {
  ;[from.value, to.value] = [to.value, from.value]
  targetDetail = ''; targetQuery = ''
  if (from.value !== '' && to.value !== '') renderRoute()
})
summary.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button')
  if (!button || !route) return
  if (button.id === 'flat-share') {
    try { await navigator.clipboard.writeText(location.href); button.textContent = '已复制' }
    catch { button.textContent = '请复制地址栏链接' }
    return
  }
  if (button.dataset.step === undefined) return
  step = Number(button.dataset.step)
  const point = guideSteps(route)[step]?.at
  if (!point) return
  summary.querySelectorAll('[data-step]').forEach((item) => item.removeAttribute('aria-current'))
  button.setAttribute('aria-current', 'step')
  flyTo(fit([point], 230))
  routeMarkers()
})
collapse.addEventListener('click', () => showPanel(body.hasAttribute('hidden')))
window.addEventListener('resize', () => setBox(box), { passive: true })
q('#flat-zoom-in').addEventListener('click', () => zoom(0.77))
q('#flat-zoom-out').addEventListener('click', () => zoom(1.3))
q('#flat-reset').addEventListener('click', () => setBox(route ? fit(route.geometry, 240) : initialBox))
q('#flat-theme').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = next
  try { localStorage.setItem('campusnav-theme', next) } catch { /* private WebView */ }
})
let drag: { id: number; x: number; y: number; box: Box; dragged: boolean } | null = null
let pinch: { length: number; center: GuidePoint; box: Box } | null = null
const pointers = new Map<number, GuidePoint>()
const touchGeometry = (): { length: number; center: GuidePoint } | null => {
  const [a, b] = pointers.values()
  return a && b ? { length: Math.max(8, Math.hypot(a[0] - b[0], a[1] - b[1])),
    center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] } : null
}
svg.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return
  if (animation) setBox(box)
  pointers.set(event.pointerId, [event.clientX, event.clientY])
  const multi = touchGeometry()
  if (multi) {
    pinch = { ...multi, box: [...box] }
    for (const id of pointers.keys()) svg.setPointerCapture(id)
    drag = null
  } else drag = { id: event.pointerId, x: event.clientX, y: event.clientY, box: [...box], dragged: false }
})
svg.addEventListener('pointermove', (event) => {
  if (!pointers.has(event.pointerId)) return
  pointers.set(event.pointerId, [event.clientX, event.clientY])
  const multi = touchGeometry()
  if (pinch && multi) {
    const [x, z, w, h] = pinch.box
    const factor = Math.max(75 / w, Math.min(initialBox[2] * 2 / w, pinch.length / multi.length))
    // Use the same meet projection as SVG: translate the pinch center as fingers move.
    const rect = svg.getBoundingClientRect()
    const k = Math.max(w / (rect.width || 1), h / (rect.height || 1))
    const ox = (pinch.center[0] - rect.left - rect.width / 2) * k
    const oz = (pinch.center[1] - rect.top - rect.height / 2) * k
    setBox([x + (w / 2 + ox) * (1 - factor) - (multi.center[0] - pinch.center[0]) * k * factor,
      z + (h / 2 + oz) * (1 - factor) - (multi.center[1] - pinch.center[1]) * k * factor, w * factor, h * factor])
    return
  }
  if (!drag || event.pointerId !== drag.id) return
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y
  if (!drag.dragged && Math.hypot(dx, dy) < 6) return
  if (!drag.dragged) svg.setPointerCapture(event.pointerId)
  drag.dragged = true
  const k = Math.max(drag.box[2] / (svg.clientWidth || 1), drag.box[3] / (svg.clientHeight || 1))
  setBox([drag.box[0] - dx * k, drag.box[1] - dy * k, drag.box[2], drag.box[3]])
})
const endPointer = (event: PointerEvent): void => {
  pointers.delete(event.pointerId)
  if (pinch) {
    const multi = touchGeometry()
    pinch = multi ? { ...multi, box: [...box] } : null
    drag = null
    return
  }
  if (!drag || event.pointerId !== drag.id) return
  if (event.type === 'pointerup' && !drag.dragged) {
    const item = (event.target as Element).closest<SVGGElement>('[data-place]')
    if (item) { setSelection(Number(item.dataset.place)); showPanel(true) }
  }
  drag = null
}
svg.addEventListener('pointerup', endPointer)
svg.addEventListener('pointercancel', endPointer)
svg.addEventListener('wheel', (event) => { event.preventDefault(); zoom(event.deltaY > 0 ? 1.16 : 0.86) }, { passive: false })
svg.addEventListener('keydown', (event) => {
  const directions: Record<string, GuidePoint> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  const delta = directions[event.key]
  if (delta) { event.preventDefault(); setBox([box[0] + delta[0] * box[2] / 8, box[1] + delta[1] * box[3] / 8, box[2], box[3]]) }
  if (event.key === '+' || event.key === '=') zoom(0.77)
  if (event.key === '-') zoom(1.3)
})
const initialFrom = resolveBuildingIndex(data, address.searchParams.get('from'))
const initialTo = resolveBuildingIndex(data, address.searchParams.get('to'))
const initialQuery = address.searchParams.get('q')
if (initialQuery) {
  search.value = initialQuery
  const candidate = searchEntities(data, initialQuery)[0]
  if (candidate) selectResult(candidate)
} else {
  const building = resolveBuildingIndex(data, address.searchParams.get('building'))
  if (building !== null) setSelection(building)
}
if (initialFrom !== null) setEnd(from, initialFrom)
if (initialTo !== null) setEnd(to, initialTo, initialTo === selectedIndex ? selectedDetail : '')
if (initialFrom !== null && initialTo !== null) renderRoute()
