import { pointInWorldPolygon } from './displayRules'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Building } from '../data/campusData'
import { extrudeFootprint, footprintShape, type Vec2 } from './geo'
import { BUILDING_COLOR, BUILDING_COLOR_DARK, COLORS, LAYER, SCENE_PALETTE, type SceneThemeMode } from './theme'

const ROOF_UNIT_COLOR = '#7d8990'
const GABLE_ROOF_COLOR_LIGHT = '#c4877b'
const GABLE_ROOF_COLOR_DARK = '#4a3533'
const SHADOW_COLOR = '#1e2c38'

interface BoxPart {
  width: number
  height: number
  depth: number
  x: number
  y: number
  z: number
  rotationY?: number
}

function footprintPoints(building: Building): Vec2[] {
  if (building.footprint && building.footprint.length >= 3) return building.footprint
  const [x, z] = building.position
  const [width, depth] = building.size
  return [
    [x - width / 2, z - depth / 2],
    [x + width / 2, z - depth / 2],
    [x + width / 2, z + depth / 2],
    [x - width / 2, z + depth / 2],
  ]
}

function footprintBounds(points: Vec2[]): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const xs = points.map(([x]) => x)
  const zs = points.map(([, z]) => z)
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) }
}

function edgeRotation(dx: number, dz: number): number {
  return -Math.atan2(dz, dx)
}

// Signed winding keeps the windows on the exterior even at recessed walls.
function winding(points: Vec2[]): number {
  return Math.sign(points.reduce((a,[x,z],i) => {
    const [u,v] = points[(i+1)%points.length]
    return a+x*v-z*u
  },0)) || 1
}

function outwardNormal(start: Vec2, end: Vec2, direction: number): Vec2 {
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.hypot(dx, dz) || 1
  return [direction * dz / length, -direction * dx / length]
}

function mergeBoxes(parts: BoxPart[], material: THREE.Material, role: string): THREE.Mesh | null {
  if (!parts.length) return null
  // Reuse a single cube for repeated wall parts instead of building and
  // merging thousands of temporary geometries at every theme switch.
  if (role === 'building-window' || role === 'building-trim') {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, parts.length)
    const matrix = new THREE.Matrix4()
    const scale = new THREE.Vector3()
    parts.forEach((part, index) => {
      matrix.makeRotationY(part.rotationY ?? 0)
      matrix.scale(scale.set(part.width, part.height, part.depth))
      mesh.setMatrixAt(index, matrix.setPosition(part.x, part.y, part.z))
    })
    mesh.userData = { role }
    return mesh
  }
  const geometries = parts.map((part) => {
    const geometry = new THREE.BoxGeometry(part.width, part.height, part.depth)
    if (part.rotationY) geometry.rotateY(part.rotationY)
    geometry.translate(part.x, part.y, part.z)
    return geometry
  })
  const merged = mergeGeometries(geometries, false)
  geometries.forEach((geometry) => geometry.dispose())
  if (!merged) return null
  const mesh = new THREE.Mesh(merged, material)
  mesh.userData = { role }
  return mesh
}

function addOutline(group: THREE.Group, body: THREE.Mesh, selected: boolean, theme: SceneThemeMode): void {
  const palette = SCENE_PALETTE[theme]
  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(body.geometry, 22),
    new THREE.LineBasicMaterial({
      color: selected ? palette.selectedEdge : palette.buildingEdge,
      transparent: true,
      opacity: selected ? 1 : theme === 'dark' ? 0.55 : 0.48,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  )
  outline.position.copy(body.position)
  outline.rotation.copy(body.rotation)
  outline.scale.copy(body.scale)
  outline.renderOrder = 2
  outline.userData = { role: 'building-outline' }
  group.add(outline)
}

function addGroundShadow(group: THREE.Group, points: Vec2[], center: Vec2, theme: SceneThemeMode): void {
  const shadow = new THREE.Mesh(
    new THREE.ShapeGeometry(footprintShape(points, center)),
    new THREE.MeshBasicMaterial({
      color: SHADOW_COLOR,
      transparent: true,
      opacity: theme === 'dark' ? 0.24 : 0.09,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(1.6, 0.015, 2.2)
  shadow.scale.set(1.022, 1.022, 1)
  shadow.renderOrder = 1
  group.add(shadow)
}

function addFacadeDetail(group: THREE.Group, building: Building, height: number, selected: boolean, theme: SceneThemeMode): void {
  if (building.category === 'gate' || building.category === 'landscape') return
  const palette = SCENE_PALETTE[theme]
  const points = footprintPoints(building)
  const center = building.position
  const authoredAboveGroundFloors = (building.floors ?? []).filter((f) => f.level >= 0).length
  const inferredFloors = authoredAboveGroundFloors > 0
    ? authoredAboveGroundFloors
    : Math.max(1, Math.min(9, Math.round(height / (building.category === 'dorm' ? 3.8 : 4.3))))
  const usableHeight = Math.max(2.4, height - 1.4)
  const floorHeight = usableHeight / inferredFloors
  const windows: BoxPart[] = []
  const trims: BoxPart[] = []
  const direction = winding(points)

  for (let pointIndex = 0; pointIndex < points.length; pointIndex += 1) {
    const start = points[pointIndex]
    const end = points[(pointIndex + 1) % points.length]
    const dx = end[0] - start[0]
    const dz = end[1] - start[1]
    const length = Math.hypot(dx, dz)
    if (length < 5.5) continue
    const rotationY = edgeRotation(dx, dz)
    const normal = outwardNormal(start, end, direction)
    const centerX = (start[0] + end[0]) / 2 - center[0]
    const centerZ = (start[1] + end[1]) / 2 - center[1]

    // Glazed stair bays break up long wings without a custom facade.
    if (!authoredAboveGroundFloors && length > 64 && height > 15 &&
      (building.category === 'academic' || building.category === 'admin')) {
      for (const t of length > 110 ? [-.27, .27] : [.22]) {
        const bay = (along: number, out: number, y: number, width: number, depth: number, h: number) => ({
          x: centerX + dx * (t + along / length) + normal[0] * out,
          z: centerZ + dz * (t + along / length) + normal[1] * out,
          y, width, depth, height: h, rotationY,
        })
        windows.push(bay(0, 1.05, height / 2, 9, 2.2, height))
        trims.push(bay(0, 1.4, height + .4, 12, 4.4, .9))
        for (const side of [-1, 1]) {
          trims.push(bay(4.65 * side, 1.4, height / 2, 1.1, 3, height))
          trims.push(bay(1.4 * side, 2.2, height / 2, .22, .38, height))
        }
        for (let i = 1; i < inferredFloors; i++) {
          trims.push(bay(0, 2.2, 1.1 + i * floorHeight, 9, .46, .36))
        }
      }
    }

    // Ground-level architectural plinth band
    if (height >= 7) {
      trims.push({
        width: Math.max(2, length - 0.3),
        height: 0.72,
        depth: 0.28,
        x: centerX + normal[0] * 0.14,
        y: 0.38,
        z: centerZ + normal[1] * 0.14,
        rotationY,
      })
    }

    for (let floor = 0; floor < inferredFloors; floor += 1) {
      const y = 1.1 + (floor + 0.5) * floorHeight
      if (y + 0.7 > height - 0.5) break
      trims.push({
        width: Math.max(2, length - 0.6),
        height: .34,
        depth: 1.04,
        x: centerX + normal[0] * 0.12,
        y: Math.min(height - 0.45, 1.1 + (floor + 1) * floorHeight),
        z: centerZ + normal[1] * 0.12,
        rotationY,
      })

      const bayPitch = building.category === 'dorm' ? 6.8 : 8.5
      const divisions = Math.max(1, Math.floor((length - 3) / bayPitch))
      const sectionLength = length / divisions
      const windowWidth = Math.max(1.8, Math.min(7.2, sectionLength * 0.73))
      const windowHeight = floorHeight * (building.category === 'dorm' ? .54 : .6)
      for (let section = 0; section < divisions; section += 1) {
        const along = sectionLength * (section + 0.5) - length / 2
        const x = centerX + (dx / length) * along + normal[0] * 0.18
        const z = centerZ + (dz / length) * along + normal[1] * 0.18
        // Glazing bars create relief at close range. They share the trim batch.
        if (windowWidth >= 4) trims.push({
          width: .18, depth: .17, height: windowHeight,
          x: x+normal[0]*.14, y, z: z+normal[1]*.14, rotationY,
        })
        windows.push({
          width: windowWidth,
          height: windowHeight,
          depth: 0.16,
          x,
          y,
          z,
          rotationY,
        })
      }
    }
  }

  const windowMaterial = new THREE.MeshStandardMaterial({
    color: palette.window,
    roughness: theme === 'dark' ? 0.35 : 0.24,
    metalness: 0.1,
    emissive: selected ? palette.selected : palette.windowEmissive,
    emissiveIntensity: selected ? 0.22 : palette.windowEmissiveIntensity,
  })
  const windowMesh = mergeBoxes(windows, windowMaterial, 'building-window')
  if (windowMesh) group.add(windowMesh)

  const trimMaterial = new THREE.MeshStandardMaterial({ color: palette.trim, roughness: 0.78 })
  const trimMesh = mergeBoxes(trims, trimMaterial, 'building-trim')
  if (trimMesh) group.add(trimMesh)
}

function addEntrance(group: THREE.Group, building: Building, height: number, theme: SceneThemeMode): void {
  if (building.category === 'gate' || building.category === 'landscape') return
  const palette = SCENE_PALETTE[theme]
  const points = footprintPoints(building)
  const entry = building.entrance?.position
  let entranceEdge: { start: Vec2; end: Vec2; length: number; ratio: number; score: number } | null = null
  for (let index = 0; index < points.length; index++) {
    const start = points[index]
    const end = points[(index + 1) % points.length]
    const dx = end[0]-start[0], dz = end[1]-start[1]
    const length = Math.hypot(dx,dz)
    if (length < 8) continue
    const ratio = entry ? Math.min(.8, Math.max(.2,
      ((entry[0]-start[0])*dx+(entry[1]-start[1])*dz)/(length*length))) : .5
    const score = entry ? Math.hypot(start[0]+dx*ratio-entry[0],start[1]+dz*ratio-entry[1]) : -(start[1]+end[1])/2
    if (!entranceEdge || score < entranceEdge.score) entranceEdge = { start, end, length, ratio, score }
  }
  if (!entranceEdge) return

  const { start, end, length } = entranceEdge
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const rotationY = edgeRotation(dx, dz)
  const normal = outwardNormal(start, end, winding(points))
  const centerX = start[0] + dx * entranceEdge.ratio - building.position[0]
  const centerZ = start[1] + dz * entranceEdge.ratio - building.position[1]
  const entranceWidth = Math.min(11, Math.max(5, length * 0.28))
  const glass = mergeBoxes([{
    width: entranceWidth,
    height: Math.min(3.8, height * 0.36),
    depth: 0.24,
    x: centerX + normal[0] * 0.2,
    y: Math.min(3, height * 0.3),
    z: centerZ + normal[1] * 0.2,
    rotationY,
  }], new THREE.MeshStandardMaterial({
    color: theme === 'dark' ? '#f0c37b' : '#35586d',
    roughness: 0.22,
    metalness: 0.12,
    emissive: theme === 'dark' ? '#d99a3e' : '#000000',
    emissiveIntensity: theme === 'dark' ? 0.35 : 0,
  }), 'building-entrance')
  if (glass) group.add(glass)

  const canopy = mergeBoxes([{
    width: entranceWidth + 4,
    height: 0.38,
    depth: 4.2,
    x: centerX + normal[0] * 2.2,
    y: Math.min(4.4, height * 0.48),
    z: centerZ + normal[1] * 2.2,
    rotationY,
  }], new THREE.MeshStandardMaterial({ color: palette.trim, roughness: 0.65 }), 'building-canopy')
  if (canopy) group.add(canopy)
  if (entry) {
    const steps = mergeBoxes([0,1,2].map(i => ({
      width: entranceWidth + 3 - i, depth: 3.9 - i, height: .22,
      x: centerX + normal[0] * (2-i*.5), z: centerZ + normal[1] * (2-i*.5),
      y: .12 + .22*i, rotationY,
    })), new THREE.MeshStandardMaterial({color: palette.trim}), 'building-detail')
    if (steps) group.add(steps)
  }
}

function gableRoofGeometry(width: number, depth: number, rise: number): THREE.BufferGeometry {
  const halfWidth = width / 2
  const halfDepth = depth / 2
  const vertices = new Float32Array([
    -halfWidth, 0, -halfDepth,
    halfWidth, 0, -halfDepth,
    halfWidth, 0, halfDepth,
    -halfWidth, 0, halfDepth,
    -halfWidth, rise, 0,
    halfWidth, rise, 0,
  ])
  const indices = [
    0, 1, 5, 0, 5, 4,
    3, 4, 5, 3, 5, 2,
    0, 4, 3,
    1, 2, 5,
  ]
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function addRoof(group: THREE.Group, building: Building, height: number, selected: boolean, theme: SceneThemeMode): void {
  const palette = SCENE_PALETTE[theme]
  const points = footprintPoints(building)
  const bounds = footprintBounds(points)
  const width = bounds.maxX - bounds.minX
  const depth = bounds.maxZ - bounds.minZ
  const centerX = (bounds.minX + bounds.maxX) / 2 - building.position[0]
  const centerZ = (bounds.minZ + bounds.maxZ) / 2 - building.position[1]
  const roofMaterial = new THREE.MeshStandardMaterial({
    color: selected ? palette.roofSelected : palette.roof,
    roughness: 0.82,
  })

  const rectangular = points.length === 4 && points.every(([x,z],i) => {
    const [u,v] = points[(i+1)%4]
    return Math.abs(u-x)<.01 || Math.abs(v-z)<.01
  })
  if (rectangular && (building.category === 'dorm' || building.category === 'canteen')) {
    const longX = width >= depth
    const roofWidth = (longX ? width : depth) + 2.2
    const roofDepth = (longX ? depth : width) + 2.2
    const roof = new THREE.Mesh(
      gableRoofGeometry(roofWidth, roofDepth, Math.min(6.4, Math.max(2.4, Math.min(roofWidth, roofDepth) * 0.15))),
      new THREE.MeshStandardMaterial({
        color: selected ? palette.roofSelected : (theme === 'dark' ? GABLE_ROOF_COLOR_DARK : GABLE_ROOF_COLOR_LIGHT),
        roughness: 0.88,
        side: THREE.DoubleSide,
      }),
    )
    roof.rotation.y = longX ? 0 : Math.PI / 2
    roof.position.set(centerX, height + 0.08, centerZ)
    roof.userData = { role: 'building-roof' }
    group.add(roof)
    return
  }

  const roof = new THREE.Mesh(
    new THREE.ShapeGeometry(footprintShape(points, building.position)),
    roofMaterial,
  )
  roof.rotation.x = -Math.PI / 2
  roof.position.y = height + 0.06
  roof.userData = { role: 'building-roof' }
  group.add(roof)

  const parapet: BoxPart[] = []
  for (let index = 0; index < points.length; index += 1) {
    const start = points[index]
    const end = points[(index + 1) % points.length]
    const dx = end[0] - start[0]
    const dz = end[1] - start[1]
    const length = Math.hypot(dx, dz)
    if (length < 2) continue
    parapet.push({
      width: length + 0.35,
      height: 0.95,
      depth: 0.48,
      x: (start[0] + end[0]) / 2 - building.position[0],
      y: height + 0.48,
      z: (start[1] + end[1]) / 2 - building.position[1],
      rotationY: edgeRotation(dx, dz),
    })
  }
  const parapetMesh = mergeBoxes(parapet, roofMaterial, 'building-roof')
  if (parapetMesh) group.add(parapetMesh)

  if (width < 14 || depth < 14) return
  const unitMaterial = new THREE.MeshStandardMaterial({ color: theme === 'dark' ? '#3d4854' : ROOF_UNIT_COLOR, roughness: 0.9 })
  const unitCount = width * depth > 12000 ? 3 : width * depth > 4200 ? 2 : 1
  const units: BoxPart[] = []
  const columns = unitCount + 1
  for (let index = 0; index < unitCount; index += 1) {
    const ratio = (index + 1) / columns
    units.push({
      width: Math.min(10, width * 0.12),
      height: 1.8,
      depth: Math.min(8, depth * 0.11),
      x: centerX - width * 0.24 + width * 0.48 * ratio,
      y: height + 1.4,
      z: centerZ + (index % 2 === 0 ? -1 : 1) * depth * 0.14,
    })
  }
  const supported = units.filter(unit => [-1,1].every(dx => [-1,1].every(dz =>
    pointInWorldPolygon([building.position[0]+unit.x+dx*unit.width/2,
      building.position[1]+unit.z+dz*unit.depth/2],points))))
  const unitMesh = mergeBoxes(supported, unitMaterial, 'building-roof-unit')
  if (!unitMesh) unitMaterial.dispose()
  if (unitMesh) group.add(unitMesh)

  if (building.category === 'library') {
    const lanternWidth = Math.min(42, width * 0.28)
    const lanternDepth = Math.min(34, depth * 0.24)
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(lanternWidth, 5.2, lanternDepth),
      new THREE.MeshStandardMaterial({
        color: selected ? '#f7a7b2' : (theme === 'dark' ? '#6fa8cc' : '#8eb6c9'),
        roughness: 0.18,
        metalness: 0.08,
        transparent: true,
        opacity: 0.84,
        emissive: theme === 'dark' ? '#3b7396' : '#000000',
        emissiveIntensity: theme === 'dark' ? 0.35 : 0,
      }),
    )
    glass.position.set(centerX, height + 2.6, centerZ)
    glass.userData = { role: 'building-detail' }
    group.add(glass)
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(lanternWidth + 2.4, 0.45, lanternDepth + 2.4),
      roofMaterial,
    )
    frame.position.set(centerX, height + 5.2, centerZ)
    frame.userData = { role: 'building-roof' }
    group.add(frame)
  }
}

function addPavilionRoof(group: THREE.Group, building: Building, height: number, selected: boolean, theme: SceneThemeMode): void {
  const palette = SCENE_PALETTE[theme]
  const width = Math.max(18, building.size[0])
  const depth = Math.max(14, building.size[1])
  const radius = Math.min(width, depth) * 0.62
  const roofMaterial = new THREE.MeshStandardMaterial({
    color: selected ? palette.roofSelected : (theme === 'dark' ? '#6b4139' : '#9b5e52'),
    roughness: 0.9,
    side: THREE.DoubleSide,
  })
  const lower = new THREE.Mesh(new THREE.CylinderGeometry(1.8, radius, 3.4, 4), roofMaterial)
  lower.rotation.y = Math.PI / 4
  lower.position.y = height + 1.7
  lower.userData = { role: 'building-roof' }
  group.add(lower)
  const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.35, radius * 0.58, 2.4, 4), roofMaterial)
  upper.rotation.y = Math.PI / 4
  upper.position.y = height + 4.6
  upper.userData = { role: 'building-roof' }
  group.add(upper)
}

function buildGate(group: THREE.Group, building: Building, selected: boolean, theme: SceneThemeMode): void {
  const palette = SCENE_PALETTE[theme]
  const width = building.size[0]
  const depth = building.size[1]
  const height = Math.max(6.5, building.height)
  const material = new THREE.MeshStandardMaterial({
    color: buildingColor(building, selected, theme),
    roughness: 0.8,
    emissive: selected ? palette.selected : '#000000',
    emissiveIntensity: selected ? 0.16 : 0,
  })
  const pillarWidth = Math.max(2.2, width * 0.17)
  const parts: BoxPart[] = [
    { width: pillarWidth, height, depth: Math.max(2.6, depth * 0.58), x: -width * 0.34, y: height / 2, z: 0 },
    { width: pillarWidth, height, depth: Math.max(2.6, depth * 0.58), x: width * 0.34, y: height / 2, z: 0 },
    { width: width * 0.78, height: 1.5, depth: 2.1, x: 0, y: height - 1.2, z: 0 },
  ]
  const body = mergeBoxes(parts, material, 'building-body')
  if (!body) return
  group.add(body)
  addOutline(group, body, selected, theme)

  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.34, 1.5, 2.4),
    new THREE.MeshStandardMaterial({ color: '#7d2c31', roughness: 0.7 }),
  )
  sign.position.set(0, height - 2.5, 0)
  sign.userData = { role: 'building-detail' }
  group.add(sign)
}

function buildPavilion(group: THREE.Group, building: Building, height: number, selected: boolean, theme: SceneThemeMode): void {
  const palette = SCENE_PALETTE[theme]
  const footprintWidth = Math.max(18, building.size[0])
  const footprintDepth = Math.max(14, building.size[1])
  const terraceRadius = Math.min(footprintWidth, footprintDepth) * 0.52
  const terraceHeight = 1.25
  const terraceMaterial = new THREE.MeshStandardMaterial({
    color: theme === 'dark' ? '#3a3c3e' : '#d4cdbc',
    roughness: 0.96,
  })
  const terrace = new THREE.Mesh(
    new THREE.CylinderGeometry(terraceRadius * 0.92, terraceRadius, terraceHeight, 12),
    terraceMaterial,
  )
  terrace.position.y = terraceHeight / 2
  terrace.userData = { role: 'landscape-terrace' }
  group.add(terrace)

  const step = new THREE.Mesh(
    new THREE.CylinderGeometry(terraceRadius * 0.82, terraceRadius * 0.94, 0.38, 12),
    new THREE.MeshStandardMaterial({ color: theme === 'dark' ? '#2e3133' : '#c5bdac', roughness: 1 }),
  )
  step.position.y = terraceHeight + 0.19
  step.userData = { role: 'landscape-step' }
  group.add(step)

  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: selected ? palette.selected : (theme === 'dark' ? '#7d4d42' : '#b66f5d'),
    roughness: 0.82,
    emissive: selected ? palette.selected : '#000000',
    emissiveIntensity: selected ? 0.16 : 0,
  })
  const floorHeight = 0.55
  const floor = new THREE.Mesh(
    new THREE.CylinderGeometry(terraceRadius * 0.76, terraceRadius * 0.8, floorHeight, 12),
    new THREE.MeshStandardMaterial({ color: theme === 'dark' ? '#4a433a' : '#9d8972', roughness: 0.9 }),
  )
  floor.position.y = terraceHeight + 0.38 + floorHeight / 2
  floor.userData = { role: 'landscape-floor' }
  group.add(floor)

  const columnHeight = Math.max(4.2, height * 1.05)
  const columnRadius = terraceRadius * 0.62
  const columnGeometry = new THREE.CylinderGeometry(0.72, 0.86, columnHeight, 8)
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2
    const column = new THREE.Mesh(columnGeometry, bodyMaterial)
    column.position.set(
      Math.cos(angle) * columnRadius,
      terraceHeight + 0.38 + floorHeight + columnHeight / 2,
      Math.sin(angle) * columnRadius,
    )
    column.userData = { role: 'building-body' }
    group.add(column)
  }

  const coreHeight = columnHeight * 0.68
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(terraceRadius * 0.3, terraceRadius * 0.34, coreHeight, 8),
    bodyMaterial,
  )
  base.position.y = terraceHeight + 0.38 + floorHeight + coreHeight / 2
  base.userData = { role: 'building-body' }
  group.add(base)
  addOutline(group, base, selected, theme)
  addPavilionRoof(
    group,
    building,
    terraceHeight + 0.38 + floorHeight + columnHeight,
    selected,
    theme,
  )
}

export function buildingColor(building: Pick<Building, 'category' | 'color'>, selected = false, theme: SceneThemeMode = 'light'): string {
  if (selected) return SCENE_PALETTE[theme].selected
  if (theme === 'dark') {
    return BUILDING_COLOR_DARK[building.category] ?? '#2a333d'
  }
  return building.color ?? BUILDING_COLOR[building.category] ?? COLORS.roof
}

export function buildBuildingModel(building: Building, selected: boolean, theme: SceneThemeMode = 'light'): THREE.Group {
  const palette = SCENE_PALETTE[theme]
  const group = new THREE.Group()
  const height = Math.max(1, building.height)
  addGroundShadow(group, footprintPoints(building), building.position, theme)

  if (building.category === 'gate') {
    buildGate(group, building, selected, theme)
  } else if (building.category === 'landscape') {
    buildPavilion(group, building, height, selected, theme)
  } else {
    const body = new THREE.Mesh(
      extrudeFootprint(footprintPoints(building), building.position, height),
      new THREE.MeshStandardMaterial({
        color: buildingColor(building, selected, theme),
        roughness: 0.86,
        metalness: 0.02,
        emissive: selected ? palette.selected : '#000000',
        emissiveIntensity: selected ? 0.16 : 0,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    )
    body.userData = { role: 'building-body' }
    group.add(body)
    addOutline(group, body, selected, theme)
    addFacadeDetail(group, building, height, selected, theme)
    addEntrance(group, building, height, theme)
    addRoof(group, building, height, selected, theme)
  }

  group.position.set(building.position[0], LAYER.building, building.position[1])
  return group
}
