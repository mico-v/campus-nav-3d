import * as THREE from 'three'
import type { Building } from '../data/campusData'
import type { Vec2 } from './geo'
import { pointInWorldPolygon } from './displayRules'

// Rotate with the actual eaves. Bounding-box roofs leave large overhangs on
// the oblique Tianping dorms. Reject trapezoids and non-orthogonal quads.
export function roofAxes(points: Vec2[]) {
  if (points.length !== 4) return
  const edges = points.map(([x,z],i) => {
    const [u,v] = points[(i+1)%4]
    return { x:u-x, z:v-z, length: Math.hypot(u-x,v-z) }
  })
  if (edges.some((e,i) => {
    const n = edges[(i+1)%4]
    return e.length < 3 || Math.abs(e.x*n.x+e.z*n.z) > .008*e.length*n.length
  })) return
  const [a,b] = edges
  const long = a.length >= b.length ? a : b
  const depth = Math.min(a.length,b.length)+2.2
  return { width:long.length+2.2, depth, angle:-Math.atan2(long.z,long.x),
    rise:Math.min(6.4,Math.max(2.4,depth*.15)) }
}

const up = new THREE.Vector3(0,1,0)
const east = new THREE.Vector3(1,0,0)

// One instanced batch per shell, so floor cutaways and distant LOD can
// hide all the additional geometry together. No new navigation entrances.
export function architecturalRelief(b: Building, dark: boolean) {
  const ring = b.footprint
  if (!ring || b.height < 8 || b.category === 'gate' || b.category === 'landscape') return
  const [cx,cz] = b.position
  const h = b.height
  const dorm = b.category === 'dorm'
  const floors = b.floors?.filter(f=>f.level>=0).length || Math.min(9,Math.max(1,Math.round(h/(dorm?3.8:4.3))))
  const storey = (h-1.4)/floors
  const colors: string[] = []
  const transforms: THREE.Matrix4[] = []
  const brick = dorm ? '#af6650' : b.category === 'canteen' ? '#b56739' : '#956045'
  const stone = '#f4e4cd', iron = '#354954', glass = '#326178'
  const yaw = new THREE.Quaternion()
  const pitch = new THREE.Quaternion()
  function block(x:number,z:number,y:number,w:number,d:number,height:number,angle:number,tint:string,tilt=0) {
    yaw.setFromAxisAngle(up,angle).multiply(pitch.setFromAxisAngle(east,tilt))
    transforms.push(new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),yaw,new THREE.Vector3(w,height,d)))
    colors.push(tint)
  }
  const winding = Math.sign(ring.reduce((sum,[x,z],i)=>{
    const [u,v] = ring[(i+1)%ring.length]
    return sum+x*v-z*u
  },0))
  const pitched = (dorm || b.category==='canteen') && roofAxes(ring)
  if (pitched) {
    const {width,depth,rise,angle} = pitched
    const midX = (ring[0][0]+ring[2][0])/2-cx
    const midZ = (ring[0][1]+ring[2][1])/2-cz
    block(midX,midZ,h+rise+.24,width+.25,.64,.44,angle,iron)
    const run = Math.hypot(depth/2,rise)
    for (const side of [-1,1]) {
      const shift = side*depth/4
      const tilt = side*Math.atan2(rise,depth/2)
      for (let s=-width/2+.6; s<width/2; s+=4.2) {
        block(midX+Math.cos(angle)*s+Math.sin(angle)*shift,
          midZ-Math.sin(angle)*s+Math.cos(angle)*shift,h+rise/2+.17,.19,run,.16,angle,'#884d3b',tilt)
      }
    }
  }
  for (let i=0;i<ring.length;i++) {
    const [x,z] = ring[i], [u,v] = ring[(i+1)%ring.length]
    const len = Math.hypot(u-x,v-z)
    if (len < 9) continue
    const along = (u-x)/len, across = (v-z)/len
    const angle = -Math.atan2(across,along)
    const bay = (s:number,out:number,y:number,w:number,d:number,height:number,tint:string) =>
      block(x-cx+s*along+out*across*winding,z-cz+s*across-out*along*winding,y,w,d,height,angle,tint)
    bay(len/2,.42,h-.5,len+.54,.95,.44,iron)
    if (len < 20) continue
    // Stacked, recessed loggias on the long walls. Keep the ground floor open.
    if (dorm && (!pitched || len > (pitched.width+pitched.depth)/2-2.2)) {
      const n = Math.max(2,Math.floor((len-3)/6.8))
      const span = len/n
      for (let k=0;k<=n;k++) {
        const at = THREE.MathUtils.clamp(k*span,.45,len-.45)
        bay(at,.74,h/2,k%3===0?1.05:.43,1.85,h,k%3===0?brick:stone)
      }
      for (let f=1;f<floors;f++) {
        const y = 1.1+storey*f
        bay(len/2,1,y,len,2.15,.28,stone)
        bay(len/2,1.88,y+.62,len,.15,.94,glass)
        bay(len/2,1.88,y+1.14,len,.22,.12,iron)
        for(let k=0;k<=n;k++) bay(k*span,1.93,y+.6,.13,.21,1.18,iron)
      }
    } else if (len >= 28) {
      // Sun screens and stone piers follow each return of an irregular wing.
      const n = Math.max(2,Math.floor((len-3)/8.5))
      for(let k=0;k<=n;k++) {
        const at = THREE.MathUtils.clamp(k*len/n,.75,len-.75)
        bay(at,.42,h/2,k%3===0?1.32:.55,1.02,h,k%3===0?brick:stone)
      }
      for (let f=1;f<floors;f++) bay(len/2,.8,1.1+storey*f-.34,len,.95,.17,iron)
      if (len>54 && !pitched) {
        const at = len*.33
        const safe = [-7,0,7].every(s=>[-10,-5,-1].every(t=>pointInWorldPolygon(
          [x+(at+s)*along+t*across*winding,z+(at+s)*across-t*along*winding],ring)))
        if (safe) {
          bay(at,-5,h+1.7,13,9,3.4,stone)
          bay(at,-5,h+3.55,14,10,.42,iron)
          for(let j=-2;j<=2;j++) bay(at+j*2.3,-5,h+3.94,2,7,.37,glass)
          bay(at,-.42,h+1.7,10,.3,1.55,iron)
        }
      }
    }
  }
  if (!colors.length) return
  const batch = new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({
    color: dark ? '#8191a7' : '#ffffff', roughness:.78,
  }),colors.length)
  const color = new THREE.Color()
  transforms.forEach((matrix,i)=>{
    batch.setMatrixAt(i,matrix)
    batch.setColorAt(i,color.set(colors[i]))
  })
  batch.userData.role = 'building-relief'
  batch.receiveShadow = true
  batch.raycast = () => {} // the shell behind the fins owns selection
  return batch
}
