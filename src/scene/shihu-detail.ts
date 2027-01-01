import * as THREE from 'three'
import survey from '../data/teaching-courts.json'
import { LAYER } from './theme'
import type { Building } from '../data/campusData'

const files: Record<string, string> = {
  'place-02': 'gate-02', 'add-m1-05': 'gate-01', 'place-03': 'c4',
  'place-32': 'c5', 'place-33': 'c6', 'place-05': 'library',
}
const closeRoles = new Set(['building-window', 'building-trim', 'building-entrance', 'building-canopy', 'building-detail'])

// Supplementary detail and complete survey models have different lifetimes.
// A failed or pending download always leaves the procedural building intact.
export function displayDetail(group: THREE.Group, lod: number) {
  const detail = group.children.find(child => child.name === 'campus-detail')
  const replace = group.userData.replacesShell && detail && lod > 0
  for (const child of group.children) {
    if (child === detail) child.visible = !!replace || lod === 2
    else if (replace) child.visible = false
    else if (child.userData.role === 'building-relief') child.visible = lod === 2
    else if (closeRoles.has(child.userData.role) || child.userData.role === 'building-outline') child.visible = lod > 0
    else if (group.userData.replacesShell) child.visible = true
  }
}

export function updateDetail(group: THREE.Group, camera: THREE.Camera, frame: () => void): void {
  const range = group.position.distanceTo(camera.position)
  const lod = range < 620 ? 2 : range < 1250 ? 1 : 0
  if (group.userData.lod === lod) return
  group.userData.lod = lod
  displayDetail(group,lod)
  if (group.userData.replacesShell && group.userData.loaded) frame()
  const name = group.userData.detailFile
  if (!name || lod < (group.userData.replacesShell ? 1 : 2) || group.userData.requested) return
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
    scene.traverse(obj => {
      if (!(obj instanceof THREE.Mesh)) return
      obj.receiveShadow = true
      if (!group.userData.replacesShell) return
      obj.castShadow = true
      const glass = obj.material.name === 'glass'
      obj.userData = { kind:group.userData.kind, index:group.userData.index, role:glass ? 'building-window' : 'teaching-shell' }
      if (glass && group.userData.night) {
        obj.material.emissive.set('#ffa956')
        obj.material.emissiveIntensity = .72
      }
    })
    scene.scale.y = group.userData.detailScale
    group.add(scene)
    group.userData.loaded = true
    displayDetail(group,group.userData.lod)
    frame()
  }).catch(() => { /* The base shell remains usable offline. */ })
}

export function configureDetail(group: THREE.Group, building: Building, reference: boolean, dark = false): void {
  if (building.surveyCode && (reference || building.surveyCode === 'gate')) {
    group.userData.detailFile = 'shihu/courts/' + building.surveyCode.toLowerCase()
    group.userData.detailScale = 1
    group.userData.replacesShell = true
    group.userData.night = dark
    return
  }
  const gate = building.category === 'gate'
  if (!reference && !gate) return
  if (files[building.id]) group.userData.detailFile = 'shihu/' + files[building.id]
  group.userData.detailScale = gate ? 1 : building.height / 40
  if (building.id === 'place-02') group.rotation.y = Math.PI / 2
}

// No building selection or routing is attached to these uncertain joins.
export function surveyLandmarks(root: THREE.Group, buildings: boolean, water: boolean) {
  const groups: THREE.Group[] = []
  for (const item of survey.landmarks) {
    const bridge = item.code === 'bridge'
    if (bridge ? !water : !buildings) continue
    const group = new THREE.Group()
    group.position.set(item.center[0],bridge ? LAYER.bridgeDeck : LAYER.building,item.center[1])
    group.userData = { detailFile:'shihu/courts/'+item.code, detailScale:1, replacesShell:true }
    if (bridge) {
      // Only replace the stone bridge's two railings. Preserve the road mesh.
      const rails: THREE.Object3D[] = []
      root.traverse(o => {
        if (o.userData.role !== 'bridge' || !/^road-9(?:--|$)/.test(o.userData.id)) return
        rails.push(...o.children.filter(child => ['bridge-post','bridge-rail'].includes(child.userData.role)))
      })
      if (!rails.length) continue
      for (const rail of rails) {
        group.add(rail)
        rail.position.sub(group.position)
      }
    }
    groups.push(group)
    root.add(group)
  }
  return groups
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
