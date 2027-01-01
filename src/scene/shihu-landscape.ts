import * as THREE from 'three'
import type { CampusData, Building } from '../data/campusData'
import { exterior, pointOnly } from '../data/shihu'
import courts from '../data/teaching-courts.json'
import { sportsPlans } from '../data/shihuSports'
import { buildingPolygon, pointInWorldPolygon, polygonExtent, waterPolygon, type WorldPoint } from './displayRules'

// Illustrative massing for the public viewer only. Never alter room elevations,
// dimensions in the pack, or the coordinates used by the walking graph.
export function skyline(b: Building): Building {
  if (b.court || b.surveyCode) return b
  if (b.west) {
    // Only the parcel station has a recorded floor. Its dorm has the same
    // exterior storeys as the other wings.
    return b.west.kind==='residence' ? {...b,floors:undefined} : b
  }
  if (b.category === 'gate' || b.category === 'landscape' || b.id.startsWith('add-m1-')) return b
  const height = b.category === 'library' ? b.height*1.72
    : b.category === 'sports' ? b.height*2.25
    : b.height * (b.height < 18 ? 1.6 : 1.18)
  return { ...b, height, color: undefined }
}

function segmentDistance([x,z]: WorldPoint,[a,b]: WorldPoint,[u,v]: WorldPoint) {
  const t = THREE.MathUtils.clamp(((x-a)*(u-a)+(z-b)*(v-b))/((u-a)**2+(v-b)**2 || 1),0,1)
  return Math.hypot(x-a-t*(u-a),z-b-t*(v-b))
}

// The surveyed exterior and the schematic floor plates can have different
// outlines. Keep decorations out of the space used by every cutaway.
function indoorPlates(buildings: Building[]) {
  return buildings.flatMap(b => {
    if (b.court) return [b.footprint!, b.court.void]
    if (!b.floors?.length) return []
    const base = buildingPolygon(b)
    return Array.from(new Set(b.floors.map(f => f.footprint?.length && f.footprint.length >= 3 ? f.footprint : base)))
  })
}

// Preserve views through the west approaches and the two deck landings.
// The survey models supply their own planters in this area.
function clearApproach([x,z]: WorldPoint) {
  return (x>244 && x<318 && z>119 && z<405) ||
    (x>36 && x<courts.west && courts.blocks.some(b=>Math.abs(b.axis-z)<17))
}

// Deterministic street planting with exclusions for paths, buildings, pitches,
// water and the canopy of existing trees. It never creates walkable edges.
export function gardens(data: CampusData) {
  const lots = data.buildings.filter(b=>!pointOnly(b)).map(b=>buildingPolygon(exterior(b)))
  const fields = sportsPlans(data.fields)
  const exclusions = [...lots,...indoorPlates(data.buildings),...data.waters.map(waterPolygon),
    ...data.fields.map(f=>fields.get(f.id)?.areas[0].points ?? f.footprint ?? [])]
    .filter(p=>p.length>=3).map(ring=>({ring,...polygonExtent(ring)}))
  const paths = data.roads.flatMap(r=>r.points.slice(1).map((p,i)=>({
    a:r.points[i],b:p,margin:r.width/2+6,
  })))
  // Keep the deck stairs and its elevated spans clear of decorative trees.
  const hasDeck = data.buildings.some(b => b.court)
  const trees = data.trees.filter(p => !hasDeck || !clearApproach(p))
  function plant(x: number, z: number) {
    const p: WorldPoint = [x,z]
    if (hasDeck && clearApproach(p)) return
    if (exclusions.some(o=>x >= o.minX-6 && x<=o.maxX+6 && z>=o.minZ-6 && z<=o.maxZ+6 &&
      (pointInWorldPolygon(p,o.ring) || o.ring.some((a,i)=>segmentDistance(p,a,o.ring[(i+1)%o.ring.length])<6)))) return
    if (paths.some(({a,b,margin})=>segmentDistance(p,a,b)<margin)) return
    if (trees.some(([u,v])=>Math.abs(x-u)<12 && (x-u)**2+(z-v)**2 < 136)) return
    trees.push(p)
  }
  for (const ring of lots) {
    const {minX,maxX,minZ,maxZ} = polygonExtent(ring)
    if (maxX-minX < 45) continue
    for (let x=minX+5;x<maxX;x+=18) {
      if (Math.abs(x-(minX+maxX)/2)<13) continue
      plant(x,maxZ+14)
      plant(x,minZ-13)
    }
    for (let z=minZ+7;z<maxZ;z+=20) {
      plant(minX-13,z)
      plant(maxX+13,z)
    }
  }
  // Small, irregular groves break up the space between the straight rows.
  let seed = 1729
  const random = () => (seed = seed*16807 % 2147483647)/2147483647
  const perimeter = data.zones.find(z=>z.id==='osm-campus-boundary')?.footprint
  if (perimeter) for (let i=0;i<135;i++) {
    const x = random()*2810-540, z = random()*1350-300
    for (let j=0;j<7;j++) {
      const u = x+random()*65, v = z+random()*55
      if (pointInWorldPolygon([u,v],perimeter)) plant(u,v)
    }
  }
  return trees
}

// Low paving aprons follow each facade, including the returns of courtyard buildings.
export function aprons(buildings: Building[], dark: boolean) {
  const pads: THREE.Matrix4[] = []
  for (const b of buildings) {
    if (pointOnly(b) || b.category==='gate' || b.category==='landscape') continue
    const ring = buildingPolygon(exterior(b))
    ring.forEach(([x,z],i)=>{
      const [u,v] = ring[(i+1)%ring.length]
      const len = Math.hypot(u-x,v-z)
      const depth = b.category==='dorm' ? 4 : 7
      const matrix = new THREE.Matrix4().makeRotationY(-Math.atan2(v-z,u-x))
      matrix.scale(new THREE.Vector3(len+depth*1.6,1,depth*2))
      pads.push(matrix.setPosition((x+u)/2,.04,(z+v)/2))
    })
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1,.03,1),
    new THREE.MeshStandardMaterial({color:dark?'#283735':'#d6cdbb',roughness:1}),pads.length)
  pads.forEach((m,i)=>mesh.setMatrixAt(i,m))
  mesh.receiveShadow = true
  return mesh
}

// Decorative streetscape. Sample each side of straight stretches only after
// splitting at junctions. Reserve the full width of intersecting roads.
export function streetscape(data: CampusData, dark: boolean) {
  const lots = [...data.buildings.map(b=>buildingPolygon(exterior(b))),...indoorPlates(data.buildings),...data.waters.map(waterPolygon),
    ...data.fields.map(f=>f.footprint ?? [])].filter(p=>p.length>=3).map(ring=>({ring,...polygonExtent(ring)}))
  const streets = (data.roadNetwork?.segments ?? []).flatMap(seg=>seg.centerline.slice(1).map((end,i)=>({
    start:seg.centerline[i], end, width:seg.width,
  })))
  const hasDeck = data.buildings.some(b => b.court)
  const blocked = (p: WorldPoint) => {
    if (hasDeck && clearApproach(p)) return true
    const [x,z] = p
    return lots.some(l=>x>=l.minX && x<=l.maxX && z>=l.minZ && z<=l.maxZ && pointInWorldPolygon(p,l.ring)) ||
      streets.some(s=>segmentDistance(p,s.start,s.end)<s.width/2+1.2)
  }
  const blocks: THREE.Matrix4[] = [], shrubs: THREE.Matrix4[] = [], lamps: THREE.Matrix4[] = []
  const colors: string[] = []
  let sequence = 0
  for (const {start:[x,z],end:[u,v],width} of streets) {
    const length = Math.hypot(u-x,v-z)
    if (length < 30) continue
    const c = (u-x)/length, s = (v-z)/length
    const rotation = -Math.atan2(s,c)
    for (const side of [-1,1]) {
      const distance = side*(width/2+(width>=6?6.5:3.8))
      const count = Math.floor((length-8)/23)
      for (let k=0;k<count;k++) {
        const along = (k+.5)*length/count
        const a = x+c*along-s*distance, b = z+s*along+c*distance
        if ([-7,0,7].some(t=>blocked([a+t*c,b+t*s]))) continue
        const matrix = (t:number,y:number,w:number,h:number,d:number,out=0) =>
          new THREE.Matrix4().makeRotationY(rotation).scale(new THREE.Vector3(w,h,d))
            .setPosition(a+t*c-s*out*side,y,b+t*s+c*out*side)
        function block(t:number,y:number,w:number,h:number,d:number,tint:string,out=0) {
          blocks.push(matrix(t,y,w,h,d,out))
          colors.push(tint)
        }
        if (++sequence%5===0) {
          // A pair of slatted benches on a paved landing.
          block(0,.12,12,.18,4.8,'#d8cbb0')
          for (const t of [-3,3]) {
            for (const j of [-1,1]) block(t+j*1.42,.55,.38,.85,1.45,'#394454')
            block(t,1,4.3,.28,1.6,'#b2693e')
            block(t,1.65,4.3,1,.2,'#a45b32',.8)
          }
        } else {
          block(0,.32,13,.62,2.8,'#d9d0b3')
          block(0,.68,12.5,.29,2.4,'#485742')
          for(let j=0;j<6;j++) shrubs.push(matrix(j*2-5,1.19,1.39,.88+(j%3)*.22,1.24))
        }
        if (sequence%3===0) {
          block(7,3.9,.27,7.8,.27,'#3c4a50')
          block(7,7.74,.34,.28,2.35,'#344453',-1)
          lamps.push(matrix(7,7.55,.79,.32,1.75,-1.65))
        }
      }
    }
  }
  const group = new THREE.Group()
  function batch(geometry: THREE.BufferGeometry, material: THREE.Material, matrices: THREE.Matrix4[], shades: string[]) {
    const mesh = new THREE.InstancedMesh(geometry,material,matrices.length)
    const color = new THREE.Color()
    matrices.forEach((m,i)=>{
      mesh.setMatrixAt(i,m)
      if (shades.length) mesh.setColorAt(i,color.set(shades[i%shades.length]))
    })
    mesh.receiveShadow = true
    group.add(mesh)
  }
  const surface = () => new THREE.MeshStandardMaterial({color:dark?'#8095ae':'#ffffff',roughness:1})
  batch(new THREE.BoxGeometry(),surface(),blocks,colors)
  batch(new THREE.IcosahedronGeometry(1,0),surface(),shrubs,['#497646','#70984b','#84a840','#638d4e','#44714a'])
  batch(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({color:dark?'#ffd475':'#fff2c9'}),lamps,[])
  return group
}
