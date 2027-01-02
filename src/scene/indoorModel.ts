/**
 * 3D 室内剖切建模层（借鉴 NJUPT studev 的同场景楼层剖切方案）。
 *
 * 设计要点：
 *  1. 室内与室外处于同一个 Three.js 世界坐标系（`local-meters`），切楼层只做两件事：
 *     - 将目标建筑在当前楼层以上的屋顶与上层体块移开，保留半透明下层基座并铺开当前层楼板（`plate`）；
 *     - 将周边建筑平滑压低（`flatten`），消除遮挡。
 *  2. 每层只画高辨识度的建筑学要素：楼板底盘、内缩走廊缝隙的房间低矮体块（1.35m 剖切隔断墙）、
 *     竖向交通核（阶梯楼梯 / 玻璃电梯井 / 坡道）以及出入口门户标牌。
 *  3. 若某房间尚未手工描 `polygon`，自动按建筑主方向（`principalBearing`）在楼板内合成规整房间格，
 *     保证编辑器新增占位房间也能立即在 3D 剖切中可视化与点选。
 */
import * as THREE from 'three'
import { lectureCutaway } from './lectureCutaway'
import type { Building, CampusData } from '../data/campusData'
import type { CampusPortal, CampusRoom } from '../../packages/campus-schema/src/index'
import { buildingPolygon, pointInWorldPolygon } from './displayRules'
import { insetOrthogonal, interiorAnchor } from './planGeometry'
import { isLibraryPlan } from '../data/libraryPlan'
import { extrudeFootprint, footprintShape, type Vec2 } from './geo'
import { LAYER, ROOM_PALETTE, SCENE_PALETTE, type SceneThemeMode } from './theme'

export interface ResolvedIndoorRoom {
  id: string
  name: string
  kind: string
  aliases?: string[]
  polygon: Vec2[]
  shrunkPolygon: Vec2[]
  center: Vec2
  spanMeters: number
  picked: boolean
}

export interface ResolvedIndoorCore {
  id: string
  kind: 'stairs' | 'elevator' | 'ramp'
  at: Vec2
  targetLevels: number[]
}

export interface ResolvedIndoorPortal {
  id: string
  kind: CampusPortal['kind']
  at: Vec2
}

export interface ResolvedIndoorFloorPlan {
  buildingIndex: number
  building: Building
  level: number
  floorName: string
  elevationY: number
  wallHeight: number
  plate: Vec2[]
  openings: Vec2[][]
  lowerSlabs: { plate: Vec2[]; openings: Vec2[][]; y: number }[]
  principalAngleRad: number
  rooms: ResolvedIndoorRoom[]
  cores: ResolvedIndoorCore[]
  portals: ResolvedIndoorPortal[]
}

export interface IndoorLabelSpec {
  id: string
  text: string
  badge?: string
  kind: 'room' | 'core' | 'portal' | 'atrium'
  roomKind?: string
  worldPosition: [number, number, number]
  spanMeters: number
  picked: boolean
}

export interface BuiltIndoorCutaway {
  group: THREE.Group
  roomMeshes: THREE.Mesh[]
  labels: IndoorLabelSpec[]
  plan: ResolvedIndoorFloorPlan
}

export const ROOM_KIND_LABELS: Record<string, string> = {
  classroom: '教室',
  study: '自习阅览',
  lab: '实验室',
  dining: '餐饮档口',
  shop: '校园商铺',
  service: '公共服务',
  office: '办公研讨',
  restroom: '洗手间',
  other: '室内空间',
}

/** 计算建筑外轮廓最长边的方向角（弧度），用于对齐剖切相机朝向与自动房间排布。 */
export function principalBearingRad(points: Vec2[]): number {
  if (points.length < 2) return 0
  let bestLenSq = 0
  let angle = 0
  for (let i = 0; i < points.length; i += 1) {
    const [x1, z1] = points[i]
    const [x2, z2] = points[(i + 1) % points.length]
    const dx = x2 - x1
    const dz = z2 - z1
    const lenSq = dx * dx + dz * dz
    if (lenSq > bestLenSq) {
      bestLenSq = lenSq
      angle = Math.atan2(dz, dx)
    }
  }
  return angle
}

export function polygonCentroid2D(points: Vec2[]): Vec2 {
  if (!points.length) return [0, 0]
  let sx = 0
  let sz = 0
  for (const [x, z] of points) {
    sx += x
    sz += z
  }
  return [sx / points.length, sz / points.length]
}

export function polygonSpanMeters(points: Vec2[]): number {
  if (!points.length) return 0
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const [x, z] of points) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  return Math.hypot(maxX - minX, maxZ - minZ)
}

/** 向多边形质心内缩微距（留出走廊与隔墙缝隙，借鉴 studev `shrink(geometry, 0.97)`）。 */
export function shrinkPolygon(points: Vec2[], factor = 0.95): Vec2[] {
  if (points.length < 3) return points
  const [cx, cz] = polygonCentroid2D(points)
  return points.map(([x, z]) => [cx + (x - cx) * factor, cz + (z - cz) * factor])
}

/** 为尚未手绘 polygon 的占位房间沿建筑主方向自动生成落在轮廓内的规整房间格。 */
export function synthesizePlaceholderRoomPolygons(
  plate: Vec2[],
  count: number,
  angleRad: number,
): Vec2[][] {
  if (count <= 0 || plate.length < 3) return []
  const center = polygonCentroid2D(plate)
  const cos = Math.cos(-angleRad)
  const sin = Math.sin(-angleRad)
  const toLocal = ([x, z]: Vec2): Vec2 => {
    const dx = x - center[0]
    const dz = z - center[1]
    return [dx * cos - dz * sin, dx * sin + dz * cos]
  }
  const toWorld = ([lx, lz]: Vec2): Vec2 => {
    const c = Math.cos(angleRad)
    const s = Math.sin(angleRad)
    return [center[0] + lx * c - lz * s, center[1] + lx * s + lz * c]
  }

  const localPts = plate.map(toLocal)
  const minX = Math.min(...localPts.map(([x]) => x))
  const maxX = Math.max(...localPts.map(([x]) => x))
  const minZ = Math.min(...localPts.map(([, z]) => z))
  const maxZ = Math.max(...localPts.map(([, z]) => z))
  const width = Math.max(8, (maxX - minX) * 0.78)
  const depth = Math.max(6, (maxZ - minZ) * 0.72)
  const originX = (minX + maxX) / 2 - width / 2
  const originZ = (minZ + maxZ) / 2 - depth / 2

  const rows = depth >= 16 && count >= 3 ? 2 : 1
  const cols = Math.max(1, Math.ceil(count / rows))
  const corridorGap = rows === 2 ? Math.min(3.4, depth * 0.16) : 0
  const rowDepth = (depth - corridorGap) / rows
  const colWidth = width / cols

  const results: Vec2[][] = []
  for (let idx = 0; idx < count; idx += 1) {
    const row = idx % rows
    const col = Math.floor(idx / rows)
    const x0 = originX + col * colWidth + 0.5
    const x1 = originX + (col + 1) * colWidth - 0.5
    const z0 = originZ + row * (rowDepth + corridorGap) + 0.5
    const z1 = z0 + rowDepth - 1
    const candidate = [
      toWorld([x0, z0]),
      toWorld([x1, z0]),
      toWorld([x1, z1]),
      toWorld([x0, z1]),
    ]
    const c = polygonCentroid2D(candidate)
    if (pointInWorldPolygon(c, plate)) {
      results.push(candidate)
    } else {
      // Fallback compact box near plate centroid
      const s = Math.max(2.5, Math.min(width, depth) * 0.14)
      const offset = (idx - (count - 1) / 2) * (s * 1.15)
      results.push([
        toWorld([offset - s * 0.45, -s * 0.45]),
        toWorld([offset + s * 0.45, -s * 0.45]),
        toWorld([offset + s * 0.45, s * 0.45]),
        toWorld([offset - s * 0.45, s * 0.45]),
      ])
    }
  }
  return results
}

export function resolveIndoorFloorPlan(
  data: CampusData,
  buildingIndex: number,
  level: number,
  pickedRoomId: string | null = null,
): ResolvedIndoorFloorPlan | null {
  const building = data.buildings[buildingIndex]
  if (!building || !Array.isArray(building.floors) || building.floors.length === 0) return null
  const floor = building.floors.find((item) => item.level === level)
  if (!floor) return null

  const plate: Vec2[] = Array.isArray(floor.footprint) && floor.footprint.length >= 3
    ? (floor.footprint as Vec2[])
    : buildingPolygon(building)
  const angleRad = principalBearingRad(plate)

  const sortedFloors = [...building.floors].sort((a, b) => a.level - b.level)
  const aboveGroundCount = Math.max(1, sortedFloors.filter((f) => f.level >= 0).length)
  const unitFloorHeight = Math.min(4.8, Math.max(3.6, building.height / Math.max(aboveGroundCount, 2)))
  const lowerSlabs: ResolvedIndoorFloorPlan['lowerSlabs'] = []
  let nextY: number = LAYER.indoorSlab
  for (const f of sortedFloors) {
    if (f.level < 0 || f.level >= level) continue
    lowerSlabs.push({ plate: f.footprint ?? buildingPolygon(building), openings: f.openings ?? [], y: nextY })
    if (building.west?.kind==='dining' && f.level===0) {
      lowerSlabs.push({plate:building.west.east, openings:[], y:nextY})
    }
    nextY += f.height ?? unitFloorHeight
  }
  const layered = !!building.court || building.west?.kind==='dining' || isLibraryPlan(building) || sortedFloors.some(f => f.openings?.length)
  const elevationY = level < 0
    ? LAYER.indoorSlab - 0.15
    : layered ? nextY : LAYER.indoorSlab + level * unitFloorHeight
  const wallHeight = Math.min(1.55, Math.max(1.15, unitFloorHeight * 0.32))

  const rawRooms = (floor.rooms ?? []) as CampusRoom[]
  const missingIndices = rawRooms
    .map((room, idx) => (Array.isArray(room.polygon) && room.polygon.length >= 3 ? -1 : idx))
    .filter((idx) => idx >= 0)
  const synthesized = synthesizePlaceholderRoomPolygons(plate, missingIndices.length, angleRad)
  let synthCursor = 0

  const rooms: ResolvedIndoorRoom[] = rawRooms.map((room) => {
    const hasPoly = Array.isArray(room.polygon) && room.polygon.length >= 3
    const poly: Vec2[] = hasPoly
      ? (room.polygon as Vec2[])
      : (synthesized[synthCursor++] ?? plate)
    const shrunk = insetOrthogonal(poly, 0.20) ?? shrinkPolygon(poly, 0.95)
    return {
      id: room.id,
      name: room.name,
      kind: room.kind ?? 'other',
      aliases: room.aliases,
      polygon: poly,
      shrunkPolygon: shrunk,
      center: poly.length > 4 ? interiorAnchor(shrunk) : polygonCentroid2D(shrunk),
      spanMeters: polygonSpanMeters(shrunk),
      picked: pickedRoomId === room.id,
    }
  })

  // Collect vertical connectors touching (building.id, level)
  const coreMap = new Map<string, ResolvedIndoorCore>()
  const plateCenter = polygonCentroid2D(plate)
  let autoCoreIdx = 0
  for (const connector of data.connectors ?? []) {
    const matchesFrom = connector.from.building === building.id && connector.from.level === level
    const matchesTo = connector.to.building === building.id && connector.to.level === level
    if (!matchesFrom && !matchesTo) continue
    const otherLevel = matchesFrom ? connector.to.level : connector.from.level
    const pos: Vec2 = Array.isArray(connector.position) && connector.position.length === 2
      ? [connector.position[0], connector.position[1]]
      : [plateCenter[0] + (autoCoreIdx++ - 0.5) * 8, plateCenter[1]]
    const key = `${connector.kind}:${pos[0].toFixed(1)},${pos[1].toFixed(1)}`
    const existing = coreMap.get(key)
    if (existing) {
      if (!existing.targetLevels.includes(otherLevel)) existing.targetLevels.push(otherLevel)
    } else {
      coreMap.set(key, {
        id: connector.id,
        kind: connector.kind,
        at: pos,
        targetLevels: [otherLevel],
      })
    }
  }

  const rawPortals = ((floor as { portals?: CampusPortal[] }).portals ?? [])
  const portals: ResolvedIndoorPortal[] = rawPortals
    .filter((p) => Array.isArray(p?.at) && p.at.length === 2)
    .map((p) => ({ id: p.id, kind: p.kind, at: [p.at[0], p.at[1]] }))

  if (portals.length === 0 && building.entrance?.position && (building.entrance.level ?? 0) === level) {
    portals.push({
      id: `${building.id}-main-entrance`,
      kind: 'entrance',
      at: [building.entrance.position[0], building.entrance.position[1]],
    })
  }

  return {
    buildingIndex,
    building,
    level,
    floorName: floor.name || (level < 0 ? `B${-level}` : `${level + 1}F`),
    elevationY,
    wallHeight,
    plate,
    openings: floor.openings ?? [],
    lowerSlabs: layered ? lowerSlabs : [],
    principalAngleRad: angleRad,
    rooms,
    cores: [...coreMap.values()],
    portals,
  }
}

export function buildIndoorCutaway(
  plan: ResolvedIndoorFloorPlan,
  theme: SceneThemeMode = 'light',
): BuiltIndoorCutaway {
  const palette = SCENE_PALETTE[theme]
  const roomColors = ROOM_PALETTE[theme]
  const group = new THREE.Group()
  group.name = `indoor-cutaway-${plan.building.id}-${plan.level}`

  const roomMeshes: THREE.Mesh[] = []
  const labels: IndoorLabelSpec[] = []
  const pivot = plan.building.position

  // 1. Translucent lower stories plinth when viewing upper floors (2F+)
  if (plan.lowerSlabs.length) {
    for (const lower of plan.lowerSlabs) {
      const slab = new THREE.Mesh(extrudeFootprint(lower.plate, pivot, 0.45, lower.openings),
        new THREE.MeshStandardMaterial({ color: palette.shellGhost, transparent: true, opacity: 0.52, depthWrite: false }))
      slab.position.set(pivot[0], lower.y - 0.45, pivot[1])
      slab.userData = { role: 'indoor-lower-slab' }
      group.add(slab)
    }
  } else if (plan.elevationY > LAYER.indoorSlab + 0.6) {
    const plinthHeight = plan.elevationY - LAYER.building
    const ghostBody = new THREE.Mesh(
      extrudeFootprint(plan.plate, pivot, plinthHeight),
      new THREE.MeshStandardMaterial({
        color: palette.shellGhost,
        transparent: true,
        opacity: theme === 'dark' ? 0.24 : 0.28,
        roughness: 0.9,
        depthWrite: false,
      }),
    )
    ghostBody.position.set(pivot[0], LAYER.building, pivot[1])
    ghostBody.userData = { role: 'indoor-plinth-ghost' }
    group.add(ghostBody)
  }

  // 2. Crisp architectural floor slab plate (`plate`)
  const slabThickness = 0.42
  const slabMesh = new THREE.Mesh(
    extrudeFootprint(plan.plate, pivot, slabThickness, plan.openings),
    new THREE.MeshStandardMaterial({
      color: palette.slab,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    }),
  )
  slabMesh.position.set(pivot[0], plan.elevationY - slabThickness, pivot[1])
  slabMesh.userData = { role: 'indoor-slab' }
  slabMesh.renderOrder = 10
  group.add(slabMesh)
  if (plan.building.west?.kind==='dining' && plan.level===0) {
    const east = new THREE.Mesh(extrudeFootprint(plan.building.west.east,pivot,slabThickness),slabMesh.material.clone())
    east.position.copy(slabMesh.position)
    east.renderOrder = slabMesh.renderOrder
    east.userData = { role:'indoor-slab' }
    group.add(east)
  }

  for (const [i,opening] of plan.openings.entries()) {
    if (isLibraryPlan(plan.building)) {
      const center = polygonCentroid2D(opening)
      const outer = insetOrthogonal(opening,-.22)!
      const edge = new THREE.Mesh(extrudeFootprint(outer, center, .9, [opening]),
        new THREE.MeshStandardMaterial({color: '#228b87', transparent: true, opacity: .65}))
      edge.position.set(center[0],plan.elevationY,center[1])
      edge.userData = {role:'indoor-atrium-rail'}
      group.add(edge)
      labels.push({
        id: 'atrium-'+i, kind: 'atrium', text: '中庭', picked: false,
        worldPosition: [center[0],plan.elevationY+.1,center[1]],
        spanMeters: polygonSpanMeters(opening),
      })
    }
    const rail = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(opening.map(([x,z]) => new THREE.Vector3(x,plan.elevationY + .9,z))),
      new THREE.LineBasicMaterial({ color: theme === 'dark' ? '#77d8cf' : '#137775' }),
    )
    rail.userData = { role: 'indoor-atrium-rim' }
    group.add(rail)
  }

  // Perimeter slab architectural rim
  const rimPoints = [...plan.plate, plan.plate[0]].map(([x, z]) => new THREE.Vector3(x, plan.elevationY + 0.04, z))
  const rimLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(rimPoints),
    new THREE.LineBasicMaterial({
      color: palette.slabEdge,
      transparent: true,
      opacity: 0.85,
    }),
  )
  rimLine.renderOrder = 11
  rimLine.userData = { role: 'indoor-slab-rim' }
  group.add(rimLine)

  // Subtle exterior cutaway curb wall (0.55m perimeter sill)
  const sillWall = new THREE.LineSegments(
    new THREE.EdgesGeometry(slabMesh.geometry, 24),
    new THREE.LineBasicMaterial({
      color: palette.slabEdge,
      transparent: true,
      opacity: 0.4,
    }),
  )
  sillWall.position.copy(slabMesh.position)
  group.add(sillWall)

  // 3. Open-top 3D architectural rooms: recessed floor tile pad + hollow 3D perimeter partition walls
  for (const room of plan.rooms) {
    const baseColor = room.picked
      ? roomColors.picked
      : (roomColors[room.kind] ?? roomColors.other)
    const garage = room.id === 'c5-garage' && !!plan.building.court?.garden
    const wallHeight = garage ? .15 : room.picked ? plan.wallHeight + 0.38 : plan.wallHeight

    // 3a. Recessed interior room floor tile (full polygon for 100% reliable 3D raycast picking)
    const floorPadThickness = 0.14
    const floorPadGeo = extrudeFootprint(room.shrunkPolygon, room.center, floorPadThickness)
    const floorPadMat = new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: 0.82,
      metalness: 0.02,
      transparent: true,
      opacity: room.picked ? 0.94 : (theme === 'dark' ? 0.78 : 0.84),
      emissive: room.picked ? palette.selected : '#000000',
      emissiveIntensity: room.picked ? 0.2 : 0,
    })
    const roomMesh = new THREE.Mesh(floorPadGeo, floorPadMat)
    roomMesh.position.set(room.center[0], plan.elevationY + 0.02, room.center[1])
    roomMesh.renderOrder = room.picked ? 15 : 13
    roomMesh.userData = {
      kind: 'room',
      role: 'indoor-room',
      buildingIndex: plan.buildingIndex,
      buildingId: plan.building.id,
      level: plan.level,
      roomId: room.id,
      roomName: room.name,
      roomKind: room.kind,
    }
    group.add(roomMesh)
    roomMeshes.push(roomMesh)

    // 3b. Hollow 3D perimeter partition walls (0.36m architectural wall thickness)
    const innerFactor = Math.max(0.76, Math.min(0.93, 1 - 0.72 / Math.max(4, room.spanMeters)))
    const innerPoly = insetOrthogonal(room.shrunkPolygon, 0.36) ?? shrinkPolygon(room.shrunkPolygon, innerFactor)
    const wallOuterShape = footprintShape(room.shrunkPolygon, room.center)
    const wallHoleShape = footprintShape(innerPoly, room.center)
    const holePts = wallHoleShape.getPoints()
    if (holePts.length >= 3) {
      const holePath = new THREE.Path(holePts)
      wallOuterShape.holes.push(holePath)
    }
    const wallGeo = new THREE.ExtrudeGeometry(wallOuterShape, { depth: wallHeight, bevelEnabled: false })
    wallGeo.rotateX(-Math.PI / 2)

    const wallColor = new THREE.Color(baseColor).lerp(
      new THREE.Color(theme === 'dark' ? '#cbd5e1' : '#ffffff'),
      room.picked ? 0.16 : 0.34,
    )
    const wallMat = new THREE.MeshStandardMaterial({
      color: wallColor,
      roughness: 0.65,
      metalness: 0.04,
      emissive: room.picked ? palette.selected : '#000000',
      emissiveIntensity: room.picked ? 0.24 : 0,
    })
    const wallMesh = new THREE.Mesh(wallGeo, wallMat)
    wallMesh.position.set(room.center[0], plan.elevationY + 0.03, room.center[1])
    wallMesh.renderOrder = room.picked ? 16 : 14
    wallMesh.userData = { ...roomMesh.userData, role: 'indoor-room-wall' }
    group.add(wallMesh)
    roomMeshes.push(wallMesh)

    // 3c. Crisp architectural top wall cap outline
    const topLoopPts = [...room.shrunkPolygon, room.shrunkPolygon[0]].map(
      ([x, z]) => new THREE.Vector3(x, plan.elevationY + wallHeight + 0.05, z),
    )
    const topRim = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(topLoopPts),
      new THREE.LineBasicMaterial({
        color: room.picked ? palette.selectedEdge : palette.buildingEdge,
        transparent: true,
        opacity: room.picked ? 1 : 0.72,
      }),
    )
    topRim.renderOrder = 17
    topRim.userData = { role: 'indoor-room-rim' }
    group.add(topRim)

    labels.push({
      id: room.id,
      text: room.name,
      badge: garage ? '车库' : ROOM_KIND_LABELS[room.kind] ?? '房间',
      kind: 'room',
      roomKind: room.kind,
      worldPosition: [room.center[0], plan.elevationY + wallHeight * 0.55 + 0.35, room.center[1]],
      spanMeters: room.spanMeters,
      picked: room.picked,
    })
  }

  if (plan.building.court?.garden) {
    group.add(lectureCutaway(plan,labels,theme === 'dark'))
  }

  // 4. Vertical cores: stairs (stepped flights), elevators (glass cab shaft), ramps
  for (const core of plan.cores) {
    const coreGroup = new THREE.Group()
    coreGroup.position.set(core.at[0], plan.elevationY + 0.04, core.at[1])
    coreGroup.rotation.y = -plan.principalAngleRad
    coreGroup.userData = { role: 'indoor-core', coreKind: core.kind, id: core.id }

    if (core.kind === 'elevator') {
      const shaft = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, plan.wallHeight + 0.9, 3.4),
        new THREE.MeshStandardMaterial({
          color: theme === 'dark' ? '#38bdf8' : '#0284c7',
          transparent: true,
          opacity: 0.52,
          roughness: 0.25,
          metalness: 0.2,
        }),
      )
      shaft.position.y = (plan.wallHeight + 0.9) / 2
      coreGroup.add(shaft)
      const frame = new THREE.LineSegments(
        new THREE.EdgesGeometry(shaft.geometry),
        new THREE.LineBasicMaterial({ color: theme === 'dark' ? '#7dd3fc' : '#0369a1' }),
      )
      frame.position.copy(shaft.position)
      coreGroup.add(frame)
    } else {
      const stepMat = new THREE.MeshStandardMaterial({
        color: theme === 'dark' ? '#eab308' : '#d97706',
        roughness: 0.7,
      })
      const steps = 5
      for (let s = 0; s < steps; s += 1) {
        const h = ((s + 1) / steps) * (plan.wallHeight + 0.35)
        const tread = new THREE.Mesh(new THREE.BoxGeometry(3.2, h, 0.72), stepMat)
        tread.position.set(0, h / 2, (s - (steps - 1) / 2) * 0.78)
        coreGroup.add(tread)
      }
    }
    group.add(coreGroup)

    const coreTitle = core.kind === 'elevator' ? '电梯' : core.kind === 'ramp' ? '无障碍坡道' : '楼梯'
    labels.push({
      id: `core-${core.id}`,
      text: coreTitle,
      kind: 'core',
      worldPosition: [core.at[0], plan.elevationY + plan.wallHeight + 1.1, core.at[1]],
      spanMeters: 14,
      picked: false,
    })
  }

  // 5. Entrance & door portals
  for (const portal of plan.portals) {
    const isMainEntrance = portal.kind === 'entrance'
    const marker = new THREE.Mesh(
      new THREE.CylinderGeometry(isMainEntrance ? 1.65 : 1.15, isMainEntrance ? 1.85 : 1.25, 0.28, 20),
      new THREE.MeshStandardMaterial({
        color: isMainEntrance ? (theme === 'dark' ? '#34d399' : '#0d9488') : (theme === 'dark' ? '#94a3b8' : '#64748b'),
        roughness: 0.5,
      }),
    )
    marker.position.set(portal.at[0], plan.elevationY + 0.18, portal.at[1])
    marker.userData = { role: 'indoor-portal', portalKind: portal.kind, id: portal.id }
    group.add(marker)

    if (isMainEntrance) {
      labels.push({
        id: `portal-${portal.id}`,
        text: '出入口',
        kind: 'portal',
        worldPosition: [portal.at[0], plan.elevationY + 1.05, portal.at[1]],
        spanMeters: 16,
        picked: false,
      })
    }
  }

  return { group, roomMeshes, labels, plan }
}
