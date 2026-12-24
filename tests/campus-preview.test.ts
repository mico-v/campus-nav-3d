import { roofAxes, architecturalRelief } from '../src/scene/architecture'
import { walkingGuide } from '../src/navigation/guide'
import { planRouteWithVia } from '../src/navigation/route'
import { expect, it } from 'vitest'
import { loadMapCampus } from '../src/map-campus'
import { buildRoadNetwork, validateRoadNetwork } from '../src/data/roadNetwork'
import { planRoute } from '../src/navigation/route'
import { exterior, pointOnly } from '../src/data/shihu'
import { pointInWorldPolygon } from '../src/scene/displayRules'
import { gardens } from '../src/scene/shihu-landscape'

it('keeps the C5 classroom cutaway clear of ornamental trees', async () => {
  const {data} = await loadMapCampus('shihu')
  const c5 = data.buildings.find(b => b.id === 'place-32')!
  const plate = c5.floors!.find(f => f.level === 2)!.footprint ?? c5.footprint!
  const trees = gardens(data)
  expect(trees.length).toBeGreaterThan(data.trees.length)
  expect(trees.filter(p => pointInWorldPolygon(p, plate))).toEqual([])
})

it('splits a closed loop at both crossings, including its closing side', () => {
  const graph = buildRoadNetwork([
    { id:'loop', width:4, points:[[0,0],[40,0],[40,40],[0,40],[0,0]] },
    { id:'cross', width:4, points:[[-5,20],[50,20]] },
  ])
  expect(graph.segments).toHaveLength(9)
  for (const node of graph.nodes.filter(n=>n.kind==='junction')) {
    expect(graph.segments.filter(s=>s.from===node.id || s.to===node.id)).toHaveLength(4)
  }
})

it('can preview all Shihu gate walks without drawing through building exteriors', async () => {
  const {data} = await loadMapCampus('shihu')
  expect(validateRoadNetwork(data.roadNetwork)).toEqual([])
  const gate = data.buildings.findIndex(b=>b.id==='place-02')
  const unreachable = data.buildings.filter((_,i)=>i!==gate && !planRoute(data,gate,i).route)
  expect(unreachable.map(b=>b.name)).toEqual([])
  const buildings = data.buildings.filter(b=>!pointOnly(b)&&b.category!=='gate').map(exterior)
  const hits = new Set<string>()
  for (const s of data.roadNetwork.segments) {
    for (const [i,[x,z]] of s.centerline.slice(1).entries()) {
      const [u,v] = s.centerline[i]
      const count = Math.ceil(Math.hypot(x-u,z-v))
      for (const b of buildings) {
        const ring = b.footprint!
        if (ring.every(([a])=>a<Math.min(x,u)) || ring.every(([a])=>a>Math.max(x,u))) continue
        for (let k=0; k<=count; k++) {
          if (pointInWorldPolygon([u+(x-u)*k/count,v+(z-v)*k/count],ring)) hits.add(s.id + '/' + b.name)
        }
      }
    }
  }
  expect([...hits]).toEqual([])
})

it('pins a via prompt to the chosen stop even when a route doubles back', async () => {
  const {data} = await loadMapCampus('shihu')
  const idx = (name:string) => data.buildings.findIndex(b=>b.name===name)
  const {route} = planRouteWithVia(data,{ originIndex:idx('二号门'), via:[idx('C4教学楼')], destinationIndex:idx('图书馆') })
  const via = walkingGuide(route!,data.buildings,true).filter(s=>s.type==='via')
  expect(via).toHaveLength(1)
  expect(via[0].at).toBe(route!.geometry[route!.stops[1].viaVertex!])
  expect(via[0].text).toContain('C4教学楼')
  expect(via[0].at).toEqual(route!.stops[1].position)
})

it('rotates eaves with Tianping dorms and batches the architectural details', async () => {
  const {data} = await loadMapCampus('tianping')
  const dorms = data.buildings.filter(b=>b.category==='dorm')
  for (const b of dorms) {
    const roof = roofAxes(b.footprint!)!
    expect(roof.width).toBeGreaterThanOrEqual(roof.depth)
    const model = architecturalRelief(b,false)!
    expect(model.isInstancedMesh).toBe(true)
    expect(model.count).toBeGreaterThan(15)
    expect(model.instanceMatrix.array.every(Number.isFinite)).toBe(true)
  }
  expect(roofAxes([[0,0],[30,0],[20,10],[0,10]])).toBeUndefined()
})
