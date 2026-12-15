import { CAMPUS_WALKWAYS } from './campusEnhancements'
import pack from '../../packs/usts-tianping/campus.json'
import type { Building, CampusData } from './campusData'
import type { RoadNetwork } from './roadNetwork'
import type { Point } from '../../packages/campus-schema/src/index'

// The source pack stays editable. A local change to a polygon takes precedence
// over any of these display corrections, even if the id has not changed.
const original = new Map(pack.buildings.map(b => [b.id,b]))
const parallel = new Set(['osm-building-1496902332','osm-building-1496902333','osm-building-1496902334'])
const stepped = new Set([
  'place-14','place-45','place-46','building-69','osm-named-920093733','osm-named-1493791195',
  'osm-building-356627207','osm-building-356627227','osm-building-1496902324',
  'osm-building-1496902325','osm-building-1496902326','osm-building-1496902327',
  'osm-building-1496902336','osm-building-1496902337',
])

// Project opposing facades onto a common grid, including the three oblique
// service blocks. Keep the original order, winding and individual recesses.
export function alignExterior(b: Building): Building {
  const ref = original.get(b.id)
  const ring = b.footprint
  if (!ref || !ring || b.name !== ref.name || b.id.startsWith('add-m1-') ||
      JSON.stringify(ring) !== JSON.stringify(ref.footprint)) return b
  if (ring.length !== 4 && !stepped.has(b.id) && !parallel.has(b.id)) return b
  const angle = parallel.has(b.id) ? Math.PI/6 : 0
  const c = Math.cos(angle), s = Math.sin(angle)
  const local = ring.map(([x,z]): Point => [x*c+z*s,z*c-x*s])
  if (b.id === 'osm-building-1496902334') local.pop() // fifth point lies on the west edge
  const walls = local.map(([x,z],i) => {
    const [u,v] = local[(i+1)%local.length]
    return Math.abs(x-u) < Math.abs(z-v) ? { x: (x+u)/2 } : { z: (z+v)/2 }
  })
  // A redundant vertex at the end of a straight wall is not a corner.
  const result: Point[] = []
  walls.forEach((wall,i) => {
    const prev = walls[(i+walls.length-1)%walls.length]
    const x = wall.x ?? prev.x, z = wall.z ?? prev.z
    if (x !== undefined && z !== undefined) result.push([x*c-z*s,x*s+z*c])
  })
  if (result.length < 4 || JSON.stringify(result) === JSON.stringify(ring)) return b
  return { ...b, footprint: result }
}

const span = (p: Point,q: Point) => Math.hypot(p[0]-q[0],p[1]-q[1])
const mix = (p: Point,q: Point,t: number): Point => [p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t]

// Limit the departure from the centreline to 40% of the road width.
// Short segments keep at least 20% of their original straight section.
function rounded(a: Point, p: Point, b: Point, width: number): Point[] {
  const l = span(p,a), r = span(p,b)
  if (Math.min(l,r) < 2) return [p]
  const cosine = ((a[0]-p[0])*(b[0]-p[0]) + (a[1]-p[1])*(b[1]-p[1]))/(l*r)
  if (cosine < -.99998 || cosine > .25) return [p]
  const cut = Math.min(l*.4,r*.4,width*.8/Math.sqrt((1+cosine)/2))
  const start = mix(p,a,cut/l), end = mix(p,b,cut/r)
  return Array.from({length:9},(_,i) => {
    const t = i/8
    return mix(mix(start,p,t),mix(p,end,t),t)
  })
}

// These axes are fitted to the original west-campus roads. All arms at a
// crossing use the same adjusted node. The routing network remains untouched.
function axes([x,z]: Point, ids: string[]): Point {
  if (ids.includes('road-11')) x = -290.5
  if (ids.includes('road-9')) z = 353
  if (ids.includes('road-13') && z > 795) z = 798.5
  if (ids.includes('road-2') && Math.abs(x-46) < 3 && z >= 176) x = 46
  return [x,z]
}

function easeBends(network: RoadNetwork, eligible: Set<string>): RoadNetwork {
  const nodes = network.nodes.map(node => {
    const ids = node.sourceIds ?? []
    if (!ids.every(id => eligible.has(id))) return node
    return { ...node, position:axes(node.position,ids) }
  })
  const at = new Map(nodes.map(n => [n.id,n.position]))
  const segments = network.segments.map(seg => {
    const last = seg.centerline.length-1
    const ids = seg.sourceIds ?? []
    if (!ids.length || !ids.every(id => eligible.has(id))) return seg
    const points = seg.centerline.map((p,i) => {
      if (i === 0) return at.get(seg.from) ?? p
      if (i === last) return at.get(seg.to) ?? p
      return axes(p,ids)
    })
    const centerline = points.flatMap((p,i) =>
      i === 0 || i === last ? [p] : rounded(points[i-1],p,points[i+1],seg.width))
    return { ...seg, centerline }
  })
  return { nodes, segments }
}

// This network is used for drawing only, never passed to the route planner.
export function campusStreets(data: CampusData): CampusData {
  if (!data.name?.includes('石湖') || !data.roadNetwork) return data
  const eligible = new Set<string>()
  for (const road of data.roads) {
    const ref = pack.roads.find(r => r.id === road.id) ?? CAMPUS_WALKWAYS.find(r => r.id === road.id)
    if (ref && JSON.stringify(ref.points) === JSON.stringify(road.points)) eligible.add(road.id)
  }
  return { ...data, roadNetwork: easeBends(data.roadNetwork,eligible) }
}
