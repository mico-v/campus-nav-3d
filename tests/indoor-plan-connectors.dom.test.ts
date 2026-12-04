// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CampusData } from '../src/data/campusData.ts'
import { EditorStore } from '../src/editor/store.ts'
import { IndoorPlanPanel } from '../src/editor/indoorPlanPanel.ts'
import { listConnectors } from '../src/editor/connectorOps.ts'

/**
 * 竖向交通表的三个动作（改类型 / 删除 / 新增）走的是真 DOM：
 * 这一轮之前只有数据层用例，UI 到底能不能点到、选择器绑没绑对，没人验过。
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
          { level: 0, name: '1F', footprint: [[0, 0], [40, 0], [40, 20], [0, 20]], rooms: [] },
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

/** 把面板切到第一栋楼、指定楼层 */
function gotoFloor(host: HTMLElement, level: number): void {
  const option = host.querySelector<HTMLElement>(`[data-level="${level}"]`)
  if (option) click(option)
}

describe('竖向交通表三个动作都接到 store', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  afterEach(() => {
    SVGSVGElement.prototype.getBoundingClientRect = realRect
  })

  it('新增按钮写成一条连接，表里也能看到', () => {
    const { host, store } = mount()
    gotoFloor(host, 0)
    const add = host.querySelector<HTMLButtonElement>('#connector-add')
    expect(add).not.toBeNull()
    expect(add?.disabled).toBe(false)
    click(add as HTMLButtonElement)
    const connectors = listConnectors(store.data)
    expect(connectors).toHaveLength(1)
    expect(host.querySelectorAll('[data-connector]')).toHaveLength(1)
  })

  it('改类型用 data-connector-kind 精确命中并写回', () => {
    const { host, store } = mount()
    gotoFloor(host, 0)
    click(host.querySelector<HTMLButtonElement>('#connector-add') as HTMLButtonElement)
    const id = listConnectors(store.data)[0]!.id
    const select = host.querySelector<HTMLSelectElement>(`[data-connector-kind="${id}"]`) as HTMLSelectElement
    expect(select).not.toBeNull()
    const next = select.value === 'elevator' ? 'stairs' : 'elevator'
    select.value = next
    select.dispatchEvent(new Event('change', { bubbles: true }))
    expect(listConnectors(store.data)[0]!.kind).toBe(next)
  })

  it('删除用 data-connector-del 精确命中，store 里连接消失', () => {
    const { host, store } = mount()
    gotoFloor(host, 0)
    click(host.querySelector<HTMLButtonElement>('#connector-add') as HTMLButtonElement)
    const id = listConnectors(store.data)[0]!.id
    click(host.querySelector<HTMLButtonElement>(`[data-connector-del="${id}"]`) as HTMLButtonElement)
    expect(listConnectors(store.data)).toEqual([])
  })

  it('楼里不足两层时新增按钮禁用，点也不会写出假连接', () => {
    const data = source()
    const first = data.buildings[0] as unknown as { floors: unknown[] }
    first.floors = [first.floors[0]]
    const { host, store } = mount(data)
    gotoFloor(host, 0)
    const add = host.querySelector<HTMLButtonElement>('#connector-add') as HTMLButtonElement
    expect(add.disabled).toBe(true)
    click(add)
    expect(listConnectors(store.data)).toEqual([])
  })
})
