import { describe, it, expect } from 'vitest'
import { enhanceCampusData } from '../src/data/campusEnhancements'
import type { CampusData } from '../src/data/campusData'

type Pt = [number, number]

function makeBuilding(id: string, size: Pt, footprint: Pt[], height: number) {
  return {
    id,
    name: id,
    category: 'academic',
    size,
    footprint,
    height,
    center: [0, 0] as Pt,
    position: [0, 0] as Pt,
    color: '#ccc',
  }
}

function box(cx: number, cz: number, w: number, d: number): Pt[] {
  return [
    [cx - w / 2, cz - d / 2],
    [cx + w / 2, cz - d / 2],
    [cx + w / 2, cz + d / 2],
    [cx - w / 2, cz + d / 2],
  ]
}

function run(buildings: ReturnType<typeof makeBuilding>[]): number[] {
  const data = {
    buildings,
    roads: [],
    pois: [],
    walkways: [],
    waters: [],
    landscapes: [],
    trees: [],
    zones: [],
    fields: [],
  } as unknown as CampusData
  enhanceCampusData(data)
  return data.buildings.map((b) => b.height)
}

describe('s15 建筑体量（展示层楼高）', () => {
  it('占位高度按基底面积反推：小楼 3 层、大楼封顶 10 层，单调不减', () => {
    const [small, , mid, big] = run([
      makeBuilding('small', [12, 12], box(0, 0, 12, 12), 100),
      makeBuilding('anchor', [10, 10], box(900, 900, 10, 10), 100),
      makeBuilding('mid', [24, 21], box(200, 0, 24, 21), 100),
      makeBuilding('big', [260, 200], box(500, 0, 260, 200), 100),
    ])
    expect(small).toBe(12) // 144 / 60 ≈ 2.4 → 3 层
    expect(mid).toBeGreaterThan(small)
    expect(big).toBe(40)
    expect(mid).toBeLessThan(big)
  })

  it('真实高度（≤60）不被改写', () => {
    expect(run([makeBuilding('real', [200, 150], box(0, 0, 200, 150), 32)])[0]).toBe(32)
  })

  it('footprint 缺角时用 size 外包框兜底，不回落成最矮', () => {
    const [noFp] = run([makeBuilding('nofp', [260, 200], [], 100)])
    expect(noFp).toBe(40)
  })

  it('重复 enhance 幂等：第二次不会继续改高度', () => {
    const buildings = [makeBuilding('a', [150, 120], box(0, 0, 150, 120), 100)]
    const first = run(buildings)
    const data = { buildings, roads: [], pois: [], walkways: [], waters: [], landscapes: [], trees: [], zones: [], fields: [] } as unknown as CampusData
    enhanceCampusData(data)
    expect(data.buildings.map((b) => b.height)).toEqual(first)
  })
})
