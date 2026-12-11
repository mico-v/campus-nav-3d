import type { Building, CampusData } from '../data/campusData'
import { resolvedPoi } from '../scene/displayRules'
import { ROOM_KIND_LABELS } from '../scene/indoorModel'
import { buildingFields, type BuildingDetailFields } from './detail-fields'
import { plainName, resolvePoiIndoorLevel, resolvePoiParentBuildingIndex, searchCampus, type CampusSearchHit } from './find'

export type EntitySelection =
  | { kind: 'building' | 'poi'; index?: number; id?: string }
  | { kind: 'room'; buildingIndex: number; level: number; roomId: string; id?: string }

export type EntityFilter = 'all' | 'building' | 'indoor' | 'poi' | Building['category']

export const ENTITY_FILTERS: Array<{ key: EntityFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'indoor', label: '室内3D' },
  { key: 'building', label: '建筑' },
  { key: 'academic', label: '教学' },
  { key: 'dorm', label: '宿舍' },
  { key: 'service', label: '服务' },
  { key: 'poi', label: '地标' },
]

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

export function formatCoordinate(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

export function searchEntities(data: CampusData, query: string): CampusSearchHit[] {
  return searchCampus(data, query)
}

export function renderFilterChips(container: HTMLElement, active: EntityFilter): void {
  container.innerHTML = ENTITY_FILTERS.map((filter) => `<button type="button" class="chip${filter.key === active ? ' active' : ''}" data-filter="${filter.key}" aria-pressed="${filter.key === active}">${filter.label}</button>`).join('')
}

/** 渲染侧栏「3D 室内样板导览」快捷入口：一键切进 7 栋多楼层室内样板建筑。 */
export function renderIndoorShowcase(
  data: CampusData,
  activeBuildingIndex: number | null,
  activeLevel: number | null,
  container: HTMLElement,
): void {
  const showcase = data.buildings
    .map((building, index) => ({ building, index, floors: building.floors ?? [] }))
    .filter((entry) => entry.floors.length > 0)

  if (!showcase.length) {
    container.innerHTML = ''
    return
  }

  container.innerHTML = showcase.map(({ building, index, floors }) => {
    const defaultLevel = building.entrance?.level ?? floors.find((f) => f.level === 0)?.level ?? floors[0].level
    const isActive = activeBuildingIndex === index && activeLevel !== null
    const roomCount = floors.reduce((sum, f) => sum + (f.rooms?.length ?? 0), 0)
    return `<button type="button" class="showcase-chip${isActive ? ' is-active' : ''}" data-showcase-building="${index}" data-showcase-level="${defaultLevel}" aria-pressed="${isActive}" title="${escapeHtml(building.name)} · ${floors.length} 层 / ${roomCount} 处空间">
      <span class="showcase-chip-name">${escapeHtml(building.name)}</span>
      <span class="showcase-chip-meta">${floors.length}层 · ${roomCount}室</span>
    </button>`
  }).join('')
}

interface EntityListRow {
  kind: 'building' | 'poi'
  index?: number
  id: string
  name: string
  subtitle: string
  category: string
  aliases: string
  hasIndoor: boolean
  floorCount: number
}

function entityItems(data: CampusData): EntityListRow[] {
  return [
    ...data.buildings.map((b, index) => {
      const fields = buildingFields(data, b)
      const floorCount = fields.floors.length
      const roomTokens = (b.floors ?? [])
        .flatMap((fl) => (fl.rooms ?? []).flatMap((r) => [r.name, r.id, ...(r.aliases ?? [])]))
        .join(' ')
      return {
        kind: 'building' as const,
        index,
        id: fields.id,
        name: fields.name,
        subtitle: `${fields.category} · ${fields.zone}`,
        category: b.category,
        aliases: `${(b.aliases ?? []).join(' ')} ${roomTokens}`.trim(),
        hasIndoor: floorCount > 0,
        floorCount,
      }
    }),
    ...data.pois.map((poi) => ({
      kind: 'poi' as const,
      id: poi.id,
      name: poi.name,
      subtitle: `地标 · ${poi.kind}`,
      category: poi.kind,
      aliases: (poi.aliases ?? []).join(' '),
      hasIndoor: false,
      floorCount: 0,
    })),
  ]
}

interface FilterableEntity {
  kind: 'building' | 'poi'
  id: string
  name: string
  subtitle: string
  category: string
  index?: number
  hasIndoor?: boolean
}

export function filterEntities<T extends FilterableEntity>(items: T[], filter: EntityFilter): T[] {
  if (filter === 'all') return items
  if (filter === 'indoor') return items.filter((item) => item.kind === 'building' && Boolean(item.hasIndoor))
  if (filter === 'building') return items.filter((item) => item.kind === 'building')
  if (filter === 'poi') return items.filter((item) => item.kind === 'poi')
  return items.filter((item) => item.kind === 'building' && item.category === filter)
}

export function renderEntityList(data: CampusData, selected: EntitySelection | null, container: HTMLElement, query = '', filter: EntityFilter = 'all'): void {
  const trimmed = query.trim()
  const normalized = trimmed.toLocaleLowerCase()
  const qPlain = plainName(trimmed)
  const items = filterEntities(entityItems(data), filter).filter((item) => {
    if (!normalized) return true
    const rawHaystack = `${item.name} ${item.id} ${item.subtitle} ${item.aliases}`.toLocaleLowerCase()
    if (rawHaystack.includes(normalized)) return true
    return qPlain.length > 0 && plainName(rawHaystack).includes(qPlain)
  })
  container.innerHTML = items.map((item) => {
    const active = (selected?.kind === item.kind && (item.kind === 'building' ? selected.index === item.index : selected.id === item.id))
      || (selected?.kind === 'room' && item.kind === 'building' && selected.buildingIndex === item.index)
    const pillText = item.kind === 'building'
      ? (item.hasIndoor ? `3D · ${item.floorCount}层` : '建筑')
      : 'POI'
    return `<button type="button" class="entity-item${active ? ' selected' : ''}${item.hasIndoor ? ' has-indoor' : ''}" data-kind="${item.kind}" ${item.kind === 'building' ? `data-index="${item.index}"` : `data-id="${escapeHtml(item.id)}"`}>
      <span><strong>${escapeHtml(item.name || item.id)}</strong><small>${escapeHtml(item.subtitle)}</small></span><span class="pill${item.hasIndoor ? ' pill-indoor' : ''}">${escapeHtml(pillText)}</span>
    </button>`
  }).join('') || '<p class="empty-state">没有匹配对象</p>'
}

/** 详情面板的建筑正文；列表与详情共用 buildingFields 的结果。 */
export function renderBuildingFields(fields: BuildingDetailFields, activeLevel: number | null = null): string {
  const facts: Array<[string, string]> = [
    ['名称', fields.name],
    ['类别', fields.category],
    ['分区', fields.zone],
    ['坐标', fields.coordinate],
    ['高度', fields.height],
    ['楼层', fields.floorSummary],
    ['室内入口', fields.entrance],
    ['设施', fields.facilitySummary],
  ]
  const enterLevel = fields.entranceLevel ?? fields.floors[0]?.level
  const floorQuickStrip = fields.floors.length > 0
    ? `<div class="detail-floor-strip" role="group" aria-label="快捷切换 3D 剖切楼层">${fields.floors.map((fl) => `<button type="button" class="detail-floor-chip${activeLevel === fl.level ? ' is-active' : ''}" data-enter-level="${fl.level}">${escapeHtml(fl.label)}</button>`).join('')}${activeLevel !== null ? '<button type="button" class="detail-floor-chip detail-exit-indoor">整楼</button>' : ''}</div>`
    : ''
  const indoorAction = fields.floors.length > 0 && enterLevel !== undefined
    ? `<div class="detail-indoor-actions"><button type="button" class="detail-enter-indoor" data-enter-level="${enterLevel}">进入室内 3D 剖切（${escapeHtml(fields.floorSummary)}）</button>${floorQuickStrip}</div>`
    : ''
  return `<h3 class="detail-building-title">${escapeHtml(fields.name)}</h3><p class="detail-meta">建筑 · ${escapeHtml(fields.category)} · ${escapeHtml(fields.zone)}</p><p class="detail-fact">${escapeHtml(fields.info)}</p>${indoorAction}<dl class="detail-facts-building">${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`
}

function renderRoomDetails(
  data: CampusData,
  selected: Extract<EntitySelection, { kind: 'room' }>,
): string {
  const building = data.buildings[selected.buildingIndex]
  const floor = building?.floors?.find((f) => f.level === selected.level)
  const room = floor?.rooms?.find((r) => r.id === selected.roomId)
  if (!building || !floor || !room) {
    return '<p class="empty-state">未找到该室内空间。</p>'
  }
  const fields = buildingFields(data, building)
  const floorLabel = floor.name || (floor.level < 0 ? `B${-floor.level}` : `${floor.level + 1}F`)
  const kindLabel = ROOM_KIND_LABELS[room.kind ?? 'other'] ?? '室内空间'
  const aliases = (room.aliases ?? []).filter(Boolean)

  const facts: Array<[string, string]> = [
    ['所属建筑', building.name],
    ['所在楼层', floorLabel],
    ['空间类型', kindLabel],
    ['建筑分区', fields.zone],
  ]
  if (aliases.length > 0) {
    facts.push(['检索别名', aliases.join(' · ')])
  }

  const floorChips = fields.floors.map((fl) => `<button type="button" class="detail-floor-chip${fl.level === selected.level ? ' is-active' : ''}" data-enter-level="${fl.level}">${escapeHtml(fl.label)}</button>`).join('')

  return `
    <h3 class="detail-building-title">${escapeHtml(room.name)}</h3>
    <p class="detail-meta">室内空间 · ${escapeHtml(building.name)} · ${escapeHtml(floorLabel)} · ${escapeHtml(kindLabel)}</p>
    <p class="detail-fact">位于${escapeHtml(building.name)} ${escapeHtml(floorLabel)} 3D 剖切层，支持滚轮继续深入放大或切换上下楼层。</p>
    <div class="detail-indoor-actions">
      <div class="detail-floor-strip" role="group" aria-label="切换本楼其它楼层">${floorChips}<button type="button" class="detail-floor-chip detail-exit-indoor">返回整楼</button></div>
      <div class="detail-route-quick">
        <button type="button" class="detail-nav-btn" data-nav-role="origin" data-building-index="${selected.buildingIndex}">从本楼出发</button>
        <button type="button" class="detail-nav-btn" data-nav-role="destination" data-building-index="${selected.buildingIndex}">导航到本楼</button>
      </div>
    </div>
    <dl class="detail-facts-building">${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`
}

export function renderDetails(
  data: CampusData,
  selected: EntitySelection | null,
  container: HTMLElement,
  activeIndoorLevel: number | null = null,
): void {
  if (!selected) {
    container.innerHTML = '<p class="empty-state">点击地图或搜索结果查看详情。</p>'
    return
  }
  if (selected.kind === 'room') {
    container.innerHTML = renderRoomDetails(data, selected)
    return
  }
  if (selected.kind === 'building') {
    const building = data.buildings[selected.index ?? -1]
    if (!building) {
      container.innerHTML = '<p class="empty-state">点击地图或搜索结果查看详情。</p>'
      return
    }
    const fields = buildingFields(data, building)
    const navQuick = `<div class="detail-route-quick"><button type="button" class="detail-nav-btn" data-nav-role="origin" data-building-index="${selected.index}">设为起点</button><button type="button" class="detail-nav-btn" data-nav-role="destination" data-building-index="${selected.index}">设为终点</button></div>`
    container.innerHTML = `${renderBuildingFields(fields, activeIndoorLevel)}${navQuick}`
    return
  }

  const rawPoi = data.pois.find((poi) => poi.id === selected.id)
  if (!rawPoi) {
    container.innerHTML = '<p class="empty-state">点击地图或搜索结果查看详情。</p>'
    return
  }
  const resolved = resolvedPoi(rawPoi, data.buildings)
  const parentIdx = resolvePoiParentBuildingIndex(data, rawPoi)
  const parentBuilding = parentIdx >= 0 ? data.buildings[parentIdx] : undefined
  const poiFloorLevel = resolvePoiIndoorLevel(rawPoi, parentBuilding)
  const indoorJump = parentBuilding && (parentBuilding.floors?.length ?? 0) > 0
    ? `<div class="detail-indoor-actions"><button type="button" class="detail-enter-indoor detail-open-poi-indoor" data-building-index="${parentIdx}" data-enter-level="${poiFloorLevel}" data-room-id="${escapeHtml(rawPoi.id)}">查看所在楼层 3D 室内剖切</button></div>`
    : ''
  container.innerHTML = `<h3>${escapeHtml(rawPoi.name)}</h3><p class="detail-meta">POI · ${escapeHtml(rawPoi.kind)}${parentBuilding ? ` · ${escapeHtml(parentBuilding.name)}` : ''}</p><p class="detail-fact">${escapeHtml(rawPoi.info ?? resolved.info ?? '暂无简介')}</p>${indoorJump}<p class="detail-meta">位置 X ${formatCoordinate(resolved.position[0])} / Z ${formatCoordinate(resolved.position[2])}</p>`
}

export function updateSelectionToast(data: CampusData, selected: EntitySelection | null, toast: HTMLElement): void {
  if (!selected) {
    toast.textContent = '未选择对象'
    return
  }
  if (selected.kind === 'room') {
    const building = data.buildings[selected.buildingIndex]
    const floor = building?.floors?.find((f) => f.level === selected.level)
    const room = floor?.rooms?.find((r) => r.id === selected.roomId)
    const floorLabel = floor?.name || (selected.level < 0 ? `B${-selected.level}` : `${selected.level + 1}F`)
    toast.textContent = building && room
      ? `已选中室内空间：${building.name} · ${floorLabel} · ${room.name}`
      : '未选择对象'
    return
  }
  const item = selected.kind === 'building'
    ? data.buildings[selected.index ?? -1]
    : data.pois.find((poi) => poi.id === selected.id)
  toast.textContent = item ? `已选中${selected.kind === 'building' ? '建筑' : '地标'}：${item.name}` : '未选择对象'
}
