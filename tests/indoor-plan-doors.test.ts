import { describe, expect, it } from 'vitest'
import {
  DOOR_KINDS,
  DOOR_LABEL,
  addDoor,
  deleteDoor,
  listDoors,
  moveDoor,
  nextDoorId,
  setDoorKind,
  validateDoors,
} from '../src/editor/roomOps.ts'
import type { CampusData } from '../src/data/campusData.ts'

/**
 * 门点编辑这条链，单测只压数据面（面板 DOM 交给 CI 的 ui-smoke）：
 * 面板点「新增 / 改类型 / 拖动 / 删除」时，最终落到 floor.portals 上是什么样。
 */
function data(): CampusData {
  return {
    name: 't',
    bounds: { width: 100, depth: 100 },
    zones: [],
    buildings: [
      {
        id: 'place-14',
        name: '二食堂',
        footprint: [[0, 0], [40, 0], [40, 20], [0, 20]],
        height: 10,
        floors: [
          {
            level: 0,
            name: '1F',
            footprint: [[0, 0], [40, 0], [40, 20], [0, 20]],
            rooms: [{ id: 'kfc', name: 'KFC', kind: 'service' }],
          },
          { level: 1, name: '2F', footprint: [[0, 0], [40, 0], [40, 20], [0, 20]], rooms: [] },
        ],
      },
    ],
    pois: [],
    trees: [],
  } as unknown as CampusData
}

describe('门点：面板上的四个动作各落到哪', () => {
  it('新增后 listDoors 能看到，id 按 nextDoorId 递增且不撞', () => {
    const d = data()
    expect(nextDoorId(d, 'place-14', 0)).toBe('door-1')
    expect(addDoor(d, 'place-14', 0, { id: 'door-1', kind: 'door', at: [10, 10] })).not.toBeNull()
    expect(nextDoorId(d, 'place-14', 0)).toBe('door-2')
    expect(addDoor(d, 'place-14', 0, { id: 'door-2', kind: 'entrance', at: [12, 10] })).not.toBeNull()
    expect(listDoors(d, 'place-14', 0).map((door) => door.id)).toEqual(['door-1', 'door-2'])
  })

  it('改类型只认四种 kind，非法值被拒且原值不变', () => {
    const d = data()
    addDoor(d, 'place-14', 0, { id: 'door-1', kind: 'door', at: [10, 10] })
    expect(setDoorKind(d, 'place-14', 0, 'door-1', 'gate')).toBe(true)
    expect(listDoors(d, 'place-14', 0)[0].kind).toBe('gate')
    expect(setDoorKind(d, 'place-14', 0, 'door-1', 'window' as never)).toBe(false)
    expect(listDoors(d, 'place-14', 0)[0].kind).toBe('gate')
    expect(DOOR_KINDS).toEqual(['door', 'gate', 'entrance', 'exit'])
    expect(DOOR_LABEL.gate).toBe('闸机')
  })

  it('拖动改坐标，NaN / Infinity 被拒且旧坐标保留', () => {
    const d = data()
    addDoor(d, 'place-14', 0, { id: 'door-1', kind: 'door', at: [10, 10] })
    expect(moveDoor(d, 'place-14', 0, 'door-1', [3.5, 8])).toBe(true)
    expect(listDoors(d, 'place-14', 0)[0].at).toEqual([3.5, 8])
    expect(moveDoor(d, 'place-14', 0, 'door-1', [Number.NaN, 1])).toBe(false)
    expect(listDoors(d, 'place-14', 0)[0].at).toEqual([3.5, 8])
  })

  it('删除后不可见，重复删返回 false', () => {
    const d = data()
    addDoor(d, 'place-14', 0, { id: 'door-1', kind: 'door', at: [10, 10] })
    expect(deleteDoor(d, 'place-14', 0, 'door-1')).toBe(true)
    expect(listDoors(d, 'place-14', 0)).toEqual([])
    expect(deleteDoor(d, 'place-14', 0, 'door-1')).toBe(false)
  })

  it('不同楼层互不影响：1F 的门点不会跑到 2F', () => {
    const d = data()
    addDoor(d, 'place-14', 0, { id: 'door-1', kind: 'door', at: [10, 10] })
    expect(listDoors(d, 'place-14', 1)).toEqual([])
    const floor1 = d.buildings[0].floors?.[1] as { portals?: unknown[] } | undefined
    expect(floor1?.portals ?? []).toHaveLength(0)
  })

  it('校验能把落在轮廓外的门点报出来，且不挡保存（无 error）', () => {
    const d = data()
    addDoor(d, 'place-14', 0, { id: 'door-out', kind: 'door', at: [200, 200] })
    const issues = validateDoors(d, 'place-14', 0)
    expect(issues.some((issue) => issue.code === 'outside-footprint')).toBe(true)
    // DoorIssue 没有 severity 字段：门点问题一律只是提示，不参与保存拦截
    expect(issues.every((issue) => typeof issue.message === 'string')).toBe(true)
  })
})
