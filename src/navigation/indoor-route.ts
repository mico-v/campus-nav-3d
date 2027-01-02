import type { Building, CampusData } from '../data/campusData'
import dims from '../data/teaching-courts.json'
import { corridors } from '../data/shihu'
import type { GuidePoint } from './guide'

export interface DraftLeg {
  level: number
  points: GuidePoint[]
  text: string
}

// Start at the chosen row's individual west entry. All upstairs turns and
// floor changes use the east spine. No path crosses the open western end.
function courtDraft(data: CampusData, b: Building, name: string, target: number, polygon: GuidePoint[]): DraftLeg[] {
  const court = b.court!
  const { axis, stairs } = court
  const north = polygon[0][1] < axis
  const side = north ? '北' : '南'
  const z = axis + (north ? -1 : 1) * (dims.courtRadius + dims.balconyDepth / 2)
  const doorX = (polygon[0][0] + polygon[2][0]) / 2
  const doorZ = north ? polygon[2][1] : polygon[0][1]
  const legs: DraftLeg[] = []
  for (let level = 0; level <= target; level++) {
    const floor = b.floors?.find(f => f.level === level)
    if (!floor || (!level && !floor.portals?.some(p => p.at[0] === dims.west && p.at[1] === z))) return []
    const last = level === target
    if (!last && !data.connectors?.some(c => c.kind === 'stairs' &&
      c.from.building === b.id && c.to.building === b.id &&
      c.from.level === level && c.to.level === level+1 &&
      c.position?.[0] === stairs[0] && c.position[1] === stairs[1])) return []
    const points: GuidePoint[] = level ? [stairs] : [[dims.west,z]]
    if (last) {
      if (level) points.push([stairs[0],z])
      points.push([doorX,z],[doorX,doorZ])
    } else if (!level) points.push([stairs[0],z],stairs)
    const blockers = [court.void, ...(floor.openings ?? []), ...(floor.rooms ?? []).map(r => r.polygon ?? [])]
    for (const ring of blockers) {
      if (!ring.length) continue
      const xs = ring.map(p => p[0]), zs = ring.map(p => p[1])
      for (let i = 1; i < points.length; i++) {
        const [x,y] = points[i-1], [u,v] = points[i]
        if (Math.min(x,u) < Math.max(...xs) && Math.max(x,u) > Math.min(...xs) &&
            Math.min(y,v) < Math.max(...zs) && Math.max(y,v) > Math.min(...zs)) return []
      }
    }
    const entry = level === 0 ? '从' + side + '排西端进入，' : ''
    const action = last ? '沿' + side + '排内廊向' + (level ? '西' : '东') + '到 ' + name
      : (!level ? '沿内廊到东侧楼梯，' : '') + '上至 ' + (level+2) + 'F'
    legs.push({ level, points, text:entry + action })
  }
  return legs
}

// C4 and C6 retain provisional room and corridor previews.
// A custom plan or a missing stair landing must never inherit this route.
export function indoorDraft(data: CampusData, b: Building, name: string): DraftLeg[] {
  const hall = corridors[b.id]
  // No walking entrance or stairs have been surveyed in C5. Its ground
  // floor is a garage, not the corridor used by the other two templates.
  if (!hall || b.indoorSource !== 'draft' || !name || b.id === 'place-32') return []
  const floor = b.floors?.find(f => f.rooms?.some(r => r.name === name))
  const room = floor?.rooms?.find(r => r.name === name)
  const polygon = room?.polygon
  if (!floor || !polygon || polygon.length !== 4 || floor.level < 0) return []
  if (b.court) return courtDraft(data,b,name,floor.level,polygon)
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
