import { describe, expect, it } from 'vitest'
import { Raycaster, Vector3 } from 'three'
import { loadMapCampus } from '../src/map-campus'
import dims from '../src/data/teaching-courts.json'
import { indoorDraft } from '../src/navigation/indoor-route'
import { planRoute } from '../src/navigation/route'
import { pointInWorldPolygon as inside, type WorldPoint } from '../src/scene/displayRules'
import { resolveIndoorFloorPlan } from '../src/scene/indoorModel'
import { teachingShell } from '../src/scene/teachingCourts'

const { data } = await loadMapCampus('shihu')
const index = (id: string) => data.buildings.findIndex(b => b.id === id)
const group = dims.blocks.map(({id}) => data.buildings[index(id)])
const shells = group.map(b => teachingShell(b,false)!)
shells.forEach(shell => shell.updateMatrixWorld(true))
const hits = (x:number, z:number, y:number, distance:number) =>
  new Raycaster(new Vector3(x,y,z),new Vector3(0,-1,0),0,distance).intersectObjects(shells)

describe('C4–C6 合院', () => {
  it('keeps six parallel bars, three open courts and a continuous eastern gallery at all shared levels', () => {
    expect(group.flatMap(b => b.court!.wings)).toHaveLength(6)
    for (const b of group) {
      const [x,z] = b.position
      expect(hits(x,z,50,48)).toHaveLength(0)
      for (const sign of [-1,1]) {
        expect(hits(x,z+sign*27,50,46).length).toBeGreaterThan(0)
        for (let level=1; level < b.floors!.length; level++) {
          expect(hits(x,z+sign*16,level*dims.storey+2,2).length).toBeGreaterThan(0)
        }
      }
    }
    for (let i=1; i<group.length; i++) {
      const above = group[i-1].court!, below = group[i].court!
      expect(above.spine.slice(2).reverse()).toEqual(below.spine.slice(0,2))
      for (const z of [above.spine[2][1]-1,below.spine[0][1]+1]) {
        for (let level=0; level<=dims.sharedLevels; level++) {
          expect(hits(dims.east-5,z,level*dims.storey+2,2).length).toBeGreaterThan(0)
        }
      }
    }
  })

  it('leaves all six west ends separate at every height, including the roof', () => {
    for (const b of group) {
      const z = b.position[1]
      for (const x of [dims.west+1, dims.west+6, dims.west+11]) {
        for (const dz of [-11,0,11]) {
          expect(hits(x,z+dz,50,49)).toHaveLength(0)
          expect(inside([x,z+dz],b.footprint!)).toBe(false)
        }
      }
      for (const f of b.floors!) {
        expect(inside([dims.west+5,z],f.footprint!)).toBe(false)
        expect(inside([dims.east-5,z],f.footprint!)).toBe(true)
      }
    }
  })

  it('aligns the gate avenue with the open west passage of C6 and connects its southern path', () => {
    const c6 = group[2]
    const path = planRoute(data,index('place-02'),index(c6.id)).route!.geometry
    for (const [,z] of path) expect(z).toBeCloseTo(c6.position[1],2)
    expect(path.at(-1)).toEqual(c6.court!.approach)
    const ray = new Raycaster(new Vector3(55,3,c6.position[1]),new Vector3(1,0,0),0,170)
    expect(ray.intersectObjects(shells)).toHaveLength(0)
    const south = planRoute(data,index(c6.id),index('add-m1-08')).route!.geometry
    expect(south.every(p => p[1]>=c6.position[1])).toBe(true)
  })

  it('keeps draft stairs, balcony paths and inward doors on the slab on every floor', () => {
    for (const b of group) {
      for (const f of b.floors!) {
        const plan = resolveIndoorFloorPlan(data,index(b.id),f.level)!
        expect(plan.plate).toEqual(b.footprint)
        expect(plan.lowerSlabs).toHaveLength(f.level)
        for (const lower of plan.lowerSlabs) {
          expect(inside([dims.west+5,b.position[1]],lower.plate)).toBe(false)
        }
        for (const core of plan.cores) expect(inside(core.at,b.court!.void)).toBe(false)
        for (const room of f.rooms!) {
          const legs = indoorDraft(data,b,room.name)
          expect(legs,room.name).toHaveLength(f.level+1)
          for (const {points} of legs) {
            for (let i=1;i<points.length;i++) {
              const [x,z] = points[i-1], [u,v] = points[i]
              for (let j=0;j<=10;j++) {
                const p: WorldPoint = [x+(u-x)*j/10,z+(v-z)*j/10]
                expect(inside(p,b.court!.void)).toBe(false)
                expect(inside(p,b.footprint!)).toBe(true)
              }
            }
          }
        }
      }
    }
  })
})
