import * as THREE from 'three'
import type { Building } from '../data/campusData'

const files: Record<string, string> = {
  'place-02': 'gate-02', 'add-m1-05': 'gate-01', 'place-03': 'c4',
  'place-32': 'c5', 'place-33': 'c6', 'place-05': 'library',
}
const closeRoles = new Set(['building-window', 'building-trim', 'building-entrance', 'building-canopy', 'building-detail'])

/** Keep fallback meshes clickable while optional, purely decorative GLBs load. */
export function updateDetail(group: THREE.Group, camera: THREE.Camera, frame: () => void): void {
  const range = group.position.distanceTo(camera.position)
  const lod = range < 620 ? 2 : range < 1250 ? 1 : 0
  if (group.userData.lod === lod) return
  group.userData.lod = lod
  for (const child of group.children) {
    if (closeRoles.has(child.userData.role)) child.visible = lod > 0
    if (child.userData.role === 'building-relief' || child.name === 'campus-detail') child.visible = lod === 2
    if (child.userData.role === 'building-outline') child.visible = lod > 0
  }
  const name = group.userData.detailFile
  if (!name || lod !== 2 || group.userData.requested) return
  group.userData.requested = true
  void import('three/examples/jsm/loaders/GLTFLoader.js').then(async ({GLTFLoader}) => {
    const path = import.meta.env.BASE_URL + 'models/' + name + '.glb'
    const { scene } = await new GLTFLoader().loadAsync(path)
    if (!group.parent) {
      scene.traverse(child => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose()
          child.material.dispose()
        }
      })
      return
    }
    scene.name = 'campus-detail'
    scene.traverse(obj => { if (obj instanceof THREE.Mesh) obj.receiveShadow = true })
    scene.visible = group.userData.lod === 2
    scene.scale.y = group.userData.detailScale
    group.add(scene)
    frame()
  }).catch(() => { /* The base shell remains usable offline. */ })
}

export function configureDetail(group: THREE.Group, building: Building, reference: boolean): void {
  const gate = building.category === 'gate'
  if (!reference && !gate) return
  if (files[building.id]) group.userData.detailFile = 'shihu/' + files[building.id]
  group.userData.detailScale = gate ? 1 : building.height / 40
  if (building.id === 'place-02') group.rotation.y = Math.PI / 2
}

/** Instanced lamps flank the schematic gate avenue, with no per-lamp lights. */
export function avenueLamps(dark: boolean): THREE.Group {
  const group = new THREE.Group()
  const bases = new THREE.InstancedMesh(new THREE.CylinderGeometry(.18,.28,6,6),
    new THREE.MeshStandardMaterial({ color: '#40576a' }), 16)
  const tops = new THREE.InstancedMesh(new THREE.BoxGeometry(1.35,.42,1.35),
    new THREE.MeshStandardMaterial({ color: '#f3e3c6', emissive: dark ? '#ffcc72' : '#352210' }), 16)
  for (let i=0; i<16; i++) {
    const x = -322 + Math.floor(i/2)*43
    const z = 352 + (x+322)/220 + (i%2 ? 9 : -9)
    bases.setMatrixAt(i,new THREE.Matrix4().makeTranslation(x,3,z))
    tops.setMatrixAt(i,new THREE.Matrix4().makeTranslation(x,6,z))
  }
  group.add(bases,tops)
  return group
}
