import { describe, expect, it } from 'vitest'
import type { CampusData } from '../src/data/campusData.ts'
import { addDoor, deleteDoor, listDoors, moveDoor, setDoorKind, validateDoors } from '../src/editor/roomOps.ts'

/**
 * 门点（门户）编辑链：增 → 移 → 改类型 → 校验 → 删。
 * 以前 `portals` 只出现在旧 levels 结构上，floors 上没有，编辑器根本写不进去。
 */
function data(): CampusData {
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
        floors: [
          {
            level: 1,
            name: '1F',
            footprint: [
              [0, 0],
              [40, 0],
              [40, 20],
              [0, 20],
            ],
          },
          { level: 2, name: '2F' },
        ],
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

describe('门点增删改', () => {
  it('新增合法门点后能读到；id 重复、类型不认识、坐标非法都拒绝', () => {
    const d = data()
    expect(addDoor(d, 'lib', 1, { id: 'main-door', kind: 'entrance', at: [20, 0] })?.id).toBe('main-door')
    expect(listDoors(d, 'lib', 1)).toHaveLength(1)

    expect(addDoor(d, 'lib', 1, { id: 'main-door', kind: 'door', at: [1, 1] })).toBeNull()
    expect(addDoor(d, 'lib', 1, { id: 'bad id', kind: 'door', at: [1, 1] })).toBeNull()
    expect(addDoor(d, 'lib', 1, { id: 'x', kind: 'window' as never, at: [1, 1] })).toBeNull()
    expect(addDoor(d, 'lib', 1, { id: 'y', kind: 'door', at: [Number.NaN, 1] })).toBeNull()
    expect(addDoor(d, 'nope', 1, { id: 'z', kind: 'door', at: [1, 1] })).toBeNull()
    expect(listDoors(d, 'lib', 1)).toHaveLength(1)
  })

  it('移动 / 改类型 / 删除生效，非法输入原样不动', () => {
    const d = data()
    addDoor(d, 'lib', 1, { id: 'side', kind: 'door', at: [0, 10] })

    expect(moveDoor(d, 'lib', 1, 'side', [0, 12])).toBe(true)
    expect(listDoors(d, 'lib', 1)[0].at).toEqual([0, 12])
    expect(moveDoor(d, 'lib', 1, 'side', [Number.POSITIVE_INFINITY, 0])).toBe(false)
    expect(listDoors(d, 'lib', 1)[0].at).toEqual([0, 12])

    expect(setDoorKind(d, 'lib', 1, 'side', 'gate')).toBe(true)
    expect(listDoors(d, 'lib', 1)[0].kind).toBe('gate')
    expect(setDoorKind(d, 'lib', 1, 'side', 'window' as never)).toBe(false)
    expect(listDoors(d, 'lib', 1)[0].kind).toBe('gate')

    expect(deleteDoor(d, 'lib', 1, 'side')).toBe(true)
    expect(listDoors(d, 'lib', 1)).toHaveLength(0)
    expect(deleteDoor(d, 'lib', 1, 'side')).toBe(false)
  })
})

describe('门点校验', () => {
  it('合法门点零问题', () => {
    const d = data()
    addDoor(d, 'lib', 1, { id: 'a', kind: 'door', at: [10, 10] })
    expect(validateDoors(d, 'lib', 1)).toEqual([])
  })

  it('重复 id / 类型坏 / 坐标坏都报，落在轮廓外只给提醒', () => {
    const d = data()
    addDoor(d, 'lib', 1, { id: 'a', kind: 'door', at: [10, 10] })
    addDoor(d, 'lib', 1, { id: 'out', kind: 'door', at: [90, 90] })
    // 绕过 addDoor 的唯一性检查，模拟导入进来的脏数据
    const floor = d.buildings[0].floors?.[0] as { portals?: unknown[] } | undefined
    floor?.portals?.push({ id: 'a', kind: 'door', at: [1, 1] })
    floor?.portals?.push({ id: 'weird', kind: 'window', at: [2, 2] })
    floor?.portals?.push({ id: 'broken', kind: 'door', at: [Number.NaN, 0] })

    const codes = validateDoors(d, 'lib', 1).map((issue) => issue.code)
    expect(codes).toContain('duplicate-id')
    expect(codes).toContain('bad-kind')
    expect(codes).toContain('bad-point')
    expect(codes).toContain('outside-footprint')
  })

  it('没楼层的楼返回空，不炸', () => {
    const d = data()
    expect(validateDoors(d, 'lib', 9)).toEqual([])
    expect(listDoors(d, 'lib', 9)).toEqual([])
  })
})
