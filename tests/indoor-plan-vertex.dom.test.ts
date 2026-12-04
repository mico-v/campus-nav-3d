// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CampusData } from '../src/data/campusData.ts'
import { EditorStore } from '../src/editor/store.ts'
import { IndoorPlanPanel } from '../src/editor/indoorPlanPanel.ts'
import { listDoors } from '../src/editor/roomOps.ts'
import { listConnectors } from '../src/editor/connectorOps.ts'

/**
 * 房间多边形拖点：这一块的数据函数（moveRoomVertex）早就有，但「在建模页里点得到、拖得动」
 * 一直只有我读代码的推断。这里走真 DOM：选中房间 → 切「拖点」→ 在顶点上按下并移动。
 */
function source(): CampusData {
  return {
    name: 't',
    bounds: { width: 100, depth: 100 },
    zones: [],
    buildings: [
      {
        id: 'lib',
        name: '图书馆',
        category: 'academic',
        position: [0, 0],
        size: [40, 20],
        height: 20,
        footprint: [[0, 0], [40, 0], [40, 20], [0, 20]],
        floors: [
          {
            level: 0,
            name: '1F',
            footprint: [[0, 0], [40, 0], [40, 20], [0, 20]],
            rooms: [
              {
                id: 'reading',
                name: '阅览室',
                kind: 'reading',
                polygon: [[5, 5], [20, 5], [20, 15], [5, 15]],
              },
            ],
          },
          { level: 1, name: '2F', footprint: [[0, 0], [40, 0], [40, 20], [0, 20]], rooms: [] },
        ],
      },
    ],
    roads: [],
    roadNetwork: { nodes: [], segments: [] },
    pois: [],
    waters: [],
    fields: [],
    trees: [],
  } as unknown as CampusData
}

const rect = { width: 200, height: 100, left: 0, top: 0, right: 200, bottom: 100, x: 0, y: 0, toJSON() {} } as DOMRect
const realRect = SVGSVGElement.prototype.getBoundingClientRect

function mount(data: CampusData = source()) {
  const host = document.createElement('div')
  host.getBoundingClientRect = () => rect
  SVGSVGElement.prototype.getBoundingClientRect = () => rect
  document.body.appendChild(host)
  const store = new EditorStore(data)
  const toasts: string[] = []
  const panel = new IndoorPlanPanel({ store, host, toast: (m) => toasts.push(m) })
  panel.mount()
  return { host, store, toasts, panel }
}

function click(el: Element): void {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

function roomPolygon(store: EditorStore): number[][] {
  const first = store.data.buildings[0] as unknown as { floors: Array<{ rooms: Array<{ polygon: number[][] }> }> }
  const floor = first.floors[0] as { rooms: Array<{ polygon: number[][] }> }
  // 必须深拷贝：mutateSilently 是就地改数组，拿引用的话「拖动前」会跟着一起变
  return floor.rooms[0]!.polygon.map(([x, y]) => [x!, y!])
}

describe('房间多边形拖点', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  afterEach(() => {
    SVGSVGElement.prototype.getBoundingClientRect = realRect
  })

  it('切到「拖点」并选中房间后，顶点手柄才出现', () => {
    const { host } = mount()
    expect(host.querySelectorAll('.plan-vertex')).toHaveLength(0)
    click(host.querySelector('[data-plan-mode="vertex"]') as HTMLElement)
    click(host.querySelector('[data-room="reading"]') as HTMLElement)
    expect(host.querySelectorAll('.plan-vertex')).toHaveLength(4)
  })

  it('连续拖两次顶点都生效，第二次仍写回当前顶点', () => {
    const { host, store } = mount()
    click(host.querySelector('[data-plan-mode="vertex"]') as HTMLElement)
    click(host.querySelector('[data-room="reading"]') as HTMLElement)

    const firstHandle = host.querySelector<SVGCircleElement>('.plan-vertex[data-index="0"]') as SVGCircleElement
    firstHandle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }))
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 60, clientY: 60 }))
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 60, clientY: 60 }))
    const afterFirst = roomPolygon(store)
    expect(afterFirst[0]).not.toEqual([5, 5])

    const secondHandle = host.querySelector<SVGCircleElement>('.plan-vertex[data-index="1"]') as SVGCircleElement
    secondHandle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }))
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 120, clientY: 80 }))
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 120, clientY: 80 }))
    const afterSecond = roomPolygon(store)
    expect(afterSecond[1]).not.toEqual(afterFirst[1])
    expect(afterSecond[0]).toEqual(afterFirst[0])
  })

  it('拖动顶点把坐标写回房间多边形，其余顶点不动', () => {
    const { host, store } = mount()
    click(host.querySelector('[data-plan-mode="vertex"]') as HTMLElement)
    click(host.querySelector('[data-room="reading"]') as HTMLElement)

    const handle = host.querySelector<SVGCircleElement>('.plan-vertex[data-index="0"]') as SVGCircleElement
    expect(handle).not.toBeNull()
    const before = roomPolygon(store)
    handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }))
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 60, clientY: 60 }))
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 60, clientY: 60 }))

    const after = roomPolygon(store)
    expect(after[0]).not.toEqual(before[0])
    expect(after.slice(1)).toEqual(before.slice(1))
  })

  it('拖动期间门点表和连接表保持可操作，pointerup 后全量 render 生效', () => {
    const { host, store } = mount()
    click(host.querySelector('[data-plan-mode="vertex"]') as HTMLElement)
    click(host.querySelector('[data-room="reading"]') as HTMLElement)
    click(host.querySelector('#door-add') as HTMLButtonElement)
    click(host.querySelector('#connector-add') as HTMLButtonElement)

    const doorRow = host.querySelector('#indoor-plan-doors [data-door]') as HTMLElement
    const connectorRow = host.querySelector('#indoor-plan-connectors [data-connector]') as HTMLElement

    const handle = host.querySelector<SVGCircleElement>('.plan-vertex[data-index="0"]') as SVGCircleElement
    handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }))
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 60, clientY: 60 }))
    expect(roomPolygon(store)[0]).not.toEqual([5, 5])
    expect(host.querySelector('#indoor-plan-doors [data-door]')).toBe(doorRow)
    expect(host.querySelector('#indoor-plan-connectors [data-connector]')).toBe(connectorRow)

    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 60, clientY: 60 }))
    expect(host.querySelector('#indoor-plan-doors [data-door]')).toBeTruthy()
    expect(host.querySelector('#indoor-plan-connectors [data-connector]')).toBeTruthy()
    const doorSelect = host.querySelector<HTMLSelectElement>('#indoor-plan-doors [data-door-kind]') as HTMLSelectElement
    doorSelect.value = 'gate'
    doorSelect.dispatchEvent(new Event('change', { bubbles: true }))
    const first = store.data.buildings[0] as unknown as { floors: Array<{ rooms: Array<{ polygon: number[][] }> }> }
    expect(listDoors(store.data, 'lib', 0)[0]!.kind).toBe('gate')
    const connectorSelect = host.querySelector<HTMLSelectElement>('#indoor-plan-connectors [data-connector-kind]') as HTMLSelectElement
    connectorSelect.value = 'elevator'
    connectorSelect.dispatchEvent(new Event('change', { bubbles: true }))
    expect(listConnectors(store.data)[0]!.kind).toBe('elevator')
    expect(first.floors[0]!.rooms[0]!.polygon[0]).not.toEqual([5, 5])
  })

  it('拖完整条多边形仍然闭合（四个点、无重复退化）', () => {
    const { host, store } = mount()
    click(host.querySelector('[data-plan-mode="vertex"]') as HTMLElement)
    click(host.querySelector('[data-room="reading"]') as HTMLElement)
    const handle = host.querySelector<SVGCircleElement>('.plan-vertex[data-index="2"]') as SVGCircleElement
    handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }))
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 120, clientY: 80 }))
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 120, clientY: 80 }))

    const polygon = roomPolygon(store)
    expect(polygon).toHaveLength(4)
    expect(polygon.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true)
  })
})
