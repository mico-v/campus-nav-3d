import type { Building, CampusData } from '../data/campusData'
import { corridors } from '../data/shihu'
import type { GuidePoint } from './guide'

export interface DraftLeg {
  level: number
  points: GuidePoint[]
  text: string
}

// Only the three authored east-west classroom templates have a known corridor.
// A custom plan or a missing stair landing must never inherit this route.
export function indoorDraft(data: CampusData, b: Building, name: string): DraftLeg[] {
  const hall = corridors[b.id]
  if (!hall || b.indoorSource !== 'draft' || !name) return []
  const floor = b.floors?.find(f => f.rooms?.some(r => r.name === name))
  const room = floor?.rooms?.find(r => r.name === name)
  const polygon = room?.polygon
  if (!floor || !polygon || polygon.length !== 4 || floor.level < 0) return []
  const { west, stairs, z } = hall
  const xs = polygon.map(p => p[0])
  const ys = polygon.map(p => p[1])
  const doorX = (Math.min(...xs) + Math.max(...xs)) / 2
  const doorZ = Math.max(...ys) < z ? Math.max(...ys) : Math.min(...ys)
  const legs: DraftLeg[] = []
  for (let level = 0; level <= floor.level; level++) {
    const current = b.floors?.find(f => f.level === level)
    if (!current) return []
    const start = level === 0 ? west : stairs
    const last = level === floor.level
    const end = last ? doorX : stairs
    const points: GuidePoint[] = [[start,z]]
    if (end !== start) points.push([end,z])
    if (!last) {
      const stair = data.connectors?.find(c => c.kind === 'stairs' &&
        c.from.building === b.id && c.to.building === b.id &&
        c.from.level === level && c.to.level === level + 1 &&
        c.position?.[0] === stairs && c.position[1] === z)
      if (!stair) return []
    } else points.push([doorX,doorZ])
    for (const other of current.rooms ?? []) {
      if (!other.polygon?.length) continue
      const xx = other.polygon.map(p => p[0]), yy = other.polygon.map(p => p[1])
      if (Math.min(...xx) < Math.max(start,end) && Math.max(...xx) > Math.min(start,end)
          && Math.min(...yy) <= z && Math.max(...yy) >= z) return []
      if (last && other.id !== room.id && Math.min(...xx) <= doorX && Math.max(...xx) >= doorX
          && Math.min(...yy) < Math.max(z,doorZ) && Math.max(...yy) > Math.min(z,doorZ)) return []
    }
    const entry = level === 0 ? '从西侧门进入，' : ''
    const side = (end > start) === (doorZ < z) ? '左' : '右'
    const direction = end > start ? '东' : '西'
    legs.push({ level, points, text: entry + (last
      ? '沿走廊向' + direction + '，' + side + '侧为 ' + name
      : (start === end ? '继续' : '沿走廊到楼梯，') + '上至 ' + (level + 2) + 'F') })
  }
  return legs
}
