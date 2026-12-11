/**
 * 借鉴 NJUPT studev 的 3D 姿态罗盘球（Orientation Ball）与视角浮层控制器：
 *  - 实时把相机方位角（bearing）与俯仰角（pitch）投影为带前后半球层次的 3D 经纬球 SVG；
 *  - 支持按住罗盘球拖拽无级旋转/俯仰（steer），轻点一键切换正北 2D 俯视 ↔ 3D 轴测（square）；
 *  - 提供独立 `+` / `−` 平滑深层缩放（直达 8m 室内房间尺度）与 `2D / 3D` 状态切换。
 *  - 颜色全部通过 CSS 类绑定主题令牌，不在 TS 内写任何裸色值。
 */
import type { CameraOrientation } from '../scene/CampusScene'

export interface CameraHudHandlers {
  onToggle2D3D: () => void
  onSteer: (deltaAzimuthRad: number, deltaPolarRad: number) => void
  onZoomIn: () => void
  onZoomOut: () => void
  onResetOverview: () => void
}

export interface CameraHudHandle {
  update: (orientation: CameraOrientation) => void
  destroy: () => void
}

function projectGlobePoint(
  gx: number,
  gy: number,
  gz: number,
  cosB: number,
  sinB: number,
  cosP: number,
  sinP: number,
  radius: number,
): { x: number; y: number; depth: number } {
  const x1 = gx * cosB - gz * sinB
  const z1 = gx * sinB + gz * cosB
  return {
    x: radius * x1,
    y: radius * (z1 * cosP - gy * sinP),
    depth: z1 * sinP + gy * cosP,
  }
}

/** 生成 3D 姿态球内部 SVG 片段（无裸色值，全部由 CSS 令牌着色）。 */
export function orientationBallSvg(bearingDeg: number, pitchDeg: number): string {
  const R = 13.5
  const bearing = (bearingDeg * Math.PI) / 180
  const pitch = (Math.max(0, Math.min(89, pitchDeg)) * Math.PI) / 180
  const cosB = Math.cos(bearing)
  const sinB = Math.sin(bearing)
  const cosP = Math.cos(pitch)
  const sinP = Math.sin(pitch)

  const steps = 36
  const frontPts: string[] = []
  const backPts: string[] = []
  let prevFront = false

  for (let i = 0; i <= steps; i += 1) {
    const lon = (i / steps) * Math.PI * 2
    const p = projectGlobePoint(Math.sin(lon), 0, -Math.cos(lon), cosB, sinB, cosP, sinP, R)
    const coord = `${p.x.toFixed(2)},${p.y.toFixed(2)}`
    const isFront = p.depth >= -0.02
    if (isFront) {
      frontPts.push(`${prevFront && frontPts.length > 0 ? 'L' : 'M'}${coord}`)
    } else {
      backPts.push(`${!prevFront && backPts.length > 0 ? 'L' : 'M'}${coord}`)
    }
    prevFront = isFront
  }

  // 北极子午弧（连接天顶与正北点，帮助一眼读出仰角）
  const meridianPts: string[] = []
  const mSteps = 12
  for (let i = 0; i <= mSteps; i += 1) {
    const lat = (i / mSteps) * (Math.PI / 2)
    const p = projectGlobePoint(0, Math.sin(lat), -Math.cos(lat), cosB, sinB, cosP, sinP, R)
    meridianPts.push(`${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
  }

  const north = projectGlobePoint(0, 0, -1, cosB, sinB, cosP, sinP, R)
  const south = projectGlobePoint(0, 0, 1, cosB, sinB, cosP, sinP, R)
  const zenith = projectGlobePoint(0, 1, 0, cosB, sinB, cosP, sinP, R)

  return `<svg class="cam-ball-svg" viewBox="-18 -18 36 36" width="34" height="34" aria-hidden="true">
    <circle class="cam-ball-sphere" cx="0" cy="0" r="${R}" />
    ${backPts.length ? `<path class="cam-ball-eq-back" d="${backPts.join(' ')}" fill="none" />` : ''}
    <line class="cam-ball-axis" x1="${south.x.toFixed(2)}" y1="${south.y.toFixed(2)}" x2="${north.x.toFixed(2)}" y2="${north.y.toFixed(2)}" />
    <path class="cam-ball-meridian" d="${meridianPts.join(' ')}" fill="none" />
    ${frontPts.length ? `<path class="cam-ball-eq-front" d="${frontPts.join(' ')}" fill="none" />` : ''}
    <circle class="cam-ball-zenith" cx="${zenith.x.toFixed(2)}" cy="${zenith.y.toFixed(2)}" r="1.4" />
    <circle class="cam-ball-north${north.depth < -0.15 ? ' is-behind' : ''}" cx="${north.x.toFixed(2)}" cy="${north.y.toFixed(2)}" r="2.7" />
  </svg>`
}

export function mountCameraHud(host: HTMLElement, handlers: CameraHudHandlers): CameraHudHandle {
  host.innerHTML = `
    <div class="camera-hud-inner" role="group" aria-label="3D 视角与缩放控制">
      <button type="button" class="cam-hud-ball" id="cam-hud-ball" aria-label="3D 姿态罗盘（拖拽旋转俯仰，轻点切换 2D 正北与 3D 视角）" title="拖拽旋转视角 · 轻点切换正北 2D / 3D">
        <span class="cam-hud-ball-graphic" id="cam-hud-ball-graphic">${orientationBallSvg(-45, 54)}</span>
        <span class="cam-hud-north-tag">N</span>
      </button>
      <button type="button" class="cam-hud-btn cam-hud-mode" id="cam-hud-mode" aria-label="切换 2D 俯视或 3D 轴测" title="切换 2D 平面 / 3D 轴测">3D</button>
      <button type="button" class="cam-hud-btn" id="cam-hud-zoom-in" aria-label="放大地图" title="放大地图（可深入室内房间）">＋</button>
      <button type="button" class="cam-hud-btn" id="cam-hud-zoom-out" aria-label="缩小地图" title="缩小地图">－</button>
    </div>`

  const ballBtn = host.querySelector<HTMLButtonElement>('#cam-hud-ball')!
  const ballGraphic = host.querySelector<HTMLElement>('#cam-hud-ball-graphic')!
  const modeBtn = host.querySelector<HTMLButtonElement>('#cam-hud-mode')!
  const zoomInBtn = host.querySelector<HTMLButtonElement>('#cam-hud-zoom-in')!
  const zoomOutBtn = host.querySelector<HTMLButtonElement>('#cam-hud-zoom-out')!

  let dragState: { pointerId: number; lastX: number; lastY: number; startX: number; startY: number; dragged: boolean } | null = null
  let suppressClick = false

  const onPointerDown = (ev: PointerEvent): void => {
    if (ev.button !== 0) return
    dragState = {
      pointerId: ev.pointerId,
      lastX: ev.clientX,
      lastY: ev.clientY,
      startX: ev.clientX,
      startY: ev.clientY,
      dragged: false,
    }
    suppressClick = false
    ballBtn.setPointerCapture?.(ev.pointerId)
  }

  const onPointerMove = (ev: PointerEvent): void => {
    if (!dragState || ev.pointerId !== dragState.pointerId) return
    const dx = ev.clientX - dragState.lastX
    const dy = ev.clientY - dragState.lastY
    if (!dragState.dragged && Math.hypot(ev.clientX - dragState.startX, ev.clientY - dragState.startY) > 4) {
      dragState.dragged = true
    }
    if (dragState.dragged) {
      dragState.lastX = ev.clientX
      dragState.lastY = ev.clientY
      handlers.onSteer(dx * 0.014, dy * 0.011)
      ev.preventDefault()
    }
  }

  const onPointerEnd = (ev: PointerEvent): void => {
    if (!dragState || ev.pointerId !== dragState.pointerId) return
    if (dragState.dragged) suppressClick = true
    dragState = null
    if (ballBtn.hasPointerCapture?.(ev.pointerId)) {
      ballBtn.releasePointerCapture(ev.pointerId)
    }
  }

  const onBallClick = (): void => {
    if (suppressClick) {
      suppressClick = false
      return
    }
    handlers.onToggle2D3D()
  }

  const onModeClick = (): void => handlers.onToggle2D3D()
  const onZoomIn = (): void => handlers.onZoomIn()
  const onZoomOut = (): void => handlers.onZoomOut()

  ballBtn.addEventListener('pointerdown', onPointerDown)
  ballBtn.addEventListener('pointermove', onPointerMove)
  ballBtn.addEventListener('pointerup', onPointerEnd)
  ballBtn.addEventListener('pointercancel', onPointerEnd)
  ballBtn.addEventListener('click', onBallClick)
  modeBtn.addEventListener('click', onModeClick)
  zoomInBtn.addEventListener('click', onZoomIn)
  zoomOutBtn.addEventListener('click', onZoomOut)

  let lastKey = ''
  return {
    update(orientation) {
      const bRound = Math.round(orientation.bearingDeg)
      const pRound = Math.round(orientation.pitchDeg)
      const key = `${bRound}:${pRound}:${orientation.isTopDown ? '2D' : '3D'}`
      if (key === lastKey) return
      lastKey = key
      ballGraphic.innerHTML = orientationBallSvg(bRound, pRound)
      modeBtn.textContent = orientation.isTopDown ? '2D' : '3D'
      modeBtn.setAttribute('aria-pressed', orientation.isTopDown ? 'true' : 'false')
    },
    destroy() {
      ballBtn.removeEventListener('pointerdown', onPointerDown)
      ballBtn.removeEventListener('pointermove', onPointerMove)
      ballBtn.removeEventListener('pointerup', onPointerEnd)
      ballBtn.removeEventListener('pointercancel', onPointerEnd)
      ballBtn.removeEventListener('click', onBallClick)
      modeBtn.removeEventListener('click', onModeClick)
      zoomInBtn.removeEventListener('click', onZoomIn)
      zoomOutBtn.removeEventListener('click', onZoomOut)
      host.innerHTML = ''
    },
  }
}
