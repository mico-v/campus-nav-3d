import { describe,expect,it } from 'vitest'
import { Raycaster,Vector3 } from 'three'
import { createDefaultCampusData } from '../src/data/campusData'
import { alignExterior,campusStreets } from '../src/data/shihuGeometry'
import { sportsPlans } from '../src/data/shihuSports'
import { pointInWorldPolygon } from '../src/scene/displayRules'
import { buildIndoorCutaway,resolveIndoorFloorPlan } from '../src/scene/indoorModel'
import { buildFields } from '../src/scene/builders'

const data = createDefaultCampusData()
describe('石湖校区展示几何', () => {
  it('修整外立面夹角，保留异形楼的凹口和编辑过的轮廓', () => {
    const changed = data.buildings.filter(b=>alignExterior(b)!==b)
    expect(changed.length).toBeGreaterThanOrEqual(50)
    for (const b of changed) {
      const points = alignExterior(b).footprint!
      if (b.footprint!.length > 5) expect(points).toHaveLength(b.footprint!.length)
      points.forEach(([x,z],i) => {
        const [u,v] = points[(i+1)%points.length]
        const [a,c] = points[(i+points.length-1)%points.length]
        expect(Math.hypot(u-x,v-z),b.name).toBeGreaterThan(1)
        expect((u-x)*(a-x)+(v-z)*(c-z),b.name).toBeCloseTo(0,6)
      })
      const edited = structuredClone(b)
      edited.footprint![0][0] += .1
      expect(alignExterior(edited)).toBe(edited)
    }
  })
  it('主路共轴，弯道圆滑，分段首尾共享节点，不改变寻路网络', () => {
    const snapshot = structuredClone(data.roadNetwork)
    const draw = campusStreets(data).roadNetwork!
    const nodes = new Map(draw.nodes.map(n=>[n.id,n.position]))
    const bends = draw.segments.filter((s,i)=>s.centerline.length>snapshot.segments[i].centerline.length)
    expect(bends.length).toBeGreaterThan(10)
    for (const s of draw.segments) {
      if (s.sourceIds?.includes('road-11')) expect(s.centerline.every(p=>p[0]===-290.5)).toBe(true)
      if (s.sourceIds?.includes('road-9')) expect(s.centerline.every(p=>p[1]===353)).toBe(true)
      expect(s.centerline[0]).toEqual(nodes.get(s.from))
      expect(s.centerline.at(-1)).toEqual(nodes.get(s.to))
    }
    expect(data.roadNetwork).toEqual(snapshot)
  })
  it('编辑过的主路不应用示意中轴', () => {
    const copy = structuredClone(data)
    const road = copy.roads.find(r=>r.id==='road-11')!
    road.points[0][0] += 1
    const draw = campusStreets(copy).roadNetwork!
    const original = copy.roadNetwork.segments.filter(s=>s.sourceIds?.includes(road.id))
    expect(draw.segments.filter(s=>s.sourceIds?.includes(road.id))).toEqual(original)
  })
  it('跑道内外圈与球场同心，自动种植的树木都在场地外', () => {
    const plans = sportsPlans(data.fields)
    expect(plans.size).toBe(5)
    const track = plans.get('osm-field-920093730')!
    const pitch = plans.get('osm-field-920093731')!.areas[0].points
    for (const ring of track.lines.slice(0,9)) {
      expect(ring.at(-1)).toEqual(ring[0])
      expect(pitch.every(p=>pointInWorldPolygon(p,ring))).toBe(true)
      for (const [x,z] of ring) expect(ring.some(([u,v]) =>
        Math.abs(u+x+32)<.001 && Math.abs(v+z-1744)<.001)).toBe(true)
    }
    for (const plan of plans.values()) {
      expect(data.trees.some(t=>pointInWorldPolygon(t,plan.areas[0].points))).toBe(false)
    }
    const fields = structuredClone(data.fields)
    fields.find(f=>f.name==='soccer')!.footprint![0][0] += 1
    expect(sportsPlans(fields).size).toBe(3)
    expect(buildFields(data,'dark',true)).toHaveLength(5)
  })
  it.each([7,11])('%i 层俯视时射线可穿过整组中庭且止于下方楼板', n => {
    const idx = data.buildings.findIndex(b=>b.id==='place-05')
    const plan = resolveIndoorFloorPlan(data,idx,n-1)!
    const {group} = buildIndoorCutaway(plan)
    group.updateMatrixWorld()
    for (const ring of plan.openings) {
      const x = (ring[0][0]+ring[2][0])/2, z = (ring[0][1]+ring[2][1])/2
      const ray = new Raycaster(new Vector3(x,100,z),new Vector3(0,-1,0))
      const hit = ray.intersectObjects(group.children.filter(o=>o.userData.role?.includes('slab')))[0]
      expect(hit.point.y).toBeCloseTo(plan.lowerSlabs[n===7?3:6].y)
    }
  })
})
