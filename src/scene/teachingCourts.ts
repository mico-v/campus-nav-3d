import * as THREE from 'three'
import type { Building } from '../data/campusData'
import dims from '../data/teaching-courts.json'
import { LAYER } from './theme'

// Low-detail counterpart of the Blender buildings. Also used if a GLB is unavailable.
export function teachingShell(b: Building, dark: boolean) {
  const court = b.court
  if (!court) return
  const [cx,cz] = b.position
  const { storey, halfDepth, endDepth, balconyDepth, courtRadius, sharedLevels } = dims
  const group = new THREE.Group()
  group.position.set(cx,LAYER.building,cz)
  const matrices: THREE.Matrix4[] = [], colors: string[] = []
  const windows: THREE.Matrix4[] = []
  function box(x:number, z:number, y:number, w:number, d:number, h:number, color:string) {
    const matrix = new THREE.Matrix4().makeScale(w,h,d)
    matrices.push(matrix.setPosition(x,y,z))
    colors.push(color)
  }
  const block = dims.blocks.find(item => item.code === court.code)!
  const render = '#dcd6c6'
  const stone = '#f5edd9', trim = '#dfcfb4', steel = '#405e64'
  const tiles = dark ? '#45555c' : '#536166'
  const left = dims.west-cx, right = dims.east-cx-endDepth
  const width = right-left, mid = (left+right)/2
  const wall = courtRadius+balconyDepth, depth = halfDepth-wall
  const height = block.levels*storey
  const [north,south] = [court.spine[0][1]-cz,court.spine[2][1]-cz]
  const walk = right+endDepth/2
  // C5 opens onto a garage. Its garden is suspended between the upper galleries.
  const base = court.garden ? storey : 0
  if (court.garden) {
    const [[a,n],,[b,s]] = court.garden
    const x = (a+b)/2-cx
    box(x,0,storey,b-a,s-n,1.1,stone)
    box(x,0,storey+.65,b-a-1,s-n-1,.45,'#7da05a')
    for (const sign of [-1,1]) {
      for (let i=0;i<9;i++) box(a-cx+5+i*11,sign*9,storey+1.5,5.7,2.5,1.4,'#386342')
      for (let i=0;i<=10;i++) {
        const column = court.overhead![0][0]-cx+2
        box(column+i*(right-column-2)/10,sign*11.6,storey/2,1.4,1.4,storey,stone)
      }
    }
  } else box(mid,0,.06,width,2*courtRadius,.22,'#af8976')
  for (const side of [-1,1]) {
    const z = side*(halfDepth+wall)/2
    box(mid,z,(height+base)/2,width,depth,height-base,render)
    box(mid,z,height+.14,width+1.4,depth+1.4,.48,stone)
    for (const sign of [-1,1]) {
      const run = depth/2+1
      const roof = new THREE.Matrix4().makeRotationX(sign*Math.atan2(5,run))
      roof.scale(new THREE.Vector3(width+2,.64,Math.hypot(5,run)))
      matrices.push(roof.setPosition(mid,height+2.8,z+sign*run/2))
      colors.push(tiles)
    }
    const towerX = side>0 ? left+5 : right-7
    if (!court.garden) box(towerX,z,(height+storey)/2,13,depth,height+storey,stone)
    for (const edge of [wall,halfDepth]) {
      const outer = edge === halfDepth
      const facade = side*edge
      // Windows face both ways. Only the courtyard facade has balconies.
      for (let i=court.garden ? 1 : 0; i<block.levels; i++) {
        const y = storey*i
        windows.push(new THREE.Matrix4().makeScale(width-7,storey*.58,.42).setPosition(mid,y+storey*.55,facade))
        if (outer) {
          box(mid,facade+side*.28,y+.4,width,2.3,.76,stone)
          box(mid,facade+side*.28,y+5.2,width,2.1,.4,stone)
        } else {
          const balcony = side*(courtRadius+balconyDepth/2)
          box(mid,balcony,y+.22,width,balconyDepth,.44,stone)
          if (i>0) {
            box(mid,side*(courtRadius+.32),y+1.1,width,.53,1.56,'#9bbaba')
            box(mid,side*(courtRadius+.32),y+2.05,width,.55,.27,steel)
            box(left+.3,balcony,y+1.12,.55,balconyDepth,1.5,steel)
          }
        }
      }
      for (let i=0; i<=16; i++) {
        const x = left+3+(width-6)*i/16
        box(x,facade+side*(outer ? .27 : -.2),height/2,1.14,.95,height,outer ? stone : render)
        if (!outer) box(x,side*(courtRadius+.55),height/2,.68,.68,height,stone)
      }
    }
    // All six west gables are separate. The two C6 ends face Gate 2.
    box(left-.35,z,(height+base)/2,.84,depth*.6,height-base,render)
    for (const end of [-1,1]) {
      box(left-.48,z+end*(depth/2-1.4),height/2,1.12,1.35,height,stone)
    }
    box(mid,side*(wall-balconyDepth/2),height+.12,width,balconyDepth,.44,stone)
  }
  if (block.link) {
    const [a,b] = block.link.map(x => x-cx)
    for (let i=1; i<=block.levels; i++) {
      box((a+b)/2,0,i*storey,b-a,2*courtRadius,.85,stone)
      if (i<block.levels) box(a+.3,0,i*storey+1.54,.4,2*courtRadius,1.54,steel)
    }
    for (const z of [-8,8]) box(a+.6,z,height/2,1.2,1.2,height,stone)
  }
  if (!court.garden) for (const x of [left+42,left+75,left+108]) {
    box(x,5,1,5.5,5.5,2,'#936649')
    box(x,5,4,.78,.78,8,'#705040')
  }
  // A first-floor crossing is at grade. Upper decks are continuous between
  // buildings on the levels they share. There is no floating fourth-floor span.
  const run = south-north, center = (south+north)/2
  for (let i=0; i<=block.levels; i++) {
    const shared = i<=sharedLevels
    const len = shared ? run : 2*halfDepth, z = shared ? center : 0
    const y = storey*i
    box(walk,z,y+.22,endDepth,len,.52,stone)
    if (i===block.levels) continue
    if (i>0) {
      box(right+endDepth-.45,z,y+1.12,.7,len,1.4,steel)
      box(right+endDepth-.45,z,y+2.04,.52,len,.22,trim)
      // Leave both inward balcony entrances open onto the spine.
      box(right+.45,0,y+1.12,.7,courtRadius*2,1.4,steel)
      box(right+.45,0,y+2.04,.52,courtRadius*2,.22,trim)
    }
  }
  // Low, open-topped gallery between the taller wings.
  box(walk,center,storey*sharedLevels+.61,endDepth-1,run,.23,trim)
  if (block.levels>sharedLevels) box(walk,0,height+.61,endDepth-1,halfDepth*2,.23,tiles)
  for (const x of [right+.65,right+endDepth-.65]) {
    for (let z=-32;z<=32;z+=8) {
      if (z===0 || Math.abs(z)>courtRadius && Math.abs(z)<wall) continue
      box(x,z,height/2,.98,.98,height,stone)
    }
    for (const z of [north+1,south-1]) {
      if (Math.abs(z)>halfDepth) box(x,z,storey*sharedLevels/2,.87,.87,storey*sharedLevels,steel)
    }
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({
    color: dark ? '#94a6ba' : '#ffffff', roughness:.77,
  }),matrices.length)
  const color = new THREE.Color()
  matrices.forEach((m,i) => {
    mesh.setMatrixAt(i,m)
    mesh.setColorAt(i,color.set(colors[i]))
  })
  mesh.userData.role = 'teaching-shell'
  group.add(mesh)
  const glass = new THREE.InstancedMesh(mesh.geometry,new THREE.MeshStandardMaterial({
    color:dark ? '#976f41' : '#31596d', roughness:.48,
    emissive:dark ? '#ffc477' : '#000000', emissiveIntensity:dark ? .65 : 0,
  }),windows.length)
  windows.forEach((m,i) => glass.setMatrixAt(i,m))
  glass.userData.role = 'building-window'
  group.add(glass)

  if (!court.garden) {
    const crowns = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1),new THREE.MeshStandardMaterial({
      color:dark ? '#2a583f' : '#628f51', roughness:1,
    }),3)
    for (let i=0; i<3; i++) {
      crowns.setMatrixAt(i,new THREE.Matrix4().makeScale(5,6,5).setPosition(left+42+33*i,10,5))
    }
    group.add(crowns)
  }
  group.userData.replacesShell = true
  group.userData.night = dark
  group.userData.detailFile = 'shihu/courts/' + court.code.toLowerCase()
  group.userData.detailScale = 1
  return group
}
