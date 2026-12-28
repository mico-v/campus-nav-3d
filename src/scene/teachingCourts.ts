import * as THREE from 'three'
import type { Building } from '../data/campusData'
import dims from '../data/teaching-courts.json'
import { LAYER } from './theme'

// The two bars, inward galleries, columns and the full eastern link belong to
// the pickable, offline shell. Near GLBs only add trim and lettering.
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
  const brick = '#' + block.brick
  const stone = '#f5edd9', trim = '#dfcfb4', steel = '#405e64'
  const tiles = dark ? '#557480' : '#869496'
  const left = dims.west-cx, right = dims.east-cx-endDepth
  const width = right-left, mid = (left+right)/2
  const wall = courtRadius+balconyDepth, depth = halfDepth-wall
  const height = block.levels*storey
  const [north,south] = [court.spine[0][1]-cz,court.spine[2][1]-cz]
  const walk = right+endDepth/2
  // A garden flanks the axial path, keeping the view through the court open.
  box(mid,0,.06,width,7,.22,'#ded4ba')
  for (const side of [-1,1]) {
    const z = side*(halfDepth+wall)/2
    box(mid,z,height/2,width,depth,height,brick)
    box(mid,z,height+.14,width+1.4,depth+1.4,.48,stone)
    box(mid,z,height+.45,width-.8,depth-.7,.2,tiles)
    for (const edge of [wall,halfDepth]) {
      const outer = edge === halfDepth
      const facade = side*edge
      // Windows face both ways. Only the courtyard facade has balconies.
      for (let i=0; i<block.levels; i++) {
        const y = storey*i
        windows.push(new THREE.Matrix4().makeScale(width-7,storey*.58,.42).setPosition(mid,y+storey*.55,facade))
        if (outer) {
          box(mid,facade+side*.28,y+.4,width,.9,.76,stone)
        } else {
          const balcony = side*(courtRadius+balconyDepth/2)
          box(mid,balcony,y+.22,width,balconyDepth,.44,stone)
          if (i>0) {
            box(mid,side*(courtRadius+.32),y+1.1,width,.53,1.56,'#9bbaba')
            box(mid,side*(courtRadius+.32),y+2.05,width,.55,.27,steel)
            // Individual rail returns stop at each wing. No west crosswalk.
            box(left+.3,balcony,y+1.12,.55,balconyDepth,1.5,steel)
          }
        }
      }
      for (let i=0; i<=16; i++) {
        const x = left+3+(width-6)*i/16
        box(x,facade+side*(outer ? .27 : -.2),height/2,1.14,.95,height,outer ? stone : brick)
        if (!outer) box(x,side*(courtRadius+.55),height/2,.68,.68,height,stone)
      }
    }
    // All six west gables are separate. The two C6 ends face Gate 2.
    box(left-.35,z,height/2,.84,depth*.6,height,brick)
    for (const end of [-1,1]) {
      box(left-.48,z+end*(depth/2-1.4),height/2,1.12,1.35,height,stone)
    }
    box(mid,side*(wall-balconyDepth/2),height+.12,width,balconyDepth,.44,stone)
    for (const at of [-45,-15,15,45]) {
      box(at,side*7,2,.58,4,.58,'#705040')
      box(at,side*7,.38,26,5,.42,'#a3a98b')
      box(at,side*7,.65,25,4.3,.3,'#75a463')
      for (const dx of [-9,8]) box(at+dx,side*7,1.16,3.7,3.2,1.1,'#4b8256')
    }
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
  // Continuous blue-green canopy between the taller stair towers.
  box(walk,center,storey*sharedLevels+.61,endDepth-1,run,.23,'#48828a')
  if (block.levels>sharedLevels) box(walk,0,height+.61,endDepth-1,halfDepth*2,.23,'#48828a')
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

  const crowns = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1),new THREE.MeshStandardMaterial({
    color:dark ? '#2a583f' : '#628f51', roughness:1,
  }),8)
  for (const side of [-1,1]) {
    for (let i=0; i<4; i++) {
      const x = -45+30*i, z = 7*side
      crowns.setMatrixAt(i + (side>0 ? 4 : 0), new THREE.Matrix4().makeScale(3,3.4,3).setPosition(x,5.6,z))
    }
  }
  group.add(crowns)
  group.userData.detailFile = 'shihu/courts/' + court.code.toLowerCase()
  group.userData.detailScale = 1
  return group
}
