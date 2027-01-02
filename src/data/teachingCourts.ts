import type { Building, CanonicalCampusData } from './campusData'
import { corridors, exterior } from './shihu'
import config from './teaching-courts.json'

type Point = [number, number]
const { west, east, halfDepth, endDepth, courtRadius, balconyDepth, storey, blocks } = config
const innerEdge = courtRadius + balconyDepth
const eastLanding = east - endDepth / 2
const rect = (x: number, z: number, right: number, bottom: number): Point[] =>
  [[x,z],[right,z],[right,bottom],[x,bottom]]

export const doubleHeightHalls = new Set(config.lecture.bays
  .filter(b => b.upper === null).map(b => 'c5-'+b.lower))

export interface TeachingCourt {
  axis: number
  code: string
  void: Point[]
  wings: Point[][]
  spine: Point[]
  overhead?: Point[]
  garden?: Point[]
  stairs: Point
  approach: Point
}

// Match only the unchanged public outlines. Editing a building invalidates
// the assumption that the survey mesh and its camera still fit.
function surveyFrontage(b: Building) {
  const item = config.frontages.find(row => row.id === b.id)
  if (!item || b.floors?.length ||
      Math.hypot(item.center[0]-b.position[0],item.center[1]-b.position[1]) >= .01) return
  if (item.code === 'gate' ? b.name === '二号门' : exterior(b) !== b) return item
}

function frontage(b: Building) {
  const item = surveyFrontage(b)
  if (!item) return b
  const gate = item.code === 'gate'
  const info = gate ? '按校内回望照片重建门卫室和蓝色弧顶雨棚。实际出入规则以现场为准。'
    : item.code === 'C7' ? '南侧可见环境科学与工程学院标牌和内退玻璃门厅。其余立面与高度为示意。'
    : '格栅外墙与楼梯塔参考实拍。南北台阶不贯通。窄廊接点及通行条件待核。'
  return { ...b, surveyCode:item.code, height:gate ? 10 : 4*storey, info:b.info || info }
}

// The west approaches are open at grade. A07 and B11 show a recessed
// transverse gallery upstairs. Only the east side spans the gaps between blocks.
function reshape(b: Building): Building {
  const i = blocks.findIndex(block => block.id === b.id)
  const old = corridors[b.id]
  if (i < 0) return frontage(b)
  if (!old || b.indoorSource !== 'draft' || !b.floors?.length) return b
  const { code, axis, levels, link } = blocks[i]
  const top = axis - halfDepth, bottom = axis + halfDepth
  const lecture = code === config.lecture.code
  const [bedStart,bedEnd] = config.lecture.garden
  const inset = link?.[0] ?? east-endDepth
  const entranceEdge = lecture ? inset : east-endDepth
  const footprint: Point[] = [
    ...rect(west,top,east,bottom),
    [west,axis+courtRadius],[entranceEdge,axis+courtRadius],
    [entranceEdge,axis-courtRadius],[west,axis-courtRadius],
  ]
  const first = i === 0 ? top : (blocks[i-1].axis + axis) / 2
  const last = i === blocks.length-1 ? bottom : (axis + blocks[i+1].axis) / 2
  const court: TeachingCourt = {
    axis, code,
    void: rect(west, axis - courtRadius, entranceEdge, axis + courtRadius),
    garden: lecture ? rect(bedStart,axis-courtRadius,bedEnd,axis+courtRadius) : undefined,
    wings: [rect(west,top,east-endDepth,axis-innerEdge), rect(west,axis+innerEdge,east-endDepth,bottom)],
    spine: rect(east-endDepth,first,east,last),
    overhead: link ? rect(link[0],axis-courtRadius,link[1],axis+courtRadius) : undefined,
    stairs: [eastLanding, axis],
    approach: [west-3,axis],
  }
  const balcony = courtRadius + balconyDepth / 2
  const vertices = b.floors.flatMap(f => f.rooms?.flatMap(r => r.polygon ?? []) ?? [])
  const min = Math.min(...vertices.map(p => p[0])), max = Math.max(...vertices.map(p => p[0]))
  const projectX = (x: number) => west + 2 + (x-min) * (east - endDepth - west - 4) / (max-min)
  // The C5 garden is on the garage roof. Its two ends are open to the
  // ground floor. The gallery one floor higher looks down onto the planting.
  const floors = b.floors.map(f => {
    const plate: Point[] = !link || f.level === 0 ? footprint : [
      ...rect(west,top,east,bottom),
      [west,axis+courtRadius],[inset,axis+courtRadius],
      [inset,axis-courtRadius],[west,axis-courtRadius],
    ]
    const opening = (a:number,b:number) => rect(a,axis-courtRadius,b,axis+courtRadius)
    const openings = !link || !f.level ? [] : lecture && f.level === 1
      ? [opening(link[1],bedStart),opening(bedEnd,east-endDepth)]
      : [opening(link[1],east-endDepth)]
    if (lecture && f.level > 0) openings.push(rect(eastLanding-2,axis-6,eastLanding+2,axis+6))
    const rooms = f.rooms?.map(room => {
      if (lecture && f.level === 0) {
        return { ...room, polygon:rect(inset+1,top+1,east-endDepth-1,bottom-1) }
      }
      const ring = room.polygon
      if (!ring?.length) return room
      const xs = ring.map(p => projectX(p[0]))
      const north = ring[0][1] < old.z
      return { ...room, polygon:rect(Math.min(...xs),north ? top+1 : axis+innerEdge,
        Math.max(...xs), north ? axis-innerEdge : bottom-1) }
    })
    return {
      ...f, height:storey, footprint:plate, openings, rooms,
      portals: !lecture && f.level === 0 ? [-1,1].map(side => ({
        id:code.toLowerCase() + (side < 0 ? '-north' : '-south'),
        kind:'entrance' as const, at:[west,axis+side*balcony] as Point,
      })) : [],
    }
  })
  if (lecture) {
    const upper = floors.find(f => f.level === 2)
    for (const r of floors.find(f => f.level === 1)?.rooms ?? []) {
      if (r.polygon && doubleHeightHalls.has(r.id)) {
        // Retain a structural edge next to the balcony and the facade.
        const [[x,z],,[u,v]] = r.polygon
        upper?.openings.push(rect(x+1,z+1,u-1,v-1))
      }
    }
  }
  return {
    ...b, court, footprint, position:[(west+east)/2,axis], size:[east-west,halfDepth*2], height:storey*levels,
    info: lecture ? b.info : '南北两排阳台朝内，西侧首层敞开。' +
      (link ? '院口上方有楼内短廊。' : '院口上方结构待核。') +
      '东侧低廊串联 C4、C5、C6。南北台阶不贯通，跨楼通行条件待核。' +
      (code === 'C6' ? '西侧院口正对二号门道路。' : ''),
    entrance: undefined, floors,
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
