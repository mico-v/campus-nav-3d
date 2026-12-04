// @vitest-environment happy-dom
import { describe, expect, it, beforeEach } from 'vitest'
import type { CampusData, MapDataset } from '../src/data/campusData.ts'
import { IndoorPlanPanel } from '../src/editor/indoorPlanPanel.ts'
import { EditorStore } from '../src/editor/store.ts'
import {
  addConnector,
  deleteConnector,
  findConnector,
  listConnectors,
  updateConnector,
  validateConnectors,
} from '../src/editor/connectorOps.ts'
import { __adapterTestHooks, toCampusData } from '../src/data/adapter.ts'

/**
 * 竖向交通（楼梯 / 电梯 / 坡道）编辑链：
 * 增删改 → 校验 → 存进 pack 再读回来还在。
 * 这一条以前是断的：FloorConnector 进了 schema，但 CampusData 上没有字段，
 * 编辑器写进去的数据会被序列化丢掉。
 */
function data(): MapDataset {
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
        floors: [{ level: 1 }, { level: 2 }],
      },
      {
        id: 'cant',
        name: '食堂',
        category: 'canteen',
        position: [60, 0],
        size: [30, 30],
        height: 10,
        floors: [{ level: 1 }],
      },
    ],
    roads: [],
    roadNetwork: { nodes: [], segments: [] },
    pois: [],
    waters: [],
    fields: [],
    trees: [],
  }
}

describe('connectorOps 增删改', () => {
  it('新增合法连接后能读到，id 重复或不合规则不写入', () => {
    const d = data()
    const created = addConnector(d, { id: 'lib-stairs-1', kind: 'stairs', from: { building: 'lib', level: 1 }, to: { building: 'lib', level: 2 } })
    expect(created?.id).toBe('lib-stairs-1')
    expect(findConnector(d, 'lib-stairs-1')?.to.level).toBe(2)

    expect(addConnector(d, { id: 'lib-stairs-1', kind: 'elevator', from: { building: 'lib', level: 1 }, to: { building: 'lib', level: 2 } })).toBeNull()
    expect(addConnector(d, { id: 'Bad Id', kind: 'stairs', from: { building: 'lib', level: 1 }, to: { building: 'lib', level: 2 } })).toBeNull()
    expect(addConnector(d, { id: 'lib-lift', kind: 'escalator', from: { building: 'lib', level: 1 }, to: { building: 'lib', level: 2 } })).toBeNull()
    expect(listConnectors(d)).toHaveLength(1)
  })

  it('改 kind / 两端生效，非法 kind 拒绝；删除后读不到', () => {
    const d = data()
    addConnector(d, { id: 'sky-bridge', kind: 'ramp', from: { building: 'lib', level: 1 }, to: { building: 'cant', level: 1 } })

    expect(updateConnector(d, 'sky-bridge', { kind: 'elevator' })).toBe(true)
    expect(findConnector(d, 'sky-bridge')?.kind).toBe('elevator')
    expect(updateConnector(d, 'sky-bridge', { kind: 'escalator' })).toBe(false)
    expect(findConnector(d, 'sky-bridge')?.kind).toBe('elevator')

    expect(updateConnector(d, 'sky-bridge', { to: { building: 'cant', level: 1 } })).toBe(true)
    expect(deleteConnector(d, 'sky-bridge')).toBe(true)
    expect(findConnector(d, 'sky-bridge')).toBeUndefined()
    expect(deleteConnector(d, 'sky-bridge')).toBe(false)
  })
})

describe('validateConnectors', () => {
  it('合法数据零问题', () => {
    const d = data()
    addConnector(d, { id: 'cant-lift', kind: 'elevator', from: { building: 'cant', level: 1 }, to: { building: 'lib', level: 2 } })
    expect(validateConnectors(d).filter((issue) => issue.level === 'error')).toEqual([])
  })

  it('同一层两端 / 未知楼 / 未知层 / 重复 id 都报 error', () => {
    const d = data()
    addConnector(d, { id: 'a', kind: 'stairs', from: { building: 'lib', level: 1 }, to: { building: 'lib', level: 1 } })
    addConnector(d, { id: 'b', kind: 'stairs', from: { building: 'nope', level: 1 }, to: { building: 'lib', level: 2 } })
    addConnector(d, { id: 'c', kind: 'stairs', from: { building: 'lib', level: 9 }, to: { building: 'cant', level: 1 } })

    // 绕过 addConnector 的唯一性检查，模拟导入进来的重复 id
    listConnectors(d).push({ id: 'c', kind: 'ramp', from: { building: 'lib', level: 1 }, to: { building: 'cant', level: 1 } })

    const codes = validateConnectors(d).map((issue) => issue.code)
    expect(codes).toContain('same-endpoint')
    expect(codes).toContain('unknown-building')
    expect(codes).toContain('unknown-level')
    expect(codes).toContain('duplicate-id')
  })

  it('没楼层数据的楼只给 warning，不挡保存', () => {
    const d = data()
    d.buildings[1].floors = []
    addConnector(d, { id: 'x', kind: 'stairs', from: { building: 'cant', level: 1 }, to: { building: 'lib', level: 2 } })
    const issues = validateConnectors(d)
    expect(issues.every((issue) => issue.level === 'warning')).toBe(true)
    expect(issues.map((issue) => issue.code)).toContain('unreachable-floor')
  })
})

describe('存进 pack 再读回来', () => {
  it('竖向连接能过 pack 往返而不丢', () => {
    const d = data()
    addConnector(d, { id: 'lib-stairs-1', kind: 'stairs', from: { building: 'lib', level: 1 }, to: { building: 'lib', level: 2 } })

    const pack = __adapterTestHooks.buildPackFrom(d)
    expect((pack as { connectors?: unknown[] }).connectors).toHaveLength(1)

    const back = toCampusData(pack)
    expect(findConnector(back, 'lib-stairs-1')?.to).toEqual({ building: 'lib', level: 2 })
  })
})

function panelData(buildings: CampusData['buildings']): CampusData {
  return {
    name: 't',
    bounds: { width: 100, depth: 100 },
    zones: [],
    buildings,
    roads: [],
    roadNetwork: { nodes: [], segments: [] },
    pois: [],
    waters: [],
    fields: [],
    trees: [],
  } as unknown as CampusData
}

function makePanel(source: CampusData) {
  const host = document.createElement('div')
  host.getBoundingClientRect = () =>
    ({ width: 800, height: 600, left: 0, top: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON() {} }) as DOMRect
  document.body.appendChild(host)
  const store = new EditorStore(source)
  const toasts: string[] = []
  const panel = new IndoorPlanPanel({ store, host, toast: (m) => toasts.push(m) })
  panel.mount()
  return { host, store, panel, toasts }
}

function panelBuilding(id: string, floors: Array<{ level: number }>): CampusData['buildings'][number] {
  return { id, name: id, category: 'academic', position: [0, 0], size: [40, 20], height: 20, floors } as CampusData['buildings'][number]
}

describe('竖向交通面板边界', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('没有选中楼：空容器，且不新增连接', () => {
    const source = panelData([])
    const { host, store } = makePanel(source)
    const area = host.querySelector<HTMLElement>('#indoor-plan-connectors')!
    expect(area.innerHTML).toBe('')
    expect(listConnectors(store.data)).toHaveLength(0)
  })

  it('楼只有一层：提示补楼层，新增按钮禁用，点击不写脏数据', () => {
    const source = panelData([panelBuilding('lib', [{ level: 0 }])])
    const { host, store } = makePanel(source)
    const area = host.querySelector<HTMLElement>('#indoor-plan-connectors')!
    expect(area.textContent).toContain('只有 0F')
    const button = area.querySelector<HTMLButtonElement>('#connector-add')!
    expect(button.disabled).toBe(true)
    expect(listConnectors(store.data)).toHaveLength(0)
  })

  it('楼没有楼层数据：提示建楼层，不生成 1F→5F 的假连接', () => {
    const source = panelData([panelBuilding('lib', [])])
    const { host, store } = makePanel(source)
    const area = host.querySelector<HTMLElement>('#indoor-plan-connectors')!
    expect(area.textContent).toContain('还没有楼层')
    expect(area.querySelector<HTMLButtonElement>('#connector-add')!.disabled).toBe(true)
    expect(listConnectors(store.data)).toHaveLength(0)
  })

  it('connectors 为空：显示空态但可新增合法连接，并只影响当前楼', () => {
    const source = panelData([panelBuilding('lib', [{ level: 0 }, { level: 1 }]), panelBuilding('cant', [{ level: 0 }])])
    const { host, store } = makePanel(source)
    const area = host.querySelector<HTMLElement>('#indoor-plan-connectors')!
    expect(area.textContent).toContain('还没有楼梯 / 电梯 / 坡道')
    expect(area.textContent).toContain('本楼 0F → 1F')
    area.querySelector<HTMLButtonElement>('#connector-add')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(findConnector(store.data, 'lib-connector-1')?.to).toEqual({ building: 'lib', level: 1 })
    expect(validateConnectors(store.data).filter((issue) => issue.level === 'error')).toEqual([])
    expect(area.querySelectorAll('.connector-row')).toHaveLength(1)
  })

  it('已有连接只显示当前楼的，不把别的楼连接混进来', () => {
    const source = panelData([panelBuilding('lib', [{ level: 0 }, { level: 1 }]), panelBuilding('cant', [{ level: 0 }, { level: 1 }])])
    listConnectors(source).push(
      { id: 'lib-stairs', kind: 'stairs', from: { building: 'lib', level: 0 }, to: { building: 'lib', level: 1 } },
      { id: 'cant-stairs', kind: 'stairs', from: { building: 'cant', level: 0 }, to: { building: 'cant', level: 1 } },
    )
    const { host } = makePanel(source)
    const area = host.querySelector<HTMLElement>('#indoor-plan-connectors')!
    expect(area.querySelectorAll('.connector-row')).toHaveLength(1)
    expect(area.querySelector('.connector-row')?.getAttribute('data-connector')).toBe('lib-stairs')
    expect(area.querySelector('.connector-row')?.textContent).toContain('lib 0F → lib 1F')
    expect(area.querySelector('.connector-row')?.textContent).not.toContain('cant')
  })
})
