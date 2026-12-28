import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Building } from '../data/campusData'
import { groundRings, standEdge, standStrip } from '../data/shihuWest'
import { extrudeFootprint, type Vec2 } from './geo'
import { LAYER } from './theme'

// One pickable object for all the wings of a building. Boxes share one draw
// call, curved tiers are batched by colour. Coordinates are in the map plane.
export function westArchitecture(b: Building, selected: boolean, dark: boolean) {
  const plan = b.west
  if (!plan || plan.kind==='residence' || plan.kind==='annex') return
  const [cx,cz] = b.position
  const group = new THREE.Group()
  group.position.set(cx,LAYER.building,cz)
  const cream = selected ? '#bce6d9' : '#f3e8d5'
  const brick = selected ? '#31988a' : '#b46547'
  const steel = '#355764', glass = dark ? '#f0c37f' : '#478099'
  const white = '#faf6e8', cap = selected ? '#60c5b2' : '#477781'
  const transforms: THREE.Matrix4[] = [], colours: string[] = []
  const material = (colour:string) => new THREE.MeshStandardMaterial({
    color:new THREE.Color(colour).multiplyScalar(dark ? .56 : 1), roughness:.74,
  })
  function box(x:number,z:number,y:number,w:number,d:number,h:number,colour:string,rotation=0,tilt=0) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0,rotation,tilt,'YXZ'))
    m.scale(new THREE.Vector3(w,h,d))
    m.setPosition(x-cx,y,z-cz)
    transforms.push(m)
    colours.push(colour)
  }

  if (plan.kind==='arcade') {
    const [x,top] = b.footprint![0], [a] = b.footprint![1]
    const bottom=b.footprint![6][1], sign=Math.sign(a-x)
    const [left,north]=plan.lobby[0], [right,south]=plan.lobby[2]
    const mid = (left+right)/2
    // Continuous colonnade beside the four wings, with a raised glazed lobby.
    box((a+x)/2,cz,.18,10,bottom-top,.36,cream)
    box((a+x)/2,cz,4.7,11,bottom-top,.6,cap)
    for (const col of [x+sign,a-sign]) {
      for(let j=0;j<=16;j++) {
        const z=top+j*(bottom-top)/16
        if(z<north || z>south) box(col,z,2.4,.8,.8,4.8,brick)
      }
      box(col,cz,4.15,.7,bottom-top,.65,cream)
    }
    box(mid,cz,3,19,south-north,6,glass)
    box(mid,cz,6.45,21,28,1,cream)
    box(mid,cz,7.1,18,25,.45,cap)
    const front=x+sign*19
    for(let i=-3;i<=3;i++) box(front,cz+i*4,3,1,.5,6,steel)
    box(front+sign*2,cz,4,5,11,.55,brick)
    box(front+sign*2,cz,.24,5,10,.48,cream)
  }
  if (plan.kind==='dining') {
    for (const wing of groundRings(b)) {
      const [l,t]=wing[0], [r,u]=wing[2], x=(l+r)/2, z=(t+u)/2
      const w=r-l,d=u-t
      box(x,z,6.4,w,d,12.8,brick)
      for(const y of [3.55,9.9]) {
        for(const edge of [t,u]) box(x,edge,y,w-3,.45,4.25,glass)
        for(const edge of [l,r]) box(edge,z,y,.45,d-3,4.25,glass)
      }
      for(const edge of [t,u]) {
        const count=Math.round((w-3)/6)
        for(let i=0;i<=count;i++) box(l+1.5+i*(w-3)/count,edge,6.5,.65,1.25,13,cream)
        box(x,edge,5.7,w*.38,7,.7,brick)
      }
      for(const edge of [l,r]) {
        for(let i=0;i<=11;i++) box(edge,t+2+i*(d-4)/11,6.5,1,.68,13,cream)
      }
      box(x,z,6.55,w+2,d+2,.85,cream)
      box(x,z,13,w+2.8,d+2.8,1,cream)
      box(x,z,13.6,w-1.5,d-1.5,.4,cap)
      for(let s=l+10;s<r-6;s+=17) {
        box(s,z,14.2,8,32,.8,steel)
        for(let j=-2;j<=2;j++) box(s,z+j*6,14.72,7,5,.36,'#83afbc')
      }
    }
    const [l,t]=plan.link[0], [r,u]=plan.link[2]
    const x=(r+l)/2,z=(t+u)/2
    // The whole span is clear below the second floor. No plinth or columns
    // are placed in the pedestrian passage.
    box(x,z,6.6,r-l,u-t,.95,steel)
    box(x,z,9.95,r-l,u-t,5.8,glass)
    for(const edge of [t,u]) {
      for(let j=0;j<=8;j++) box(l+(r-l)*j/8,edge,10,.47,.7,6,cream)
      box(x,edge,7,r-l,1,1.1,brick)
    }
    box(x,z,13,r-l,u-t+2,.85,white)
    box(x,z,13.55,r-l-1,u-t,.4,cap)
  }
  if (plan.kind==='stand') {
    const curves = new Map<string,THREE.BufferGeometry[]>()
    function section(ring:Vec2[],bottom:number,h:number,colour:string) {
      const parts = curves.get(colour) ?? []
      parts.push(extrudeFootprint(ring,b.position,h).translate(0,bottom,0))
      curves.set(colour,parts)
    }
    // The west side rises away from the playing field. A stepped rake,
    // coloured benches, a rear aisle and an overhanging ribbed canopy.
    for(let j=0;j<9;j++) {
      const r=78+j*2
      section(standStrip(r,r+2),0,1+j*.87,j%2 ? '#b8c5c4' : '#ced5d2')
      section(standStrip(r+.55,r+1.65),1+j*.87,.5,j%3===0?brick:'#468998')
    }
    section(standStrip(96,101),0,8,cream)
    section(standStrip(100,101),8,1.6,steel)
    section(standStrip(77,102),15.1,.65,white)
    section(standStrip(77,78),14.6,.65,cap)
    section(standStrip(101,102),14.55,.65,cap)
    for (const [colour,parts] of curves) {
      const mesh=new THREE.Mesh(mergeGeometries(parts),material(colour))
      mesh.userData.role='building-body'
      group.add(mesh)
      parts.forEach(p=>p.dispose())
    }
    const supports = standEdge(99)
    supports.splice(13,0,...Array.from({length:7},(_,i):Vec2=>[-115,830+i*14]))
    for(const [x,z] of supports) {
      const angle = Math.atan2(z-THREE.MathUtils.clamp(z,816,928),-16-x)
      const support=(r:number,y:number,length:number,height:number,colour:string,tilt=0) =>
        box(x+r*Math.cos(angle),z-r*Math.sin(angle),y,length,.68,height,colour,angle,tilt)
      support(0,11.6,1,7.2,steel)
      support(6,12.5,12.8,.6,steel,.34)
      support(10,14.7,24,.66,cap)
      support(10,15.85,24,.24,'#96acb4')
    }
  }
  const batch=new THREE.InstancedMesh(new THREE.BoxGeometry(),material('#ffffff'),colours.length)
  const colour = new THREE.Color()
  transforms.forEach((m,i)=>{
    batch.setMatrixAt(i,m)
    batch.setColorAt(i,colour.set(colours[i]))
  })
  batch.userData.role='building-body'
  group.add(batch)
  return group
}
