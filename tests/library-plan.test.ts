import { describe, expect, it } from 'vitest'
import { Raycaster, Vector3 } from 'three'
import type { Point } from '../packages/campus-schema/src/index'
import { createDefaultCampusData } from '../src/data/campusData'
import { applyLibraryPlan, libraryPanel } from '../src/data/libraryPlan'
import { pointInRing } from '../src/editor/roomOps'
import { buildIndoorCutaway, resolveIndoorFloorPlan } from '../src/scene/indoorModel'
import { interiorAnchor } from '../src/scene/planGeometry'

describe('石湖图书馆导览图', () => {
  const data = createDefaultCampusData()
  const index = data.buildings.findIndex(b => b.id === 'place-05')
  const library = data.buildings[index]
  const floors = library.floors!

  it('按九幅分图生成十一层，按分图分组留空，不建立导航连接', () => {
    expect(floors.map(f => f.rooms?.length)).toEqual([7,4,3,3,2,3,4,7,7,8,8])
    expect(new Set(floors.flatMap(f => f.rooms!.map(r => r.id))).size).toBe(56)
    expect(library.indoorSource).toBe('draft')
    for (const [i, floor] of floors.entries()) {
      expect(floor.name).toBe((i + 1) + 'F')
      const plan = resolveIndoorFloorPlan(data, index, i)!
      expect(plan.openings).toHaveLength(i >= 7 ? 2 : i >= 4 ? 1 : 0)
      expect(plan.cores).toEqual([])
      expect(plan.portals).toEqual([])
      expect(plan.lowerSlabs).toHaveLength(i)
      for (const r of plan.rooms) expect(pointInRing(r.center, r.polygon)).toBe(true)
      for (const z of libraryPanel(i+1).zones) expect(pointInRing(interiorAnchor(z.points), z.points)).toBe(true)
    }
    expect(floors[4].footprint).not.toEqual(floors[3].footprint)
  })

  it.each([8,10])('%i 层与上一层共用图纸，点位数据可分别编辑', n => {
    const a = floors[n-1].rooms![0], b = floors[n].rooms![0]
    expect(a.polygon).toEqual(b.polygon)
    expect(a.polygon).not.toBe(b.polygon)
    expect(a.id).not.toBe(b.id)
  })

  it('保留原有人工楼层', () => {
    const edited = { ...library, floors: [{ level: 0, name: '手绘' }] }
    applyLibraryPlan(edited)
    expect(edited.floors).toEqual([{ level: 0, name: '手绘' }])
  })

  it('多层中庭的开口可贯通所有楼板，周围楼板仍可命中', () => {
    const square = (r: number): Point[] => [[-r,-r],[r,-r],[r,r],[-r,r]]
    const court = createDefaultCampusData()
    const b = court.buildings[index]
    b.position = [0,0]
    b.floors = [0,1,2].map(level => ({
      level, name: (level+1)+'F', footprint: square(20), openings: [square(5)], height: 4,
    }))
    const plan = resolveIndoorFloorPlan(court, index, 2)!
    const { group } = buildIndoorCutaway(plan)
    group.updateMatrixWorld()
    const slabs = group.children.filter(o => ['indoor-slab','indoor-lower-slab'].includes(o.userData.role))
    expect(slabs).toHaveLength(3)
    const hits = (x: number) => new Raycaster(new Vector3(x,100,0), new Vector3(0,-1,0)).intersectObjects(slabs)
    expect(hits(0)).toHaveLength(0)
    expect(new Set(hits(10).map(hit => hit.object)).size).toBe(3)
  })
})
