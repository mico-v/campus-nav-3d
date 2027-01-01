import { alignExterior } from './shihuGeometry'
import type { Building } from './campusData'
import shapes from './shihu-exteriors.json'

export const campusNames: Record<string, string> = {
  'place-03': '学知楼', 'place-32': '学思楼', 'place-33': '学行楼',
}

// A legacy estimated POI rectangle sits across the only mapped approach.
// Keep the search entry, but do not present its placeholder as a real building.
export function pointOnly(b: Building): boolean {
  // C01 and C06 show department signs on larger facades. Suppress the
  // old stand-alone boxes while the exact parent buildings are still unknown.
  if (b.id === 'add-m1-07' && b.name === '地理科学与测绘工程学院' &&
      JSON.stringify(b.footprint) === '[[167,433],[203,433],[203,457],[167,457]]') return true
  if (b.id === 'add-m1-08' && b.name === '商学院' &&
      JSON.stringify(b.footprint) === '[[289,427],[325,427],[325,451],[289,451]]') return true
  if (b.id === 'add-m1-09' && b.name === '外国语学院' &&
      JSON.stringify(b.footprint) === '[[216,259],[252,259],[252,283],[216,283]]') return true
  if (b.id === 'add-m1-02' && b.name === '足球场' &&
      JSON.stringify(b.footprint) === '[[164,639],[188,639],[188,655],[164,655]]') return true
  return b.id === 'add-m1-01' && b.position[0] === 46 && b.position[1] === 224 &&
    JSON.stringify(b.footprint) === '[[28,212],[64,212],[64,236],[28,236]]'
}

// Do not replace edited geometry, floor slabs or navigation polygons with OSM.
export function exterior(b: Building): Building {
  const ref = shapes[b.id as keyof typeof shapes]
  if (!ref) return alignExterior(b)
  if (b.name !== ref.name || JSON.stringify(b.footprint) !== JSON.stringify(ref.reference)) return b
  return { ...b, footprint: ref.offsets.map(([x,z]) => [b.position[0]+x, b.position[1]+z]) }
}

// Editable hypotheses, never used to modify a saved floor. X increases eastward.
export const corridors: Record<string, { west: number; east: number; z: number; stairs: number }> = {
  'place-03': { west: 93, east: 248, z: 179, stairs: 98 },
  'place-32': { west: 99, east: 229, z: 285, stairs: 224 },
  'place-33': { west: 83, east: 246, z: 380, stairs: 91 },
}

export function addClassroomDraft(b: Building): void {
  if (b.id !== 'place-33' || b.name !== 'C6教学楼' || b.floors?.length || b.entrance) return
  const { west, z } = corridors[b.id]
  b.indoorSource = 'draft'
  b.entrance = { name: '西侧入口（推测）', level: 0, position: [west, z] }
  b.floors = Array.from({ length: 4 }, (_, level) => ({
    level, name: (level + 1) + 'F', height: 4.2, footprint: b.footprint,
    portals: level === 0 ? [{ id: 'c6-west', kind: 'entrance', at: [west,z] }] : [],
    rooms: Array.from({ length: 6 }, (_, i) => {
      const code = 'C6-' + (100 * (level + 1) + i + 1)
      const x = 96 + i % 3 * 49
      const y = i < 3 ? z - 20 : z + 4
      return { id: code.toLowerCase(), name: code + ' 教室', aliases: [code.replace('-', '')],
        kind: 'classroom' as const, polygon: [[x,y],[x+46,y],[x+46,y+16],[x,y+16]] }
    }),
  }))
}
