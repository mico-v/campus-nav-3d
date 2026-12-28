import type { Building, CanonicalCampusData } from './campusData'
import { corridors } from './shihu'
import config from './teaching-courts.json'

type Point = [number, number]
const { west, east, halfDepth, endDepth, courtRadius, balconyDepth, storey, blocks } = config
const innerEdge = courtRadius + balconyDepth
const eastLanding = east - endDepth / 2
const rect = (x: number, z: number, right: number, bottom: number): Point[] =>
  [[x,z],[right,z],[right,bottom],[x,bottom]]

export interface TeachingCourt {
  axis: number
  code: string
  void: Point[]
  wings: Point[][]
  spine: Point[]
  stairs: Point
  approach: Point
}

// Each floor is U-shaped. The west end stays open to the sky, including
// the ground floor. Only the east spine continues between the three blocks.
function reshape(b: Building): Building {
  const i = blocks.findIndex(block => block.id === b.id)
  const old = corridors[b.id]
  if (i < 0 || !old || b.indoorSource !== 'draft' || !b.floors?.length) return b
  const { code, axis, levels } = blocks[i]
  const top = axis - halfDepth, bottom = axis + halfDepth
  const footprint: Point[] = [
    ...rect(west,top,east,bottom),
    [west,axis+courtRadius],[east-endDepth,axis+courtRadius],
    [east-endDepth,axis-courtRadius],[west,axis-courtRadius],
  ]
  const first = i === 0 ? top : (blocks[i-1].axis + axis) / 2
  const last = i === blocks.length-1 ? bottom : (axis + blocks[i+1].axis) / 2
  const court: TeachingCourt = {
    axis, code,
    void: rect(west, axis - courtRadius, east - endDepth, axis + courtRadius),
    wings: [rect(west,top,east-endDepth,axis-innerEdge), rect(west,axis+innerEdge,east-endDepth,bottom)],
    spine: rect(east-endDepth,first,east,last),
    stairs: [eastLanding, axis],
    approach: [west-3,axis],
  }
  const balcony = courtRadius + balconyDepth / 2
  const vertices = b.floors.flatMap(f => f.rooms?.flatMap(r => r.polygon ?? []) ?? [])
  const min = Math.min(...vertices.map(p => p[0])), max = Math.max(...vertices.map(p => p[0]))
  const projectX = (x: number) => west + 2 + (x-min) * (east - endDepth - west - 4) / (max-min)
  return {
    ...b, court, footprint, position:[(west+east)/2,axis], size:[east-west,halfDepth*2], height:storey*levels,
    info: '南北两排教学楼的阳台朝向内院，西端敞开。仅东侧长廊连接 C4、C5、C6。楼层、门点及通行条件待核。' +
      (code === 'C6' ? '西侧院口正对二号门道路。' : ''),
    entrance: undefined,
    floors: b.floors.map(f => ({
      ...f, height:storey, footprint, openings:[],
      portals: f.level === 0 ? [-1,1].map(side => ({
        id:code.toLowerCase() + (side < 0 ? '-north' : '-south'),
        kind:'entrance' as const, at:[west,axis+side*balcony] as Point,
      })) : [],
      rooms: f.rooms?.map(room => {
        const ring = room.polygon
        if (!ring?.length) return room
        const xs = ring.map(p => projectX(p[0]))
        const north = ring[0][1] < old.z
        return { ...room, polygon:rect(Math.min(...xs),north ? top+1 : axis+innerEdge,
          Math.max(...xs), north ? axis-innerEdge : bottom-1) }
      }),
    })),
  }
}

// Public snapshot only. Leave the editor and custom backend floor data alone.
export function teachingCourts(data: CanonicalCampusData) {
  const buildings = data.buildings.map(reshape)
  const byId = new Map(buildings.map(b => [b.id,b]))
  const connectors = data.connectors?.map(c => {
    const court = byId.get(c.from.building)?.court
    if (!court || c.from.building !== c.to.building) return c
    const position: Point = c.kind === 'elevator' ? [eastLanding,court.axis+7] : court.stairs
    return { ...c, position }
  })
  const targets: Record<string,string> = {
    'poi-m1-009':'place-03', 'poi-m1-027':'place-32', 'poi-m1-028':'place-33',
    'poi-m1-024':'add-m1-07', 'poi-m1-026':'add-m1-09',
  }
  const pois = data.pois.map(p => {
    const b = byId.get(targets[p.id] ?? p.sourceBuildingId ?? '')
    if (!b || (!targets[p.id] && !b.court)) return p
    const room = b.floors?.flatMap(f => f.rooms ?? []).find(r => r.id === p.id)?.polygon
    const [x,z] = room ? [(room[0][0]+room[2][0])/2,(room[0][1]+room[2][1])/2] : b.position
    return { ...p, sourceBuildingId:b.id, position:[x,p.position[1],z] as [number,number,number] }
  })
  return { buildings, connectors, pois }
}
