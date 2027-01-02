import * as THREE from 'three'
import { doubleHeightHalls } from '../data/teachingCourts'
import type { Vec2 } from './geo'
import type { IndoorLabelSpec, ResolvedIndoorFloorPlan } from './indoorModel'

// Keep a single picking surface per room. The steps, desks and parking
// stripes are illustrative furniture, not extra POIs or route segments.
export function lectureCutaway(plan: ResolvedIndoorFloorPlan, labels: IndoorLabelSpec[], dark: boolean) {
  const { building, level, elevationY } = plan
  const court = building.court!
  const garden = court.garden!
  const matrices: THREE.Matrix4[] = []
  const colors: string[] = []
  const floor = dark ? '#435566' : '#bfd2ce'
  const wood = dark ? '#c18e53' : '#a56837'
  const seat = dark ? '#70c4c2' : '#185962'
  const stripe = dark ? '#95bed4' : '#fffbea'
  const box = (color:string, x:number, y:number, z:number, w:number, h:number, d:number) => {
    matrices.push(new THREE.Matrix4().makeScale(w,h,d).setPosition(x,y+h/2,z))
    colors.push(color)
  }

  function hall(polygon:Vec2[], base:number, tall:boolean, selected:boolean) {
    const [[a,n],,[b,s]] = polygon
    const z = (n+s)/2
    const step = (b-a-9)/10
    const depth = (s-n-5)/2
    box(seat,a+1.3,base,z,.37,2.7,s-n-4)
    box(wood,a+4,base,z,1.8,1.5,5)
    for (let i=0; i<10; i++) {
      const x = a+7+step*(i+.5)
      const rise = .24+i*(tall ? .55 : .29)
      box(selected ? '#eeb872' : floor,x,base,z,step,rise,s-n-2)
      for (const sign of [-1,1]) {
        const row = z+sign*(depth/2+1)
        box(wood,x-step*.22,base+rise+.89,row,step*.35,.19,depth)
        for (let j=0;j<4;j++) {
          const pos = row+depth*(j-1.5)/4
          box(seat,x+step*.19,base+rise+.36,pos,step*.25,.21,depth*.22)
          box(seat,x+step*.29,base+rise+.54,pos,.17,.52,depth*.22)
        }
      }
    }
  }

  if (!level) {
    const [[a,n],,[b,s]] = plan.rooms[0].polygon
    const z = court.axis
    const base = elevationY+.19
    box(dark ? '#293c49' : '#718185',(a+b)/2,base,z,b-a-1,.08,s-n-1)
    for (const sign of [-1,1]) {
      for (let i=0;i<=20;i++) box(stripe,a+4+i*(b-a-8)/20,base+.1,z+sign*21,.21,.05,12)
      for (let i=0;i<=10;i++) {
        const x = a+2+i*(b-a-4)/10
        for (const offset of [11.6,31]) {
          box(floor,x,base,z+sign*offset,1.36,3.5,1.36)
          box('#dfa537',x,base+1.4,z+sign*offset,1.49,.69,1.49)
        }
        box('#edd285',x,base+.1,z+sign*6,5,.06,.25)
      }
    }
  } else {
    const gardenY = plan.lowerSlabs[1]?.y ?? elevationY
    const [[a,n],,[b,s]] = garden
    const center = (a+b)/2
    box(floor,center,gardenY,court.axis,b-a,.55,s-n)
    box(dark ? '#335b48' : '#7fa86c',center,gardenY+.55,court.axis,b-a-1.2,.23,s-n-1.2)
    for (const sign of [-1,1]) {
      for (let i=0;i<9;i++) box('#356547',a+5+11*i,gardenY+.77,court.axis+sign*9,5.7,1.3,2.5)
    }
    if (level === 1) {
      labels.push({ id:'c5-garden', kind:'atrium', text:'车库顶花池', picked:false,
        worldPosition:[center,gardenY+1,court.axis], spanMeters:b-a })
    }
    for (const r of plan.rooms) hall(r.polygon,elevationY+.19,doubleHeightHalls.has(r.id),r.picked)
    if (level === 2) {
      // Visible one storey below, not a duplicate classroom on this floor.
      for (const r of building.floors?.find(f=>f.level===1)?.rooms ?? []) {
        if (!r.polygon || !doubleHeightHalls.has(r.id)) continue
        hall(r.polygon,gardenY+.19,true,false)
        const [[x,z],,[u,v]] = r.polygon
        labels.push({id:'void-'+r.id, kind:'atrium', text:'下方 '+r.name.split(' ')[0], picked:false,
          worldPosition:[(x+u)/2,elevationY,(z+v)/2],spanMeters:u-x})
      }
    }
  }
  const parts = new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({
    roughness:.82, color:dark ? '#bdd6ed' : '#ffffff',
  }),matrices.length)
  matrices.forEach((m,i) => {
    parts.setMatrixAt(i,m)
    parts.setColorAt(i,new THREE.Color(colors[i]))
  })
  parts.userData.role = level ? 'lecture-tiers' : 'garage-bays'
  return parts
}
