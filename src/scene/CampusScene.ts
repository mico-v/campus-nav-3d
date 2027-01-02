import { teachingShell } from './teachingCourts'
import { westArchitecture } from './westArchitecture'
import { groundRings, parcelHost } from '../data/shihuWest'
import { architecturalRelief } from './architecture'
import { tianpingLandmark } from '../data/tianping'
import { aprons, gardens, skyline, streetscape } from './shihu-landscape'
import { buildingCaption } from '../ui/map-labels'
import { campusStreets } from '../data/shihuGeometry'
import { isLibraryPlan } from '../data/libraryPlan'
import { exterior, pointOnly } from '../data/shihu'
import { indoorDraft } from '../navigation/indoor-route'
import { avenueLamps, configureDetail, surveyLandmarks, updateDetail } from './shihu-detail'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Building, CampusData } from '../data/campusData'
import { selectionKey, type Selection } from '../editor/types'
import type { PickedEntity } from '../interaction'
import { COLORS, LAYER, SCENE_PALETTE, type SceneThemeMode } from './theme'
import {
  buildGround,
  buildZones,
  buildWaters,
  buildFields,
  buildTrees,
  buildRoads,
  buildRoadJunctions,
  buildBuilding,
  buildPois,
  buildingColor,
  type BuiltLabel,
} from './builders'
import {
  areaPolygon,
  buildingPolygon,
  deriveCampusBounds,
  poiDisplayLevel,
  resolvedPoi,
  visiblePois,
  waterPolygon,
  type RoadDisplayOptions,
} from './displayRules'
import { buildRoadOutline } from './geo'
import {
  buildIndoorCutaway,
  polygonCentroid2D,
  polygonSpanMeters,
  principalBearingRad,
  resolveIndoorFloorPlan,
  type BuiltIndoorCutaway,
  type IndoorLabelSpec,
} from './indoorModel'
import {
  RenderMetricsMonitor,
  evaluateRenderBudget,
  type RenderBudget,
  type RenderBudgetResult,
  type RenderMetrics,
} from '../performance/metrics'

/**
 * 手机端手势映射：单指平移、双指旋转+缩放。桌面端 mouseButtons 保持默认。
 * 抽成纯函数便于不启动 WebGL/DOM 就能断言，构造 CampusScene 时统一调用。
 */
export function configureTouchGestures(controls: OrbitControls): void {
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE }
}

export interface SceneDisplayOptions extends RoadDisplayOptions {
  showBuildings?: boolean
  showPaths?: boolean
  showWater?: boolean
  showFields?: boolean
  showTrees?: boolean
  showZones?: boolean
  showPois?: boolean
  showLabels?: boolean
  showEditorAids?: boolean
}

export interface CameraMotionOptions {
  animate?: boolean
  durationMs?: number
}

export interface IndoorViewOptions extends CameraMotionOptions {
  focus?: boolean
}

export interface CameraOrientation {
  bearingDeg: number
  pitchDeg: number
  isTopDown: boolean
  distance: number
}

interface BuildingLabelEntry {
  buildingIndex: number
  name: string
  tier: 1 | 2 | 3
  corners: [number,number][]
  worldPosition: [number, number, number]
  element: HTMLElement
}

interface IndoorLabelEntry {
  spec: IndoorLabelSpec
  widthEstimate: number
  element: HTMLElement
}

interface CameraTween {
  startMs: number
  durationMs: number
  fromPos: THREE.Vector3
  toPos: THREE.Vector3
  fromTarget: THREE.Vector3
  toTarget: THREE.Vector3
  fromUp: THREE.Vector3
  toUp: THREE.Vector3
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

function canAnimateInEnv(): boolean {
  return typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
}

export class CampusScene {
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  readonly controls: OrbitControls
  readonly renderer: THREE.WebGLRenderer
  readonly campusGroup = new THREE.Group()
  readonly indoorGroup = new THREE.Group()
  clickableObjects: THREE.Object3D[] = []
  labels: BuiltLabel[] = []

  private readonly host: HTMLDivElement
  private readonly labelLayer: HTMLDivElement
  private data!: CampusData
  private selectedIndex = 0
  private theme: SceneThemeMode = 'light'
  private hemiLight!: THREE.HemisphereLight
  private keyLight!: THREE.DirectionalLight
  private fillLight!: THREE.DirectionalLight

  private readonly tempVector = new THREE.Vector3()
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointer = new THREE.Vector2()
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private readonly highlightGroup = new THREE.Group()
  private readonly editorAidGroup = new THREE.Group()
  private surveyObjects: THREE.Group[] = []
  private readonly buildingObjects = new Map<number, THREE.Group>()
  private readonly roadObjects = new Map<number, THREE.Group[]>()
  private readonly poiObjects = new Map<string, THREE.Group>()
  private baseClickableObjects: THREE.Object3D[] = []
  private buildingLabels: BuildingLabelEntry[] = []
  private indoorLabels: IndoorLabelEntry[] = []
  private labelObstacles: Array<{ x: number; y: number; width: number; height: number }> = []
  walkMarker: [number, number] | null = null
  private indoorCutaway: BuiltIndoorCutaway | null = null
  private indoorState: { buildingIndex: number; level: number; pickedRoomId: string | null } | null = null
  private flattenCurrent = 1
  private flattenTarget = 1
  private flattenFrom = 1
  private flattenStartMs = 0
  private readonly flattenDurationMs = 420
  private cameraTween: CameraTween | null = null
  private saved3DOffset: THREE.Vector3 | null = null

  private editorPreviewBase: { key: string; building?: [number, number]; road?: Map<THREE.Group, [number, number]>; poi?: [number, number] } | null = null
  private editorSelection: Selection = null
  private editorEditMode = false
  private editorDrag: { start: THREE.Vector3; last: THREE.Vector3 } | null = null
  private pointerDownScreen: [number, number] | null = null
  onGroundEdit: ((point: [number, number], phase: 'start' | 'move' | 'end', selection: Selection) => void) | null = null
  onSelectionChange: ((selection: Selection) => void) | null = null
  onEntityLabelClick: ((entity: PickedEntity) => void) | null = null
  onFrameRequest: (() => void) | null = null

  private roadDisplayOptions: RoadDisplayOptions = {}
  private displayOptions: SceneDisplayOptions = {}
  private campusSize = 1
  private readonly metrics = new RenderMetricsMonitor()
  private readonly softwareGL: boolean

  constructor(host: HTMLDivElement, labelLayer: HTMLDivElement) {
    this.host = host
    if (labelLayer === host) {
      const overlay = document.createElement('div')
      overlay.className = 'scene-label-layer'
      host.appendChild(overlay)
      this.labelLayer = overlay
    } else {
      this.labelLayer = labelLayer
    }

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, logarithmicDepthBuffer: true })
    const gl = this.renderer.getContext?.()
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    this.softwareGL = !!info && /swiftshader|llvmpipe|softpipe|software rasterizer|basic render driver/i.test(
      gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.shadowMap.enabled = false
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.06
    host.appendChild(this.renderer.domElement)

    this.scene.background = new THREE.Color(SCENE_PALETTE[this.theme].background)
    this.camera = new THREE.PerspectiveCamera(45, 1, 2, 6000)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    configureTouchGestures(this.controls)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    // 关键体验修复：screenSpacePanning = false 让拖拽永远沿着水平地面滑动，
    // 不会因为俯仰角而把焦点拖到地下或高空；zoomToCursor 让滚轮缩放直奔鼠标指向处。
    this.controls.screenSpacePanning = false
    if ('zoomToCursor' in this.controls) {
      this.controls.zoomToCursor = true
    }
    this.controls.rotateSpeed = 0.85
    this.controls.zoomSpeed = 1.16
    this.controls.panSpeed = 1.05
    this.controls.maxPolarAngle = Math.PI / 2.06
    this.controls.minDistance = 8
    this.controls.maxDistance = 4200
    this.controls.addEventListener('change', () => {
      if (this.controls.target.y < 0) {
        this.controls.target.y = 0
      }
    })

    this.addLights()
    this.scene.add(this.campusGroup)
    this.scene.add(this.indoorGroup)
    this.scene.add(this.highlightGroup)
    this.scene.add(this.editorAidGroup)
    this.renderer.domElement.addEventListener('pointerdown', (event) => {
      this.cancelCameraTween()
      this.handlePointerDown(event)
    })
    this.renderer.domElement.addEventListener('wheel', () => {
      this.cancelCameraTween()
    }, { passive: true })
    this.renderer.domElement.addEventListener('pointermove', (event) => this.handlePointerMove(event))
    this.renderer.domElement.addEventListener('pointerup', (event) => this.handlePointerUp(event))
  }

  private addLights(): void {
    const pal = SCENE_PALETTE[this.theme]
    this.hemiLight = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, pal.hemiIntensity)
    this.scene.add(this.hemiLight)
    this.keyLight = new THREE.DirectionalLight(pal.keyLight, pal.keyIntensity)
    this.keyLight.position.set(-280, 420, 180)
    this.keyLight.castShadow = false
    this.scene.add(this.keyLight,this.keyLight.target)
    this.fillLight = new THREE.DirectionalLight(pal.fillLight, pal.fillIntensity)
    this.fillLight.position.set(260, 180, -240)
    this.scene.add(this.fillLight)
  }

  getTheme(): SceneThemeMode {
    return this.theme
  }

  setTheme(theme: SceneThemeMode): void {
    const pal = SCENE_PALETTE[theme]
    const changed = this.theme !== theme
    this.theme = theme
    this.scene.background = new THREE.Color(pal.background)
    this.hemiLight.color.set(pal.hemiSky)
    this.hemiLight.groundColor.set(pal.hemiGround)
    this.hemiLight.intensity = pal.hemiIntensity
    this.keyLight.color.set(pal.keyLight)
    this.keyLight.intensity = pal.keyIntensity
    this.fillLight.color.set(pal.fillLight)
    this.fillLight.intensity = pal.fillIntensity
    this.renderer.toneMappingExposure = theme === 'dark' ? 1.14 : 1.06
    if (changed && this.data) {
      this.rebuild()
    }
  }

  private cancelCameraTween(): void {
    this.cameraTween = null
  }

  flyTo(
    targetPos: THREE.Vector3,
    targetLookAt: THREE.Vector3,
    options?: { durationMs?: number; up?: THREE.Vector3; animate?: boolean },
  ): void {
    const desiredUp = options?.up ? options.up.clone().normalize() : new THREE.Vector3(0, 1, 0)
    const shouldAnimate = (options?.animate ?? (this.onFrameRequest !== null)) && canAnimateInEnv()
    const durationMs = Math.max(120, options?.durationMs ?? 760)
    if (!shouldAnimate) {
      this.cameraTween = null
      this.camera.up.copy(desiredUp)
      this.controls.target.copy(targetLookAt)
      this.camera.position.copy(targetPos)
      this.camera.lookAt(targetLookAt)
      this.camera.updateProjectionMatrix()
      this.controls.update()
      return
    }
    const distMoved = this.camera.position.distanceTo(targetPos) + this.controls.target.distanceTo(targetLookAt)
    if (distMoved < 0.25) {
      this.cameraTween = null
      this.camera.up.copy(desiredUp)
      this.controls.target.copy(targetLookAt)
      this.camera.position.copy(targetPos)
      this.controls.update()
      return
    }
    this.cameraTween = {
      startMs: nowMs(),
      durationMs,
      fromPos: this.camera.position.clone(),
      toPos: targetPos.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: targetLookAt.clone(),
      fromUp: this.camera.up.clone(),
      toUp: desiredUp,
    }
    this.onFrameRequest?.()
  }

  setData(data: CampusData): void {
    this.data = data
    this.rebuild()
  }

  setRoadDisplayOptions(options: RoadDisplayOptions): void {
    this.roadDisplayOptions = { ...options }
    this.displayOptions = { ...this.displayOptions, ...options }
    if (this.data) this.rebuild()
  }

  setDisplayOptions(options: SceneDisplayOptions): void {
    this.displayOptions = { ...this.displayOptions, ...options }
    this.roadDisplayOptions = {
      showGraphRoads: this.displayOptions.showGraphRoads,
      showCanals: this.displayOptions.showCanals,
      maxRoadWidth: this.displayOptions.maxRoadWidth,
    }
    if (this.data) this.rebuild()
  }

  setSelected(index: number): void {
    this.setEditorSelection({ kind: 'building', index })
  }

  setEditorSelection(selection: Selection): void {
    if (this.data && this.editorSelection && this.selectionKey(this.editorSelection) === this.selectionKey(selection)) return
    this.editorSelection = selection
    this.selectedIndex = selection?.kind === 'building' ? selection.index : -1
    if (!this.data || this.buildingObjects.size === 0) {
      if (this.data) this.rebuild()
      return
    }
    this.updateBuildingSelection()
    this.buildSelectionHighlight()
  }

  private selectionKey(selection: Selection): string {
    return selectionKey(selection)
  }

  /** Selection is transient UI state; update only materials/highlights so a
   * click does not recreate every road and building geometry. */
  private updateBuildingSelection(): void {
    const pal = SCENE_PALETTE[this.theme]
    this.buildingObjects.forEach((group, index) => {
      const selected = this.editorSelection?.kind === 'building' && this.editorSelection.index === index
      const building = this.data.buildings[index]
      if (!building) return
      group.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return
        const role = child.userData.role as string | undefined
        const material = child.material
        const materials = Array.isArray(material) ? material : [material]
        for (const item of materials) {
          if (!(item instanceof THREE.MeshStandardMaterial)) continue
          if (role === 'teaching-shell') {
            item.emissive.set(selected ? pal.selected : '#000000')
            item.emissiveIntensity = selected ? .12 : 0
          } else if (role === 'building-body') {
            item.color.set(buildingColor(this.shihuMap ? skyline(building) : building, selected, this.theme))
            item.emissive.set(selected ? pal.selected : '#000000')
            item.emissiveIntensity = selected ? 0.2 : 0
          } else if (role === 'building-roof') {
            item.color.set(selected ? pal.roofSelected : child.userData.gable ? (this.theme === 'dark' ? '#4a3533' : '#c4877b') : pal.roof)
          }
        }
      })
    })
    for (const entry of this.buildingLabels) {
      if (entry.element.classList) {
        entry.element.classList.toggle('is-selected', entry.buildingIndex === this.selectedIndex)
      }
    }
  }

  /**
   * 进入 / 切换 / 退出 3D 室内剖切模式（同场景屋顶移除 + 周边建筑压平 + 3D 房间体块与交通核）。
   */
  setIndoorView(
    buildingIndex: number | null,
    level: number | null,
    pickedRoomId: string | null = null,
    options?: IndoorViewOptions,
  ): boolean {
    if (!this.data) return false
    if (buildingIndex === null || level === null) {
      const hadIndoor = this.indoorState !== null
      this.indoorState = null
      this.disposeIndoorCutaway()
      this.syncClickableObjects()
      this.buildingObjects.forEach((group) => {
        group.visible = true
      })
      if (hadIndoor) {
        this.startFlattenTransition(1)
      } else {
        this.applyFlattenFactor(1)
      }
      return false
    }

    const plan = resolveIndoorFloorPlan(this.data, buildingIndex, level, pickedRoomId)
    if (!plan) {
      return this.setIndoorView(null, null)
    }

    const prev = this.indoorState
    const sameFloor = prev?.buildingIndex === buildingIndex && prev?.level === level
    this.indoorState = { buildingIndex, level, pickedRoomId }

    this.disposeIndoorCutaway()
    const cutaway = buildIndoorCutaway(plan, this.theme)
    const room = plan.rooms.find(r => r.id === pickedRoomId)
    if (room) {
      const leg = indoorDraft(this.data, plan.building, room.name).find(l => l.level === plan.level)
      if (leg && leg.points.length >= 2) {
        const geometry = new THREE.BufferGeometry().setFromPoints(
          leg.points.map(([x,z]) => new THREE.Vector3(x,plan.elevationY + .38,z)))
        const preview = new THREE.Line(geometry,new THREE.LineBasicMaterial({ color: '#2267e6', depthTest: false }))
        preview.renderOrder = 20
        cutaway.group.add(preview)
      }
    }
    this.indoorCutaway = cutaway
    this.indoorGroup.add(cutaway.group)
    this.mountIndoorDomLabels(cutaway)
    this.syncClickableObjects()

    this.buildingObjects.forEach((group, idx) => {
      group.visible = idx !== buildingIndex
    })
    this.startFlattenTransition(0.22)

    if (options?.focus !== false) {
      const animate = options?.animate ?? (this.onFrameRequest !== null)
      const pickedRoom = pickedRoomId ? plan.rooms.find((r) => r.id === pickedRoomId) : undefined
      const compact = this.compactMap
      if (pickedRoom) {
        const ring = pickedRoom.polygon
        this.frameIndoorTarget(
          pickedRoom.center,
          plan.elevationY + 0.75,
          Math.max(24, Math.min(compact ? Infinity : 72, pickedRoom.spanMeters * 1.95)),
          plan.principalAngleRad,
          { animate, durationMs: sameFloor ? 540 : 780 },
          plan.building.court?.garden ? [ring[2][0]-ring[0][0],ring[2][1]-ring[0][1]] : undefined,
        )
      } else {
        const hall = plan.building.west?.kind === 'dining' ? plan.building.west : undefined
        const center = hall?.center ?? (plan.building.court ? plan.building.position : polygonCentroid2D(plan.plate))
        const span = hall ? plan.building.size[0] : polygonSpanMeters(plan.plate)
        this.frameIndoorTarget(
          center,
          plan.elevationY + 0.5,
          hall ? span*1.42 : isLibraryPlan(plan.building) ? span * (compact ? 1.35 : 1.1) : compact ? Math.max(40, span * 1.5)
            : Math.min(180, Math.max(40, span * 1.08)),
          plan.principalAngleRad,
          { animate, durationMs: sameFloor ? 520 : 800 },
          plan.building.court ? plan.building.size : undefined,
        )
      }
    }

    this.onFrameRequest?.()
    return true
  }

  getIndoorState(): { buildingIndex: number; level: number; pickedRoomId: string | null } | null {
    return this.indoorState ? { ...this.indoorState } : null
  }

  private frameIndoorTarget(
    center2D: [number, number],
    elevationY: number,
    distance: number,
    principalAngleRad: number,
    options: CameraMotionOptions,
    courtSize?: [number,number],
  ): void {
    const target = new THREE.Vector3(center2D[0], Math.max(0, elevationY), center2D[1])
    const currentOffset = this.camera.position.clone().sub(this.controls.target)
    const currentAzimuth = Math.atan2(currentOffset.z, currentOffset.x)
    // 选与建筑长边垂直的两个法向里更接近当前相机方位角的一侧，避免 180° 猛甩头
    const candA = principalAngleRad + Math.PI / 2
    const candB = principalAngleRad - Math.PI / 2
    const angleDiff = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
    const directory = this.indoorState && isLibraryPlan(this.data.buildings[this.indoorState.buildingIndex])
    // Match the directory's east-up convention. Camera looks from west to east.
    const azimuth = directory ? Math.PI : angleDiff(candA, currentAzimuth) <= angleDiff(candB, currentAzimuth) ? candA : candB
    const pitchRad = ((directory ? 66 : 46) * Math.PI) / 180
    if (courtSize) {
      // The canvas extends behind the desktop sidebar. Center the near edge
      // of the long wings inside the unobstructed area, in either orientation.
      const [width,depth] = courtSize
      const inset = this.compactMap ? 0 : Math.max(0,...this.labelObstacles
        .filter(o => o.height > this.host.clientHeight / 2 && o.x < this.host.clientWidth / 2)
        .map(o => o.x + o.width / 2))
      const left = Math.min(.5,inset / Math.max(1,this.host.clientWidth))
      const tanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
      const tanX = tanY * this.camera.aspect
      const near = Math.max(width, width / (1.8 * tanX * (1-left)), depth / (1.8 * tanY))
      distance = near + depth / 2 * Math.cos(pitchRad) + 4
      target.x -= Math.sin(azimuth) * near * tanX * left
      target.z += Math.cos(azimuth) * near * tanX * left
    }
    const horiz = Math.cos(pitchRad) * distance
    const vert = Math.sin(pitchRad) * distance

    this.controls.minDistance = 8
    this.controls.maxDistance = Math.max(this.controls.maxDistance, 2000)
    this.controls.maxPolarAngle = Math.PI / 2.06

    const pos = new THREE.Vector3(
      target.x + Math.cos(azimuth) * horiz,
      target.y + vert,
      target.z + Math.sin(azimuth) * horiz,
    )
    this.flyTo(pos, target, { animate: options.animate, durationMs: options.durationMs })
  }

  private startFlattenTransition(target: number): void {
    if (!canAnimateInEnv() || this.onFrameRequest === null) {
      this.flattenTarget = target
      this.applyFlattenFactor(target)
      return
    }
    if (Math.abs(this.flattenTarget - target) < 1e-3 && Math.abs(this.flattenCurrent - target) < 1e-3) {
      this.applyFlattenFactor(target)
      return
    }
    this.flattenFrom = this.flattenCurrent
    this.flattenTarget = target
    this.flattenStartMs = nowMs()
    this.onFrameRequest?.()
  }

  private applyFlattenFactor(factor: number): void {
    if (factor === 1 && this.flattenCurrent !== 1 && this.keyLight.castShadow) this.renderer.shadowMap.needsUpdate = true
    this.flattenCurrent = factor
    for (const group of this.surveyObjects) {
      if (group.userData.detailFile.endsWith('/deck')) group.visible = factor === 1
    }
    const activeIndoorIdx = this.indoorState?.buildingIndex ?? -1
    this.buildingObjects.forEach((group, idx) => {
      if (idx === activeIndoorIdx) {
        group.visible = false
        group.scale.y = 1
        group.position.y = 0
        return
      }
      group.visible = true
      group.scale.y = factor
      group.position.y = LAYER.building * (1 - factor)
    })
  }

  private disposeIndoorCutaway(): void {
    for (const entry of this.indoorLabels) {
      if (typeof entry.element.remove === 'function') entry.element.remove()
      else if (entry.element.parentNode) entry.element.parentNode.removeChild(entry.element)
    }
    this.indoorLabels = []
    this.indoorCutaway = null
    while (this.indoorGroup.children.length > 0) {
      const child = this.indoorGroup.children[0]
      this.indoorGroup.remove(child)
      child.traverse((node) => {
        if (node instanceof THREE.Mesh || node instanceof THREE.Line) {
          if (node instanceof THREE.InstancedMesh) node.dispose()
          node.geometry.dispose()
          const mat = node.material
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
          else mat.dispose()
        }
      })
    }
  }

  private mountIndoorDomLabels(cutaway: BuiltIndoorCutaway): void {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return
    for (const spec of cutaway.labels) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `map-label indoor-label indoor-${spec.kind}${spec.picked ? ' is-picked' : ''}`
      if (spec.roomKind && btn.dataset) btn.dataset.roomKind = spec.roomKind
      btn.textContent = spec.badge && spec.picked ? `${spec.text} · ${spec.badge}` : spec.text
      // 窄屏平面上优先显示门牌号，完整房名保留在可访问名称和地点摘要里。
      const code = spec.kind === 'room' && !spec.picked && this.compactMap
        ? spec.text.match(/^[A-Za-z]+\d*-\d+\b/)?.[0] : null
      if (code) {
        btn.setAttribute('aria-label', spec.text)
        btn.textContent = code
      }
      if (spec.kind === 'room' && typeof btn.addEventListener === 'function') {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation?.()
          this.onEntityLabelClick?.({
            kind: 'room',
            buildingIndex: cutaway.plan.buildingIndex,
            level: cutaway.plan.level,
            roomId: spec.id,
          })
        })
      }
      this.labelLayer.appendChild(btn)
      this.indoorLabels.push({
        spec,
        widthEstimate: Math.max(48, btn.textContent.length * 12 + 18),
        element: btn,
      })
    }
  }

  private syncClickableObjects(): void {
    const roomMeshes = this.indoorCutaway?.roomMeshes ?? []
    this.clickableObjects.length = 0
    this.clickableObjects.push(...roomMeshes, ...this.baseClickableObjects)
    // Three raycasts hidden objects too. Register just the visible LOD.
    for (const [index,group] of this.buildingObjects) {
      if (!group.userData.replacesShell || index === this.indoorState?.buildingIndex) continue
      for (const child of group.children) child.traverseVisible(o => {
        if (o instanceof THREE.Mesh) this.clickableObjects.push(o)
      })
    }
  }

  setEditorEditMode(enabled: boolean): void {
    this.editorEditMode = enabled
    this.controls.enabled = !enabled
  }

  isEditorDragging(): boolean {
    return this.editorDrag !== null
  }

  beginEditorPreview(selection: Selection): void {
    if (!selection) return
    const key = selectionKey(selection)
    if (this.editorPreviewBase?.key === key) return
    if (selection.kind === 'building') {
      const object = this.buildingObjects.get(selection.index)
      if (object) this.editorPreviewBase = { key, building: [object.position.x, object.position.z] }
    } else if (selection.kind === 'road') {
      const groups = this.roadObjects.get(selection.index) ?? []
      this.editorPreviewBase = { key, road: new Map(groups.map((group) => [group, [group.position.x, group.position.z]])) }
    } else if (selection.kind === 'poi') {
      const poi = this.data.pois[selection.index]
      const object = poi ? this.poiObjects.get(poi.id) : undefined
      if (object) this.editorPreviewBase = { key, poi: [object.position.x, object.position.z] }
    } else if (selection.kind === 'road-node') {
      this.editorPreviewBase = { key }
    }
  }

  previewEditorTranslation(selection: Selection, dx: number, dz: number): void {
    if (!selection) return
    this.beginEditorPreview(selection)
    const key = selectionKey(selection)
    if (!this.editorPreviewBase || this.editorPreviewBase.key !== key) return
    if (selection.kind === 'building') {
      const object = this.buildingObjects.get(selection.index)
      const base = this.editorPreviewBase.building
      if (object && base) object.position.set(base[0] + dx, object.position.y, base[1] + dz)
    } else if (selection.kind === 'road') {
      this.editorPreviewBase.road?.forEach((base, group) => group.position.set(base[0] + dx, group.position.y, base[1] + dz))
    } else if (selection.kind === 'poi') {
      const poi = this.data.pois[selection.index]
      const object = poi ? this.poiObjects.get(poi.id) : undefined
      const base = this.editorPreviewBase.poi
      if (object && base) object.position.set(base[0] + dx, object.position.y, base[1] + dz)
      const label = poi ? this.labels.find((item) => item.marker.id === poi.id) : undefined
      if (label) label.marker.position = [poi.position[0] + dx, poi.position[1], poi.position[2] + dz]
    } else if (selection.kind === 'road-node') {
      this.editorPreviewBase = null
      this.rebuild()
      return
    }
    this.highlightGroup.position.set(dx, 0, dz)
  }

  commitEditorPreview(): void {
    const needsRebuild = this.editorPreviewBase !== null
    this.editorPreviewBase = null
    if (needsRebuild) this.rebuild()
  }

  focusSelection(selection = this.editorSelection): void {
    if (!selection || !this.data) return
    if (selection.kind === 'building') this.focusBuilding(selection.index)
    else if (selection.kind === 'poi') this.focusPoi(this.data.pois[selection.index]?.id ?? '')
    else {
      const point = this.selectionGroundPoint(selection)
      if (!point) return
      const dist = Math.max(45, this.campusSize * 0.16)
      this.controls.minDistance = 8
      this.flyTo(
        new THREE.Vector3(point.x - dist * 0.7, dist * 0.8, point.z + dist),
        new THREE.Vector3(point.x, 0, point.z),
      )
    }
  }

  setTopDown(enabled: boolean, options?: CameraMotionOptions): void {
    if (!this.data) return
    const target = this.controls.target.clone()
    const currentDist = Math.max(36, this.camera.position.distanceTo(target))
    if (enabled) {
      this.saved3DOffset = this.camera.position.clone().sub(target)
      const distance = Math.min(Math.max(70, currentDist * 1.05), Math.max(240, this.campusSize * 0.85))
      this.controls.maxPolarAngle = Math.PI / 2.06
      this.flyTo(
        new THREE.Vector3(target.x, target.y + distance, target.z + 0.01),
        target,
        { up: new THREE.Vector3(0, 1, 0), animate: options?.animate, durationMs: options?.durationMs ?? 560 },
      )
    } else {
      this.controls.maxPolarAngle = Math.PI / 2.06
      const restoredOffset = this.saved3DOffset && Math.hypot(this.saved3DOffset.x, this.saved3DOffset.z) > 10
        ? this.saved3DOffset.clone().setLength(currentDist)
        : new THREE.Vector3(-currentDist * 0.56, currentDist * 0.54, currentDist * 0.62)
      this.flyTo(
        target.clone().add(restoredOffset),
        target,
        { up: new THREE.Vector3(0, 1, 0), animate: options?.animate, durationMs: options?.durationMs ?? 560 },
      )
    }
  }

  /** 借鉴 studev `square()`：俯视正北 2D 平面图 ↔ 42° 建筑轴测 3D 视角一键平滑切换。 */
  toggleTopDownOr3D(options?: CameraMotionOptions): boolean {
    const { isTopDown } = this.getCameraOrientation()
    const nextTopDown = !isTopDown
    this.setTopDown(nextTopDown, { animate: options?.animate ?? true, durationMs: options?.durationMs ?? 580 })
    return nextTopDown
  }

  /** 供右上角 3D 姿态罗盘球读取实时方位角与俯仰角。 */
  getCameraOrientation(): CameraOrientation {
    const offset = this.camera.position.clone().sub(this.controls.target)
    const distance = Math.max(1e-3, offset.length())
    const horiz = Math.hypot(offset.x, offset.z)
    // bearingDeg: 北偏角度（相机朝北看时为 0°）
    const bearingRad = horiz > 0.05 ? Math.atan2(offset.x, offset.z) : 0
    const bearingDeg = (bearingRad * 180) / Math.PI
    // pitchDeg: 0° = 垂直正俯视 (2D)，90° = 水平平视
    const polarRad = Math.atan2(horiz, Math.max(1e-4, offset.y))
    const pitchDeg = (polarRad * 180) / Math.PI
    return {
      bearingDeg,
      pitchDeg,
      isTopDown: pitchDeg < 11,
      distance,
    }
  }

  /** 借鉴 studev `steer()`：拖拽姿态罗盘球实时旋转与俯仰相机。 */
  steerCamera(deltaAzimuthRad: number, deltaPolarRad: number): void {
    this.cancelCameraTween()
    const offset = this.camera.position.clone().sub(this.controls.target)
    const spherical = new THREE.Spherical().setFromVector3(offset)
    spherical.theta -= deltaAzimuthRad
    spherical.phi = Math.min(this.controls.maxPolarAngle, Math.max(0.02, spherical.phi + deltaPolarRad))
    offset.setFromSpherical(spherical)
    this.camera.up.set(0, 1, 0)
    this.camera.position.copy(this.controls.target).add(offset)
    this.camera.lookAt(this.controls.target)
    this.controls.update()
    this.onFrameRequest?.()
  }

  /** 平滑倍率缩放（factor < 1 放大，factor > 1 缩小），最低可深入到 8 米室内尺度。 */
  zoomByFactor(factor: number, options?: CameraMotionOptions): void {
    const target = this.controls.target.clone()
    const offset = this.camera.position.clone().sub(target)
    const curDist = Math.max(0.1, offset.length())
    const nextDist = Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, curDist * factor))
    offset.setLength(nextDist)
    this.flyTo(target.clone().add(offset), target, {
      animate: options?.animate ?? true,
      durationMs: options?.durationMs ?? 300,
    })
  }

  setDataAndSelection(data: CampusData, index: number): void {
    this.data = data
    this.editorSelection = null
    this.setEditorSelection({ kind: 'building', index })
  }

  /** Update data and editor selection in one rebuild for the editor view. */
  setDataAndEditorSelection(data: CampusData, selection: Selection): void {
    this.data = data
    this.editorSelection = selection
    this.selectedIndex = selection?.kind === 'building' ? selection.index : -1
    this.rebuild()
    this.updateBuildingSelection()
  }

  private rebuild(): void {
    this.disposeGroup()
    this.clearEditorAids()
    this.labelLayer.innerHTML = ''
    this.baseClickableObjects = []
    this.clickableObjects.length = 0
    this.labels.length = 0
    this.buildingLabels = []
    this.buildingObjects.clear()
    this.surveyObjects = []
    this.roadObjects.clear()
    this.poiObjects.clear()
    this.editorPreviewBase = null
    this.highlightGroup.position.set(0, 0, 0)

    const rawBounds = deriveCampusBounds(this.data, this.roadDisplayOptions)
    const bounds = { ...rawBounds, width: rawBounds.width + 280, depth: rawBounds.depth + 280 }
    this.campusSize = Math.max(rawBounds.width, rawBounds.depth)
    if (this.displayOptions.showEditorAids !== false) this.buildEditorAids(rawBounds)
    const ground = buildGround(bounds,this.theme)
    this.scene.fog = null
    const sun = (this.shihuMap || this.tianpingMap) && this.theme === 'light'
    // CPU rasterizers can stall touch input for seconds on the shadow pass.
    // Keep the daylight palette, geometry, labels and selection unchanged.
    this.renderer.shadowMap.enabled = sun && !this.softwareGL
    this.keyLight.castShadow = this.renderer.shadowMap.enabled
    this.keyLight.intensity = sun ? 2.1 : SCENE_PALETTE[this.theme].keyIntensity
    this.hemiLight.intensity = sun ? 1.34 : SCENE_PALETTE[this.theme].hemiIntensity
    if (this.shihuMap || this.tianpingMap) {
      ground.scale.set(3,4,1)
      if (ground.material instanceof THREE.MeshStandardMaterial) {
        ground.material.color.set(sun ? '#a1bf89' : '#132d27')
      }
      ground.receiveShadow = sun
      this.scene.fog = new THREE.Fog(SCENE_PALETTE[this.theme].background,600,1600)
      if (this.keyLight.castShadow) {
        this.renderer.shadowMap.type = THREE.PCFShadowMap
        this.renderer.shadowMap.autoUpdate = false
        this.renderer.shadowMap.needsUpdate = true
        const shadow = this.keyLight.shadow
        shadow.mapSize.set(1536,1536)
        shadow.normalBias = .42
        shadow.bias = -.0003
        Object.assign(shadow.camera,{left:-380,right:380,bottom:-380,top:380,near:10,far:1540})
        shadow.camera.updateProjectionMatrix()
      }
    }
    this.campusGroup.add(ground)
    if (this.displayOptions.showZones !== false) buildZones(this.data, this.theme).forEach((o, index) => {
      o.userData = { kind: 'zone', index }
      this.baseClickableObjects.push(o)
      this.campusGroup.add(o)
    })
    if (this.displayOptions.showPaths !== false) {
      const streets = this.displayOptions.showEditorAids === false ? campusStreets(this.data) : this.data
      const builtRoads = buildRoads(streets, this.roadDisplayOptions, this.theme)
      builtRoads.forEach((structure) => {
        const sourceIndex = typeof structure.userData.sourceIndex === 'number' ? structure.userData.sourceIndex : -1
        const group = new THREE.Group()
        structure.traverse((child) => {
          child.userData = { ...child.userData, kind: 'road', index: sourceIndex }
          if (sourceIndex >= 0 && child instanceof THREE.Mesh) this.baseClickableObjects.push(child)
        })
        group.add(structure)
        if (sourceIndex >= 0) {
          const groups = this.roadObjects.get(sourceIndex) ?? []
          groups.push(group)
          this.roadObjects.set(sourceIndex, groups)
        }
        this.campusGroup.add(group)
      })
      buildRoadJunctions(streets, this.theme).forEach((junction) => {
        junction.userData = { ...junction.userData, kind: 'road', index: -1 }
        this.campusGroup.add(junction)
      })
    }
    if (this.displayOptions.showWater !== false) buildWaters(this.data, this.theme).forEach((structure, index) => {
      const group = new THREE.Group()
      structure.traverse((child) => {
        child.userData = { ...child.userData, kind: 'water', index }
        if (child instanceof THREE.Mesh) this.baseClickableObjects.push(child)
      })
      group.add(structure)
      this.campusGroup.add(group)
    })
    if (this.displayOptions.showFields !== false) buildFields(this.data, this.theme, this.displayOptions.showEditorAids === false).forEach((o, index) => {
      o.userData = { kind: 'field', index }
      this.baseClickableObjects.push(o)
      this.campusGroup.add(o)
    })
    if (this.displayOptions.showBuildings !== false) {
      this.data.buildings.forEach((b, index) => {
        const display = this.shihuMap
        if (display && pointOnly(b)) return
        const shell = display ? exterior(b) : b
        const model = display ? skyline(shell) : b
        const westGate = this.tianpingMap && b.id === 'tp-west-gate'
        const custom = teachingShell(model, this.theme === 'dark') ?? westArchitecture(model, index === this.selectedIndex, this.theme === 'dark')
        const mesh = custom ?? buildBuilding(westGate ? { ...model, size: [model.size[1], model.size[0]] } : model, index === this.selectedIndex, this.theme)
        if (westGate) mesh.rotation.y = Math.PI / 2
        if (this.tianpingMap && ['tp-library', 'tp-teaching-1', 'tp-canteen'].includes(b.id)) {
          mesh.userData.detailFile = 'tianping/' + b.id.slice(3)
          mesh.userData.detailScale = 1
        }
        if (display && !b.court) configureDetail(mesh,model,shell !== b,this.theme === 'dark')
        if (!custom && (display || this.tianpingMap) && !mesh.userData.detailFile) {
          const relief = architecturalRelief(model, this.theme === 'dark')
          if (relief) mesh.add(relief)
        }
        this.buildingObjects.set(index, mesh)
        mesh.traverse((child) => {
          if (sun && child instanceof THREE.Mesh) {
            child.castShadow = child.userData.role === 'teaching-shell' || child.userData.role === 'building-body' || child.userData.role === 'building-roof'
            child.receiveShadow = child.castShadow || child.userData.role === 'building-relief'
          }
          child.userData = { ...child.userData, kind: 'building', index }
          if (child instanceof THREE.Mesh && !mesh.userData.replacesShell) this.baseClickableObjects.push(child)
        })
        this.campusGroup.add(mesh)
      })
      if (this.shihuMap || this.tianpingMap) this.campusGroup.add(aprons(this.data.buildings,this.theme === 'dark'))
      this.buildBuildingRoofLabels()
    }
    if (this.shihuMap && this.data.buildings.some(b => b.court)) {
      this.surveyObjects = surveyLandmarks(this.campusGroup,
        this.displayOptions.showBuildings !== false, this.displayOptions.showWater !== false)
    }
    if (this.displayOptions.showPois !== false) {
      const { objects, labels } = buildPois({ ...this.data, pois: visiblePois(this.data, true) }, this.labelLayer, this.theme)
      const poiGroups = new Map<string, THREE.Group>()
      objects.forEach((o) => {
        const poi = o.userData
        if (!poi.kind) o.userData = { kind: 'poi' }
        this.baseClickableObjects.push(o)
        const id = typeof o.userData.id === 'string' ? o.userData.id : ''
        const group = poiGroups.get(id) ?? new THREE.Group()
        group.add(o)
        poiGroups.set(id, group)
      })
      poiGroups.forEach((group, id) => { this.poiObjects.set(id, group); this.campusGroup.add(group) })
      this.labels.push(...labels)
    }
    if (this.displayOptions.showPaths !== false && this.displayOptions.showEditorAids === false &&
      this.data.name?.includes('石湖') && this.data.buildings.some(b => b.id === 'place-02' && b.name === '二号门')) {
      this.campusGroup.add(avenueLamps(this.theme === 'dark'))
    }
    if (this.displayOptions.showTrees !== false) {
      const landscaped = this.shihuMap ? { ...this.data, trees: gardens(this.data) } : this.data
      if ((this.shihuMap || this.tianpingMap) && this.displayOptions.showPaths !== false) this.campusGroup.add(streetscape(this.data,this.theme === 'dark'))
      buildTrees(landscaped,this.theme).forEach(o=>this.campusGroup.add(o))
    }

    // 若当前处于室内 3D 剖切态（如在室内模式切换日夜主题），保留并重建当前层剖切
    if (this.indoorState) {
      const active = { ...this.indoorState }
      this.setIndoorView(active.buildingIndex, active.level, active.pickedRoomId, { focus: false, animate: false })
      this.applyFlattenFactor(this.flattenTarget)
    } else {
      this.syncClickableObjects()
    }
    this.buildSelectionHighlight()
  }

  private buildBuildingRoofLabels(): void {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return
    const landmarkNames = new Set(
      visiblePois(this.data, true)
        .filter((p) => p.kind === 'landmark' || p.kind === 'gate')
        .map((p) => p.name.trim()),
    )
    this.data.buildings.forEach((b, index) => {
      const name = (b.name ?? '').trim()
      if (!name || name === b.id) return
      const hasIndoor = Array.isArray(b.floors) && b.floors.length > 0
      // 若已有同名地标牌且无室内楼层徽标，避免重复叠牌；有室内建模的楼优先挂带层数徽标的建筑屋顶牌
      if (!hasIndoor && landmarkNames.has(name)) return

      const area = b.size[0] * b.size[1]
      const tier: 1 | 2 | 3 = hasIndoor || b.height >= 26 || area >= 2200
        ? 1
        : (b.category === 'dorm' ? 3 : 2)

      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `map-label building-label tier-${tier}${hasIndoor ? ' has-indoor' : ''}${index === this.selectedIndex ? ' is-selected' : ''}`
      btn.textContent = name
      btn.setAttribute('aria-label',name)
      if (typeof btn.addEventListener === 'function') {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation?.()
          this.onEntityLabelClick?.({ kind: 'building', index })
        })
      }
      this.labelLayer.appendChild(btn)
      this.buildingLabels.push({
        buildingIndex: index,
        name,
        tier,
        corners: buildingPolygon(this.shihuMap ? exterior(b) : b),
        worldPosition: b.court
          ? [b.position[0],b.height+3,(b.court.wings[0][0][1]+b.court.wings[0][2][1])/2]
          : [b.position[0], this.shihuMap ? skyline(b).height+6 : b.height+2.6, b.position[1]],
        element: btn,
      })
    })
  }

  private buildEditorAids(bounds: { center: [number, number]; width: number; depth: number }): void {
    this.clearEditorAids()
    const size = Math.max(bounds.width, bounds.depth)
    const divisions = Math.max(10, Math.min(80, Math.round(size / 20)))
    const grid = new THREE.GridHelper(size, divisions, '#40516a', '#1d2a3d')
    grid.position.set(bounds.center[0], 0.04, bounds.center[1])
    this.editorAidGroup.add(grid)
    const axes = new THREE.AxesHelper(Math.max(30, size * 0.08))
    axes.position.set(bounds.center[0], 0.06, bounds.center[1])
    this.editorAidGroup.add(axes)
  }

  private clearEditorAids(): void {
    while (this.editorAidGroup.children.length) {
      const child = this.editorAidGroup.children[0]
      this.editorAidGroup.remove(child)
      child.traverse((node) => {
        if (node instanceof THREE.Mesh || node instanceof THREE.Line) {
          node.geometry.dispose()
          const material = node.material
          if (Array.isArray(material)) material.forEach((item) => item.dispose())
          else material.dispose()
        }
      })
    }
  }

  private disposeHighlights(): void {
    while (this.highlightGroup.children.length) {
      const child = this.highlightGroup.children[0]
      this.highlightGroup.remove(child)
      child.traverse((node) => {
        if (node instanceof THREE.Line || node instanceof THREE.Mesh) {
          node.geometry.dispose()
          const material = node.material
          if (Array.isArray(material)) material.forEach((item) => item.dispose())
          else material.dispose()
        }
      })
    }
  }

  private lineHighlight(points: [number, number][]): void {
    if (points.length < 2) return
    const color = SCENE_PALETTE[this.theme].selectedEdge
    const geometry = new THREE.BufferGeometry().setFromPoints(points.map(([x, z]) => new THREE.Vector3(x, 1.2, z)))
    const line = new THREE.LineLoop(geometry, new THREE.LineBasicMaterial({ color, linewidth: 2 }))
    this.highlightGroup.add(line)
  }

  private buildSelectionHighlight(): void {
    this.disposeHighlights()
    const selection = this.editorSelection
    if (!selection || !this.data) return
    const edgeColor = SCENE_PALETTE[this.theme].selectedEdge ?? COLORS.selectedEdge
    if (selection.kind === 'building') {
      if (this.indoorState?.buildingIndex === selection.index) return
      const building = this.data.buildings[selection.index]
      if (building && !this.displayOptions.showEditorAids && pointOnly(building)) return
      if (building?.west?.kind === 'dining') groundRings(building).forEach(ring=>this.lineHighlight(ring))
      else if (building) this.lineHighlight(buildingPolygon(this.displayOptions.showEditorAids === false ? exterior(building) : building))
    } else if (selection.kind === 'road') {
      const road = this.data.roads[selection.index]
      if (road) this.lineHighlight(buildRoadOutline(road.points, road.width + 2))
    } else if (selection.kind === 'road-node') {
      const node = this.data.roadNetwork?.nodes.find((candidate) => candidate.id === selection.id)
      if (node) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(4, 6, 24), new THREE.MeshBasicMaterial({ color: edgeColor, side: THREE.DoubleSide }))
        ring.rotation.x = -Math.PI / 2
        ring.position.set(node.position[0], 1.2, node.position[1])
        this.highlightGroup.add(ring)
      }
    } else if (selection.kind === 'zone') {
      const area = this.data.zones[selection.index]
      if (area) this.lineHighlight(areaPolygon(area))
    } else if (selection.kind === 'water') {
      const area = this.data.waters[selection.index]
      if (area) this.lineHighlight(waterPolygon(area))
    } else if (selection.kind === 'field') {
      const area = this.data.fields[selection.index]
      if (area) this.lineHighlight(areaPolygon(area))
    } else if (selection.kind === 'poi') {
      const rawPoi = this.data.pois[selection.index]
      if (!rawPoi) return
      const poi = resolvedPoi(rawPoi, this.data.buildings)
      if (poi) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(3, 4, 32), new THREE.MeshBasicMaterial({ color: edgeColor, side: THREE.DoubleSide }))
        ring.rotation.x = -Math.PI / 2
        ring.position.set(poi.position[0], Math.max(1.2, poi.position[1] + 0.35), poi.position[2])
        this.highlightGroup.add(ring)
      }
    }
  }

  private selectionGroundPoint(selection: Selection): THREE.Vector3 | null {
    if (!selection) return null
    if (selection.kind === 'building') {
      const b = this.data.buildings[selection.index]
      return b ? new THREE.Vector3(b.position[0], 0, b.position[1]) : null
    }
    if (selection.kind === 'road') {
      const r = this.data.roads[selection.index]
      return r?.points[0] ? new THREE.Vector3(r.points[0][0], 0, r.points[0][1]) : null
    }
    if (selection.kind === 'road-node') {
      const node = this.data.roadNetwork?.nodes.find((candidate) => candidate.id === selection.id)
      return node ? new THREE.Vector3(node.position[0], 0, node.position[1]) : null
    }
    if (selection.kind === 'poi') {
      const rawPoi = this.data.pois[selection.index]
      if (!rawPoi) return null
      const p = resolvedPoi(rawPoi, this.data.buildings)
      return p ? new THREE.Vector3(p.position[0], 0, p.position[2]) : null
    }
    if (selection.kind === 'room') return null
    const list = selection.kind === 'zone' ? this.data.zones : selection.kind === 'water' ? this.data.waters : selection.kind === 'field' ? this.data.fields : null
    const item = list?.[selection.index]
    return item ? new THREE.Vector3(item.center[0], 0, item.center[1]) : null
  }

  private groundPoint(event: PointerEvent): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const point = new THREE.Vector3()
    return this.raycaster.ray.intersectPlane(this.groundPlane, point) ? point : null
  }

  private hitEditorSelection(event: PointerEvent, selection: Selection): boolean {
    if (!selection) return false
    if (selection.kind === 'road-node') {
      const node = this.data.roadNetwork?.nodes.find((candidate) => candidate.id === selection.id)
      const point = this.groundPoint(event)
      return !!node && !!point && Math.hypot(point.x - node.position[0], point.z - node.position[1]) <= Math.max(12, this.campusSize * 0.015)
    }
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    return this.raycaster.intersectObjects(this.clickableObjects, true).some((hit) => {
      const data = hit.object.userData as { kind?: string; index?: number; id?: string }
      if (selection.kind === 'poi') {
        const poi = this.data.pois[selection.index]
        return data.kind === 'poi' && poi?.id === data.id
      }
      if (selection.kind === 'room') return false
      return data.kind === selection.kind && data.index === selection.index
    })
  }

  private handlePointerDown(event: PointerEvent): void {
    this.pointerDownScreen = [event.clientX, event.clientY]
    if (!this.editorEditMode || event.button !== 0 || !this.editorSelection) return
    if (!this.hitEditorSelection(event, this.editorSelection)) return
    const point = this.groundPoint(event)
    if (!point || !this.selectionGroundPoint(this.editorSelection)) return
    this.editorDrag = { start: point.clone(), last: point.clone() }
    this.controls.enabled = false
    this.renderer.domElement.setPointerCapture(event.pointerId)
    this.onGroundEdit?.([point.x, point.z], 'start', this.editorSelection)
  }

  private handlePointerMove(event: PointerEvent): void {
    if (!this.editorDrag || !this.editorSelection) return
    const point = this.groundPoint(event)
    if (!point) return
    this.editorDrag.last.copy(point)
    this.onGroundEdit?.([point.x, point.z], 'move', this.editorSelection)
  }

  private handlePointerUp(event: PointerEvent): void {
    if (this.editorDrag && this.editorSelection) {
      const point = this.groundPoint(event) ?? this.editorDrag.last
      this.onGroundEdit?.([point.x, point.z], 'end', this.editorSelection)
      this.editorDrag = null
      this.controls.enabled = !this.editorEditMode
      if (this.renderer.domElement.hasPointerCapture(event.pointerId)) this.renderer.domElement.releasePointerCapture(event.pointerId)
      return
    }
    if (this.editorEditMode || !this.pointerDownScreen || !this.data) return
    const moved = Math.hypot(event.clientX - this.pointerDownScreen[0], event.clientY - this.pointerDownScreen[1])
    this.pointerDownScreen = null
    if (moved > 5) return
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hit = this.raycaster.intersectObjects(this.clickableObjects, false)[0]?.object
    const userData = hit?.userData as { kind?: string; index?: number; id?: string } | undefined
    if (userData?.kind === 'building' && typeof userData.index === 'number') this.onSelectionChange?.({ kind: 'building', index: userData.index })
    else if ((userData?.kind === 'road' || userData?.kind === 'zone' || userData?.kind === 'water' || userData?.kind === 'field') && typeof userData.index === 'number' && userData.index >= 0) this.onSelectionChange?.({ kind: userData.kind, index: userData.index })
    else if (userData?.kind === 'poi' && typeof userData.id === 'string') {
      const index = this.data.pois.findIndex((poi) => poi.id === userData.id)
      if (index >= 0) this.onSelectionChange?.({ kind: 'poi', index })
    }
  }

  private disposeGroup(): void {
    while (this.campusGroup.children.length > 0) {
      const child = this.campusGroup.children[0]
      this.campusGroup.remove(child)
      child.traverse((node) => {
        if (node instanceof THREE.Mesh || node instanceof THREE.Line) {
          if (node instanceof THREE.InstancedMesh) node.dispose()
          node.geometry.dispose()
          const m = node.material
          if (Array.isArray(m)) m.forEach((mm) => mm.dispose())
          else m.dispose()
        }
      })
    }
  }

  /**
   * 取景留白（px）：顶栏 / 底部状态条（含抽屉） / 左右 padding。
   * 真值在 src/style.css 的 --map-inset-*，这里读不到（没有 DOM 的测试环境）就退回保守值。
   */
  private readSafeInsets(): { top: number; bottom: number; x: number } {
    const fallback = { top: 60, bottom: 56, x: 12 }
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(this.host) : null
    if (!style) return fallback
    const read = (name: string, fb: number): number => {
      const value = Number.parseFloat(style.getPropertyValue(name))
      return Number.isFinite(value) && value >= 0 ? value : fb
    }
    return {
      top: read('--map-inset-top', fallback.top),
      bottom: read('--map-inset-bottom', fallback.bottom),
      x: read('--map-inset-x', fallback.x),
    }
  }

  private get tianpingMap(): boolean {
    return this.displayOptions.showEditorAids === false && !!this.data?.name?.includes('天平校区')
  }

  private get shihuMap(): boolean {
    return this.displayOptions.showEditorAids === false && !!this.data?.name?.includes('石湖')
  }

  // Start within the teaching quarter. The full-campus command still frames
  // every district, and the editor retains its original camera.
  setHomeCamera(options?: CameraMotionOptions): void {
    this.controls.maxPolarAngle = Math.PI / 2.06
    if (this.tianpingMap) {
      const target = new THREE.Vector3(-63, 8, 4)
      const offset = new THREE.Vector3(-.5, .63, .86).normalize().multiplyScalar(this.camera.aspect < 1 ? 245 : 355)
      this.controls.maxDistance = 1900
      this.flyTo(target.clone().add(offset), target, { animate: options?.animate ?? false, durationMs: 720 })
      return
    }
    const anchor = this.shihuMap && this.data.buildings.find(b => b.id === 'place-32' && b.name === 'C5教学楼')
    if (!anchor) return this.setOverviewCamera(options)
    const [x,z] = anchor.position
    const portrait = this.camera.aspect < 1
    const target = anchor.court
      ? new THREE.Vector3(x+(portrait ? -3 : 2), 15, z+4)
      : new THREE.Vector3(x+6, 15, z+(portrait ? 19 : 6))
    const offset = anchor.court
      ? new THREE.Vector3(portrait ? -.17 : -.38,1.45,1).normalize().multiplyScalar(portrait ? 365 : 480)
      : new THREE.Vector3(.53,.54,.81).normalize().multiplyScalar(portrait ? 319 : 478)
    this.controls.maxDistance = Math.max(4200, this.campusSize * 3)
    this.camera.far = this.controls.maxDistance + this.campusSize
    this.camera.updateProjectionMatrix()
    this.flyTo(target.clone().add(offset), target, { animate: options?.animate ?? false, durationMs: 720 })
  }

  setOverviewCamera(options?: CameraMotionOptions): void {
    if (!this.data) return
    const prevPos = this.camera.position.clone()
    const prevTarget = this.controls.target.clone()
    const prevUp = this.camera.up.clone()

    const rawBounds = deriveCampusBounds(this.data, this.roadDisplayOptions)
    const maxDim = Math.max(rawBounds.width, rawBounds.depth)
    const target = new THREE.Vector3(rawBounds.center[0], 0, rawBounds.center[1])
    const viewportAspect = this.host.clientWidth / Math.max(1, this.host.clientHeight)
    const portrait = viewportAspect < 0.9
    // Use the long edge of a phone for the east-west axis in the full map.
    const viewDirection = portrait && (this.shihuMap || this.tianpingMap)
      ? new THREE.Vector3(-.27, .96, 0)
      : portrait
      ? new THREE.Vector3(-0.98, 0.34, 0.06)
      : new THREE.Vector3(-0.62, 0.36, 0.62)
    viewDirection.normalize()
    const halfWidth = rawBounds.width / 2 + (portrait ? 20 : 40)
    const halfDepth = rawBounds.depth / 2 + (portrait ? 20 : 40)
    const maxHeight = Math.max(12, ...this.data.buildings.map(b => this.shihuMap ? skyline(b).height : b.height)) + 8
    const framingPoints: THREE.Vector3[] = []
    for (const y of [0, maxHeight]) {
      for (const x of [rawBounds.center[0] - halfWidth, rawBounds.center[0] + halfWidth]) {
        for (const z of [rawBounds.center[1] - halfDepth, rawBounds.center[1] + halfDepth]) {
          framingPoints.push(new THREE.Vector3(x, y, z))
        }
      }
    }

    const safe = this.readSafeInsets()
    const viewportW = Math.max(1, this.host.clientWidth)
    const viewportH = Math.max(1, this.host.clientHeight)
    const ndcOf = (px: number, total: number): number => (2 * Math.min(px, total * 0.45)) / total
    const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))
    const maxNdcX = clamp(1 - ndcOf(safe.x, viewportW), 0.62, 0.96)
    const maxNdcY = clamp(1 - ndcOf(safe.top, viewportH), 0.55, 0.96)
    const minNdcY = -clamp(1 - ndcOf(safe.bottom, viewportH), 0.55, 0.96)
    const fits = (distance: number): boolean => {
      this.camera.near = 2
      this.camera.far = Math.max(5000, distance * 4)
      this.camera.up.set(0, 1, 0)
      this.camera.position.copy(target).addScaledVector(viewDirection, distance)
      this.camera.lookAt(target)
      this.camera.updateProjectionMatrix()
      this.camera.updateMatrixWorld(true)
      return framingPoints.every((point) => {
        this.tempVector.copy(point).project(this.camera)
        return Math.abs(this.tempVector.x) <= maxNdcX && this.tempVector.y >= minNdcY && this.tempVector.y <= maxNdcY && this.tempVector.z < 1
      })
    }
    let nearDistance = Math.max(40, maxDim * 0.2)
    let farDistance = Math.max(800, maxDim * 8)
    for (let step = 0; step < 28; step += 1) {
      const distance = (nearDistance + farDistance) / 2
      if (fits(distance)) farDistance = distance
      else nearDistance = distance
    }

    const overviewPos = target.clone().addScaledVector(viewDirection, farDistance)
    this.camera.near = 2
    this.camera.far = Math.max(5000, farDistance * 4)
    this.controls.maxDistance = Math.max(farDistance * 1.25, 1200)
    // 解锁深层放大：允许直接从总览滚轮一路拉近到 8m 室内房间尺度，不再卡在 60m 高空
    this.controls.minDistance = 8
    this.controls.maxPolarAngle = Math.PI / 2.06

    if (options?.animate && canAnimateInEnv() && this.onFrameRequest !== null) {
      this.camera.position.copy(prevPos)
      this.controls.target.copy(prevTarget)
      this.camera.up.copy(prevUp)
      this.camera.updateProjectionMatrix()
      this.flyTo(overviewPos, target, { animate: true, durationMs: options.durationMs ?? 820 })
      return
    }

    this.cameraTween = null
    this.controls.target.copy(target)
    this.camera.up.set(0, 1, 0)
    this.camera.position.copy(overviewPos)
    this.camera.lookAt(target)
    this.camera.updateProjectionMatrix()
    this.controls.update()
  }

  private buildingAzimuth(b: Building): number {
    const poly = buildingPolygon(b)
    const principal = principalBearingRad(poly)
    const curOffset = this.camera.position.clone().sub(this.controls.target)
    const curAz = Math.hypot(curOffset.x, curOffset.z) > 1
      ? Math.atan2(curOffset.z, curOffset.x)
      : (135 * Math.PI) / 180
    const candA = principal + Math.PI / 2
    const candB = principal - Math.PI / 2
    const diff = (a: number, c: number): number => Math.abs(Math.atan2(Math.sin(a - c), Math.cos(a - c)))
    return diff(candA, curAz) <= diff(candB, curAz) ? candA : candB
  }

  // Public station links use only the surveyed directions. These camera
  // coordinates are local to the illustration and are never GPS readings.
  focusSurveyShot(station: string): void {
    if (!this.shihuMap || !this.data.buildings.some(b => b.court)) return
    const views: Record<string, number[]> = {
      A07: [39,4,353, 126,20,353],
      B11: [43,4,265, 120,15,265],
      B04: [206,4,309, 244,10,309],
      C5G: [78,3.45,265, 152,3.5,265],
      C5F: [226,11.7,265, 155,12.1,265],
      DECK: this.compactMap ? [345,308,328, 267,10,273] : [514,255,356, 268,12,322],
      C01: [252,4,112, 310,14,202],
      ABC: this.compactMap ? [199,492,552, 246,12,265] : [26,328,608, 192,12,261],
    }
    if (!Object.hasOwn(views,station)) return
    const [x,y,z,u,v,w] = views[station]
    this.controls.maxPolarAngle = Math.PI/2 + .2
    this.controls.minDistance = 8
    this.flyTo(new THREE.Vector3(x,y,z),new THREE.Vector3(u,v,w),{ animate:false })
  }

  focusBuilding(index: number, options?: CameraMotionOptions): void {
    const b = this.data.buildings[index]
    if (!b) return
    const visibleHeight = this.shihuMap ? skyline(b).height : b.height
    const [cx,cz] = b.west?.kind === 'dining' ? b.west.center : b.position
    const target = new THREE.Vector3(cx, Math.max(5, visibleHeight * .45), cz)
    const footprintSize = Math.max(b.size[0], b.size[1])
    const eastWing = this.shihuMap && /^C[123]$/.test(b.surveyCode ?? '')
    const dist = eastWing ? (this.compactMap ? 171 : 204) : b.court ? (this.compactMap ? 296 : 330)
      : this.shihuMap || this.tianpingMap
      ? Math.max(this.tianpingMap ? 84 : 62, footprintSize * (this.compactMap ? 1.56 : 1.38) + b.height * .6)
      : Math.min(340, Math.max(46, footprintSize * 1.45 + b.height * 2.15))
    this.controls.minDistance = 8
    this.controls.maxDistance = Math.max(this.controls.maxDistance, dist * 4, 1800)
    this.controls.maxPolarAngle = Math.PI / 2.06

    const azimuth = eastWing ? (b.surveyCode === 'C3' ? .77 : 2.53)
      : b.court ? (b.court.code === 'C6' ? 2.78 : 2.47)
      : b.west?.kind==='stand' ? -.22
      : b.west?.kind==='dining' ? 1.48
      : b.west?.kind==='arcade' ? (b.west.cluster===1 ? Math.PI-.26 : .26)
      : this.tianpingMap && b.id === 'tp-library' ? 2.72 : this.shihuMap && b.id === 'place-05'
      ? 1.04
      : this.buildingAzimuth(b) - (this.shihuMap ? .34 : 0)
    const pitchRad = ((eastWing ? 32 : b.court ? (b.court.code === 'C6' ? 34 : 48) : b.west?.kind==='dining' ? 19 : b.west ? 33 : this.shihuMap ? 25 : 39) * Math.PI) / 180
    const horiz = Math.cos(pitchRad) * dist
    const vert = Math.sin(pitchRad) * dist
    const pos = new THREE.Vector3(
      target.x + Math.cos(azimuth) * horiz,
      target.y + vert,
      target.z + Math.sin(azimuth) * horiz,
    )
    this.flyTo(pos, target, { animate: options?.animate, durationMs: options?.durationMs ?? 780 })
  }

  focusPoi(id: string, options?: CameraMotionOptions): void {
    const rawPoi = this.data.pois.find((item) => item.id === id)
    if (!rawPoi) return
    const poi = resolvedPoi(rawPoi, this.data.buildings)
    const target = new THREE.Vector3(poi.position[0], Math.max(poi.position[1], 4.5), poi.position[2])
    const dist = rawPoi.sourceBuildingId ? 68 : Math.min(180, Math.max(48, this.campusSize * 0.11))
    this.controls.minDistance = 8
    this.controls.maxDistance = Math.max(this.controls.maxDistance, this.campusSize * 2, 1800)
    this.controls.maxPolarAngle = Math.PI / 2.06

    const pos = new THREE.Vector3(target.x - dist * 0.62, target.y + dist * 0.72, target.z + dist * 0.76)
    this.flyTo(pos, target, { animate: options?.animate, durationMs: options?.durationMs ?? 720 })
  }

  focusWalk(points: [number, number][], index: number, animate: boolean): void {
    const [x,z] = points[index]
    const next = points[index+1]
    const [a,b] = next ?? points[index-1] ?? [x,z-1]
    const forward = new THREE.Vector3(a-x,0,b-z).normalize().multiplyScalar(next ? 1 : -1)
    const ahead = Math.min(32, Math.hypot(a-x,b-z)*.36)
    const target = new THREE.Vector3(x,1.5,z).addScaledVector(forward,next ? ahead : -ahead)
    const pos = target.clone().addScaledVector(forward,-73)
    pos.y = 116
    this.flyTo(pos,target,{ animate, durationMs: 680 })
  }

  focusBounds(center: [number, number], size: number, options?: CameraMotionOptions): void {
    const target = new THREE.Vector3(center[0], 0, center[1])
    const distance = Math.max(75, size * 1.65)
    this.controls.minDistance = 8
    this.controls.maxDistance = Math.max(this.controls.maxDistance, distance * 2.5, 1800)
    const pos = new THREE.Vector3(
      center[0] - distance * 0.62,
      distance * 0.78,
      center[1] + distance * 0.72,
    )
    this.flyTo(pos, target, { animate: options?.animate, durationMs: options?.durationMs ?? 780 })
  }

  private get compactMap(): boolean {
    return this.displayOptions.showEditorAids === false && this.host.clientWidth < 960
  }

  resize(...overlays: HTMLElement[]): void {
    this.labelObstacles = []
    for (const overlay of overlays) {
      const map = this.host.getBoundingClientRect()
      const { left, top, width, height } = overlay.getBoundingClientRect()
      if (width && height) this.labelObstacles.push({ x: left - map.left + width / 2, y: top - map.top + height / 2, width, height })
    }
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight)
    // 地图页的画布由 CSS 填充网格，保留 dvh 换算产生的小数像素。
    if (this.softwareGL && this.displayOptions.showEditorAids === false) {
      // Map labels are DOM overlays and stay at full resolution.
      const ratio = Math.min(window.devicePixelRatio || 1, 1, Math.sqrt(450000 / (w * h)))
      this.renderer.setDrawingBufferSize(w, h, ratio)
    } else {
      this.renderer.setSize(w, h, this.displayOptions.showEditorAids !== false)
    }
    this.camera.aspect = w / h
    // 竖屏让短边保留 45° 视野。面板改变画布高度时，建筑与房间的屏幕宽度保持稳定。
    if (this.displayOptions.showEditorAids === false) {
      const halfAngle = THREE.MathUtils.degToRad(45 / 2)
      const aspect = this.compactMap ? Math.min(1, this.camera.aspect) : 1
      this.camera.fov = Math.min(90, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfAngle) / aspect)))
    }
    this.camera.updateProjectionMatrix()
    // Rotation moves the HUD immediately. Reproject clickable labels before
    // the next WebGL frame, which can be slow on mobile GPUs.
    if (this.data && this.displayOptions.showEditorAids === false) {
      this.camera.updateMatrixWorld()
      this.updateLabels()
    }
  }

  private stepAnimations(): boolean {
    let active = false
    const now = nowMs()

    if (this.cameraTween) {
      const tw = this.cameraTween
      const rawT = Math.min(1, Math.max(0, (now - tw.startMs) / tw.durationMs))
      const eased = easeInOutCubic(rawT)
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, eased)
      this.camera.position.lerpVectors(tw.fromPos, tw.toPos, eased)
      this.camera.up.lerpVectors(tw.fromUp, tw.toUp, eased).normalize()
      this.camera.lookAt(this.controls.target)
      if (rawT >= 1) {
        this.cameraTween = null
      } else {
        active = true
      }
    }

    if (Math.abs(this.flattenCurrent - this.flattenTarget) > 1e-3) {
      const rawT = Math.min(1, Math.max(0, (now - this.flattenStartMs) / this.flattenDurationMs))
      const eased = easeInOutCubic(rawT)
      const next = this.flattenFrom + (this.flattenTarget - this.flattenFrom) * eased
      this.applyFlattenFactor(rawT >= 1 ? this.flattenTarget : next)
      if (rawT < 1) active = true
    }

    return active
  }

  private readonly onDetailChange = () => {
    this.syncClickableObjects()
    this.updateBuildingSelection()
    if (this.keyLight.castShadow) this.renderer.shadowMap.needsUpdate = true
    this.onFrameRequest?.()
  }

  render(_elapsed: number): void {
    const started = this.metrics.begin()
    const animating = this.stepAnimations()
    this.controls.update()
    if (this.controls.maxPolarAngle > Math.PI/2 && this.camera.position.y < 1.5) {
      this.camera.position.y = 1.5
      this.camera.lookAt(this.controls.target)
    }
    if (this.displayOptions.showEditorAids === false) {
      for (const group of this.buildingObjects.values()) {
        if (group.visible) updateDetail(group,this.camera,this.onDetailChange)
      }
      for (const group of this.surveyObjects) {
        if (group.visible) updateDetail(group,this.camera,this.onDetailChange)
      }
    }
    const fog = this.scene.fog
    if (fog instanceof THREE.Fog) {
      const dist = this.camera.position.distanceTo(this.controls.target)
      fog.near = dist*1.1+80
      fog.far = fog.near+Math.max(720,dist*.85)
      // Reuse a local shadow map between camera movements. No shadow pass per frame.
      if (this.keyLight.castShadow) {
        const target = this.controls.target
        const lightCenter = this.keyLight.target.position
        if (this.flattenCurrent !== 1 || this.indoorState) {
          this.keyLight.shadow.intensity = 0
        } else {
          this.keyLight.shadow.intensity = THREE.MathUtils.clamp((1150-dist)/550,0,.8)
          if (target.distanceTo(lightCenter)>100 || this.renderer.shadowMap.needsUpdate) {
            lightCenter.copy(target)
            this.keyLight.position.set(-395,525,295).add(target)
            this.renderer.shadowMap.needsUpdate = true
          }
        }
      }
    }
    this.renderer.render(this.scene, this.camera)
    this.updateLabels()
    const info = this.renderer.info
    this.metrics.end(started, { calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures })
    if (animating) {
      this.onFrameRequest?.()
    }
  }

  getRenderMetrics(): RenderMetrics {
    return this.metrics.snapshot()
  }

  resetRenderMetrics(): void {
    this.metrics.reset()
  }

  evaluateRenderBudget(budget: RenderBudget): RenderBudgetResult {
    return evaluateRenderBudget(this.metrics.snapshot(), budget)
  }

  private updateLabels(): void {
    const w = this.host.clientWidth
    const h = this.host.clientHeight
    if (!w || !h) return
    // At a street-level photo angle the roofs behind the facade project
    // onto its windows. Show the signage in the model until the camera rises.
    const lowView = this.shihuMap && !this.indoorState && this.camera.position.y < 14 &&
      this.controls.target.y > this.camera.position.y
    const showAll = this.displayOptions.showLabels !== false && !lowView
    const distance = this.camera.position.distanceTo(this.controls.target)
    const level = poiDisplayLevel(distance, this.campusSize)
    const fovRad = (this.camera.fov * Math.PI) / 180
    const metersPerPx = (2 * Math.tan(fovRad / 2) * Math.max(1, distance)) / Math.max(1, h)
    const placed: Array<{ x: number; y: number; width: number; height: number }> = []

    const compact = this.compactMap
    placed.push(...this.labelObstacles)
    if (this.walkMarker && !this.indoorState) {
      // Keep the active arrow readable even when it is directly under a gate.
      const [x,z] = this.walkMarker
      const p = this.tempVector.set(x,1.5,z).applyMatrix4(this.camera.matrixWorldInverse)
      const size = Math.max(24, 16 * h / (2 * Math.tan(fovRad / 2) * Math.max(.01, -p.z)))
      p.applyMatrix4(this.camera.projectionMatrix)
      if (p.z > -1 && p.z < 1) placed.push({ x: (1+p.x)*w/2, y: (1-p.y)*h/2, width: size, height: size })
    }
    const tryPlace = (
      el: HTMLElement,
      x: number,
      y: number,
      width: number,
      height: number,
      eligible: boolean,
      forceNoCollide = false,
    ): void => {
      const inside = compact || this.shihuMap || this.tianpingMap
        ? x >= width / 2 && x <= w - width / 2 && y >= height / 2 && y <= h - height / 2
        : x >= -70 && x <= w + 70 && y >= -24 && y <= h + 24
      // A picked room may outrank other labels, never the map controls.
      const obstacles = forceNoCollide ? this.labelObstacles : placed
      const clashes = obstacles.some(
        (p) => Math.abs(p.x - x) < (p.width + width) / 2 + 8 && Math.abs(p.y - y) < (p.height + height) / 2 + 6,
      )
      const show = showAll && eligible && inside && !clashes
      el.style.opacity = show ? '1' : '0'
      el.style.pointerEvents = show ? 'auto' : 'none'
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`
      if (show) placed.push({ x, y, width, height })
    }

    // 1. 室内剖切激活时：优先排布当前楼层的 3D 房间 / 楼梯电梯核 / 出入口标签
    if (this.indoorState && this.indoorLabels.length > 0) {
      const rankedIndoor = [...this.indoorLabels]
        .map((entry) => {
          const [wx, wy, wz] = entry.spec.worldPosition
          this.tempVector.set(wx, wy, wz).project(this.camera)
          const priority = entry.spec.picked
            ? -3
            : entry.spec.kind === 'room'
              ? -2
              : -1
          return {
            entry,
            depth: this.tempVector.z,
            priority,
            spanPx: entry.spec.spanMeters / Math.max(0.01, metersPerPx),
            x: ((this.tempVector.x + 1) / 2) * w,
            y: ((-this.tempVector.y + 1) / 2) * h,
          }
        })
        .sort((a, b) => a.priority - b.priority || b.spanPx - a.spanPx || a.depth - b.depth)

      for (const item of rankedIndoor) {
        const inFrustum = item.depth < 1 && item.depth > -1
        const minSpanPx = item.entry.spec.kind === 'room' ? 26 : 34
        const eligible = inFrustum && (item.entry.spec.picked || item.spanPx >= minSpanPx)
        tryPlace(
          item.entry.element,
          item.x,
          item.y,
          item.entry.widthEstimate,
          24,
          eligible,
          item.entry.spec.picked,
        )
      }
    }

    // 2. 分级建筑屋顶铭牌（Tier 1 室内/核心地标全览可见，Tier 2 中景展开，Tier 3 近景展开）
    const activeIndoorBuilding = this.indoorState?.buildingIndex ?? -1
    const rankedBuildings = this.buildingLabels.map(entry => {
      const [wx,wy,wz] = entry.worldPosition
      const y = LAYER.building + (wy-LAYER.building)*this.flattenCurrent
      const selected = entry.buildingIndex === this.selectedIndex
      const b = this.data.buildings[entry.buildingIndex]
      // Project the actual roof corners, including oblique and concave walls.
      // Using the camera-to-target range would give every depth the same size.
      let left = Infinity, right = -Infinity
      for (const [x,z] of entry.corners) {
        const p = this.tempVector.set(x,y,z).project(this.camera)
        if (p.z < -1 || p.z >= 1) continue
        left = Math.min(left,p.x)
        right = Math.max(right,p.x)
      }
      // A distant wide wing should not get the same prominence as a close tower.
      const baseY = this.tempVector.set(wx,LAYER.building,wz).project(this.camera).y
      const roofY = this.tempVector.set(wx,y,wz).project(this.camera).y
      const width = Math.max(0,(right-left)*w/2)
      const span = Math.min(width, width*.52 + Math.abs(roofY-baseY)*h*.98)
      const landmark = tianpingLandmark(b.id) || b.category === 'gate' || b.category === 'library' || /^C4教学楼$|^行政楼$|^体育馆2$/.test(b.name)
      const parcel = b.id === parcelHost && !!b.west
      const caption = buildingCaption(parcel ? '菜鸟驿站 · 1F' : entry.name,span,parcel ? 0 : b.floors?.length ?? 0,selected,landmark)
      const p = this.tempVector.set(wx,y,wz).project(this.camera)
      return { entry,caption,selected,depth:p.z, x:(1+p.x)*w/2,y:(1-p.y)*h/2,
        priority:selected ? -1 : landmark ? 0 : entry.tier }
    }).sort((a,b) => a.priority-b.priority || a.depth-b.depth)

    let placedBuildings = 0
    const buildingBudget = this.indoorState ? 3 : compact ? 8 : 15
    for (const item of rankedBuildings) {
      const {entry,caption,selected} = item
      const btn = entry.element
      const eligible = entry.buildingIndex !== activeIndoorBuilding && caption.visible &&
        item.depth > -1 && item.depth < 1 && placedBuildings < buildingBudget
      if (eligible) {
        if (btn.textContent !== caption.text) btn.textContent = caption.text
        btn.style.fontSize = caption.font.toFixed(1)+'px'
      }
      const before = placed.length
      const x = selected && item.x >= 0 && item.x <= w
        ? THREE.MathUtils.clamp(item.x,caption.width/2,w-caption.width/2) : item.x
      tryPlace(btn,x,item.y,caption.width,caption.height,eligible)
      if (placed.length > before) placedBuildings++
    }

    // 3. 室外地标 / 校门 / 服务 POI 标签（共用同一张碰撞表，彻底消除叠字）
    const poiFont = THREE.MathUtils.clamp(13 - distance / 860, 10, 13)
    const rankedPois = this.labels.map((t) => {
      this.tempVector.set(t.marker.position[0], Math.max(t.marker.position[1], 7.2), t.marker.position[2]).project(this.camera)
      const kindPriority = t.marker.kind === 'landmark' ? 0 : t.marker.kind === 'gate' ? 1 : 2
      const width = Math.max(48, t.marker.name.length * poiFont + 20)
      return { t, depth: this.tempVector.z, kindPriority, width, x: ((this.tempVector.x + 1) / 2) * w, y: ((-this.tempVector.y + 1) / 2) * h }
    }).sort((a, b) => a.kindPriority - b.kindPriority || a.depth - b.depth)

    for (const [rank, r] of rankedPois.entries()) {
      const visible = rank < Math.min(6,level.maxLabels) && (!compact || !this.indoorState) && r.depth < 1 && r.depth > -1
      const inside = r.x >= r.width / 2 && r.x <= w - r.width / 2 && r.y >= 12 && r.y <= h - 12
      const clashes = placed.some((p) => Math.abs(p.x - r.x) < (p.width + r.width) / 2 + 8 && Math.abs(p.y - r.y) < (p.height + 24) / 2 + 5)
      const show = showAll && visible && inside && !clashes
      if (show) r.t.element.style.fontSize = poiFont.toFixed(1) + 'px'
      r.t.element.style.opacity = show ? '1' : '0'
      r.t.element.style.pointerEvents = 'none'
      r.t.element.style.transform = `translate(${r.x}px, ${r.y}px) translate(-50%, -50%)`
      if (show) placed.push({ x: r.x, y: r.y, width: r.width, height: 24 })
    }
  }
}
