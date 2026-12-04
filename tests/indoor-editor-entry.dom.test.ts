// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CampusData } from '../src/data/campusData.ts'
import type { Selection } from '../src/editor/types.ts'
import { EditorStore } from '../src/editor/store.ts'
import { FormPanel } from '../src/editor/form.ts'
import { IndoorPlanPanel } from '../src/editor/indoorPlanPanel.ts'
import { listConnectors } from '../src/editor/connectorOps.ts'
import { listDoors } from '../src/editor/roomOps.ts'

/**
 * 建模页进入室内平面的入口链：右侧表单会整块重建，所以室内面板必须住在独立宿主；
 * 选中建筑后要能从主画布走到楼层/房间，再完成一次顶点或门点编辑并保存。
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
                kind: 'study',
                polygon: [[5, 5], [20, 5], [20, 15], [5, 15]],
              },
            ],
            portals: [{ id: 'door-1', kind: 'door', at: [20, 10] }],
          },
        ],
      },
    ],
    connectors: [
      { id: 'lib-lift-1', kind: 'elevator', from: { building: 'lib', level: 0 }, to: { building: 'lib', level: 1 } },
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

function mount() {
  document.body.innerHTML = ''
  const formHost = document.createElement('div')
  const indoorHost = document.createElement('div')
  indoorHost.hidden = true
  document.body.append(formHost, indoorHost)
  SVGSVGElement.prototype.getBoundingClientRect = () => rect

  const store = new EditorStore(source())
  const form = new FormPanel(formHost, store)
  const selections: Array<Selection> = []
  const panel = new IndoorPlanPanel({
    store,
    host: indoorHost,
    toast: () => {},
    onSelect: (selection) => { selections.push(selection); store.select(selection) },
  })
  store.subscribe(() => {
    form.render()
    if (store.selection?.kind === 'building') panel.focusBuilding(store.selection.index, store.activeFloor)
    else if (store.selection?.kind === 'room') panel.focusRoom(store.selection)
  })
  form.render()
  panel.mount()

  return { formHost, indoorHost, store, panel, selections }
}

function click(el: Element | null): void {
  if (!el) throw new Error('待点击元素不存在')
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

function pointer(type: string, target: EventTarget, clientX: number, clientY: number): void {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, clientY, pointerId: 1, button: 0 }))
}

function roomPolygon(store: EditorStore): number[][] {
  const floor = (store.data.buildings[0] as unknown as { floors: Array<{ rooms: Array<{ polygon: number[][] }> }> }).floors[0]
  return floor.rooms[0]!.polygon.map(([x, y]) => [x, y])
}

function exportSnapshot(store: EditorStore) {
  const floor = (store.data.buildings[0] as unknown as { floors: Array<{ rooms: Array<{ polygon: number[][] }> }> }).floors[0]
  return {
    polygon: floor.rooms[0]!.polygon.map(([x, y]) => [x, y]),
    portals: listDoors(store.data, 'lib', 0).map((door) => ({ ...door, at: [...door.at] })),
    connectors: listConnectors(store.data).map((connector) => ({ ...connector })),
  }
}

describe('建模页进入室内平面', () => {
  beforeEach(() => { document.body.innerHTML = '' })
  afterEach(() => { SVGSVGElement.prototype.getBoundingClientRect = realRect })

  it('建筑选中 → 进入室内平面 → 楼层/房间/门点/连接表都在，表单重建不冲掉面板', () => {
    const { formHost, indoorHost, store } = mount()
    expect(indoorHost.querySelector('#indoor-plan')).not.toBeNull()
    expect(indoorHost.textContent).toContain('图书馆')

    store.select({ kind: 'building', index: 0 })
    indoorHost.hidden = false
    formHost.innerHTML = ''
    expect(indoorHost.querySelector('#indoor-plan')).not.toBeNull()
    expect(indoorHost.querySelector('[data-level="0"]')).not.toBeNull()
    expect(indoorHost.querySelector('[data-room="reading"]')).not.toBeNull()
    expect(indoorHost.querySelector('#indoor-plan-doors [data-door="door-1"]')).not.toBeNull()
    expect(indoorHost.querySelector('#indoor-plan-connectors [data-connector="lib-lift-1"]')).not.toBeNull()
  })

  it('从建模页选中建筑进入平面后拖一次顶点，store 与 export 快照同步', () => {
    const { indoorHost, store } = mount()
    store.select({ kind: 'building', index: 0 })
    indoorHost.hidden = false
    click(indoorHost.querySelector('[data-plan-mode="vertex"]'))
    click(indoorHost.querySelector('[data-room="reading"]'))

    const before = exportSnapshot(store)
    const handle = indoorHost.querySelector<SVGCircleElement>('.plan-vertex[data-index="0"]')
    expect(handle).not.toBeNull()
    pointer('pointerdown', handle!, 10, 10)
    pointer('pointermove', window, 60, 60)
    pointer('pointerup', window, 60, 60)

    expect(roomPolygon(store)[0]).not.toEqual(before.polygon[0])
    expect(exportSnapshot(store).polygon).toEqual(roomPolygon(store))
    expect(exportSnapshot(store).portals).toEqual(before.portals)
    expect(exportSnapshot(store).connectors).toEqual(before.connectors)
  })

  it('进入平面后拖一次门点，store 与 export 快照同步', () => {
    const { indoorHost, store } = mount()
    store.select({ kind: 'building', index: 0 })
    indoorHost.hidden = false
    click(indoorHost.querySelector('[data-room="reading"]'))

    const dot = indoorHost.querySelector<SVGCircleElement>('.plan-door[data-door="door-1"]')
    expect(dot).not.toBeNull()
    pointer('pointerdown', dot!, 0, 0)
    pointer('pointermove', window, 60, 40)
    pointer('pointerup', window, 60, 40)

    const after = exportSnapshot(store)
    expect(after.portals[0]!.at).not.toEqual([20, 10])
    expect(after.polygon).toEqual(roomPolygon(store))
    expect(after.connectors).toEqual(listConnectors(store.data).map((connector) => ({ ...connector })))
  })

  it('两条编辑路径都可达：拖点表单化坐标输入与门点类型下拉都写回 store', () => {
    const { indoorHost, store } = mount()
    store.select({ kind: 'building', index: 0 })
    indoorHost.hidden = false
    click(indoorHost.querySelector('[data-plan-mode="vertex"]'))
    click(indoorHost.querySelector('[data-room="reading"]'))

    const handle = indoorHost.querySelector<SVGCircleElement>('.plan-vertex[data-index="1"]')
    pointer('pointerdown', handle!, 10, 10)
    pointer('pointermove', window, 90, 60)
    pointer('pointerup', window, 90, 60)
    expect(roomPolygon(store)[1]).not.toEqual([20, 5])

    const doorSelect = indoorHost.querySelector<HTMLSelectElement>('[data-door-kind="door-1"]')
    expect(doorSelect).not.toBeNull()
    doorSelect!.value = 'entrance'
    doorSelect!.dispatchEvent(new Event('change', { bubbles: true }))
    expect(listDoors(store.data, 'lib', 0)[0]!.kind).toBe('entrance')
    expect(exportSnapshot(store).portals[0]!.kind).toBe('entrance')
  })
})
