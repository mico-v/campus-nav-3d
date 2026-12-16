import pack from '../../packs/usts-tianping/campus.json'
import type { FieldArea } from './campusData'
import type { Point } from '../../packages/campus-schema/src/index'

// Shared plan geometry for SVG and Three. Dimensions, paint and subdivision
// into courts are illustrative. No pitch or lane becomes a routing feature.
type Surface = 'track' | 'turf' | 'stripe' | 'court' | 'key'
export interface SportsPlan {
  areas: { points: Point[]; surface: Surface }[]
  lines: Point[][]
}
export const sportsColors: Record<Surface,[string,string]> = {
  track:['#c06b53','#753f38'], turf:['#68a575','#295947'], stripe:['#76b281','#33634d'],
  court:['#548eaa','#305470'], key:['#df9765','#996047'],
}
const rect = (x: number,z: number,w: number,h: number): Point[] =>
  [[x,z],[x+w,z],[x+w,z+h],[x,z+h]]
const closed = (ps: Point[]) => [...ps,ps[0]]
function arc(x: number,z: number,r: number,start=0,sweep=2*Math.PI): Point[] {
  return Array.from({ length:49 },(_,i) => {
    const a = start+sweep*i/48
    return [x+r*Math.cos(a), z+r*Math.sin(a)]
  })
}

const trackId = 'osm-field-920093730', soccerId = 'osm-field-920093731'
const cx = -16, cz = 872
const stadium = (r: number) => [
  ...arc(cx,cz-56,r,Math.PI,Math.PI), ...arc(cx,cz+56,r,0,Math.PI),
]
function football(plan: SportsPlan,x: number,z: number,w: number,h: number) {
  const { areas,lines } = plan
  const left = x-w/2, top = z-h/2
  areas.push({points:rect(left,top,w,h),surface:'turf'})
  for (let i=0;i<12;i+=2) areas.push({points:rect(left,top+h*i/12,w,h/12),surface:'stripe'})
  lines.push(closed(rect(left,top,w,h)), [[left,z],[left+w,z]], arc(x,z,w*.133))
  for (const s of [-1,1]) {
    const end = z+s*h/2
    for (const [a,b] of [[.59,.155],[.27,.052]]) {
      lines.push(closed(rect(x-w*a/2,end,w*a,-s*h*b)))
    }
    lines.push(arc(x,end-s*h*.105,w*.13,s>0 ? Math.PI+.66 : .66,Math.PI-1.32))
    lines.push(arc(x,end-s*h*.105,w*.008))
  }
}
function untouched(f: FieldArea) {
  const ref = pack.fields.find(a => a.id === f.id)
  return ref && ref.name === f.name && JSON.stringify(ref.footprint) === JSON.stringify(f.footprint)
}
export function sportsPlans(fields: FieldArea[]): Map<string,SportsPlan> {
  const originals = fields.filter(untouched)
  const paired = [trackId,soccerId].every(id => originals.some(f => f.id === id))
  const plans = new Map<string,SportsPlan>()
  for (const f of originals) {
    const plan: SportsPlan = {areas:[],lines:[]}
    const {areas,lines} = plan
    if (paired && f.id === trackId) {
      areas.push({points:stadium(75),surface:'track'},{points:stadium(59),surface:'turf'})
      for (let i=0;i<=8;i++) lines.push(closed(stadium(59+i*2)))
      for (const s of [-1,1]) {
        lines.push([[cx+s*59,cz+56],[cx+s*75,cz+56]])
        for (let i=0;i<8;i++) {
          const z = cz-56+i*4
          lines.push([[cx+s*(59+i*2),z],[cx+s*(61+i*2),z]])
        }
      }
    } else if (paired && f.id === soccerId) {
      football(plan,cx,cz,92,144)
    } else if (f.id === 'osm-field-356627208') {
      areas.push({points:rect(160,510,120,100),surface:'court'})
      for (const x of [180,220,260]) for (const z of [535,585]) {
        lines.push(closed(rect(x-12,z-22,24,44)),[[x-12,z],[x+12,z]],arc(x,z,3))
        for (const s of [-1,1]) {
          const end = z+s*22
          const key = rect(x-4,end,8,-s*9)
          areas.push({points:key,surface:'key'})
          lines.push(closed(key),arc(x,end-s*9,3),arc(x,end,10,s>0?Math.PI:0,Math.PI))
        }
      }
    } else if (f.id === 'osm-field-1496902320') {
      football(plan,100,560,60,90)
    } else if (f.id === 'osm-field-1496902338') {
      const stepped: Point[] = [[1803,116],[1803,337],[1966,337],[1966,314],[2016,314],
        [2016,231],[2061,231],[2061,187],[2088,187],[2088,116]]
      areas.push({points:stepped,surface:'turf'})
      lines.push(closed(stepped))
      football(plan,1884,226,126,196)
    } else continue
    plans.set(f.id,plan)
  }
  return plans
}

// Derive Tianping's track from its own field extents, never from the Shihu IDs.
export function tianpingSports(fields: FieldArea[]): Map<string, SportsPlan> {
  const plans = new Map<string, SportsPlan>()
  for (const f of fields) {
    const [x,z] = f.center
    const [w,h] = f.size
    const plan: SportsPlan = { areas: [], lines: [] }
    if (f.id === 'tp-track') {
      const offset = (h - w) / 2
      const ring = (r: number) => [...arc(x,z-offset,r,Math.PI,Math.PI), ...arc(x,z+offset,r,0,Math.PI)]
      plan.areas.push({ points: ring(w / 2), surface: 'track' }, { points: ring(w / 2 - 10), surface: 'turf' })
      for (let i = 0; i <= 8; i++) plan.lines.push(closed(ring(w / 2 - i * 1.25)))
      plan.lines.push([[x+w/2-10,z+offset],[x+w/2,z+offset]])
    } else if (f.id === 'tp-pitch') {
      football(plan,x,z,w,h)
    } else continue
    plans.set(f.id,plan)
  }
  return plans
}
