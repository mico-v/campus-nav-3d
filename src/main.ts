import { guidePlayer, turnIcon } from './ui/guide-player'
import { tianpingHighlights, tianpingSource } from './data/tianping'
import { isLibraryPlan, libraryNote } from './data/libraryPlan'
import './style.css'
import './ui/mobile-map.css'
import './ui/site-nav.css'
import { loadMapCampus } from './map-campus'
import { activeCampus, bindCampusPicker, campusPicker } from './ui/campus-picker'
import { CampusScene } from './scene/CampusScene'
import { ViewState, type LayerKey } from './core/view/state'
import { pickEntity, type PickedEntity } from './interaction'
import {
  renderEntityList,
  renderDetails,
  renderFilterChips,
  renderIndoorShowcase,
  searchEntities,
  updateSelectionToast,
  escapeHtml,
  type EntityFilter,
  type EntitySelection,
} from './ui/panel'
import { resolvePoiIndoorLevel, resolvePoiParentBuildingIndex } from './ui/find'
import { mountCameraHud } from './ui/camera-hud'
import { chooseScaleBar, metersPerPixel } from './ui/scale'
import { mountWebglFallback, probeWebgl } from './ui/webgl-fallback'
import { siteNavHtml } from './ui/site-nav'
import { parseDeepLink, type DeepLinkState } from './deeplink/index'
import { mountIndoorLevels, normalizeIndoorLevel } from './ui/indoor-levels'
import { walkingGuide } from './navigation/guide'
import { isNavigationMode, planRouteWithVia, resolveBuildingIndex } from './navigation/route'
import type { NavigationMode } from './navigation/types'
import { createRouteOverlay, mountNavigationUi, navigationPickEntity, type NavigationRouteState } from './ui/navigation-ui'

const appRoot = document.querySelector<HTMLDivElement>('#app')
if (!appRoot) throw new Error('App root not found')
const app: HTMLDivElement = appRoot

// 兜底（§6.5）：壳内白屏查不动，所以建渲染器之前先探一次 WebGL。
// 拿不到就把原因 / 地址 / UA 摆在页面上，人直接截图或复制回来。
const campusKey = activeCampus()
const tianping = campusKey === 'tianping'
const webgl = probeWebgl(document)
if (!webgl.ok) {
  mountWebglFallback(app, { reason: webgl.reason, url: window.location.href, userAgent: navigator.userAgent })
  throw new Error(`WebGL unavailable: ${webgl.reason}`)
}

// 窄屏给地点摘要和底栏各留一行，地图只占剩余区域。
const mobileMedia = window.matchMedia('(max-width: 959px)')
const narrowViewport = (): boolean => mobileMedia.matches
app.innerHTML = `
  <div class="map-pane">
    <div id="scene"></div>
    <div id="label-layer"></div>
  </div>
  <header class="appbar">
    <a class="brand" href="./index.html" aria-label="返回项目首页"><span class="brand-mark" aria-hidden="true"></span><span class="brand-name">CampusNav<span class="brand-dim"> 3D</span></span></a>
    ${campusPicker(campusKey)}
    <div class="searchbox" role="search">
      <label class="visually-hidden" for="entity-search">搜索建筑、室内教室或地点</label>
      <input id="entity-search" type="search" placeholder="${campusKey === 'shihu' ? '搜索建筑 / 教室（如 C4-302）/ 地点' : '搜索地点（如一教、16号宿舍）'}" autocomplete="off" enterkeyhint="search" />
      <div id="search-results" class="search-results" role="listbox" aria-live="polite"></div>
    </div>
    <a class="map-flat-link" id="map-flat-link" href="?view=2d" title="使用不依赖 WebGL 的二维地图">二维地图</a>
    ${siteNavHtml('demo')}
    <button type="button" class="icon-button" id="theme-toggle" aria-label="切换深浅主题" title="切换深浅主题">◐</button>
  </header>
  <div class="camera-hud" id="camera-hud"></div>
  <div class="indoor-levels" id="indoor-levels" hidden></div>
  <aside class="sidebar" id="sidebar" data-drawer="peek" aria-label="地图面板">
    <button type="button" class="drawer-handle" id="drawer-handle" aria-label="地图菜单"><span></span></button>
    <div id="navigation-ui"></div>
    <a class="map-source" href="${tianping ? tianpingSource : 'https://www.openstreetmap.org/copyright'}" target="_blank" rel="noopener">${tianping ? '参考易制地图 · 苏科大天平校区 · 示意转绘' : '建筑轮廓 © OpenStreetMap 贡献者 · 示意图'}</a>
    <section class="card showcase-card" aria-label="${tianping ? '天平校区导览' : '3D 室内样板导览'}">
      <div class="section-head"><h2>${tianping ? '天平校区' : '室内 3D 样板'}</h2><span class="muted">${tianping ? '室外示意 · 门点待核' : '一键剖切楼层'}</span></div>
      <div class="showcase-grid" id="indoor-showcase"></div>
    </section>
    <section class="card">
      <div class="section-head"><h2>图层</h2><span class="muted" id="layer-summary"></span></div>
      <div class="layer-grid" id="layer-controls"></div>
    </section>
    <section class="card">
      <div class="section-head"><h2>对象列表</h2><span class="muted">建筑 / 室内 / 地标</span></div>
      <div id="entity-filters" class="filter-chips" role="group" aria-label="按分类筛选对象"></div>
      <div id="entity-list" class="entity-list"></div>
    </section>
  </aside>
  <aside class="detail-card" id="detail-card" aria-label="地点详情" hidden>
    <div class="dc-head">
      <div class="dc-title"><h3 id="detail-title"></h3><p class="dc-sub" id="detail-subtitle"></p></div>
      <div class="mobile-place"><strong id="place-name"></strong><small id="place-context"></small></div>
      <button type="button" class="mobile-action" id="place-enter" hidden>看楼层</button>
      <button type="button" class="mobile-action" id="place-more" aria-controls="details" aria-expanded="false">详情</button>
      <button type="button" class="dc-close" id="detail-close" aria-label="关闭详情" title="关闭详情">✕</button>
    </div>
    <div class="dc-body" id="details"></div>
  </aside>
  <footer class="status-bar" id="status-bar" role="contentinfo" aria-label="地图状态">
    <p class="sb-credit"><strong>CampusNav 3D</strong><span class="sb-credit-dim" id="hero-title"></span></p>
    <p class="sb-status" id="selection-toast" aria-live="polite">未选择对象</p>
    <div class="sb-legend" aria-label="图例"><div><span class="swatch lake"></span>水域</div><div><span class="swatch sports"></span>场地</div><div><span class="swatch academic"></span>教学建筑</div><div><span class="swatch dorm"></span>生活建筑</div><div><span class="swatch selected"></span>当前选择</div></div>
    <div class="map-scale" role="img" aria-label="地图比例尺"><span class="map-scale-bar" id="map-scale-bar"></span><span class="map-scale-label" id="map-scale-label">—</span></div>
    <button type="button" id="restore-place" aria-controls="detail-card" hidden></button>
    <div class="sb-tools" aria-label="地图操作">
      <button type="button" id="reset-camera" title="退出剖切并重置视角">重置</button>
      <button type="button" id="fit-camera" title="适应全图">全图</button>
    </div>
  </footer>`

const scaleBarEl = document.querySelector<HTMLElement>('#map-scale-bar')
const scaleLabelEl = document.querySelector<HTMLElement>('#map-scale-label')

const $ = <T extends HTMLElement>(sel: string): T => { const el = document.querySelector<T>(sel); if (!el) throw new Error(`UI element missing: ${sel}`); return el }
const sceneHost = $<HTMLDivElement>('#scene'), labelLayer = $<HTMLDivElement>('#label-layer'), heroTitle = $<HTMLElement>('#hero-title'), entityList = $<HTMLDivElement>('#entity-list'), filterChips = $<HTMLDivElement>('#entity-filters'), indoorShowcase = $<HTMLDivElement>('#indoor-showcase'), details = $<HTMLDivElement>('#details'), detailTitle = $<HTMLElement>('#detail-title'), detailSubtitle = $<HTMLElement>('#detail-subtitle'), toast = $<HTMLDivElement>('#selection-toast'), search = $<HTMLInputElement>('#entity-search'), searchResults = $<HTMLDivElement>('#search-results'), layerControls = $<HTMLDivElement>('#layer-controls'), layerSummary = $<HTMLSpanElement>('#layer-summary'), sidebar = $<HTMLElement>('#sidebar'), detailCard = $<HTMLElement>('#detail-card'), detailClose = $<HTMLButtonElement>('#detail-close'), cameraHudHost = $<HTMLDivElement>('#camera-hud')
bindCampusPicker(campusKey)
const { pack, data } = await loadMapCampus(campusKey)

/** M2-C + M4-A：?q= 与 ?building=&level= 走同一个解析器，互不覆盖。非法参数整条回落。 */
function resolveDeepLink(href: string): DeepLinkState | null {
  const url = new URL(href, window.location.origin)
  // Presentation-only query flags must not invalidate the strict route parser.
  url.searchParams.delete('via')
  url.searchParams.delete('step')
  url.searchParams.delete('draftRoom')
  url.searchParams.delete('view')
  url.searchParams.delete('shell')
  url.searchParams.delete('campus')
  const isEntry = /\.html$/.test(url.pathname)
  const normalized = isEntry
    ? `${url.origin}/${pack.id}${url.search}${url.hash}`
    : url.href
  const parsed = parseDeepLink(normalized)
  if (!parsed || !('pack' in parsed)) return null
  return parsed
}
const deepLink = resolveDeepLink(window.location.href)

const deepLinkBuildingIndex = deepLink?.building
  ? data.buildings.findIndex((building) => building.id === deepLink.building)
  : -1
const initialSelection: PickedEntity | null = deepLinkBuildingIndex >= 0
  ? { kind: 'building', index: deepLinkBuildingIndex }
  : null
const view = new ViewState<PickedEntity>(initialSelection)

/** 室内楼层状态：null = 整楼视图；只对带 floors 的建筑开放。 */
let indoorLevel: number | null = null

function resolveIndoorBuildingIndex(entity: PickedEntity | null): number | null {
  if (!entity) return null
  if (entity.kind === 'building') return entity.index
  if (entity.kind === 'room') return entity.buildingIndex
  if (entity.kind === 'poi') {
    const poi = data.pois.find((item) => item.id === entity.id)
    const idx = resolvePoiParentBuildingIndex(data, poi)
    return idx >= 0 ? idx : null
  }
  return null
}

function resolvePickedRoomId(entity: PickedEntity | null): string | null {
  if (!entity) return null
  if (entity.kind === 'room') return entity.roomId
  if (entity.kind === 'poi') {
    const poi = data.pois.find((item) => item.id === entity.id)
    return resolvePoiParentBuildingIndex(data, poi) >= 0 && poi ? poi.id : null
  }
  return null
}

function applyIndoorState(entity: PickedEntity | null, requestedLevel: number | null): void {
  const bIdx = resolveIndoorBuildingIndex(entity)
  const building = bIdx !== null ? data.buildings[bIdx] : undefined
  indoorLevel = requestedLevel === null ? null : normalizeIndoorLevel(building, requestedLevel)
}

// 首屏深链：楼合法才解析层；非法楼/层都优雅回落整楼视图，不白屏。
applyIndoorState(initialSelection, deepLink?.level ?? null)

/** 探测过了也可能在建渲染器时抛（上下文数量到上限、驱动崩）：兜底提示之后照旧把错误抛出去。 */
function createScene(host: HTMLDivElement, labels: HTMLDivElement): CampusScene {
  try {
    return new CampusScene(host, labels)
  } catch (error) {
    mountWebglFallback(app, {
      reason: `WebGL 渲染器创建失败：${error instanceof Error ? error.message : String(error)}`,
      url: window.location.href,
      userAgent: navigator.userAgent,
    })
    throw error
  }
}
const campus = createScene(sceneHost, labelLayer)
if (import.meta.env.DEV) {
  const debugWindow = window as Window & {
    __campusRenderMetrics?: () => ReturnType<CampusScene['getRenderMetrics']>
    __campusRenderBudget?: (budget: Parameters<CampusScene['evaluateRenderBudget']>[0]) => ReturnType<CampusScene['evaluateRenderBudget']>
    __campusRender?: () => void
    __campusResetMetrics?: () => void
    __campusFocus?: (name: string) => boolean
    __m5bRouteOverlay?: () => number
  }
  debugWindow.__campusRenderMetrics = () => campus.getRenderMetrics()
  debugWindow.__campusRenderBudget = (budget) => campus.evaluateRenderBudget(budget)
  debugWindow.__campusRender = () => campus.render(performance.now() / 1000)
  debugWindow.__campusResetMetrics = () => campus.resetRenderMetrics()
  debugWindow.__campusFocus = (name) => {
    const index = data.buildings.findIndex((building) => building.name.includes(name))
    if (index < 0) return false
    campus.setEditorSelection({ kind: 'building', index })
    campus.focusBuilding(index, { animate: false })
    return true
  }
}
/* ---------- 只读验收探针（生产也开）：给真浏览器验收脚本读机位与体量，不暴露可写入口 ---------- */
{
  const acceptanceWindow = window as Window & {
    __campusAcceptance?: () => {
      distance: number
      pitchDeg: number
      target: [number, number, number]
      minDistance: number
      maxDistance: number
      viewport: [number, number]
      buildings: { count: number; tallest: { name: string; height: number }; median: number }
      indoor: ReturnType<CampusScene['getIndoorState']>
    }
    __campusFocusPublic?: (name: string) => boolean
  }
  acceptanceWindow.__campusAcceptance = () => {
    const camera = campus.camera.position
    const target = campus.controls.target
    const dx = camera.x - target.x
    const dz = camera.z - target.z
    const distance = Math.hypot(dx, camera.y - target.y, dz)
    const heights = data.buildings.map((building) => building.height).sort((a, b) => a - b)
    const tallestIndex = data.buildings.reduce(
      (best, building, index) => (building.height > data.buildings[best].height ? index : best),
      0,
    )
    return {
      distance,
      pitchDeg: (Math.atan2(distance, Math.max(1e-6, camera.y - target.y)) * 180) / Math.PI,
      target: [target.x, target.y, target.z] as [number, number, number],
      minDistance: campus.controls.minDistance,
      maxDistance: campus.controls.maxDistance,
      viewport: [campus.renderer.domElement.clientWidth, campus.renderer.domElement.clientHeight] as [number, number],
      buildings: {
        count: heights.length,
        tallest: { name: data.buildings[tallestIndex].name, height: data.buildings[tallestIndex].height },
        median: heights.length ? heights[Math.floor(heights.length / 2)] : 0,
      },
      indoor: campus.getIndoorState(),
    }
  }
  acceptanceWindow.__campusFocusPublic = (name) => {
    const index = data.buildings.findIndex((building) => building.name.includes(name))
    if (index < 0) return false
    campus.focusBuilding(index, { animate: false })
    return true
  }
}

let renderScheduled = false
let renderPending = true
const requestRender = (): void => {
  renderPending = true
  if (renderScheduled) return
  renderScheduled = true
  window.requestAnimationFrame((time) => {
    renderScheduled = false
    if (!renderPending) return
    renderPending = false
    campus.render(time / 1000)
    updateScaleBar()
    cameraHud.update(campus.getCameraOrientation())
  })
}
campus.onFrameRequest = requestRender
campus.controls.addEventListener('change', requestRender)

const cameraHud = mountCameraHud(cameraHudHost, {
  onToggle2D3D: () => {
    campus.toggleTopDownOr3D({ animate: true })
    requestRender()
  },
  onSteer: (dAz, dPol) => {
    campus.steerCamera(dAz, dPol)
    requestRender()
  },
  onZoomIn: () => {
    campus.zoomByFactor(0.7, { animate: true })
    requestRender()
  },
  onZoomOut: () => {
    campus.zoomByFactor(1.42, { animate: true })
    requestRender()
  },
  onResetOverview: () => {
    campus.setOverviewCamera({ animate: true })
    requestRender()
  },
})

/* ---------- 比例尺：随相机视距变化，1 场景单位 = 1 米 ---------- */

let scaleKey = ''
function updateScaleBar(): void {
  if (!scaleBarEl || !scaleLabelEl) return
  if (!pack.origin) {
    scaleLabelEl.textContent = '示意图 · 未配准'
    scaleBarEl.style.display = 'none'
    return
  }
  const height = campus.renderer.domElement.clientHeight || window.innerHeight
  const distance = campus.camera.position.distanceTo(campus.controls.target)
  const bar = chooseScaleBar(metersPerPixel(distance, campus.camera.fov, height))
  const key = `${bar.label}/${bar.pixels}`
  if (key === scaleKey) return
  scaleKey = key
  scaleLabelEl.textContent = bar.label
  scaleBarEl.style.width = `${bar.pixels}px`
}

/* ---------- M5-B 导航 UI：起终点选择 → 聚合路线 → 高亮 + 摘要 ---------- */
const routeOverlay = createRouteOverlay(campus.scene)
const requestedMode = deepLink?.mode
const initialMode: NavigationMode = !tianping && isNavigationMode(requestedMode) ? requestedMode : 'pedestrian'
const routeState: NavigationRouteState = {
  origin: resolveBuildingIndex(data, deepLink?.from),
  via: new URL(location.href).searchParams.getAll('via').slice(0,5)
    .map(id => resolveBuildingIndex(data,id)).filter((i): i is number => i !== null),
  destination: resolveBuildingIndex(data, deepLink?.to),
  summary: null,
  error: null,
  mode: initialMode,
}

// M5-B 兼容入口 planRouteBetweenBuildings 仍由 route.ts 导出；M5-C 用带错误码的 planRoute 做渲染判定。
let player: ReturnType<typeof guidePlayer> | undefined
function applyRoute(animateCamera = false): void {
  player?.dispose()
  campus.walkMarker = null
  player = undefined
  if (routeState.origin === null || routeState.destination === null) {
    routeState.summary = null
    routeState.error = null
    routeOverlay.setRoute(null)
    navUi.update(data, routeState)
    requestRender()
    return
  }
  const result = planRouteWithVia(data, {
    originIndex: routeState.origin,
    via: routeState.via,
    destinationIndex: routeState.destination,
    mode: routeState.mode,
  })
  if (narrowViewport()) {
    setDrawer('peek')
    if (!detailCard.hidden) closeDetails()
  }
  if (animateCamera) {
    const url = new URL(location.href)
    if (url.searchParams.get('to') !== data.buildings[routeState.destination].id) url.searchParams.delete('q')
    url.searchParams.set('from',data.buildings[routeState.origin].id)
    url.searchParams.set('to',data.buildings[routeState.destination].id)
    url.searchParams.delete('via')
    for (const i of routeState.via) url.searchParams.append('via',data.buildings[i].id)
    url.searchParams.set('mode',routeState.mode)
    url.searchParams.delete('step')
    history.replaceState(null,'',url)
  }
  routeState.summary = result.route
  routeState.error = result.error
  routeOverlay.setRoute(result.route)
  navUi.update(data, routeState)
  const bounds = routeOverlay.bounds()
  if (bounds) {
    if (indoorLevel !== null) {
      indoorLevel = null
      campus.setIndoorView(null, null)
      syncIndoorUrl()
      syncUi()
    }
    campus.focusBounds(bounds.center, bounds.size, { animate: animateCamera })
  }
  if (result.route && routeState.mode === 'pedestrian') mountWalkingSteps(result.route)
  requestRender()
}

const navUi = mountNavigationUi($<HTMLElement>('#navigation-ui'), {
  onRouteRequest: (origin, via, destination, mode) => {
    routeState.origin = origin >= 0 && data.buildings[origin] ? origin : null
    routeState.via = via.filter((index) => Number.isInteger(index) && index >= 0 && data.buildings[index])
    routeState.destination = destination >= 0 && data.buildings[destination] ? destination : null
    routeState.mode = isNavigationMode(mode) ? mode : 'pedestrian'
    applyRoute(true)
  },
  onModeChange: (mode) => {
    routeState.mode = mode
    applyRoute(true)
  },
  onClear: () => {
    const url = new URL(location.href)
    for (const key of ['from','to','via','step','mode']) url.searchParams.delete(key)
    history.replaceState(null,'',url)
    routeState.origin = null
    routeState.via = []
    routeState.destination = null
    applyRoute(false)
  },
  onPickModeChange: () => requestRender(),
}, { schematic: pack.origin === undefined })
if (tianping) {
  for (const mode of document.querySelectorAll<HTMLButtonElement>('#nav-modes button:not([data-mode="pedestrian"])')) {
    mode.disabled = true
    mode.title = '天平校区目前仅提供步行示意'
  }
}
const flatLink = $<HTMLAnchorElement>('#map-flat-link')
function updateFlatLink(): void {
  const url = new URL(window.location.href)
  url.searchParams.set('view', '2d')
  for (const [key, index] of [['from', routeState.origin], ['to', routeState.destination]] as const) {
    if (index !== null && data.buildings[index]) url.searchParams.set(key, data.buildings[index].id)
    else url.searchParams.delete(key)
  }
  url.searchParams.delete('via')
  for (const i of routeState.via) url.searchParams.append('via',data.buildings[i].id)
  flatLink.href = url.href
}
updateFlatLink()
flatLink.addEventListener('click', updateFlatLink)
const navSummaryEl = app.querySelector<HTMLElement>('#nav-summary')
if (navSummaryEl) app.appendChild(navSummaryEl)
navUi.update(data, routeState)
function mountWalkingSteps(route: NonNullable<NavigationRouteState['summary']>): void {
  if (!navSummaryEl) return
  const steps = walkingGuide(route,data.buildings,data.name.includes('石湖'))
  if (!steps.length) return
  const controls = document.createElement('div')
  controls.className = 'walk-controls'
  controls.innerHTML = '<button aria-label="上一步">←</button><button title="返回全览" aria-live="polite"></button><button aria-label="下一步">→</button>'
  const [prev,center,next] = controls.querySelectorAll('button')
  const tools = document.createElement('div')
  tools.className = 'walk-tools'
  const saved = Number(new URL(location.href).searchParams.get('step') ?? -1)
  let index = Number.isInteger(saved) && steps[saved] ? saved : -1
  const playback = guidePlayer(tools,steps,()=>index,n=>update(n,true))
  player = playback
  const exit = document.createElement('button')
  exit.textContent = '退出路线'
  exit.onclick = () => document.querySelector<HTMLButtonElement>('#nav-clear')?.click()
  tools.append(exit)
  const progress = document.createElement('progress')
  progress.max = steps.length
  progress.setAttribute('aria-label','步行预览进度')
  function update(n:number, animate:boolean): void {
    if (n < -1 || n >= steps.length) return
    index = n
    const step = steps[index]
    prev.disabled = index < 0
    next.disabled = index === steps.length-1
    progress.value = index+1
    center.innerHTML = !step ? '步行预览 · 共 '+steps.length+' 步' : turnIcon(step)+(index+1)+' / '+steps.length+' · '+escapeHtml(step.text)
    const url = new URL(location.href)
    if (!step) url.searchParams.delete('step')
    else url.searchParams.set('step',String(index))
    history.replaceState(null,'',url)
    const bounds = routeOverlay.bounds()
    const vertex = step ? route.geometry.indexOf(step.at) : -1
    routeOverlay.highlight(route,vertex)
    campus.walkMarker = step?.at ?? null
    if (vertex >= 0) campus.focusWalk(route.geometry,vertex,animate)
    else if (bounds && animate) campus.focusBounds(bounds.center,bounds.size,{ animate:true })
    playback.sync()
    requestRender()
  }
  prev.onclick = () => update(index-1,true)
  next.onclick = () => update(index+1,true)
  center.onclick = () => update(-1,true)
  navSummaryEl.append(controls,progress,tools)
  update(index,false)
}
if (import.meta.env.DEV) {
  ;(window as Window & { __m5bRouteOverlay?: () => number }).__m5bRouteOverlay = () => campus.scene.getObjectByName('m5b-route-overlay')?.children.length ?? -1
}

/* ---------- 主题：与 landing 共用令牌表（src/theme/tokens.css）与 localStorage 键 ---------- */

type Theme = 'light' | 'dark'
const THEME_KEY = 'campusnav-theme'
const root = document.documentElement
const themeButton = $<HTMLButtonElement>('#theme-toggle')
function readStoredTheme(): string | null {
  try { return localStorage.getItem(THEME_KEY) } catch { return null }
}
function systemPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}
function resolveTheme(): Theme {
  const stored = readStoredTheme()
  if (stored === 'dark' || stored === 'light') return stored
  return systemPrefersDark() ? 'dark' : 'light'
}
/** theme-color 跟着 --bg 走：地址栏 / 壳内状态栏与页面底色同色，颜色只在 CSS 令牌里定义 */
function syncThemeColor(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) return
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim()
  if (bg) meta.setAttribute('content', bg)
}
function applyTheme(theme: Theme): void {
  root.dataset.theme = theme
  try { localStorage.setItem(THEME_KEY, theme) } catch { /* 隐私模式写不进就算了 */ }
  themeButton.textContent = theme === 'dark' ? '☀' : '◐'
  themeButton.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false')
  campus.setTheme(theme)
  syncThemeColor()
  requestRender()
}
if (root.dataset.theme !== 'dark' && root.dataset.theme !== 'light') root.dataset.theme = resolveTheme()
applyTheme(root.dataset.theme === 'dark' ? 'dark' : 'light')

campus.setDisplayOptions({ ...view.layers, showEditorAids: false })
campus.setDataAndEditorSelection(data, initialSelection)
const widePlaceholder = search.placeholder
function resizeMap(): void {
  if (narrowViewport()) {
    search.placeholder = window.innerWidth < 380 ? '搜索地点' : tianping ? '搜索楼名或地点' : '搜索建筑或教室'
    campus.resize(cameraHudHost)
  } else {
    search.placeholder = widePlaceholder
    campus.resize(cameraHudHost, sidebar)
  }
}
resizeMap()
if (routeState.origin !== null || routeState.destination !== null) campus.setOverviewCamera()
else {
  campus.setHomeCamera()
  if (deepLinkBuildingIndex < 0) campus.focusSurveyShot(new URLSearchParams(location.search).get('shot') ?? '')
}

if (deepLinkBuildingIndex >= 0 && routeState.origin === null && routeState.destination === null) {
  if (indoorLevel !== null) {
    campus.setIndoorView(deepLinkBuildingIndex, indoorLevel, null, { animate: false, focus: true })
  } else {
    campus.focusBuilding(deepLinkBuildingIndex, { animate: false })
  }
}

themeButton.addEventListener('click', () => applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'))
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (!readStoredTheme()) applyTheme(systemPrefersDark() ? 'dark' : 'light')
})

/* ---------- 窄屏抽屉：拖动吸附 + 轻点开关菜单 ---------- */

const drawerOrder = ['peek', 'half', 'full'] as const
type DrawerState = (typeof drawerOrder)[number]
/** 三档抽屉高度，与 style.css 里 .sidebar 的取值保持一致；peek 高度走令牌，地图默认是主视区 */
const DRAWER_HEIGHT: Record<DrawerState, string> = { peek: 'var(--drawer-peek-height)', half: '30vh', full: '86vh' }
/** 吸附阈值用的同一套数字（height 百分比），拖动时按落点选最近一档；peek 是固定像素，单独取 */
const DRAWER_VH: Record<Exclude<DrawerState, 'peek'>, number> = { half: 0.3, full: 0.86 }
/** 读 CSS 令牌的像素值（peek 高度只有令牌这一处真值，脚本不许再抄一份数字） */
function cssPx(name: string, fallback: number): number {
  const raw = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name))
  return Number.isFinite(raw) ? raw : fallback
}
/** 地图左下浮层按抽屉高度避让，否则窄屏下比例尺会被抽屉盖住 */
function syncDrawerOffset(height?: string): void {
  const state = (sidebar.dataset.drawer as DrawerState | undefined) ?? 'peek'
  const value = height ?? (narrowViewport() ? DRAWER_HEIGHT[state] ?? DRAWER_HEIGHT.peek : '0px')
  document.documentElement.style.setProperty('--drawer-h', value)
}
function setDrawer(state: DrawerState): void {
  sidebar.dataset.drawer = state
  drawerHandle.setAttribute('aria-expanded', String(state !== 'peek'))
  if (state === 'peek') sidebar.scrollTop = 0
  syncDrawerOffset()
  requestRender()
}
syncDrawerOffset()

const drawerHandle = $<HTMLButtonElement>('#drawer-handle')
drawerHandle.setAttribute('aria-expanded', 'false')
const drawerSnapPx = (state: DrawerState): number =>
  state === 'peek' ? cssPx('--drawer-peek-height', 50) : window.innerHeight * DRAWER_VH[state]
const drawerNearest = (height: number): DrawerState => drawerOrder
  .map((state) => [state, Math.abs(drawerSnapPx(state) - height)] as const)
  .reduce((best, item) => (item[1] < best[1] ? item : best))[0]

let drawerDrag: { pointerId: number; startY: number; startHeight: number; moved: boolean } | null = null
/** 拖动期间 click 会跟在 pointerup 后面，用它判断这次点击要不要当成轻点 */
let drawerDragged = false

drawerHandle.addEventListener('pointerdown', (event) => {
  if (!narrowViewport() || event.button !== 0) return
  drawerDrag = { pointerId: event.pointerId, startY: event.clientY, startHeight: sidebar.getBoundingClientRect().height, moved: false }
  drawerDragged = false
  drawerHandle.setPointerCapture(event.pointerId)
})

drawerHandle.addEventListener('pointermove', (event) => {
  if (!drawerDrag || event.pointerId !== drawerDrag.pointerId) return
  const delta = drawerDrag.startY - event.clientY
  if (!drawerDrag.moved) {
    if (Math.abs(delta) <= 6) return
    drawerDrag.moved = true
    sidebar.classList.add('dragging')
  }
  const height = Math.min(window.innerHeight * DRAWER_VH.full, Math.max(0, drawerDrag.startHeight + delta))
  sidebar.style.height = `${height}px`
  syncDrawerOffset(`${height}px`)
  event.preventDefault()
})

function endDrawerDrag(event: PointerEvent): void {
  if (!drawerDrag || event.pointerId !== drawerDrag.pointerId) return
  const dragged = drawerDrag.moved
  const height = sidebar.getBoundingClientRect().height
  drawerDrag = null
  if (drawerHandle.hasPointerCapture(event.pointerId)) drawerHandle.releasePointerCapture(event.pointerId)
  if (!dragged) return
  drawerDragged = true
  sidebar.classList.remove('dragging')
  sidebar.style.height = ''
  setDrawer(drawerNearest(height))
}
drawerHandle.addEventListener('pointerup', endDrawerDrag)
drawerHandle.addEventListener('pointercancel', endDrawerDrag)

drawerHandle.addEventListener('click', () => {
  if (drawerDragged) { drawerDragged = false; return }
  const current = (sidebar.dataset.drawer as DrawerState | undefined) ?? 'peek'
  setDrawer(current === 'peek' ? 'half' : 'peek')
})

const layerDefs = [
  ['showBuildings', '建筑'], ['showPaths', '道路'], ['showWater', '水域'], ['showFields', '场地'], ['showTrees', '树木'], ['showZones', '分区'], ['showPois', 'POI'], ['showLabels', '标签'],
] as const
layerControls.innerHTML = layerDefs.map(([key, label]) => `<label class="toggle"><input type="checkbox" data-layer="${key}" ${view.layers[key] ? 'checked' : ''}><span>${label}</span></label>`).join('')

let activeFilter: EntityFilter = 'all'

/** 把室内状态写回 URL；只动 building/level 两个键，保留 ?q= 与其它查询参数。 */
function syncIndoorUrl(): void {
  const url = new URL(window.location.href)
  const bIdx = resolveIndoorBuildingIndex(view.selected)
  const building = bIdx !== null ? data.buildings[bIdx] : undefined
  if (building && indoorLevel !== null) {
    url.searchParams.set('building', building.id)
    url.searchParams.set('level', String(indoorLevel))
  } else {
    url.searchParams.delete('building')
    url.searchParams.delete('level')
  }
  const next = `${url.pathname}${url.search}${url.hash}`
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(null, '', next)
  }
}

function enterBuildingFloor(buildingIndex: number, level: number, pickedRoomId: string | null = null): void {
  const building = data.buildings[buildingIndex]
  if (!building) return
  const validLevel = normalizeIndoorLevel(building, level)
  if (validLevel === null) return
  if (pickedRoomId && !data.pois.some((poi) => poi.id === pickedRoomId)) {
    view.setSelected({ kind: 'room', buildingIndex, level: validLevel, roomId: pickedRoomId })
  } else {
    view.setSelected({ kind: 'building', index: buildingIndex })
  }
  dismissedDetail = null
  collapseForSelection()
  indoorLevel = validLevel
  syncIndoorUrl()
  campus.setEditorSelection({ kind: 'building', index: buildingIndex })
  campus.setIndoorView(buildingIndex, indoorLevel, pickedRoomId, { animate: true, focus: true })
  requestRender()
  syncUi()
}

function exitIndoorToBuilding(): void {
  collapseForSelection()
  const bIdx = resolveIndoorBuildingIndex(view.selected)
  indoorLevel = null
  campus.setIndoorView(null, null)
  if (bIdx !== null && data.buildings[bIdx]) {
    view.setSelected({ kind: 'building', index: bIdx })
    campus.setEditorSelection({ kind: 'building', index: bIdx })
    campus.focusBuilding(bIdx, { animate: true })
  }
  syncIndoorUrl()
  requestRender()
  syncUi()
}

function handleNonPoiRoomChip(roomId: string): boolean {
  if (data.pois.some((poi) => poi.id === roomId)) return false
  const bIdx = resolveIndoorBuildingIndex(view.selected)
  if (bIdx === null || indoorLevel === null) return false
  const targetLevel = indoorLevel
  window.setTimeout(() => select({ kind: 'room', buildingIndex: bIdx, level: targetLevel, roomId }), 0)
  return true
}

const indoorHost = $<HTMLElement>('#indoor-levels')
const indoorBar = mountIndoorLevels(indoorHost, {
  data,
  onSelect: (level) => {
    const bIdx = resolveIndoorBuildingIndex(view.selected)
    if (bIdx === null) return
    enterBuildingFloor(bIdx, level, null)
  },
  onSelectRoom: (roomId) => {
    if (handleNonPoiRoomChip(roomId)) return
    if (!data.pois.some((poi) => poi.id === roomId)) return
    // select() 会触发 syncUi() 重建楼层条；下一拍再选，避免点击回调里递归渲染。
    window.setTimeout(() => select({ kind: 'poi', id: roomId }), 0)
  },
  onExit: () => {
    exitIndoorToBuilding()
  },
})

const more = $<HTMLButtonElement>('#place-more')
const enter = $<HTMLButtonElement>('#place-enter')
const restore = $<HTMLButtonElement>('#restore-place')
const placeName = $<HTMLElement>('#place-name')
const placeContext = $<HTMLElement>('#place-context')

function expandDetails(open: boolean): void {
  detailCard.classList.toggle('expanded', open)
  more.textContent = open ? '收起' : '详情'
  more.setAttribute('aria-expanded', String(open))
  details.scrollTop = 0
}
function collapseForSelection(): void {
  expandDetails(false)
  if (narrowViewport()) setDrawer('peek')
}
function closeDetails(): void {
  dismissedDetail = selectionKey(view.selected)
  detailCard.hidden = true
  restore.hidden = !view.selected
  expandDetails(false)
}
more.addEventListener('click', () => expandDetails(!detailCard.classList.contains('expanded')))
restore.addEventListener('click', () => {
  dismissedDetail = null
  collapseForSelection()
  syncUi()
})
enter.addEventListener('click', () => {
  const i = resolveIndoorBuildingIndex(view.selected)
  if (i === null) return
  const floors = data.buildings[i]?.floors
  if (floors?.length) enterBuildingFloor(i, floors.find(f => f.level === 0)?.level ?? floors[0].level)
})

function syncUi(): void {
  heroTitle.textContent = data.name
  const indoorBuildingIdx = resolveIndoorBuildingIndex(view.selected)
  const indoorBuilding = indoorBuildingIdx !== null ? data.buildings[indoorBuildingIdx] : undefined
  const activeRoomId = resolvePickedRoomId(view.selected)

  if (tianping) {
    indoorShowcase.innerHTML = data.buildings.map((b, i) => tianpingHighlights.has(b.id)
      ? `<button class="showcase-chip${i === indoorBuildingIdx ? ' is-active' : ''}" data-outdoor="${i}" type="button"><span class="showcase-chip-name">${escapeHtml(b.name)}</span></button>`
      : '').join('')
  } else renderIndoorShowcase(data, indoorBuildingIdx, indoorLevel, indoorShowcase)
  renderFilterChips(filterChips, activeFilter)
  const panelSelection: EntitySelection | null = view.selected
    ? (view.selected.kind === 'room'
      ? { kind: 'room', buildingIndex: view.selected.buildingIndex, level: view.selected.level, roomId: view.selected.roomId }
      : view.selected)
    : null
  renderEntityList(data, panelSelection, entityList, search.value, activeFilter)
  renderDetails(data, panelSelection, details, indoorLevel)
  if (indoorBuilding?.indoorSource === 'draft') {
    const note = document.createElement('p')
    note.className = 'detail-meta'
    note.textContent = isLibraryPlan(indoorBuilding) ? libraryNote : '推测室内布局 · 楼层、门牌及设施待核验'
    if (isLibraryPlan(indoorBuilding)) {
      const link = document.createElement('a')
      link.className = 'detail-route-link'
      link.href = './structure.html?floor=' + ((indoorLevel ?? 0) + 1)
      link.textContent = '查看图书馆 11 层分解模型'
      details.prepend(link)
    }
    details.prepend(note)
  }

  const sel = view.selected
  if (indoorBuilding && sel) {
    const roomId = resolvePickedRoomId(sel)
    const targetRoom = indoorBuilding.floors?.find((f) => f.level === indoorLevel)?.rooms?.find((r) => r.id === roomId)
    const location = new URL(window.location.href)
    location.searchParams.set('view', '2d')
    location.searchParams.set('to', indoorBuilding.id)
    if (routeState.origin !== null) location.searchParams.set('from', data.buildings[routeState.origin].id)
    else location.searchParams.delete('from')
    if (targetRoom) location.searchParams.set('q', targetRoom.name)
    else location.searchParams.delete('q')
    const action = document.createElement('a')
    action.className = 'detail-route-link'
    action.href = location.href
    action.textContent = '规划步行路线'
    details.append(action)
  }
  if (sel?.kind === 'room') {
    const b = data.buildings[sel.buildingIndex]
    const fl = b?.floors?.find((f) => f.level === sel.level)
    const flName = fl?.name || `${sel.level + 1}F`
    detailTitle.textContent = '室内 3D 空间'
    detailSubtitle.textContent = b ? `${b.name} · ${flName}` : ''
  } else if (sel?.kind === 'building') {
    const b = data.buildings[sel.index]
    detailTitle.textContent = indoorLevel !== null ? '建筑 3D 剖切' : '建筑详情'
    detailSubtitle.textContent = b ? b.name : ''
  } else if (sel?.kind === 'poi') {
    const p = data.pois.find((item) => item.id === sel.id)
    detailTitle.textContent = resolvePoiParentBuildingIndex(data, p) >= 0 ? '室内店面详情' : '地标详情'
    detailSubtitle.textContent = p ? p.name : ''
  } else {
    detailTitle.textContent = ''
    detailSubtitle.textContent = ''
  }

  detailCard.hidden = !view.selected || selectionKey(view.selected) === dismissedDetail
  const activeFloor = indoorBuilding?.floors?.find(f => f.level === indoorLevel)
  const room = activeFloor?.rooms?.find(r => r.id === activeRoomId)
  const title = room?.name || (sel?.kind === 'poi' ? detailSubtitle.textContent : indoorBuilding?.name) || ''
  const overview = !!activeFloor && !!indoorBuilding?.court && (!room || !!indoorBuilding.court.garden)
  detailCard.classList.toggle('floor-overview', overview)
  if (overview) {
    detailTitle.textContent = title
    detailSubtitle.textContent = (activeFloor.name || (activeFloor.level+1)+'F') + ' · ' +
      (indoorBuilding.court?.garden && activeFloor.level === 0 ? '车库 · 车位示意' : '室内布局及房号暂估')
  }
  placeName.textContent = title
  placeContext.textContent = [
    room && indoorBuilding?.name,
    activeFloor?.name,
    isLibraryPlan(indoorBuilding) ? '馆内导览图 · 示意' : indoorBuilding?.indoorSource === 'draft' ? (room ? '示意待核验' : '室内示意 · 待核验') : detailTitle.textContent,
  ].filter(Boolean).join(' · ')
  enter.hidden = !indoorBuilding?.floors?.length || indoorLevel !== null
  restore.hidden = !view.selected || !detailCard.hidden
  restore.textContent = activeFloor ? [indoorBuilding?.name, activeFloor.name].join(' · ') : title
  restore.setAttribute('aria-label', '重新查看' + title)
  updateSelectionToast(data, panelSelection, toast)
  const active = layerDefs.filter(([key]) => view.layers[key]).length; layerSummary.textContent = `${active}/${layerDefs.length} 开启`
  indoorBar.update(indoorBuilding, indoorLevel, activeRoomId)
  const levels = indoorHost.querySelector<HTMLElement>('.indoor-level-buttons')
  const current = levels?.querySelector<HTMLElement>('.is-active')
  if (levels && current) levels.scrollLeft = current.offsetLeft - levels.clientWidth / 2 + current.offsetWidth / 2
}

/** 选中对象的稳定标识，用来记住「这张卡是用户自己关掉的」。 */
const selectionKey = (selected: PickedEntity | null): string =>
  !selected
    ? ''
    : selected.kind === 'building'
      ? `building:${selected.index}`
      : selected.kind === 'room'
        ? `room:${selected.buildingIndex}:${selected.level}:${selected.roomId}`
        : `poi:${selected.id}`
let dismissedDetail: string | null = null

function select(entity: PickedEntity, focus = true): void {
  player?.pause()
  if (entity.kind === 'building' && !data.buildings[entity.index]) return
  const poiIndex = entity.kind === 'poi' ? data.pois.findIndex((poi) => poi.id === entity.id) : -1
  if (entity.kind === 'poi' && poiIndex < 0) return
  if (entity.kind === 'room') {
    const b = data.buildings[entity.buildingIndex]
    const fl = b?.floors?.find((f) => f.level === entity.level)
    if (!b || !fl) return
  }

  const prevBuildingIdx = resolveIndoorBuildingIndex(view.selected)
  view.setSelected(entity)
  dismissedDetail = null
  collapseForSelection()

  if (entity.kind === 'room') {
    indoorLevel = normalizeIndoorLevel(data.buildings[entity.buildingIndex], entity.level)
    syncIndoorUrl()
    campus.setEditorSelection({ kind: 'building', index: entity.buildingIndex })
    campus.setIndoorView(entity.buildingIndex, indoorLevel, entity.roomId, { animate: focus, focus })
  } else if (entity.kind === 'poi') {
    const poi = data.pois[poiIndex]
    const parentIdx = resolvePoiParentBuildingIndex(data, poi)
    if (parentIdx >= 0 && (data.buildings[parentIdx].floors?.length ?? 0) > 0) {
      // 命中室内店面 POI（如 KFC / 肯悦咖啡）：直接切开所属楼层 3D 剖切并高亮该店面房间！
      const parentBuilding = data.buildings[parentIdx]
      const targetLevel = normalizeIndoorLevel(parentBuilding, resolvePoiIndoorLevel(poi, parentBuilding))
      indoorLevel = targetLevel
      syncIndoorUrl()
      campus.setEditorSelection({ kind: 'poi', index: poiIndex })
      if (targetLevel !== null) {
        campus.setIndoorView(parentIdx, targetLevel, poi.id, { animate: focus, focus })
      } else if (focus) {
        campus.focusPoi(entity.id, { animate: true })
      }
    } else {
      indoorLevel = null
      campus.setIndoorView(null, null)
      syncIndoorUrl()
      campus.setEditorSelection({ kind: 'poi', index: poiIndex })
      if (focus) campus.focusPoi(entity.id, { animate: true })
    }
  } else {
    const sameBuilding = prevBuildingIdx === entity.index
    if (!sameBuilding) {
      applyIndoorState(entity, null)
      campus.setIndoorView(null, null)
    } else if (indoorLevel !== null) {
      campus.setIndoorView(entity.index, indoorLevel, null, { animate: focus, focus })
    }
    syncIndoorUrl()
    campus.setEditorSelection(entity)
    if (focus && indoorLevel === null) {
      campus.focusBuilding(entity.index, { animate: true })
    }
  }

  requestRender()
  syncUi()
}
campus.onEntityLabelClick = (entity) => select(entity)
syncUi()

indoorShowcase.addEventListener('click', (event) => {
  const outdoor = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-outdoor]')
  if (outdoor) return select({ kind: 'building', index: Number(outdoor.dataset.outdoor) })
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-showcase-building]')
  if (!btn) return
  const bIdx = Number(btn.dataset.showcaseBuilding)
  const lvl = Number(btn.dataset.showcaseLevel)
  if (!Number.isInteger(bIdx) || !Number.isInteger(lvl)) return
  if (resolveIndoorBuildingIndex(view.selected) === bIdx && indoorLevel !== null) {
    exitIndoorToBuilding()
  } else {
    enterBuildingFloor(bIdx, lvl, null)
  }
})

filterChips.addEventListener('click', (event) => {
  const chip = (event.target as HTMLElement).closest<HTMLElement>('[data-filter]')
  if (!chip) return
  activeFilter = (chip.dataset.filter ?? 'all') as EntityFilter
  syncUi()
})
entityList.addEventListener('click', (event) => {
  const item = (event.target as HTMLElement).closest<HTMLElement>('[data-kind]')
  if (!item) return
  select(item.dataset.kind === 'building' ? { kind: 'building', index: Number(item.dataset.index) } : { kind: 'poi', id: item.dataset.id ?? '' })
})

// 搜索联想浮层（§6.3）：输入即出，↑↓ 选项、Enter 选中、Esc 收起。
let searchIndex = -1
const searchItems = (): HTMLButtonElement[] => Array.from(searchResults.querySelectorAll<HTMLButtonElement>('.search-result'))
function closeSearchResults(): void {
  searchIndex = -1
  searchResults.innerHTML = ''
  searchResults.setAttribute('aria-expanded', 'false')
  search.removeAttribute('aria-activedescendant')
}
function renderSearchResults(): void {
  const results = searchEntities(data, search.value).slice(0, 10)
  searchIndex = -1
  searchResults.innerHTML = results.map((item, index) => {
    const attrs = item.kind === 'building'
      ? `data-index="${item.index}"`
      : item.kind === 'room'
        ? `data-id="${escapeHtml(item.id)}" data-building-index="${item.buildingIndex}" data-level="${item.level}"`
        : `data-id="${escapeHtml(item.id)}"`
    return `<button type="button" role="option" aria-selected="false" id="search-option-${index}" class="search-result" data-kind="${item.kind}" ${attrs}><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.subtitle)}</small></button>`
  }).join('')
  searchResults.setAttribute('aria-expanded', String(results.length > 0))
  search.setAttribute('aria-controls', 'search-results')
  search.removeAttribute('aria-activedescendant')
}
function highlightSearchResult(step: number): void {
  const items = searchItems()
  if (!items.length) return
  searchIndex = (searchIndex + step + items.length * 2) % items.length
  items.forEach((el, index) => { const active = index === searchIndex; el.classList.toggle('active', active); el.setAttribute('aria-selected', String(active)) })
  search.setAttribute('aria-activedescendant', items[searchIndex].id)
  items[searchIndex].scrollIntoView({ block: 'nearest' })
}
search.addEventListener('input', () => { renderSearchResults(); renderEntityList(data, view.selected, entityList, search.value, activeFilter) })
search.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown') { event.preventDefault(); highlightSearchResult(1) }
  else if (event.key === 'ArrowUp') { event.preventDefault(); highlightSearchResult(-1) }
  else if (event.key === 'Enter' && searchIndex >= 0) { event.preventDefault(); searchItems()[searchIndex]?.click() }
  else if (event.key === 'Enter' && searchItems().length > 0) { event.preventDefault(); searchItems()[0]?.click() }
})
search.addEventListener('blur', () => { window.setTimeout(closeSearchResults, 120) })
searchResults.addEventListener('click', (event) => {
  const item = (event.target as HTMLElement).closest<HTMLElement>('[data-kind]')
  if (!item) return
  if (item.dataset.kind === 'building') {
    select({ kind: 'building', index: Number(item.dataset.index) })
  } else if (item.dataset.kind === 'room') {
    select({
      kind: 'room',
      buildingIndex: Number(item.dataset.buildingIndex),
      level: Number(item.dataset.level),
      roomId: item.dataset.id ?? '',
    })
  } else {
    select({ kind: 'poi', id: item.dataset.id ?? '' })
  }
  closeSearchResults()
  search.blur()
})
detailClose.addEventListener('click', closeDetails)
details.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  const exitBtn = target.closest<HTMLButtonElement>('.detail-exit-indoor')
  if (exitBtn) {
    exitIndoorToBuilding()
    return
  }
  const poiIndoorBtn = target.closest<HTMLButtonElement>('.detail-open-poi-indoor')
  if (poiIndoorBtn) {
    const bIdx = Number(poiIndoorBtn.dataset.buildingIndex)
    const lvl = Number(poiIndoorBtn.dataset.enterLevel)
    const roomId = poiIndoorBtn.dataset.roomId ?? null
    if (Number.isSafeInteger(bIdx) && Number.isSafeInteger(lvl)) {
      enterBuildingFloor(bIdx, lvl, roomId)
    }
    return
  }
  const enterBtn = target.closest<HTMLButtonElement>('[data-enter-level]')
  if (enterBtn) {
    const bIdx = resolveIndoorBuildingIndex(view.selected)
    const level = Number(enterBtn.dataset.enterLevel)
    if (bIdx !== null && Number.isSafeInteger(level)) {
      enterBuildingFloor(bIdx, level, null)
    }
    return
  }
  const navBtn = target.closest<HTMLButtonElement>('.detail-nav-btn')
  if (navBtn) {
    const bIdx = Number(navBtn.dataset.buildingIndex)
    const role = navBtn.dataset.navRole
    if (!Number.isInteger(bIdx) || !data.buildings[bIdx]) return
    if (role === 'origin') routeState.origin = bIdx
    else if (role === 'destination') routeState.destination = bIdx
    applyRoute(true)
  }
})
layerControls.addEventListener('change', (event) => { const input = (event.target as HTMLInputElement).closest<HTMLInputElement>('[data-layer]'); if (!input) return; const key = input.dataset.layer as LayerKey; view.setLayer(key, input.checked); campus.setDisplayOptions(view.layers); requestRender(); syncUi() })
$<HTMLButtonElement>('#reset-camera').addEventListener('click', () => {
  if (indoorLevel !== null) {
    indoorLevel = null
    campus.setIndoorView(null, null)
    syncIndoorUrl()
  }
  if (narrowViewport()) {
    setDrawer('peek')
    view.setSelected(null)
    campus.setEditorSelection(null)
    expandDetails(false)
  }
  syncUi()
  campus.setHomeCamera({ animate: true })
  requestRender()
})
$<HTMLButtonElement>('#fit-camera').addEventListener('click', () => { campus.setOverviewCamera({ animate: true }); requestRender() })
campus.renderer.domElement.addEventListener('click', (event) => {
  const entity = pickEntity(event, campus.renderer.domElement, campus.camera, campus.clickableObjects)
  if (!entity) return
  const mode = navUi.pickMode()
  if (mode) {
    const building = navigationPickEntity(entity)
    if (building === null) return
    if (mode === 'origin') routeState.origin = building
    else routeState.destination = building
    navUi.setPickMode(null)
    applyRoute(true)
    return
  }
  select(entity)
})
function arrangeMap(): void {
  if (narrowViewport()) {
    detailCard.insertBefore(indoorHost, details)
  } else {
    app.insertBefore(indoorHost, sidebar)
  }
  syncDrawerOffset()
  resizeMap()
  requestRender()
}
arrangeMap()
mobileMedia.addEventListener('change', arrangeMap)
const viewportObserver = new ResizeObserver(() => {
  resizeMap()
  requestRender()
})
viewportObserver.observe(sceneHost)
viewportObserver.observe(cameraHudHost)
requestRender()

// 键盘：`/` 聚焦搜索、Esc 收起联想或详情卡（§6.4）。
window.addEventListener('keydown', (event) => {
  if (event.key === '/' && document.activeElement !== search) { event.preventDefault(); search.focus() }
  if (event.key !== 'Escape') return
  if (document.activeElement === search) { search.blur(); closeSearchResults() }
  else if (!detailCard.hidden) closeDetails()
})

// 壳内搜索深链：?q=图书馆 预先填入并跑一次搜索，否则原生壳搜索框只改 URL、页面没反应。
// 与 ?building=&level= 共用上面的 parseDeepLink 结果，两者互不覆盖。
// 遗留锁（PR #29）：?q= 的既有读法与「填入 + 派发 input」这一条保持不变。
const initialQuery = new URLSearchParams(window.location.search).get('q')?.trim()
if (routeState.origin !== null && routeState.destination !== null) applyRoute()
if (routeState.summary || routeState.error) {
  search.value = initialQuery ?? ''
} else if (initialQuery && !deepLink?.q) {
  search.value = initialQuery
  search.dispatchEvent(new Event('input'))
} else if (deepLink?.q) {
  search.value = deepLink.q
  search.dispatchEvent(new Event('input'))
}
syncIndoorUrl()

const previewRoom = new URL(location.href).searchParams.get('draftRoom')
if (previewRoom && deepLinkBuildingIndex >= 0 && indoorLevel !== null && !routeState.summary) {
  const b = data.buildings[deepLinkBuildingIndex]
  if (b.indoorSource === 'draft' && b.floors?.find(f => f.level === indoorLevel)?.rooms?.some(r => r.id === previewRoom)) {
    enterBuildingFloor(deepLinkBuildingIndex,indoorLevel,previewRoom)
  }
}
