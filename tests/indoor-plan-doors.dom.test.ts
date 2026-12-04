// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CampusData } from '../src/data/campusData.ts'
import { EditorStore } from '../src/editor/store.ts'
import { IndoorPlanPanel } from '../src/editor/indoorPlanPanel.ts'
import { listDoors } from '../src/editor/roomOps.ts'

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

function mount() {
  const host = document.createElement('div')
  const rect = { width: 200, height: 100, left: 0, top: 0, right: 200, bottom: 100, x: 0, y: 0, toJSON() {} } as DOMRect
  host.getBoundingClientRect = () => rect
  // renderStage() 每次拖动都会重建 SVG；桩在原型上，让新旧 SVG 都有一致的画布尺寸
  SVGSVGElement.prototype.getBoundingClientRect = () => rect
  document.body.appendChild(host)
  const store = new EditorStore(source())
  const toasts: string[] = []
  const panel = new IndoorPlanPanel({ store, host, toast: (m) => toasts.push(m) })
  panel.mount()
  return { host, store, toasts, panel }
}

const realGetBoundingClientRect = SVGSVGElement.prototype.getBoundingClientRect

function click(el: Element): void {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

function pointer(type: string, target: EventTarget, clientX: number, clientY: number): void {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, clientY, pointerId: 1, button: 0 }))
}

describe('门点面板四个动作都接到 store', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  afterEach(() => {
    SVGSVGElement.prototype.getBoundingClientRect = realGetBoundingClientRect
  })

  it('新增写入当前楼层 portals 并出现在表里', () => {
    const { host, store } = mount()
    const area = host.querySelector<HTMLElement>('#indoor-plan-doors')!
    click(area.querySelector<HTMLButtonElement>('#door-add')!)
    expect(listDoors(store.data, 'lib', 0).map((door) => door.id)).toEqual(['door-1'])
    expect(area.textContent).toContain('door-1')
  })

  it('改类型用 data-door-kind 精确命中，写回 store', () => {
    const { host, store } = mount()
    const area = host.querySelector<HTMLElement>('#indoor-plan-doors')!
    click(area.querySelector<HTMLButtonElement>('#door-add')!)
    const select = area.querySelector<HTMLSelectElement>('[data-door-kind="door-1"]')!
    select.value = 'gate'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    expect(listDoors(store.data, 'lib', 0)[0].kind).toBe('gate')
  })

  it('删除用 data-door-del 精确命中，store 里门点消失', () => {
    const { host, store } = mount()
    const area = host.querySelector<HTMLElement>('#indoor-plan-doors')!
    click(area.querySelector<HTMLButtonElement>('#door-add')!)
    click(area.querySelector<HTMLButtonElement>('[data-door-del="door-1"]')!)
    expect(listDoors(store.data, 'lib', 0)).toEqual([])
  })

  it('SVG 圆点拖动把坐标写回 store', () => {
    const { host, store } = mount()
    click(host.querySelector<HTMLElement>('#indoor-plan-doors #door-add')!)
    const dot = host.querySelector<SVGCircleElement>('.plan-door[data-door="door-1"]')!
    pointer('pointerdown', dot, 0, 0)
    // viewBox 是 [-6,-6,52,32]（outline 0..40 x 0..20 + padding 6），200x100 画布
    // 中心是 (100, 50) → (20, 10)，故意拖到别处证明坐标真的写回
    pointer('pointermove', window, 60, 40)
    pointer('pointerup', window, 60, 40)
    const at = listDoors(store.data, 'lib', 0)[0].at
    expect(at[0]).toBeCloseTo(9.6, 1)
    expect(at[1]).toBeCloseTo(6.8, 1)
  })

  it('门点轮廓外校验只是提示，不弹只读错误、不影响 store', () => {
    const { host, store, toasts } = mount()
    const area = host.querySelector<HTMLElement>('#indoor-plan-doors')!
    click(area.querySelector<HTMLButtonElement>('#door-add')!)
    // 拖到轮廓外
    const dot = host.querySelector<SVGCircleElement>('.plan-door[data-door="door-1"]')!
    pointer('pointerdown', dot, 0, 0)
    pointer('pointermove', window, 200, 5)
    pointer('pointerup', window, 200, 5)
    expect(toasts).toEqual([])
    expect(listDoors(store.data, 'lib', 0)).toHaveLength(1)
  })
})
