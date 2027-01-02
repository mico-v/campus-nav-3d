import { readFileSync } from 'node:fs'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { describe, expect, it } from 'vitest'
import { Group, Raycaster, Vector3 } from 'three'
import { configureDetail, displayDetail, surveyLandmarks } from '../src/scene/shihu-detail'
import { exterior } from '../src/data/shihu'
import { buildWaters } from '../src/scene/builders'
import { loadMapCampus } from '../src/map-campus'
import dims from '../src/data/teaching-courts.json'
import { indoorDraft } from '../src/navigation/indoor-route'
import { planRoute } from '../src/navigation/route'
import { pointInWorldPolygon as inside, type WorldPoint } from '../src/scene/displayRules'
import { buildIndoorCutaway, resolveIndoorFloorPlan } from '../src/scene/indoorModel'
import { buildingFields } from '../src/ui/detail-fields'
import { teachingShell } from '../src/scene/teachingCourts'

const { data } = await loadMapCampus('shihu')
const index = (id: string) => data.buildings.findIndex(b => b.id === id)
const group = dims.blocks.map(({id}) => data.buildings[index(id)])
const shells = group.map(b => teachingShell(b,false)!)
shells.forEach(shell => shell.updateMatrixWorld(true))
const hits = (x:number, z:number, y:number, distance:number) =>
  new Raycaster(new Vector3(x,y,z),new Vector3(0,-1,0),0,distance).intersectObjects(shells)

describe('C4–C6 合院', () => {
  it('keeps six parallel bars, two open courts and one raised garden and a continuous eastern gallery at all shared levels', () => {
    expect(group.flatMap(b => b.court!.wings)).toHaveLength(6)
    for (const b of group) {
      const [x,z] = b.position
      expect(hits(x,z,50,39)).toHaveLength(0)
      expect(hits(x,z,50,48).length > 0).toBe(!!b.court!.garden)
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

  it('recesses upper entry galleries without adding a western inter-building link', () => {
    for (const b of group) {
      const z = b.position[1]
      for (const x of [dims.west+1, dims.west+6, dims.west+11]) {
        for (const dz of [-11,0,11]) {
          expect(hits(x,z+dz,50,49)).toHaveLength(0)
          expect(inside([x,z+dz],b.footprint!)).toBe(false)
        }
      }
      const gallery = b.court!.overhead
      expect(!!gallery).toBe(b.court!.code !== 'C4')
      if (gallery) {
        const x = (gallery[0][0]+gallery[1][0])/2
        expect(hits(x,z,6,5)).toHaveLength(0)
        // The garage floor extends under C5's bridge. C6 opens to paving.
        expect(inside([x,z],b.footprint!)).toBe(!!b.court!.garden)
        for (const f of b.floors!.slice(1)) {
          expect(hits(x,z,dims.storey*f.level+2,2).length).toBeGreaterThan(0)
          expect(inside([x,z],f.footprint!)).toBe(true)
          expect(f.openings!.some(ring => inside(b.position,ring))).toBe(!b.court!.garden || f.level > 1)
        }
      }
      for (const dz of [-44,44]) {
        expect(hits(109,z+dz,50,49)).toHaveLength(0)
        expect(hits(238,z+dz,50,31)).toHaveLength(0)
      }
      for (const f of b.floors!) {
        expect(inside([dims.west+5,z],f.footprint!)).toBe(false)
        expect(inside([dims.east-5,z],f.footprint!)).toBe(true)
      }
    }
  })

  it('models the C5 garage, garden, lecture tiers and two double-height openings separately', () => {
    const b = group[1]
    expect(planRoute(data,index('place-02'),index(b.id)).route?.geometry.at(-1)).toEqual(b.court!.approach)
    const [garage, second, third] = b.floors!
    expect(buildingFields(data,b)).toMatchObject({entrance:'步行入口待核验',entranceLevel:null})
    expect(garage.rooms?.map(r => r.id)).toEqual(['c5-garage'])
    expect(second.rooms).toHaveLength(5)
    expect(third.rooms).toHaveLength(3)
    expect(b.floors!.every(f => !f.portals?.length)).toBe(true)
    expect(data.connectors?.some(c => c.from.building === b.id || c.to.building === b.id)).toBe(false)
    expect(data.pois.filter(p => /^c5-10/.test(p.id))).toEqual([])
    for (const f of b.floors!) {
      const plan = resolveIndoorFloorPlan(data,index(b.id),f.level)!
      const cutaway = buildIndoorCutaway(plan)
      expect(cutaway.roomMeshes.filter(m=>m.userData.role==='indoor-room')).toHaveLength(f.rooms!.length)
      expect(cutaway.group.children.some(c => c.userData.role === (f.level ? 'lecture-tiers' : 'garage-bays'))).toBe(true)
      if (f.level) expect(plan.openings.some(r => inside([238,265],r))).toBe(true)
    }
    for (const r of second.rooms!) {
      const [[x,z],,[u,v]] = r.polygon!
      const center: WorldPoint = [(x+u)/2,(z+v)/2]
      const tall = ['c5-202','c5-204'].includes(r.id)
      expect(third.openings!.some(p=>inside(center,p))).toBe(tall)
      expect(third.rooms!.some(r=>inside(center,r.polygon!))).toBe(!tall)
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
        expect(plan.plate).toEqual(f.footprint)
        expect(plan.openings).toEqual(f.openings)
        expect(plan.lowerSlabs).toHaveLength(f.level)
        for (const lower of plan.lowerSlabs) {
          expect(inside([dims.west+5,b.position[1]],lower.plate)).toBe(false)
        }
        for (const core of plan.cores) expect(inside(core.at,b.court!.void)).toBe(false)
        for (const room of f.rooms!) {
          const legs = indoorDraft(data,b,room.name)
          if (b.court!.garden) {
            expect(legs,room.name).toEqual([])
            continue
          }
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

describe('实拍模型与远景切换', () => {
  it('checks the exported Blender gallery heights, sightline and gap against the public map', async () => {
    const loader = new GLTFLoader()
    const models = await Promise.all(group.map(async b => {
      const bytes = readFileSync('public/models/shihu/courts/'+b.court!.code.toLowerCase()+'.glb')
      const {scene} = await loader.parseAsync(new Uint8Array(bytes).buffer,'')
      scene.position.set(b.position[0],0,b.position[1])
      scene.updateMatrixWorld(true)
      return scene
    }))
    for (const [i,b] of group.entries()) {
      const z = b.position[1]
      const sightline = new Raycaster(new Vector3(55,3,z),new Vector3(1,0,0),0,168)
      expect(sightline.intersectObjects(models)).toHaveLength(0)
      const down = new Raycaster(new Vector3(106,50,z),new Vector3(0,-1,0),0,48)
      const heights = down.intersectObjects(models).map(hit => hit.point.y)
      for (let j=1;j<=dims.blocks[i].levels;j++) {
        expect(heights.some(y => Math.abs(y-j*dims.storey)<.7)).toBe(!!b.court!.overhead)
      }
    }
    for (const z of [220,310]) {
      const down = new Raycaster(new Vector3(238,50,z),new Vector3(0,-1,0))
      expect(down.intersectObjects(models)[0].point.y).toBeCloseTo(dims.sharedLevels*dims.storey+.51,1)
      down.ray.origin.x = 106
      expect(down.intersectObjects(models)).toHaveLength(0)
    }
  })

  it('has two separate stair landings with no continuous slab on either side of the narrow C5 bridge', async () => {
    const raw = readFileSync('public/models/shihu/courts/deck.glb')
    const {scene} = await new GLTFLoader().parseAsync(new Uint8Array(raw).buffer,'')
    const [x,z] = dims.landmarks.find(l=>l.code==='deck')!.center
    scene.position.set(x,0,z)
    scene.updateMatrixWorld(true)
    const section = (axis:number) => new Raycaster(new Vector3(x,50,axis),new Vector3(0,-1,0),0,46)
      .intersectObject(scene).map(hit=>hit.point.y)
    for (const axis of [188,278,355]) {
      expect(section(axis).some(y=>Math.abs(y-dims.storey)<.6)).toBe(true)
    }
    // Tree crowns overhang the court. Only test structural surfaces at deck height.
    for (const axis of [224,245,266,291,308,330]) {
      expect(section(axis).filter(y=>Math.abs(y-dims.storey)<1)).toEqual([])
    }
  })

  it('replaces the matched public shells only after their complete models arrive', () => {
    for (const item of dims.frontages) {
      const b = data.buildings[index(item.id)]
      const mesh = new Group()
      const shell = new Group()
      mesh.add(shell)
      configureDetail(mesh,exterior(b),exterior(b)!==b)
      expect(mesh.userData.detailFile,item.code).toBe('shihu/courts/'+item.code.toLowerCase())
      displayDetail(mesh,2)
      expect(shell.visible).toBe(true)
      const glb = new Group()
      glb.name = 'campus-detail'
      mesh.add(glb)
      for (const lod of [2,1,0,1]) {
        displayDetail(mesh,lod)
        expect(shell.visible).toBe(lod===0)
        expect(glb.visible).toBe(lod>0)
      }
    }
  })

  it('replaces only the avenue bridge rails and leaves the deck in place', () => {
    const root = new Group()
    root.add(...buildWaters(data))
    const groups = surveyLandmarks(root,true,true)
    expect(groups.map(g=>g.userData.detailFile)).toEqual(['shihu/courts/deck','shihu/courts/bridge'])
    expect(groups[1].children.map(c=>c.userData.role)).toEqual(['bridge-rail','bridge-rail','bridge-post'])
  })
})
