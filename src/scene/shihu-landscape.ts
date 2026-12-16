import * as THREE from 'three'
import type { CampusData, Building } from '../data/campusData'
import { exterior, pointOnly } from '../data/shihu'
import { sportsPlans } from '../data/shihuSports'
import { buildingPolygon, pointInWorldPolygon, polygonExtent, waterPolygon, type WorldPoint } from './displayRules'

// Illustrative massing for the public viewer only. Never alter room elevations,
// dimensions in the pack, or the coordinates used by the walking graph.
export function skyline(b: Building): Building {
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

// Deterministic street planting with exclusions for paths, buildings, pitches,
// water and the canopy of existing trees. It never creates walkable edges.
export function gardens(data: CampusData) {
  const lots = data.buildings.filter(b=>!pointOnly(b)).map(b=>buildingPolygon(exterior(b)))
  const fields = sportsPlans(data.fields)
  const exclusions = [...lots,...data.waters.map(waterPolygon),
    ...data.fields.map(f=>fields.get(f.id)?.areas[0].points ?? f.footprint ?? [])]
    .filter(p=>p.length>=3).map(ring=>({ring,...polygonExtent(ring)}))
  const paths = data.roads.flatMap(r=>r.points.slice(1).map((p,i)=>({
    a:r.points[i],b:p,margin:r.width/2+6,
  })))
  const trees = [...data.trees]
  function plant(x: number, z: number) {
    const p: WorldPoint = [x,z]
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
