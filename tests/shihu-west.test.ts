import { expect, it } from 'vitest'
import { Raycaster, Vector3 } from 'three'
import { loadMapCampus } from '../src/map-campus'
import { campusStreets } from '../src/data/shihuGeometry'
import { groundRings, parcelHost, parcelLabel } from '../src/data/shihuWest'
import { planRoute } from '../src/navigation/route'
import { getDisplayRoads, pointInWorldPolygon as inside, type WorldPoint } from '../src/scene/displayRules'
import { resolveIndoorFloorPlan, buildIndoorCutaway } from '../src/scene/indoorModel'
import { westArchitecture } from '../src/scene/westArchitecture'

const { data } = await loadMapCampus('shihu')
const index = (id: string) => data.buildings.findIndex(b => b.id === id)
const building = (id: string) => data.buildings[index(id)]

it('joins four wings to each side gallery with a central lobby and keeps the parcel station downstairs', () => {
  for (let cluster = 1; cluster <= 5; cluster++) {
    const hall = building('west-hall-' + cluster)
    const wings = data.buildings.filter(b => b.west?.kind === 'residence' && b.west.cluster === cluster)
    expect(wings).toHaveLength(4)
    expect(hall.west?.kind).toBe('arcade')
    if (hall.west?.kind !== 'arcade') throw Error('Missing gallery')
    expect(inside(hall.position, hall.west.lobby)).toBe(true)
    const side = cluster === 1 ? -1 : 1
    for (const wing of wings) {
      const end = wing.position[0] + side * wing.size[0] / 2
      expect(inside([end + side, wing.position[1]], hall.footprint!)).toBe(true)
      expect(inside([end - side, wing.position[1]], hall.footprint!)).toBe(false)
    }
  }
  const host = building(parcelHost)
  expect(host.west).toMatchObject({ kind:'residence', cluster:1 })
  expect(host.floors?.[0]).toMatchObject({ level:0, rooms:[{ name:parcelLabel }] })
  expect(data.buildings.some(b => b.name === parcelLabel)).toBe(false)
  expect(data.pois.find(p => p.id === 'poi-m1-054')?.sourceBuildingId).toBe(host.id)
})

it('keeps the route through the dining hall below the second floor in plan and in 3D', () => {
  const hall = building('place-14')
  const rings = groundRings(hall)
  expect(rings).toHaveLength(2)
  const lower = resolveIndoorFloorPlan(data, index(hall.id), 0)!
  const upper = resolveIndoorFloorPlan(data, index(hall.id), 1)!
  expect(upper.lowerSlabs.map(s => s.plate)).toEqual(rings)
  expect(buildIndoorCutaway(lower).group.children.filter(m => m.userData.role === 'indoor-slab')).toHaveLength(2)
  const { route } = planRoute(data, index('west-hall-3'), index('west-hall-5'))
  const [x, z] = hall.west!.approach
  expect(route!.geometry.every(p => p[0] === x)).toBe(true)
  expect(route!.geometry[0][1]).toBeLessThan(z)
  expect(route!.geometry.at(-1)![1]).toBeGreaterThan(z)
  expect(rings.some(ring => inside([x,z], ring))).toBe(false)
  expect(inside([x,z], upper.plate)).toBe(true)
  const model = westArchitecture(hall, false, false)!
  model.updateMatrixWorld(true)
  const hits = (y: number) => new Raycaster(new Vector3(x,y,z-55), new Vector3(0,0,1), 0, 110).intersectObject(model)
  expect(hits(2)).toHaveLength(0)
  expect(hits(9).length).toBeGreaterThan(0)
})

it('keeps the curved roof outside the track and above the west seating', () => {
  const stand = building('west-stand')
  for (const [x, z] of stand.footprint!) {
    expect(x).toBeLessThan(-16)
    expect(Math.hypot(x+16, Math.max(0, Math.abs(z-872)-56))).toBeGreaterThan(75)
  }
  const roof = westArchitecture(stand, false, true)!
  roof.updateMatrixWorld(true)
  for (const [x,z] of [[-105,872],[-79,753],[-79,991]]) {
    const ray = new Raycaster(new Vector3(x,20,z), new Vector3(0,-1,0), 0, 7)
    expect(ray.intersectObject(roof).length).toBeGreaterThan(0)
  }
})

it('keeps the centre and edges of west roads off buildings and off the river except at two bridges', () => {
  const blocks = data.buildings.filter(b => b.west).flatMap(groundRings)
  const water = data.waters.find(w => w.id === 'river-west-dorm')!.footprint!
  const crossings = new Set<string>()
  const clashes = new Set<string>()
  for (const road of getDisplayRoads(campusStreets(data), { showCanals:false })) {
    for (let i = 1; i < road.points.length; i++) {
      const [x,z] = road.points[i-1], [endX,endZ] = road.points[i]
      if (Math.min(x,endX) > 100 || Math.max(z,endZ) < 430) continue
      const dx = endX-x, dz = endZ-z, length = Math.hypot(dx,dz)
      for (let j = 0; j <= Math.ceil(length); j++) {
        const t = j / Math.ceil(length)
        for (const side of [-.5,0,.5]) {
          const d = side * road.width / length
          const p: WorldPoint = [x+t*dx-d*dz, z+t*dz+d*dx]
          if (blocks.some(ring => inside(p,ring))) clashes.add(road.id)
          if (inside(p,water)) {
            if (dz !== 0) clashes.add(road.id)
            road.sourceIds?.forEach(id => crossings.add(id))
          }
        }
      }
    }
  }
  expect([...clashes]).toEqual([])
  expect([...crossings].sort()).toEqual(['walk-west-dorm-cross','west-market'])
})
