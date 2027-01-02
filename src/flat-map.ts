import courts from './data/teaching-courts.json'
import { groundRings, parcelHost, standEdge } from './data/shihuWest'
import { guidePlayer, turnIcon } from './ui/guide-player'
import { buildingCaption } from './ui/map-labels'
import { campusStreets } from './data/shihuGeometry'
import { tianpingLandmark, tianpingSource } from './data/tianping'
import { sportsColors, sportsPlans, tianpingSports } from './data/shihuSports'
import { getDisplayRoads } from './scene/displayRules'
import { isLibraryPlan, libraryNote } from './data/libraryPlan'
import './flat-map.css'
import { loadMapCampus } from './map-campus'
import { activeCampus, bindCampusPicker, campusPicker } from './ui/campus-picker'
import type { Building } from './data/campusData'
import { planRouteWithVia, resolveBuildingIndex, type RouteSummary } from './navigation/route'
import { indoorDraft } from './navigation/indoor-route'
import { draftPanel } from './ui/indoor-preview'
import { campusNames, exterior, pointOnly } from './data/shihu'
import { walkingGuide, type GuidePoint, type GuideStep } from './navigation/guide'
import { escapeHtml, searchEntities } from './ui/panel'

type SearchResult = ReturnType<typeof searchEntities>[number]
type Box = [number, number, number, number]
const root = document.querySelector<HTMLElement>('#app')
if (!root) throw new Error('找不到地图容器')
const app: HTMLElement = root
const address = new URL(location.href)
const switchedFrom3D = address.searchParams.get('view') !== '2d'
const campusKey = activeCampus()
const { data } = await loadMapCampus(campusKey)
const esc = escapeHtml
const round = (value: number) => String(Math.round(value * 10) / 10)
const coords = (points: GuidePoint[]) => points.map(([x, z]) => `${round(x)},${round(z)}`).join(' ')
const shihu = campusKey === 'shihu'
const plans = shihu ? sportsPlans(data.fields) : tianpingSports(data.fields)
const streets = getDisplayRoads(campusStreets(data), { showCanals: false })
const fieldShapes = data.fields.map(f => {
  const plan = plans?.get(f.id)
  if (!plan) return f.footprint?.length ? `<polygon points="${coords(f.footprint)}" />` : ''
  const surfaces = plan.areas.map(({points,surface}) => {
    const [day,night] = sportsColors[surface]
    return `<polygon style="--day:${day};--night:${night}" points="${coords(points)}"/>`
  })
  return `<g class="sports-plan">${surfaces.join('')}<path d="${plan.lines.map(line => 'M'+coords(line)).join(' ')}"/></g>`
}).join('')
// These surveyed stairs are landmarks only. Deliberately leave the space
// between them blank and keep unconfirmed bridge connections off the road map.
const stairShapes = shihu && data.buildings.some(b => b.court) ? courts.landings.map(landing => {
  const { side, north, south } = landing
  const width = courts.landingWidth
  const x = courts.landmarks.find(l => l.code === 'deck')!.center[0]-width/2
  const steps = Array.from({length:7}, (_,i) => {
    const y = (side < 0 ? north : south)+side*(i+1)*3
    return 'M'+(x+3)+','+y+'h'+(width-6)
  }).join('')
  return `<rect x="${x}" y="${north}" width="${width}" height="${south-north}"/><path d="${steps}"/>`
}).join('') : ''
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
<main class="flat-app" data-campus="${campusKey}" aria-label="${esc(data.name)}地图">
  <header class="flat-bar">
    <a href="./index.html" class="flat-brand" aria-label="CampusNav 项目首页"><span class="flat-logo" aria-hidden="true">◇</span><span>CampusNav</span></a>
    ${campusPicker(campusKey)}
    <nav class="flat-mode" aria-label="地图视图"><span aria-current="page">二维</span><a id="flat-3d" href="${esc(encodeHref('3d'))}">三维</a></nav>
    <button id="flat-theme" class="flat-theme" type="button" aria-label="切换深浅主题">◐</button>
  </header>
  <section class="flat-stage" aria-label="地图画布">
    <svg id="flat-canvas" role="group" aria-label="校园示意图" tabindex="0" preserveAspectRatio="xMidYMid meet">
      <g class="flat-zone">${data.zones.filter((z) => z.footprint?.length).map((z) => `<polygon points="${coords(z.footprint!)}" />`).join('')}</g>
      <g class="flat-water">${data.waters.filter((w) => w.footprint?.length).map((w) => `<polygon points="${coords(w.footprint!)}" />`).join('')}</g>
      <g class="flat-field">${fieldShapes}</g>
      <g class="flat-trees">${data.trees.map(t => `<circle cx="${t[0]}" cy="${t[1]}" r="3.2"/>`).join('')}</g>
      <g class="flat-roads">${streets.map(r => `<polyline stroke-width="${round(r.width)}" points="${coords(r.points)}"/>`).join('')}</g>
      <g class="flat-landings" pointer-events="none">${stairShapes}</g>
      <g class="flat-buildings">${data.buildings.map((original, i) => {
        const b = shihu ? exterior(original) : original
        const [x, z] = b.position
        if (shihu && pointOnly(b)) return `<g data-place="${i}"><title>${esc(b.name)} · 位置待核</title><circle cx="${x}" cy="${z}" r="4"/></g>`
        if (b.court) {
          const { wings, spine, overhead, garden } = b.court
          return `<g data-place="${i}" class="teaching-court" data-category="academic"><title>${esc(b.name)}</title>
            <polygon class="gallery" points="${coords(b.footprint!)}"/>
            ${wings.map(row => `<polygon points="${coords(row)}"/>`).join('')}
            ${garden ? '<polygon class="court-garden" points="'+coords(garden)+'"><title>二层花池 · 下方为车库</title></polygon>' : ''}
            <polygon class="spine" points="${coords(spine)}"/>
            ${overhead ? '<polygon class="overhead" points="'+coords(overhead)+'"><title>楼内短廊 · 首层架空</title></polygon>' : ''}</g>`
        }
        const plan = b.west
        const details = plan?.kind==='dining'
          ? '<polygon points="'+coords(plan.east)+'"/><polygon class="overhead" points="'+coords(plan.link)+'"/>'
          : plan?.kind==='arcade' ? '<polygon class="lobby" points="'+coords(plan.lobby)+'"/>'
          : plan?.kind==='stand' ? [82,87,92,97].map(r=>'<polyline class="terrace" points="'+coords(standEdge(r))+'"/>').join('') : ''
        const shape = b.footprint && b.footprint.length >= 3
          ? `<polygon points="${coords(b.footprint)}" />`
          : `<rect x="${round(x - 7)}" y="${round(z - 7)}" width="14" height="14" />`
        return `<g data-place="${i}" data-category="${esc(b.category)}"><title>${esc(b.name)}</title>${shape}${details}</g>`
      }).join('')}</g>
      <g class="flat-labels" aria-hidden="true">${data.buildings.filter((b) => !shihu || b.west || b.category === 'gate' || b.category === 'library' || /^C[456]教学楼$|^教学2楼$|^(二|三)食堂$|^音乐厅$|^行政楼$|^塔影阁$/.test(b.name)).map((b) => `<text data-index="${data.buildings.indexOf(b)}" x="${round(b.position[0])}" y="${round(b.position[1])}">${esc(b.name)}</text>`).join('')}</g>
      ${shihu ? '' : `<g class="tp-features" aria-hidden="true">${data.pois.filter(p => p.id === 'tp-football').map(p => `<text x="${p.position[0]}" y="${p.position[2]}">${esc(p.name)}</text>`).join('')}</g>`}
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
      <div class="flat-search"><input id="flat-search" type="search" autocomplete="off" enterkeyhint="search" placeholder="${shihu ? '例如：二号门、C4-302' : '例如：西门、16号宿舍'}"><ul id="flat-results" aria-label="搜索结果" hidden></ul></div>
      <div class="quick-places">${(shihu ? ['二号门','学知楼','学思楼','学行楼','图书馆','食堂','宿舍'] : ['西门','图书馆','一教','食堂','宿舍','菜鸟驿站','足球场']).map(name => `<button type="button">${name}</button>`).join('')}</div>
      <div id="flat-place" class="flat-place" hidden></div>
      <form id="flat-plan" class="flat-plan">
        <p class="flat-section"><span>步行路线</span><button type="button" id="flat-swap" aria-label="互换起点与终点">交换 ⇄</button></p>
        <label class="flat-stop"><span class="flat-dot"></span><span>起点</span><select id="flat-from" aria-label="起点"><option value="">选择起点</option></select></label>
        <details id="flat-extra"><summary>添加途经点</summary><div id="flat-vias"></div></details>
        <label class="flat-stop"><span class="flat-dot flat-dot--to"></span><span>终点</span><select id="flat-to" aria-label="终点"><option value="">选择终点</option></select></label>
        <button type="submit" class="flat-primary">规划步行路线</button>
      </form>
      <section id="flat-summary" aria-live="polite" aria-label="步行路线结果" hidden></section>
      <p class="flat-credit">${shihu ? '轮廓参考 <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap 贡献者</a>' : `参考 <a href="${tianpingSource}" target="_blank" rel="noopener">易制地图 · 苏科大天平校区</a>`} · 点位和路线待实地核验</p>
    </div>
  </aside>
</main>`
bindCampusPicker(campusKey, '2d')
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
let player: ReturnType<typeof guidePlayer> | undefined
let step = -1
let steps: GuideStep[] = []
let legs: ReturnType<typeof indoorDraft> = []
const stage = q<HTMLElement>('.flat-stage')
const controls = q<HTMLElement>('.flat-controls')
const disclaimer = q<HTMLElement>('.flat-caption')
const panel = q<HTMLElement>('.flat-panel')
const head = q<HTMLElement>('.flat-sheet-head')
// The path stops outside the court. Include both rows and the eastern
// gallery so the entrance remains legible even on a narrow screen.
const routeBox = (trip: RouteSummary): Box => {
  const courts = data.buildings.filter(b => b.court && trip.stops.some(s => s.name === b.name))
  return fit([...trip.geometry, ...courts.flatMap(b => b.footprint ?? [])], 240)
}
const overview = (): void => {
  if (route) flyTo(routeBox(route))
}

let animation = 0
const setBox = (next: Box): void => {
  if (animation) { cancelAnimationFrame(animation); animation = 0 }
  box = next
  svg.setAttribute('viewBox', box.map(round).join(' '))
  const scale = Math.max(box[2] / (svg.clientWidth || 1), box[3] / (svg.clientHeight || 1))
  svg.style.setProperty('--flat-label-size', `${round(scale * 13)}px`)
  svg.style.setProperty('--flat-label-halo', `${round(scale * 2.5)}px`)
  svg.style.setProperty('--flat-pin-size', `${round(scale * 6)}px`)
  // Account for the letterboxing of an SVG with xMidYMid meet. Keep the
  // western groups' close-set outlines legible around map controls and pins.
  const width = svg.clientWidth, height = svg.clientHeight
  const left = (width - box[2] / scale) / 2 - box[0] / scale
  const top = (height - box[3] / scale) / 2 - box[1] / scale
  const obstacles = [controls, disclaimer].map(el => ({
    x:el.offsetLeft, y:el.offsetTop, w:el.offsetWidth, h:el.offsetHeight,
  }))
  const stops = new Set(route?.stops.map(s => s.name))
  const pins = route?.stops.map(s => s.position) ?? []
  if (route && steps[step]) pins.push(steps[step].at)
  const occupied: Array<[number,number,number]> = []
  const labels = Array.from(svg.querySelectorAll<SVGTextElement>('.flat-labels text'))
  // At desktop scale each dorm has room for its number. Give these labels
  // priority over adjacent amenities, which reappear when zooming in.
  const numberDorm = (b: Building) => !shihu && b.category === 'dorm' && scale <= 1.1
  const rank = (el: SVGTextElement) => {
    const index = Number(el.dataset.index)
    const b = data.buildings[index]
    if ((b.west || b.court || b.category === 'gate') && stops.has(b.name)) return -1
    return index === selectedIndex ? 0 : numberDorm(b) ? 1 : tianpingLandmark(b.id) ? 2 : 3
  }
  for (const label of labels.sort((a, b) => rank(a) - rank(b))) {
    let x = left + Number(label.getAttribute('x')) / scale
    let z = top + Number(label.getAttribute('y')) / scale
    const index = Number(label.dataset.index)
    const b = data.buildings[index]
    const landmark = numberDorm(b) || tianpingLandmark(b.id) || b.category === 'gate'
      || b.category === 'library' || /^C4教学楼$|^行政楼$/.test(b.name)
    const cap = buildingCaption(b.id===parcelHost && b.west ? '菜鸟驿站 · 1F' : b.name, Math.max(...b.size) / scale, 0, index === selectedIndex, landmark)
    if (!cap.visible) { label.style.visibility = 'hidden'; continue }
    label.style.fontSize = round(cap.font * scale) + 'px'
    label.textContent = cap.text
    const w = (cap.width - (shihu ? 0 : cap.font * 1.2)) / 2
    if (b.category === 'gate') {
      const dy = stops.has(b.name) ? -16 : 0
      label.setAttribute('dy', String(round(dy * scale)))
      z += dy
    }
    if (b.west) {
      // Shift the gallery caption towards its dorms, away from the bank road.
      const gap = (b.west.approach[0] - b.position[0]) / scale
      const dx = b.west.kind === 'arcade' ? -Math.sign(gap) * Math.max(0, w + 10 - Math.abs(gap)) : 0
      label.setAttribute('dx', String(round(dx * scale)))
      x += dx
      const badge = obstacles[1]
      const lift = z - badge.y + 7
      const dy = stops.has(b.name) && x - w < badge.x + badge.w && lift > 0 && lift < 26 ? -lift : 0
      label.setAttribute('dy', String(round(dy * scale)))
      z += dy
      const outside = x - w < 2 || x + w > width - 2 || z < cap.font + 2 || z > height - 6
      const covered = obstacles.some(r => x + w > r.x - 3 && x - w < r.x + r.w + 3
        && z + 5 > r.y && z - cap.font < r.y + r.h)
      const pinned = pins.some(([a,b]) => Math.abs(x - left - a / scale) < w + 9
        && Math.abs(z - top - b / scale) < 21)
      if (outside || covered || pinned) { label.style.visibility = 'hidden'; continue }
    }
    const collision = occupied.some(([a, b, r]) => Math.abs(x - a) < w + r + 6 && Math.abs(z - b) < 20)
    label.style.visibility = collision ? 'hidden' : 'visible'
    if (!collision) occupied.push([x, z, w])
  }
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
  if (!open) player?.pause()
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
  const floor = building.floors?.find((f) => f.level === level) ?? building.floors?.find(f => f.level === 0)
  const alias = shihu ? campusNames[building.id] : undefined
  place.innerHTML = `<div><strong>${esc(detail || building.name)}${alias ? ' · '+alias : ''}</strong>
    <p>${detail ? esc(building.name)+' · ' : ''}${(building.west || building.court) && building.info ? esc(building.info) : isLibraryPlan(building) ? libraryNote : building.indoorSource === 'draft' ? '推测室内布局 · 门点未核验' : floor ? '楼层资料 · 待核验' : shihu && pointOnly(building) ? '仅为估计点位 · 楼址待核' : '室外地点'}</p></div>
    ${isLibraryPlan(building) ? `<a href="./structure.html?floor=${(floor?.level ?? 0) + 1}">查看图书馆 11 层分解模型</a>` : ''}
    <div class="flat-place-actions"><button type="button" data-end="from">设为起点</button><button type="button" data-end="to">去这里</button></div>
    ${floor ? `<div class="draft-floors">${building.floors!.map(f => `<button type="button" data-level="${f.level}" aria-pressed="${floor.level === f.level}">${esc(f.name || String(f.level + 1)+'F')}</button>`).join('')}</div>
    <div class="room-list">${(floor.rooms ?? []).map(r => `<button type="button" data-room="${esc(r.id)}" data-at="${floor.level}">${esc(r.name)}</button>`).join('')}</div>` : ''}`
  if (!summary.hidden) editTrip()
  else showPanel(true)
  body.scrollTop = 0
  setBox(fit(building.footprint?.length ? groundRings(building).flat() : [building.position], 270))
}
const ordered = data.buildings.map((building, index) => ({ building, index }))
  .sort((a, b) => Number(b.building.category === 'gate') - Number(a.building.category === 'gate') || a.building.name.localeCompare(b.building.name, 'zh-CN'))
const opts = ordered.map(({ building, index }) => `<option value="${index}">${esc(building.name)}</option>`).join('')
from.insertAdjacentHTML('beforeend', opts)
to.insertAdjacentHTML('beforeend', opts)
const viaFields = Array.from({ length: 5 }, (_,i) => {
  const field = document.createElement('select')
  field.setAttribute('aria-label','途经点 '+(i+1))
  field.innerHTML = '<option value="">途经点 '+(i+1)+'（可选）</option>'+opts
  q('#flat-vias').append(field)
  return field
})
function viaIndexes(): number[] {
  return viaFields.filter(f => f.value !== '').map(f => Number(f.value))
}
const selection = (value: string): number | null => value === '' ? null : Number(value)
const setEnd = (field: HTMLSelectElement, index: number, detail = ''): void => {
  field.value = String(index)
  if (field === to) { targetDetail = detail; targetQuery = detail ? detail.split(' ')[0] : '' }
}
const shareState = (): void => {
  const url = new URL(location.href)
  url.searchParams.set('view', '2d')
  const i = selection(from.value), j = selection(to.value)
  for (const [key, index] of [['from', i], ['to', j]] as const) {
    if (index !== null && data.buildings[index]) url.searchParams.set(key, data.buildings[index].id)
    else url.searchParams.delete(key)
  }
  url.searchParams.delete('building')
  url.searchParams.delete('level')
  url.searchParams.delete('draftRoom')
  url.searchParams.delete('mode')
  url.searchParams.delete('step')
  url.searchParams.delete('via')
  for (const i of viaIndexes()) url.searchParams.append('via',data.buildings[i].id)
  if (targetQuery) url.searchParams.set('q', targetQuery)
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
  if (!route) { overlay.replaceChildren(); setBox(box); return }
  const active = steps[step]?.at
  const progress = active ? route.geometry.indexOf(active) : -1
  const arrows = route.geometry.slice(1).map(([x,z],i) => {
    if (i < progress) return ''
    const [a,b] = route!.geometry[i]
    if (Math.hypot(x-a,z-b) < 56) return ''
    const angle = Math.atan2(z-b,x-a)*180/Math.PI
    return `<path d="M-6 -6 L1 0 L-6 6" transform="translate(${(x+a)/2} ${(z+b)/2}) rotate(${angle})" fill="none" stroke="var(--panel)" stroke-width="2.5" stroke-linecap="round"/>`
  }).join('')
  overlay.innerHTML = `<polyline class="flat-route-halo" points="${coords(route.geometry)}" /><polyline class="flat-route-line" points="${coords(route.geometry)}" />${progress > 0 ? `<polyline class="walked" points="${coords(route.geometry.slice(0,progress+1))}"/>` : ''}${arrows}${route.stops.filter((item) => item.role !== 'via' || item.viaVertex !== undefined).map((item) => `<circle class="flat-pin flat-pin--${item.role}" cx="${round(item.position[0])}" cy="${round(item.position[1])}" r="11" />`).join('')}${active ? `<circle class="flat-active-step" cx="${round(active[0])}" cy="${round(active[1])}" r="17" />` : ''}`
}
function editTrip(): void {
  player?.dispose()
  player = undefined
  panel.classList.remove('guiding')
  route = null
  routeMarkers()
  summary.hidden = true
  showPanel(true)
  body.scrollTop = 0
}
function renderRoute(): void {
  player?.dispose()
  player = undefined
  route = null
  step = -1
  const a = selection(from.value), b = selection(to.value)
  shareState()
  if (a === null || b === null) {
    panel.classList.remove('guiding')
    summary.hidden = true; summary.replaceChildren(); routeMarkers(); return
  }
  const result = planRouteWithVia(data, { originIndex: a, destinationIndex: b, via: viaIndexes(), mode: 'pedestrian' })
  panel.classList.toggle('guiding',Boolean(result.route))
  summary.hidden = false
  body.scrollTop = 0
  if (!result.route) {
    summary.innerHTML = `<p role="alert" class="flat-note">${esc(result.error?.message ?? '没有可用的步行路线')}</p>`
    summary.scrollIntoView({block: 'nearest'})
    routeMarkers(); return
  }
  route = result.route
  steps = walkingGuide(route,data.buildings,data.name.includes('石湖'))
  legs = indoorDraft(data,data.buildings[b],targetDetail)
  summary.innerHTML = `
    <div class="flat-trip"><div><p>步行示意${viaIndexes().map(i=>' · 经'+esc(data.buildings[i].name)).join('')}</p><h2>${esc(data.buildings[a].name)} → ${esc(data.buildings[b].name)}</h2></div><button type="button" id="edit-trip">修改</button><button type="button" id="flat-share">复制路线</button></div>
    <section class="outdoor-card">
    <div class="step-controls"><button type="button" id="prev-guide" aria-label="上一步">←</button><div id="current-step"></div><button type="button" id="next-guide" aria-label="下一步">→</button></div>
    <progress id="progress" max="${steps.length}" value="0"></progress>
    <div class="guide-actions"><button id="overview" type="button">路线全览</button>${legs.length ? '<button id="indoor" type="button">预览推测室内路线</button>' : ''}</div>
    </section>
    <section id="draft" hidden></section>
    <p class="flat-note">${targetDetail ? `<strong>${esc(targetDetail)}</strong>的室内门点未核验，路线仅到建筑附近。` : '路线只到建筑附近，不保证对应实际出入口。旧路网未配准，不显示实测距离或到达时间。'}</p>
    <details class="flat-steps" open><summary>路线预览 · 手动选择步骤</summary><ol>${steps.map((item, i) => `<li><button type="button" data-step="${i}">${esc(item.text)}</button></li>`).join('')}</ol></details>`
  player = guidePlayer(q<HTMLElement>('.guide-actions'),steps,()=>step,moveStep)
  moveStep(-1)
}

function moveStep(i: number): void {
  if (!route || i < -1 || i >= steps.length) return
  step = i
  player?.sync()
  const current = steps[step]
  const url = new URL(location.href)
  if (current) url.searchParams.set('step',String(i))
  else url.searchParams.delete('step')
  history.replaceState(null,'',url)
  q<HTMLAnchorElement>('#flat-3d').href = encodeHref('3d')
  q('#current-step').innerHTML = current
    ? `<small>步行预览 · ${i+1} / ${steps.length}</small><strong>${turnIcon(current)} ${esc(current.text)}</strong>`
    : `<small>共 ${steps.length} 步 · 无需定位</small><strong>点击右侧箭头开始预览</strong>`
  q<HTMLButtonElement>('#prev-guide').disabled = i < 0
  q<HTMLButtonElement>('#next-guide').disabled = i === steps.length-1
  q<HTMLProgressElement>('#progress').value = i+1
  summary.querySelectorAll('[data-step]').forEach((item,index) => {
    if (index === step) item.setAttribute('aria-current','step')
    else item.removeAttribute('aria-current')
  })
  body.scrollTop = 0
  const dest = data.buildings[Number(to.value)]
  if (!current || (i === 0 && steps.length === 2 && dest.court)) overview()
  else flyTo(fit([current.at,steps[i+1]?.at ?? dest.position],240))
  routeMarkers()
}
function showFloor(index: number): void {
  player?.pause()
  const host = q<HTMLElement>('#draft')
  host.hidden = !legs[index]
  q<HTMLElement>('.outdoor-card').hidden = !host.hidden
  if (!host.hidden) {
    const building = data.buildings[Number(to.value)]
    host.innerHTML = draftPanel(building,legs,targetDetail,index)
    flyTo(fit([building.position],280))
  }
  else overview()
  body.scrollTop = 0
}
q('.quick-places').addEventListener('click', e => {
  const btn = (e.target as HTMLElement).closest('button')
  if (!btn) return
  search.value = btn.textContent ?? ''
  renderSearch()
  if (items.length === 1) selectResult(items[0])
})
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
  const btn = (event.target as HTMLElement).closest('button')
  if (selectedIndex !== null && btn?.dataset.level) {
    setSelection(selectedIndex,'',Number(btn.dataset.level))
    return
  }
  if (selectedIndex !== null && btn?.dataset.room) {
    const name = btn.textContent ?? ''
    search.value = name
    setSelection(selectedIndex,name,Number(btn.dataset.at))
    return
  }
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
  const values = viaFields.map(f=>f.value).filter(Boolean).reverse()
  viaFields.forEach((f,i) => { f.value = values[i] ?? '' })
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
  if (button.id === 'edit-trip') return editTrip()
  if (button.id === 'indoor') return showFloor(0)
  if (button.dataset.floorStep !== undefined) return showFloor(Number(button.dataset.floorStep))
  if (button.id === 'prev-guide') return moveStep(step-1)
  if (button.id === 'next-guide') return moveStep(step+1)
  if (button.id === 'overview') return moveStep(-1)
  if (button.dataset.step !== undefined) {
    showFloor(-1)
    moveStep(Number(button.dataset.step))
  }
})
let dragStart: number | undefined
head.addEventListener('pointerdown', e => {
  if ((e.target as HTMLElement).closest('button')) return
  dragStart = e.clientY
  head.setPointerCapture(e.pointerId)
})
head.addEventListener('pointercancel', () => { dragStart = undefined })
head.addEventListener('pointerup', e => {
  if (dragStart === undefined) return
  const dy = e.clientY - dragStart
  dragStart = undefined
  if (Math.abs(dy)<24) return
  const full = panel.classList.contains('expanded')
  panel.classList.toggle('expanded', dy < 0 && !body.hidden)
  showPanel(dy < 0 || full)
})
collapse.addEventListener('click', () => {
  panel.classList.remove('expanded')
  showPanel(Boolean(body.hidden))
})
new ResizeObserver(() => setBox(box)).observe(stage)
window.addEventListener('resize', () => setBox(box), { passive: true })
q('#flat-zoom-in').addEventListener('click', () => zoom(0.77))
q('#flat-zoom-out').addEventListener('click', () => zoom(1.3))
q('#flat-reset').addEventListener('click', () => setBox(route ? routeBox(route) : initialBox))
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
address.searchParams.getAll('via').slice(0,viaFields.length).forEach((key,i) => {
  const via = resolveBuildingIndex(data,key)
  if (via !== null) {
    viaFields[i].value = String(via)
    q<HTMLDetailsElement>('#flat-extra').open = true
  }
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

if (route && address.searchParams.has('step')) {
  const saved = Number(address.searchParams.get('step'))
  if (Number.isInteger(saved)) moveStep(saved)
}
