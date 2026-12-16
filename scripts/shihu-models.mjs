// Rebuild original, illustrative detail layers with node scripts/shihu-models.mjs.
// OSM-derived outlines are attributed in docs/audit/shihu-reference.md.
import { mkdir, writeFile } from 'node:fs/promises'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// C4, C5, C6 and the library are generated in Blender by shihu-architecture.py.
const output = 'public/models/shihu'
await mkdir(output,{recursive:true})
// GLTFExporter only uses FileReader to convert the binary Blob.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
const materials = new Map()
function beam(color, size, center, yaw = 0, tilt = 0) {
  const geometry = new THREE.BoxGeometry(...size)
  geometry.rotateZ(tilt).rotateY(yaw).translate(...center)
  if (!materials.has(color)) materials.set(color,[])
  materials.get(color).push(geometry)
}
async function save(name) {
  const group = new THREE.Group()
  for (const [color, parts] of materials) {
    group.add(new THREE.Mesh(mergeGeometries(parts),new THREE.MeshStandardMaterial({color,roughness:0.68})))
  }
  const binary = await new GLTFExporter().parseAsync(group,{binary:true})
  await writeFile(output+'/'+name+'.glb',new Uint8Array(binary))
  materials.clear()
}
const ivory = '#f3e6cf'
const slate = '#3c5267'
const rust = '#b36d51'
// Gate 2: paired peaked trusses. Gate 1: layered horizontal canopy and mullions.
for (const side of [-1,1]) {
  beam(slate,[12.6,.55,2.5],[side*5.1,8.1,0],0,-side*.61)
  beam(ivory,[12.8,.24,2.8],[side*5.1,8.5,0],0,-side*.61)
  for (let k=1;k<=5;k++) {
    const h = 5.7-k*.94
    beam(slate,[.18,h,.2],[side*k*1.35,5.4+h/2,1.15])
  }
  beam(ivory,[4,3.7,4.4],[side*10,1.85,0])
  beam(slate,[4.5,.28,4.8],[side*10,3.82,0])
}
await save('gate-02')
for (const side of [-1,1]) {
  beam(slate,[9,3,2.7],[side*10.5,1.5,0])
  for(let k=0;k<6;k++) beam(ivory,[.27,3.6,3],[side*(6+k*1.6),1.8,0])
}
beam(ivory,[31,.6,4.2],[0,6.6,0])
beam(rust,[24,.45,3.6],[0,7.1,0])
await save('gate-01')
