// @vitest-environment happy-dom
/**
 * 3D 室内剖切建模、深层缩放与地面平移相机、日夜 3D 主题、姿态罗盘球与归一化检索回归测试。
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { loadMapCampus } from '../src/map-campus'
import { createDefaultCampusData } from '../src/data/campusData'
import { collectIndoorValidationErrors } from '../src/data/indoorValidation'
import {
  buildIndoorCutaway,
  principalBearingRad,
  resolveIndoorFloorPlan,
  shrinkPolygon,
  synthesizePlaceholderRoomPolygons,
} from '../src/scene/indoorModel'
import { CampusScene } from '../src/scene/CampusScene'
import { SCENE_PALETTE } from '../src/scene/theme'
import { pickEntity } from '../src/interaction'
import { plainName, searchCampus } from '../src/ui/find'
import { mountCameraHud, orientationBallSvg } from '../src/ui/camera-hud'
import { renderDetails, renderIndoorShowcase, updateSelectionToast } from '../src/ui/panel'

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>()
  return {
    ...actual,
    WebGLRenderer: class {
      domElement = (() => {
        const canvas = document.createElement('canvas')
        Object.defineProperty(canvas, 'clientWidth', { value: 1280, configurable: true })
        Object.defineProperty(canvas, 'clientHeight', { value: 800, configurable: true })
        canvas.getBoundingClientRect = () => ({
          left: 0,
          top: 0,
          width: 1280,
          height: 800,
          right: 1280,
          bottom: 800,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        })
        return canvas
      })()
      setPixelRatio() {}
      setSize() {}
      render() {}
      shadowMap = { enabled: false }
      outputColorSpace = ''
      toneMapping = 0
      toneMappingExposure = 1
      info = { render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 } }
    },
  }
})

describe('8 栋多楼层 3D 室内样板数据集与几何合法性', () => {
  const data = createDefaultCampusData()

  it('8 栋核心样板建筑均具备多层室内房间，且全量室内拓扑校验 0 错误', () => {
    const indoorBuildings = data.buildings.filter((b) => (b.floors?.length ?? 0) > 0)
    const ids = indoorBuildings.map((b) => b.id).sort()
    expect(ids).toEqual(['place-03', 'place-04', 'place-05', 'place-07', 'place-14', 'place-32', 'place-33', 'place-40'])

    const totalFloors = indoorBuildings.reduce((sum, b) => sum + (b.floors?.length ?? 0), 0)
    const totalRooms = indoorBuildings.reduce(
      (sum, b) => sum + (b.floors?.reduce((fSum, f) => fSum + (f.rooms?.length ?? 0), 0) ?? 0),
      0,
    )
    expect(totalFloors).toBeGreaterThanOrEqual(22)
    expect(totalRooms).toBeGreaterThanOrEqual(70)
    expect(collectIndoorValidationErrors(data)).toEqual([])
  })

  it('剖切模型根据各层数据生成楼板、房间、竖向交通和门户标记', () => {
    const libIdx = data.buildings.findIndex((b) => b.id === 'place-05')
    expect(libIdx).toBeGreaterThanOrEqual(0)

    const plan = resolveIndoorFloorPlan(data, libIdx, 0, 'lib-1f-lecture')
    expect(plan).not.toBeNull()
    expect(plan!.floorName).toContain('1F')
    expect(plan!.rooms.length).toBeGreaterThanOrEqual(3)
    expect(plan!.cores).toEqual([])
    expect(plan!.portals).toEqual([])
    const c4 = resolveIndoorFloorPlan(data, data.buildings.findIndex(b => b.id === 'place-03'), 0)!
    expect(c4.cores.length).toBeGreaterThan(0)
    expect(c4.portals.length).toBeGreaterThan(0)

    const cutaway = buildIndoorCutaway(plan!, 'light')
    expect(cutaway.roomMeshes).toHaveLength(plan!.rooms.length * 2)
    const pickedMesh = cutaway.roomMeshes.find((m) => m.userData.roomId === 'lib-1f-lecture' && m.userData.role === 'indoor-room')
    expect(pickedMesh).toBeDefined()
    expect(pickedMesh!.userData).toMatchObject({
      kind: 'room',
      buildingIndex: libIdx,
      buildingId: 'place-05',
      level: 0,
      roomId: 'lib-1f-lecture',
    })
  })

  it('占位房间（无手绘 polygon）可沿建筑主方向自动排布为规整房间格', () => {
    const plate: Array<[number, number]> = [[-30, -12], [30, -12], [30, 12], [-30, 12]]
    const angle = principalBearingRad(plate)
    const generated = synthesizePlaceholderRoomPolygons(plate, 4, angle)
    expect(generated).toHaveLength(4)
    for (const poly of generated) {
      expect(poly).toHaveLength(4)
      const shrunk = shrinkPolygon(poly, 0.95)
      expect(shrunk).toHaveLength(4)
    }
  })
})

describe('CampusScene：深层放大、地面滑动、同场景 3D 剖切与日夜切换', () => {
  function createTestScene() {
    const host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { value: 1280, configurable: true })
    Object.defineProperty(host, 'clientHeight', { value: 800, configurable: true })
    const labels = document.createElement('div')
    const scene = new CampusScene(host, labels)
    const data = createDefaultCampusData()
    scene.setData(data)
    scene.resize()
    scene.setOverviewCamera()
    return { scene, data, host, labels }
  }

  it('C5 凹口不改变画面中心，横竖屏均看全每一层的边角', async () => {
    const { data } = await loadMapCampus('shihu')
    const idx = data.buildings.findIndex(b => b.id === 'place-32')
    const host = document.createElement('div')
    const scene = new CampusScene(host, document.createElement('div'))
    scene.setDisplayOptions({ showEditorAids:false })
    scene.setData(data)
    const panel = document.createElement('aside')
    panel.getBoundingClientRect = () => new DOMRect(10,60,320,648)
    for (const [w,h] of [[1280,880],[1000,800],[393,663],[320,470]]) {
      Object.defineProperty(host,'clientWidth',{value:w,configurable:true})
      Object.defineProperty(host,'clientHeight',{value:h,configurable:true})
      const desktop = w >= 960
      scene.resize(...(desktop ? [panel] : []))
      for (const level of [0,1,2]) {
        const plan = resolveIndoorFloorPlan(data,idx,level)!
        scene.setIndoorView(idx,level,null,{animate:false,focus:true})
        scene.camera.updateMatrixWorld(true)
        if (!desktop) expect(scene.controls.target.x).toBeCloseTo(plan.building.position[0],2)
        for (const [x,z] of plan.plate) {
          const p = new THREE.Vector3(x,plan.elevationY,z).project(scene.camera)
          expect(Math.max(Math.abs(p.x),Math.abs(p.y))).toBeLessThan(.96)
          if (desktop) expect((p.x+1)*w/2).toBeGreaterThan(330)
        }
      }
    }
  })

  it('解锁 8m 室内级深层放大、鼠标点缩放与水平地面平移，禁止焦点钻入地下', () => {
    const { scene, data } = createTestScene()
    expect(scene.controls.minDistance).toBeLessThanOrEqual(10)
    expect(scene.controls.screenSpacePanning).toBe(false)
    expect(scene.controls.zoomToCursor).toBe(true)

    // 聚焦高楼后依然保持 8m 深层缩放上限，不再被楼高锁死在数十米外
    const tallIdx = data.buildings.findIndex((b) => b.id === 'place-07')
    scene.focusBuilding(tallIdx, { animate: false })
    expect(scene.controls.minDistance).toBe(8)

    scene.controls.target.y = -25
    scene.controls.dispatchEvent({ type: 'change' } as never)
    expect(scene.controls.target.y).toBeGreaterThanOrEqual(0)
  })

  it('进入 3D 室内剖切后移除本楼屋顶外壳、压平周边遮挡建筑，并支持 3D 房间拾取与退出恢复', () => {
    const { scene, data } = createTestScene()
    const c4Idx = data.buildings.findIndex((b) => b.id === 'place-03')
    const neighborIdx = data.buildings.findIndex((b) => b.id === 'place-05')
    expect(c4Idx).toBeGreaterThanOrEqual(0)

    const entered = scene.setIndoorView(c4Idx, 2, 'c4-302', { animate: false, focus: true })
    expect(entered).toBe(true)
    expect(scene.getIndoorState()).toEqual({ buildingIndex: c4Idx, level: 2, pickedRoomId: 'c4-302' })
    expect(scene.indoorGroup.children.length).toBe(1)

    const buildingMap = (scene as unknown as { buildingObjects: Map<number, THREE.Group> }).buildingObjects
    expect(buildingMap.get(c4Idx)?.visible).toBe(false)
    expect(buildingMap.get(neighborIdx)?.visible).toBe(true)
    expect(buildingMap.get(neighborIdx)?.scale.y).toBeCloseTo(0.22, 2)

    // 相机焦点对准 C4-302 时，中心点击应优先命中 3D 室内房间而非室外地标或外立面
    scene.camera.updateMatrixWorld(true)
    scene.indoorGroup.updateMatrixWorld(true)
    const centerClick = new MouseEvent('click', { clientX: 640, clientY: 400 })
    const picked = pickEntity(centerClick, scene.renderer.domElement, scene.camera, scene.clickableObjects)
    expect(picked).toEqual({ kind: 'room', buildingIndex: c4Idx, level: 2, roomId: 'c4-302' })

    // 退出室内剖切：外立面与周边建筑高度完整复原
    scene.setIndoorView(null, null)
    expect(scene.getIndoorState()).toBeNull()
    expect(scene.indoorGroup.children.length).toBe(0)
    expect(buildingMap.get(c4Idx)?.visible).toBe(true)
    expect(buildingMap.get(neighborIdx)?.scale.y).toBeCloseTo(1, 2)
  })

  it('支持 3D 场景日夜实时切换与 2D 正北俯视 ↔ 3D 轴测切换', () => {
    const { scene, data } = createTestScene()
    const libIdx = data.buildings.findIndex((b) => b.id === 'place-05')
    scene.setIndoorView(libIdx, 1, null, { animate: false, focus: true })

    scene.setTheme('dark')
    expect(scene.getTheme()).toBe('dark')
    expect(`#${(scene.scene.background as THREE.Color).getHexString()}`).toBe(SCENE_PALETTE.dark.background.toLowerCase())
    // 切换深色主题后当前打开的 3D 室内剖切层不会丢失
    expect(scene.getIndoorState()).toEqual({ buildingIndex: libIdx, level: 1, pickedRoomId: null })
    expect(scene.indoorGroup.children.length).toBe(1)

    expect(scene.getCameraOrientation().isTopDown).toBe(false)
    const nowTopDown = scene.toggleTopDownOr3D({ animate: false })
    expect(nowTopDown).toBe(true)
    expect(scene.getCameraOrientation().isTopDown).toBe(true)
    const backTo3D = scene.toggleTopDownOr3D({ animate: false })
    expect(backTo3D).toBe(false)
    expect(scene.getCameraOrientation().isTopDown).toBe(false)
  })
})

describe('studev 风格归一化检索、3D 姿态罗盘球与室内样板 UI', () => {
  const data = createDefaultCampusData()

  it('plainName 与 searchCampus 支持中文数字归一化、口语简称与跨楼层 3D 教室检索', () => {
    expect(plainName('C4-302 智慧教室')).toBe('c4302智慧教室')
    expect(plainName('教二')).toBe('教2')

    expect(searchCampus(data, '教二')[0]).toMatchObject({ kind: 'building', id: 'place-04', name: '教学2楼' })
    expect(searchCampus(data, 'C4302')[0]).toMatchObject({ kind: 'room', id: 'c4-302', level: 2 })
    expect(searchCampus(data, '期刊阅览').some((h) => h.kind === 'room' && h.id === 'lib-4f-periodicals')).toBe(true)
    expect(searchCampus(data, '肯德基').some((h) => h.kind === 'poi' && h.id === 'poi-m1-048' && h.level === 0)).toBe(true)
    expect(searchCampus(data, '肯悦').some((h) => h.kind === 'poi' && h.id === 'poi-m1-049' && h.level === 1)).toBe(true)
  })

  it('3D 姿态罗盘球与样板导览卡片正确渲染并响应点击与状态更新', () => {
    const svg = orientationBallSvg(-35, 48)
    expect(svg).toContain('cam-ball-svg')
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)

    const hudHost = document.createElement('div')
    let toggled = 0
    let zoomedIn = 0
    const hud = mountCameraHud(hudHost, {
      onToggle2D3D: () => { toggled += 1 },
      onSteer: () => {},
      onZoomIn: () => { zoomedIn += 1 },
      onZoomOut: () => {},
      onResetOverview: () => {},
    })
    hud.update({ bearingDeg: 20, pitchDeg: 4, isTopDown: true, distance: 120 })
    expect(hudHost.querySelector('#cam-hud-mode')?.textContent).toBe('2D')
    hudHost.querySelector<HTMLButtonElement>('#cam-hud-mode')?.click()
    hudHost.querySelector<HTMLButtonElement>('#cam-hud-zoom-in')?.click()
    expect(toggled).toBe(1)
    expect(zoomedIn).toBe(1)
    hud.destroy()

    const showcaseHost = document.createElement('div')
    const c4Idx = data.buildings.findIndex((b) => b.id === 'place-03')
    renderIndoorShowcase(data, c4Idx, 2, showcaseHost)
    expect(showcaseHost.querySelectorAll('.showcase-chip')).toHaveLength(8)
    expect(showcaseHost.querySelector('.showcase-chip.is-active')?.textContent).toContain('C4教学楼')

    const detailHost = document.createElement('div')
    const toastHost = document.createElement('p')
    renderDetails(data, { kind: 'room', buildingIndex: c4Idx, level: 2, roomId: 'c4-302' }, detailHost, 2)
    updateSelectionToast(data, { kind: 'room', buildingIndex: c4Idx, level: 2, roomId: 'c4-302' }, toastHost)
    expect(detailHost.textContent).toContain('C4-302 智慧教室')
    expect(detailHost.textContent).toContain('3F')
    expect(toastHost.textContent).toContain('已选中室内空间：C4教学楼 · 3F')
    expect(toastHost.textContent).toContain('C4-302 智慧教室')
  })
})
