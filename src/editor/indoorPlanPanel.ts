/**
 * 建模页的「室内平面」面板：左侧建筑/楼层树 + 中间 SVG 平面 + 保存。
 *
 * 定位：它挂在既有编辑器的 form-host 里（`insertAdjacentHTML`），不接管主画布 —— 主画布是全校区
 * 的 2D/3D 编辑，室内平面是另一套坐标系（楼层局部 + 房间 polygon），混在一起会互相抢事件。
 *
 * 模式：面板内自己的三个小模式（选中 / 新描 / 拖点），与主编辑器的 select/reshape 无关。
 */
import type { CampusData } from '../data/campusData.ts'

/** 竖向交通的中文名，只用于面板显示。 */
const CONNECTOR_LABEL: Record<FloorConnectorKind, string> = { stairs: '楼梯', elevator: '电梯', ramp: '坡道' }

/** 给新连接挑一个没被占用的 id：<楼>-<类型>-<序号>。 */
function nextConnectorId(data: CampusData, buildingId: string): string {
  const taken = new Set(listConnectors(data).map((c) => c.id))
  for (let i = 1; i < 1000; i += 1) {
    const id = `${buildingId}-connector-${i}`
    if (!taken.has(id)) return id
  }
  return `${buildingId}-connector-${Date.now()}`
}
import type { CampusFloor, Point } from '../../packages/campus-schema/src/index.ts'
import { buildingPolygon } from '../scene/displayRules.ts'
import { principalBearingRad, synthesizePlaceholderRoomPolygons } from '../scene/indoorModel.ts'
import { floorPlan, isValidRing, ringCenter, ringToPath, type PlanGeometry } from './planView.ts'
import { addConnector, deleteConnector, listConnectors, updateConnector } from './connectorOps.ts'
import { FLOOR_CONNECTOR_KINDS, type FloorConnector, type FloorConnectorKind } from '../data/pack-schema.ts'
import {
  addRoom,
  findBuilding,
  findFloor,
  findRoom,
  insertRoomVertex,
  moveRoomVertex,
  promotePlaceholder,
  removeRoom,
  setRoomPolygon,
  validateRooms,
  type RoomRef,
  addDoor,
  deleteDoor,
  listDoors,
  moveDoor,
  setDoorKind,
  nextDoorId,
  validateDoors,
  DOOR_KINDS,
  DOOR_LABEL,
  type RoomDoor,
  type RoomDoorKind,
} from './roomOps.ts'
import type { Selection } from './types.ts'
import type { EditorStore } from './store.ts'

export type PlanMode = 'select' | 'draw' | 'vertex'

export interface IndoorPlanPanelOptions {
  store: EditorStore
  host: HTMLElement
  toast: (message: string) => void
  /** 选中变化时同步给主编辑器（让右侧表单也能显示房间） */
  onSelect?: (selection: Selection) => void
  readOnly?: boolean
}

interface PanelState {
  buildingId: string | null
  floorLevel: number
  mode: PlanMode
  /** 正在描的新多边形（世界坐标） */
  draft: Array<[number, number]>
  selectedRoomId: string | null
  dragging: { index: number } | null
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
  return node
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
  return node
}

/** 把指针事件坐标换算成平面世界坐标 */
function toWorld(svgEl: SVGSVGElement, box: { minX: number; minY: number; width: number; height: number }) {
  return (event: PointerEvent | MouseEvent): [number, number] => {
    const rect = svgEl.getBoundingClientRect()
    const x = box.minX + ((event.clientX - rect.left) / rect.width) * box.width
    const y = box.minY + ((event.clientY - rect.top) / rect.height) * box.height
    return [Math.round(x * 100) / 100, Math.round(y * 100) / 100]
  }
}

export class IndoorPlanPanel {
  private readonly store: EditorStore
  private readonly host: HTMLElement
  private readonly toast: (message: string) => void
  private readonly onSelect?: (selection: Selection) => void
  private readonly readOnly: boolean

  private root: HTMLDivElement | null = null
  private treeEl: HTMLDivElement | null = null
  private stageEl: HTMLDivElement | null = null
  private issuesEl: HTMLDivElement | null = null
  private doorsEl: HTMLDivElement | null = null
  /** 门点圆点正在被拖：期间只重画舞台，不整块重建面板 */
  private connectorsEl: HTMLDivElement | null = null
  private state: PanelState = { buildingId: null, floorLevel: 0, mode: 'select', draft: [], selectedRoomId: null, dragging: null }
  private unsubscribe: (() => void) | null = null
  private svgEl: SVGSVGElement | null = null

  constructor(options: IndoorPlanPanelOptions) {
    this.store = options.store
    this.host = options.host
    this.toast = options.toast
    this.onSelect = options.onSelect
    this.readOnly = options.readOnly ?? false
  }

  mount(): void {
    if (this.root) return
    this.host.insertAdjacentHTML(
      'beforeend',
      `<section class="indoor-plan" id="indoor-plan">
         <header class="indoor-plan-head">
           <h2>室内平面</h2>
           <span class="indoor-plan-mode" id="indoor-plan-mode">选中</span>
         </header>
         <div class="indoor-plan-body">
           <div class="indoor-plan-tree" id="indoor-plan-tree"></div>
           <div class="indoor-plan-stage" id="indoor-plan-stage"></div>
         </div>
         <div class="indoor-plan-toolbar">
           <button class="tool mode active" data-plan-mode="select" id="plan-mode-select">选中</button>
           <button class="tool mode" data-plan-mode="draw" id="plan-mode-draw">新描房间</button>
           <button class="tool mode" data-plan-mode="vertex" id="plan-mode-vertex">拖点</button>
           <button class="tool" id="plan-add-room">新增房间</button>
           <button class="tool" id="plan-auto-layout" title="将本层尚未手绘轮廓的占位房间沿建筑主轴自动排布进楼板">自动排布</button>
           <button class="tool danger" id="plan-remove-room">删除房间</button>
           <button class="tool" id="plan-finish-draft" hidden>完成描点</button>
         </div>
         <div class="indoor-plan-connectors" id="indoor-plan-connectors"></div>
        <div class="indoor-plan-doors" id="indoor-plan-doors"></div>
         <div class="indoor-plan-issues" id="indoor-plan-issues"></div>
       </section>`,
    )

    this.root = this.host.querySelector<HTMLDivElement>('#indoor-plan')
    this.treeEl = this.host.querySelector<HTMLDivElement>('#indoor-plan-tree')
    this.stageEl = this.host.querySelector<HTMLDivElement>('#indoor-plan-stage')
    this.issuesEl = this.host.querySelector<HTMLDivElement>('#indoor-plan-issues')
    this.connectorsEl = this.host.querySelector<HTMLDivElement>('#indoor-plan-connectors')
    this.doorsEl = this.host.querySelector<HTMLDivElement>('#indoor-plan-doors')

    this.root?.querySelectorAll<HTMLButtonElement>('[data-plan-mode]').forEach((button) => {
      button.addEventListener('click', () => this.setMode(button.dataset.planMode as PlanMode))
    })
    this.root?.querySelector<HTMLButtonElement>('#plan-add-room')?.addEventListener('click', () => this.handleAddRoom())
    this.root?.querySelector<HTMLButtonElement>('#plan-auto-layout')?.addEventListener('click', () => this.handleAutoLayoutPlaceholders())
    this.root?.querySelector<HTMLButtonElement>('#plan-remove-room')?.addEventListener('click', () => this.handleRemoveRoom())
    this.root?.querySelector<HTMLButtonElement>('#plan-finish-draft')?.addEventListener('click', () => this.commitDraft())

    this.unsubscribe = this.store.subscribe(() => {
      // 拖动点拖动过程中 store 每动一次都会通知；此时全量 render 会重建 SVG，
      // 把 pointermove 的监听挂在已经被替换掉的节点上，拖动立刻断。
      // 顶点拖动期间只重画舞台，拖动结束再全量渲染。
      if (this.state.dragging) this.renderStage()
      else this.render()
    })
    this.pickInitialSelection()
    this.render()
  }

  unmount(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
    this.root?.remove()
    this.root = null
  }

  /** 主编辑器选中建筑时，平面跟着跳到同一栋楼、同一层；房间选择由 focusRoom 接管。 */
  focusBuilding(index: number, level: number): void {
    const building = this.store.data.buildings[index]
    if (!building) return
    this.state.buildingId = building.id
    this.state.floorLevel = level
    this.state.selectedRoomId = null
    this.render()
  }

  /** 主编辑器选中房间时，平面跟着跳过去 */
  focusRoom(selection: Extract<Selection, { kind: 'room' }>): void {
    this.state.buildingId = selection.buildingId
    this.state.floorLevel = selection.floorLevel
    this.state.selectedRoomId = selection.roomId
    this.render()
  }

  private pickInitialSelection(): void {
    const data = this.store.data
    const withFloors = data.buildings.find((building) => (building.floors?.length ?? 0) > 0)
    const first = withFloors ?? data.buildings[0]
    this.state.buildingId = first?.id ?? null
    this.state.floorLevel = first?.floors?.[0]?.level ?? 0
  }

  private setMode(mode: PlanMode): void {
    this.state.mode = mode
    if (mode !== 'draw') this.state.draft = []
    this.root?.querySelectorAll<HTMLButtonElement>('[data-plan-mode]').forEach((button) => {
      button.classList.toggle('active', button.dataset.planMode === mode)
    })
    const label = this.root?.querySelector<HTMLSpanElement>('#indoor-plan-mode')
    if (label) label.textContent = mode === 'draw' ? '新描' : mode === 'vertex' ? '拖点' : '选中'
    const finish = this.root?.querySelector<HTMLButtonElement>('#plan-finish-draft')
    if (finish) finish.hidden = mode !== 'draw'
    this.render()
  }

  private currentBuilding() {
    const id = this.state.buildingId
    return id ? findBuilding(this.store.data, id) : undefined
  }

  private currentFloor(): CampusFloor | undefined {
    const id = this.state.buildingId
    return id ? findFloor(this.store.data, id, this.state.floorLevel) : undefined
  }

  private currentRef(): RoomRef | null {
    if (!this.state.buildingId || !this.state.selectedRoomId) return null
    return { buildingId: this.state.buildingId, floorLevel: this.state.floorLevel, roomId: this.state.selectedRoomId }
  }

  private update(description: string, fn: (data: CampusData) => void): void {
    if (this.readOnly) {
      this.toast('只读模式：编辑后端不可用，改动无法保存')
      return
    }
    this.store.mutate(description, fn)
  }

  private handleAddRoom(): void {
    const buildingId = this.state.buildingId
    if (!buildingId) {
      this.toast('先选一栋楼')
      return
    }
    if (!this.currentFloor()) {
      this.toast('这栋楼没有这一层')
      return
    }
    let created: RoomRef | null = null
    this.update('新增房间', (data) => {
      created = addRoom(data, buildingId, this.state.floorLevel)
    })
    if (created) {
      this.state.selectedRoomId = (created as RoomRef).roomId
      this.setMode('vertex')
      this.render()
    }
  }

  private handleRemoveRoom(): void {
    const ref = this.currentRef()
    if (!ref) {
      this.toast('先选中一个房间')
      return
    }
    const name = findRoom(this.store.data, ref)?.name ?? ref.roomId
    this.update(`删除房间 ${name}`, (data) => {
      removeRoom(data, ref)
    })
    this.state.selectedRoomId = null
    this.onSelect?.(null)
    this.render()
  }

  private handleAutoLayoutPlaceholders(): void {
    const building = this.currentBuilding()
    const floor = this.currentFloor()
    if (!building || !floor) {
      this.toast('先选一栋有楼层的建筑')
      return
    }
    const placeholders = (floor.rooms ?? []).filter((room) => !isValidRing(room.polygon))
    if (!placeholders.length) {
      this.toast('本层所有房间均已有轮廓')
      return
    }
    const plate = Array.isArray(floor.footprint) && floor.footprint.length >= 3
      ? (floor.footprint as Array<[number, number]>)
      : buildingPolygon({
          footprint: building.footprint as [number, number][] | undefined,
          position: (building.position ?? [0, 0]) as [number, number],
          size: (building.size ?? [20, 20]) as [number, number],
        })
    const angle = principalBearingRad(plate)
    const generated = synthesizePlaceholderRoomPolygons(plate, placeholders.length, angle)
    this.update(`自动排布 ${placeholders.length} 间占位房间`, (data) => {
      placeholders.forEach((room, idx) => {
        const poly = generated[idx]
        if (!poly) return
        const rounded = poly.map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100] as [number, number])
        promotePlaceholder(data, { buildingId: building.id, floorLevel: floor.level, roomId: room.id }, rounded)
      })
    })
    this.toast(`已自动排布 ${placeholders.length} 间占位房间，可切到「拖点」微调`)
    this.render()
  }

  /** 双击画布加点；新描模式下累积 draft，完成时写入选中房间或新房间 */
  private handleStageClick(event: MouseEvent): void {
    if (this.state.mode !== 'draw' || !this.svgEl) return
    const geometry = this.geometry()
    if (!geometry) return
    const point = toWorld(this.svgEl, geometry.viewBox)(event)
    this.state.draft.push(point)
    this.render()
  }

  private commitDraft(): void {
    const ring = this.state.draft
    if (ring.length < 3) {
      this.toast('至少要 3 个点')
      return
    }
    const ref = this.currentRef()
    if (ref && findRoom(this.store.data, ref)) {
      const promoted = isValidRing(findRoom(this.store.data, ref)?.polygon)
      this.update(promoted ? '重描房间轮廓' : '给房间描轮廓', (data) => {
        if (promoted) setRoomPolygon(data, ref, ring)
        else promotePlaceholder(data, ref, ring)
      })
    } else {
      const buildingId = this.state.buildingId
      if (!buildingId) return
      let created: RoomRef | null = null
      this.update('新增房间（描点）', (data) => {
        created = addRoom(data, buildingId, this.state.floorLevel, { polygon: ring.map((p) => [...p] as [number, number]) })
      })
      if (created) this.state.selectedRoomId = (created as RoomRef).roomId
    }
    this.state.draft = []
    this.setMode('select')
  }

  private geometry(): PlanGeometry | null {
    const building = this.currentBuilding()
    if (!building) return null
    return floorPlan(building as never, this.state.floorLevel)
  }

  render(): void {
    if (!this.root || !this.treeEl || !this.stageEl) return
    this.renderTree()
    this.renderStage()
    this.renderConnectors()
    this.renderDoors()
    this.renderIssues()
  }

  private renderTree(): void {
    if (!this.treeEl) return
    const data = this.store.data
    const parts: string[] = ['<ul class="plan-tree-buildings">']
    for (const building of data.buildings) {
      const floors = (building.floors ?? []) as unknown as CampusFloor[]
      const active = building.id === this.state.buildingId
      parts.push(
        `<li class="${active ? 'active' : ''}"><button class="plan-tree-building" data-building="${building.id}">${escapeHtml(
          building.name || building.id,
        )}<span class="plan-tree-count">${floors.length ? `${floors.length} 层` : '未建模'}</span></button>`,
      )
      if (active && floors.length) {
        parts.push('<ul class="plan-tree-floors">')
        for (const floor of floors) {
          const roomCount = (floor.rooms ?? []).length
          const described = (floor.rooms ?? []).filter((room) => isValidRing(room.polygon)).length
          parts.push(
            `<li class="${floor.level === this.state.floorLevel ? 'active' : ''}"><button class="plan-tree-floor" data-level="${floor.level}">${escapeHtml(
              floor.name || `${floor.level}F`,
            )}<span class="plan-tree-count">${described}/${roomCount} 已描</span></button>`,
          )
          if (floor.level === this.state.floorLevel) {
            parts.push('<ul class="plan-tree-rooms">')
            for (const room of floor.rooms ?? []) {
              const describedRoom = isValidRing(room.polygon)
              parts.push(
                `<li class="${room.id === this.state.selectedRoomId ? 'active' : ''}"><button class="plan-tree-room" data-room="${room.id}">${escapeHtml(
                  room.name || room.id,
                )}${describedRoom ? '' : '<span class="plan-pill">占位</span>'}</button></li>`,
              )
            }
            if ((floor.rooms ?? []).length === 0) parts.push('<li class="plan-empty">这一层还没有房间</li>')
            parts.push('</ul>')
          }
        }
        parts.push('</ul>')
      }
      parts.push('</li>')
    }
    parts.push('</ul>')
    this.treeEl.innerHTML = parts.join('')

    this.treeEl.querySelectorAll<HTMLButtonElement>('.plan-tree-building').forEach((button) => {
      button.addEventListener('click', () => {
        this.state.buildingId = button.dataset.building ?? null
        const building = this.currentBuilding()
        this.state.floorLevel = ((building?.floors ?? []) as unknown as CampusFloor[])[0]?.level ?? 0
        this.state.selectedRoomId = null
        this.render()
      })
    })
    this.treeEl.querySelectorAll<HTMLButtonElement>('.plan-tree-floor').forEach((button) => {
      button.addEventListener('click', () => {
        this.state.floorLevel = Number(button.dataset.level ?? 0)
        this.state.selectedRoomId = null
        this.render()
      })
    })
    this.treeEl.querySelectorAll<HTMLButtonElement>('.plan-tree-room').forEach((button) => {
      button.addEventListener('click', () => {
        const roomId = button.dataset.room ?? null
        this.state.selectedRoomId = roomId
        if (roomId && this.state.buildingId) {
          this.onSelect?.({ kind: 'room', buildingId: this.state.buildingId, floorLevel: this.state.floorLevel, roomId })
        }
        this.render()
      })
    })
  }

  private renderStage(): void {
    if (!this.stageEl) return
    const geometry = this.geometry()
    if (!geometry) {
      this.stageEl.innerHTML = '<div class="plan-empty">选一栋楼看平面</div>'
      this.svgEl = null
      return
    }
    const { viewBox } = geometry
    const svgEl = svg('svg', {
      viewBox: `${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`,
      class: 'plan-svg',
      preserveAspectRatio: 'xMidYMid meet',
    })
    this.svgEl = svgEl

    if (geometry.outline.length > 0) {
      svgEl.append(
        svg('path', {
          d: ringToPath(geometry.outline),
          class: 'plan-outline',
          'fill-rule': 'evenodd',
        }),
      )
    } else {
      const text = svg('text', {
        x: String(viewBox.minX + viewBox.width / 2),
        y: String(viewBox.minY + viewBox.height / 2),
        class: 'plan-hint-text',
        'text-anchor': 'middle',
      })
      text.textContent = '这栋楼还没有楼板轮廓'
      svgEl.append(text)
    }

    for (const item of geometry.rooms) {
      const selected = item.room.id === this.state.selectedRoomId
      const path = svg('path', {
        d: ringToPath(item.ring),
        class: `plan-room${item.placeholder ? ' placeholder' : ''}${selected ? ' selected' : ''}`,
        'data-room': item.room.id,
      })
      path.addEventListener('click', (event) => {
        event.stopPropagation()
        this.state.selectedRoomId = item.room.id
        if (this.state.buildingId) {
          this.onSelect?.({ kind: 'room', buildingId: this.state.buildingId, floorLevel: this.state.floorLevel, roomId: item.room.id })
        }
        this.render()
      })
      svgEl.append(path)

      const [cx, cy] = ringCenter(item.ring)
      const label = svg('text', { x: String(cx), y: String(cy), class: 'plan-room-label', 'text-anchor': 'middle' })
      label.textContent = item.placeholder ? `${item.room.name}（占位）` : item.room.name
      svgEl.append(label)

      if (selected && this.state.mode === 'vertex' && !item.placeholder) {
        item.ring.forEach(([x, y], index) => {
          const handle = svg('circle', {
            cx: String(x),
            cy: String(y),
            r: String(Math.max(viewBox.width, viewBox.height) * 0.008),
            class: 'plan-vertex',
            'data-index': String(index),
          })
          handle.addEventListener('pointerdown', (event) => {
            event.stopPropagation()
            this.state.dragging = { index }
            const move = (moveEvent: PointerEvent) => {
              if (!this.state.dragging || !this.svgEl) return
              const point = toWorld(this.svgEl, viewBox)(moveEvent)
              const ref = this.currentRef()
              if (!ref) return
              this.store.mutateSilently('拖点', (data) => moveRoomVertex(data, ref, index, point))
              this.renderStage()
            }
            const up = () => {
              this.state.dragging = null
              window.removeEventListener('pointermove', move)
              window.removeEventListener('pointerup', up)
              this.render()
            }
            window.addEventListener('pointermove', move)
            window.addEventListener('pointerup', up)
          })
          svgEl.append(handle)
        })
      }
    }

    const doorR = Math.max(viewBox.width, viewBox.height) * 0.012
    for (const door of this.doors()) {
      const [dx, dy] = door.at
      const dot = svg('circle', {
        cx: String(dx),
        cy: String(dy),
        r: String(doorR),
        class: `plan-door plan-door-${door.kind}`,
        'data-door': door.id,
      })
      const title = svg('title', {})
      title.textContent = `${DOOR_LABEL[door.kind] ?? door.kind}（${door.id}）· 拖动可移`
      dot.append(title)
      dot.addEventListener('pointerdown', (event) => {
        event.stopPropagation()
        const buildingId = this.state.buildingId
        if (!buildingId) return
        const level = this.state.floorLevel
        this.state.dragging = { index: -1 }
        const move = (moveEvent: PointerEvent) => {
          if (!this.svgEl) return
          const point = toWorld(this.svgEl, viewBox)(moveEvent)
          this.store.mutateSilently('移动门点', (data) => moveDoor(data, buildingId, level, door.id, point))
          this.renderStage()
        }
        const up = () => {
          this.state.dragging = null
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          this.render()
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
      })
      svgEl.append(dot)
    }

    if (this.state.draft.length > 0) {
      const draftPath = svg('path', {
        d: `${ringToPath(this.state.draft)}`,
        class: 'plan-draft',
      })
      svgEl.append(draftPath)
      for (const [x, y] of this.state.draft) {
        svgEl.append(
          svg('circle', { cx: String(x), cy: String(y), r: String(Math.max(viewBox.width, viewBox.height) * 0.006), class: 'plan-draft-dot' }),
        )
      }
    }

    svgEl.addEventListener('click', (event) => this.handleStageClick(event as MouseEvent))
    this.stageEl.innerHTML = ''
    this.stageEl.append(svgEl)
  }

  /**
   * 竖向交通（楼梯 / 电梯 / 坡道）：当前建筑的连接表，可就地改类型、增删。
   * 以前这块只有数据模型没有入口，等于编辑器里改不了。
   */
  private doors(): RoomDoor[] {
    const buildingId = this.state.buildingId
    if (!buildingId) return []
    return listDoors(this.store.data, buildingId, this.state.floorLevel)
  }

  /**
   * 门点（门户）：当前楼层的门点表。可就地改类型、删除、新增，非法项就地提示。
   * SVG 上的圆点也能直接拖，拖完坐标写回。
   */
  private renderDoors(): void {
    const host = this.doorsEl
    if (!host) return
    const buildingId = this.state.buildingId
    if (!buildingId) {
      host.innerHTML = ''
      return
    }
    const data = this.store.data
    const level = this.state.floorLevel
    const doors = listDoors(data, buildingId, level)

    const parts: string[] = [
      `<div class="connector-head"><span>门点</span><span class="connector-count">${doors.length}</span></div>`,
    ]
    if (!doors.length) {
      parts.push('<div class="connector-empty">这层还没有门点，点「新增」加一个。</div>')
    }
    for (const door of doors) {
      const options = DOOR_KINDS.map(
        (kind) => `<option value="${kind}"${kind === door.kind ? ' selected' : ''}>${DOOR_LABEL[kind]}</option>`,
      ).join('')
      parts.push(
        `<div class="connector-row" data-door="${escapeHtml(door.id)}">
           <select data-door-kind="${escapeHtml(door.id)}" title="门点类型">${options}</select>
           <span class="connector-ends">${escapeHtml(door.id)} · (${door.at[0].toFixed(1)}, ${door.at[1].toFixed(1)})</span>
           <button class="connector-del" data-door-del="${escapeHtml(door.id)}" title="删除">×</button>
         </div>`,
      )
    }
    parts.push(
      `<div class="connector-add">
         <select id="door-new-kind">${DOOR_KINDS.map((kind) => `<option value="${kind}">${DOOR_LABEL[kind]}</option>`).join('')}</select>
         <span class="connector-add-ends">落在本层轮廓中心，之后可拖动</span>
         <button id="door-add">新增</button>
       </div>`,
    )
    host.innerHTML = parts.join('')

    host.querySelectorAll<HTMLSelectElement>('[data-door-kind]').forEach((select) => {
      select.addEventListener('change', () => {
        const id = select.dataset.doorKind
        if (!id) return
        const kind = select.value as RoomDoorKind
        this.update(`改门点 ${id} 类型`, (draft) => {
          if (!setDoorKind(draft, buildingId, level, id, kind)) {
            this.toast('改类型失败：这个门点不存在或类型不认识')
          }
        })
        this.render()
      })
    })

    host.querySelectorAll<HTMLButtonElement>('[data-door-del]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.dataset.doorDel
        if (!id) return
        this.update(`删除门点 ${id}`, (draft) => {
          deleteDoor(draft, buildingId, level, id)
        })
        this.render()
      })
    })

    host.querySelector<HTMLButtonElement>('#door-add')?.addEventListener('click', () => {
      const kind = (host.querySelector<HTMLSelectElement>('#door-new-kind')?.value ?? 'door') as RoomDoorKind
      const geometry = this.geometry()
      const center = geometry ? ringCenter(geometry.outline) : null
      const at: Point = center ? [center[0], center[1]] : [0, 0]
      const id = nextDoorId(this.store.data, buildingId, level)
      let ok = false
      this.update(`新增门点 ${id}`, (draft) => {
        ok = Boolean(addDoor(draft, buildingId, level, { id, kind, at }))
      })
      if (!ok) this.toast('新增失败：本层不存在或落点不合法')
      this.render()
    })

    const issues = validateDoors(data, buildingId, level)
    if (issues.length > 0) {
      const warn = document.createElement('div')
      warn.className = 'connector-issues'
      warn.textContent = issues.map((issue) => issue.message).join('；')
      host.append(warn)
    }
  }

  private renderConnectors(): void {
    const host = this.connectorsEl
    if (!host) return
    const buildingId = this.state.buildingId
    if (!buildingId) {
      host.innerHTML = ''
      return
    }
    const data = this.store.data
    const rows = listConnectors(data).filter((c) => c.from.building === buildingId || c.to.building === buildingId)
    const buildingName = (id: string) => data.buildings.find((b) => b.id === id)?.name ?? id
    const levels = ((this.currentBuilding() as { floors?: CampusFloor[] } | null)?.floors ?? [])
      .map((f) => f.level)
      .sort((a, b) => a - b)
    const hasTwoFloors = levels.length >= 2
    const low = hasTwoFloors ? levels[0] : 0
    const high = hasTwoFloors ? levels[levels.length - 1] : 0
    const levelHint = hasTwoFloors
      ? `本楼 ${low}F → ${high}F`
      : levels.length === 1
        ? `本楼只有 ${low}F，先加一层再连竖向交通`
        : '这栋楼还没有楼层，先建楼层再连竖向交通'

    const parts: string[] = [
      `<div class="connector-head"><span>竖向交通</span><span class="connector-count">${rows.length}</span></div>`,
    ]
    if (!rows.length) {
      parts.push('<div class="connector-empty">还没有楼梯 / 电梯 / 坡道</div>')
    }
    for (const c of rows) {
      const kindOptions = FLOOR_CONNECTOR_KINDS.map(
        (k) => `<option value="${k}"${k === c.kind ? ' selected' : ''}>${CONNECTOR_LABEL[k]}</option>`,
      ).join('')
      parts.push(
        `<div class="connector-row" data-connector="${escapeHtml(c.id)}">
           <select class="connector-kind" data-connector-kind="${escapeHtml(c.id)}">${kindOptions}</select>
           <span class="connector-ends">${escapeHtml(buildingName(c.from.building))} ${c.from.level}F → ${escapeHtml(buildingName(c.to.building))} ${c.to.level}F</span>
           <button class="connector-del" data-connector-del="${escapeHtml(c.id)}" title="删除">×</button>
         </div>`,
      )
    }
    parts.push(
      `<div class="connector-add">
         <select id="connector-new-kind">${FLOOR_CONNECTOR_KINDS.map((k) => `<option value="${k}">${CONNECTOR_LABEL[k]}</option>`).join('')}</select>
         <span class="connector-add-ends">${levelHint}</span>
         <button id="connector-add"${hasTwoFloors ? '' : ' disabled'}>新增</button>
       </div>`,
    )
    host.innerHTML = parts.join('')

    host.querySelectorAll<HTMLSelectElement>('[data-connector-kind]').forEach((select) => {
      select.addEventListener('change', () => {
        const id = select.dataset.connectorKind
        if (!id) return
        const next = select.value
        let ok = false
        this.update(`改竖向交通 ${id} 类型`, (d) => {
          ok = updateConnector(d, id, { kind: next as FloorConnectorKind })
        })
        if (!ok) this.toast('这个类型改不了（只收楼梯 / 电梯 / 坡道）')
        this.render()
      })
    })

    host.querySelectorAll<HTMLButtonElement>('[data-connector-del]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.dataset.connectorDel
        if (!id) return
        this.update(`删除竖向交通 ${id}`, (d) => {
          deleteConnector(d, id)
        })
        this.render()
      })
    })

    host.querySelector<HTMLButtonElement>('#connector-add')?.addEventListener('click', () => {
      const kind = (host.querySelector<HTMLSelectElement>('#connector-new-kind')?.value ?? 'stairs') as FloorConnectorKind
      if (!hasTwoFloors) {
        this.toast(levels.length === 1 ? '这栋楼只有一层，先加楼层再连竖向交通' : '这栋楼还没有楼层，先建楼层再连竖向交通')
        return
      }
      const id = nextConnectorId(this.store.data, buildingId)
      let created: FloorConnector | null = null
      this.update(`新增竖向交通 ${id}`, (d) => {
        created = addConnector(d, {
          id,
          kind,
          from: { building: buildingId, level: low },
          to: { building: buildingId, level: high },
        })
      })
      if (!created) this.toast('新增失败：这条连接不合法')
      this.render()
    })
  }

  private renderIssues(): void {
    if (!this.issuesEl) return
    const issues = validateRooms(this.store.data).filter((issue) => !issue.ref || issue.ref.buildingId === this.state.buildingId)
    if (issues.length === 0) {
      this.issuesEl.innerHTML = '<div class="plan-issue ok">这一栋楼的房间数据没有问题</div>'
      return
    }
    const errors = issues.filter((issue) => issue.level === 'error')
    const warnings = issues.filter((issue) => issue.level === 'warning')
    this.issuesEl.innerHTML = [
      `<div class="plan-issue-summary">${errors.length} 个错误 · ${warnings.length} 条提醒</div>`,
      ...issues.slice(0, 12).map((issue) => {
        const ref = issue.ref
        const attrs = ref ? ` data-room="${ref.roomId}" data-level="${ref.floorLevel}"` : ''
        return `<button class="plan-issue ${issue.level}"${attrs}>${escapeHtml(issue.message)}</button>`
      }),
    ].join('')
    this.issuesEl.querySelectorAll<HTMLButtonElement>('.plan-issue[data-room]').forEach((button) => {
      button.addEventListener('click', () => {
        const roomId = button.dataset.room
        if (!roomId) return
        this.state.floorLevel = Number(button.dataset.level ?? this.state.floorLevel)
        this.state.selectedRoomId = roomId
        if (this.state.buildingId) {
          this.onSelect?.({ kind: 'room', buildingId: this.state.buildingId, floorLevel: this.state.floorLevel, roomId })
        }
        this.render()
      })
    })
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 供外部给拖点续插顶点用（暂未接到 UI 双击边） */
export { insertRoomVertex, el }
