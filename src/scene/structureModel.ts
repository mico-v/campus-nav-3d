import * as THREE from 'three'
import { libraryPanel } from '../data/libraryPlan'
import { extrudeFootprint, type Vec2 } from './geo'
import { insetOrthogonal, interiorAnchor } from './planGeometry'

export type StructureMode = 'floor' | 'stack' | 'hall' | 'court'
const rectangle = (x: number, z: number, w: number, d: number): Vec2[] =>
  [[x,z],[x+w,z],[x+w,z+d],[x,z+d]]

export function structureModel(mode: StructureMode, floor: number, selected: number) {
  const group = new THREE.Group()
  const picks: THREE.Mesh[] = []
  const labels: { position: THREE.Vector3; index: number; text: string }[] = []
  const materials = new Map<string, THREE.MeshStandardMaterial>()
  const stone = '#f8f9f7', teal = '#168681', edge = '#56757a', blue = '#72c2d3'
  function solid(poly: Vec2[], y: number, h: number, color: string, holes: Vec2[][] = [], rim = true) {
    const geometry = extrudeFootprint(poly, [190,115], h, holes)
    if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: .84 }))
    const mesh = new THREE.Mesh(geometry, materials.get(color))
    mesh.position.y = y
    group.add(mesh)
    if (rim) {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry),
        new THREE.LineBasicMaterial({ color: edge, opacity: .45, transparent: true }))
      mesh.add(edges)
    }
    return mesh
  }
  const block = (x: number, z: number, w: number, d: number, y: number, h: number, c: string, rim = true) =>
    solid(rectangle(x,z,w,d), y,h,c,[],rim)
  if (mode === 'floor' || mode === 'stack') {
    const stack = mode === 'stack'
    for (let n = 1; n <= 11; n++) {
      if (!stack && n !== floor) continue
      const { zones, plate, openings, unnamed } = libraryPanel(n)
      const y = stack ? (n - 6) * 53 : 0
      const hot = n === floor
      const sheet = solid(plate,y-5,5,stack && hot ? '#90dfcb' : stone, openings)
      sheet.userData = { floor: n }
      if (stack) {
        picks.push(sheet)
        labels.push({ position: new THREE.Vector3(plate[0][0] - 204,y,113), index:n, text:n + 'F' })
      }
      for (const ring of openings) {
        const [[x,z],,[r,b]] = ring
        const rim = rectangle(x-1.6,z-1.6,r-x+3.2,b-z+3.2)
        solid(rim,y,stack ? 1.5 : 4,teal,[ring])
        // Show the recessed inner faces in the isolated cutaway.
        if (!stack) solid(rim,y-22,17,'#689b9c',[ring],false)
      }
      for (const ring of unnamed) solid(ring,y,2,'#efad76')
      zones.forEach(({ points, orange },i) => {
        const active = !stack && selected === i
        const color = active ? teal : stack && !hot ? '#c5d4d9' : orange ? '#ef9d5e' : blue
        const top = active ? 14 : 8
        const base = solid(points,y,top,color)
        base.userData = { floor:n, room:i }
        picks.push(base)
        if (stack) return
        const inner = insetOrthogonal(points,1.5)
        if (inner) {
          const partition = solid(points,y+top,2.4,active ? '#055d57' : stone,[inner])
          partition.userData = base.userData
          picks.push(partition)
        }
        const [u,v] = interiorAnchor(points)
        labels.push({ position:new THREE.Vector3(u-190,y+top+3,v-115), index:i, text:String(i+1) })
      })
    }
  } else if (mode === 'hall') {
    // Upper slab stays clear of the raked seating. Rows are at progressively
    // higher elevations within a single volume spanning the two storeys.
    const plate = rectangle(5,7,370,216)
    solid(plate,-6,6,stone)
    const opening = rectangle(88,16,210,178)
    const upper = solid(plate,49,5,stone,[opening])
    upper.userData = { opening: 'lecture' }
    block(8,8,364,4,0,99,'#d3e4e7')
    block(96,19,194,4,15,63,'#416472')
    block(108,23,170,1,22,49,'#d4eff0')
    block(90,25,205,24,0,5,'#d9ac78')
    for (let i = 0; i < 9; i++) {
      const h = (i+1)*6, z = 50 + i*16
      block(88,z,210,16,0,h,'#e6c8a1')
      for (let j = 0; j < 12; j++) {
        const x = 98 + j*14 + (j >= 6 ? 23 : 0)
        block(x,z+4,11,8,h,3,teal,false)
        block(x,z+11,11,1.5,h+3,6,'#27736f',false)
      }
    }
    for (const x of [12,308]) {
      for (const z of [29,105,202]) block(x,z,5,5,0,49,edge)
      block(x,31,62,148,54,8,blue)
    }
  } else {
    const outer = rectangle(6,4,368,222)
    const atrium = rectangle(90,58,200,115)
    block(4,2,372,226,-5,5,'#9cc699')
    for (let n = 0; n < 3; n++) {
      const y = n * 38
      const plate = solid(outer,y,5,stone,[atrium])
      plate.userData = { opening: 'court' }
      for (const z of [8,190]) for (let i = 0; i < 8; i++) {
        block(11+45*i,z,43,31,y+5,18,i===4 && n===2 ? teal : '#a8cfda')
      }
      for (const x of [12,312]) for (let i = 0; i < 3; i++) block(x,53+42*i,56,39,y+5,18,blue)
      if (n < 2) for (const x of [12,84,185,292,362]) for (const z of [50,175]) block(x,z,4,4,y+5,33,edge)
      solid(rectangle(88,56,204,119),y+5,6,teal,[atrium])
    }
    for (const x of [120,250]) for (const z of [86,145]) {
      block(x,z,3,3,0,14,'#895e38')
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(13,1),new THREE.MeshStandardMaterial({color:'#4a9767',flatShading:true}))
      crown.position.set(x-190,20,z-115)
      group.add(crown)
    }
  }
  return { group, picks, labels }
}
