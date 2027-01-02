import { bearing, type Point } from './model'
import courts from '../data/teaching-courts.json'

type Station = { id: string; x: number; y: number; loc: string; aim: string; o: string }
type Survey = {
  stations: Station[]
  bearing: (s: Station) => number
  whole: [number, number, number, number]
  render: (v: object) => { svg: string; xy: (x: number, z: number) => Point; k: number }
}
const map = (window as unknown as { SurveyMap: Survey }).SurveyMap
// Supplemental tasks describe a subject, not a surveyed camera location.
export const followUps = [
  { id: 'B16', loc: 'C4 西侧院口', aim: '从西侧向东拍两排山墙和入口', center: [125, 177] },
  { id: 'B17', loc: 'C5 二楼门厅', aim: '先拍导览牌，再转向两排走廊', center: [202, 265] },
  { id: 'B18', loc: 'C5 上下层门牌', aim: '在二、三楼同一根柱子旁拍门牌', center: [170, 265] },
  { id: 'B19', loc: 'C5 车库外', aim: '从人行道拍入口和楼梯，勿入车库', center: [170, 265] },
  ...courts.frontages
    .filter((v) => /^C[123]$/.test(v.code))
    .map(({ code, center }, i) => ({
      id: 'C' + (12 + i),
      loc: code + ' 廊口',
      aim: '朝东拍楼号、地面和二层楼板',
      center,
    })),
]
export const followUp = (id: string) => followUps.find((p) => p.id === id)
export const plannedBearing = map.bearing
export const stations = map.stations
export const station = (id: string) => stations.find((p) => p.id === id)
const home: Point = [220, 265]
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const limit = ([x, z]: Point): Point => [
  clamp(x, map.whole[0], map.whole[2]),
  clamp(z, map.whole[1], map.whole[3]),
]

// Place north-up drawing coordinates independently of the phone's WGS84 fix.
// The survey drawing predates the split landings and raised garden.
export function baseMap(w: number, h: number, [cx, cz]: Point, k: number) {
  const a = (w - 44) / k / 2,
    b = (h - 44) / k / 2
  const layer = map.render({
    width: w,
    height: h,
    group: { lim: [cx - a, cz - b, cx + a, cz + b], p: [] },
    paper: true,
  })
  const [l, r] = courts.lecture.garden
  const z = courts.blocks.find((c) => c.code === courts.lecture.code)!.axis
  const x = courts.landmarks.find((v) => v.code === 'deck')!.center[0]
  const [u, v] = layer.xy(0, 0)
  const extra =
    '<g transform="translate(' +
    u +
    ' ' +
    v +
    ') scale(' +
    layer.k +
    ')" stroke-width=".8">' +
    '<rect x="' +
    l +
    '" y="' +
    (z - courts.courtRadius) +
    '" width="' +
    (r - l) +
    '" height="' +
    2 * courts.courtRadius +
    '" fill="#85b57a" opacity=".36"/>' +
    courts.landings
      .map(
        (p) =>
          '<rect x="' +
          (x - courts.landingWidth / 2) +
          '" y="' +
          p.north +
          '" width="' +
          courts.landingWidth +
          '" height="' +
          (p.south - p.north) +
          '" stroke="#70938f" fill="#e5ebe6"/>',
      )
      .join('') +
    '</g>'
  return layer.svg + extra
}

export function fieldMap(svg: SVGSVGElement, select: (p: Point) => void) {
  const layer = svg.querySelector('g')!
  const marker = svg.querySelector<SVGGElement>('#marker')!
  const preview = svg.querySelector<SVGGElement>('#suggestion')!
  const ray = svg.querySelector<SVGGElement>('#ray')!
  const dot = svg.querySelector<SVGCircleElement>('#target-dot')!
  const line = svg.querySelector<SVGLineElement>('#target-line')!
  let center = home,
    scale = 1,
    position: Point | null = null,
    target: Point | null = null,
    heading: number | null = null
  let suggested: Station | undefined,
    focus: Point | undefined,
    frame = 0
  const screen = (p: Point): Point => [
    (p[0] - center[0]) * scale + svg.clientWidth / 2,
    (p[1] - center[1]) * scale + svg.clientHeight / 2,
  ]
  const world = (p: Point): Point => [center[0] + p[0] / scale, center[1] + p[1] / scale]
  function update() {
    preview.style.display = suggested && !position ? '' : 'none'
    if (suggested)
      preview.setAttribute(
        'transform',
        'translate(' + screen([suggested.x, suggested.y]) + ') rotate(' + map.bearing(suggested) + ')',
      )
    marker.style.display = position ? '' : 'none'
    dot.style.display = line.style.display = target && position ? '' : 'none'
    if (!position) return
    const [x, y] = screen(position)
    marker.setAttribute('transform', 'translate(' + x + ' ' + y + ')')
    ray.style.display = heading === null ? 'none' : ''
    ray.setAttribute('transform', 'rotate(' + (heading ?? 0) + ')')
    if (target) {
      const [tx, ty] = screen(target)
      line.setAttribute('x1', String(x))
      line.setAttribute('y1', String(y))
      line.setAttribute('x2', String(tx))
      line.setAttribute('y2', String(ty))
      dot.setAttribute('cx', String(tx))
      dot.setAttribute('cy', String(ty))
    }
  }
  function draw() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (svg.clientWidth < 60 || svg.clientHeight < 60) return
      layer.innerHTML = baseMap(svg.clientWidth, svg.clientHeight, center, scale)
      update()
    })
  }
  function reset() {
    center = position ?? (suggested ? [suggested.x, suggested.y] : (focus ?? home))
    const width = svg.clientWidth || svg.closest<HTMLElement>('#stage')!.clientWidth
    scale = clamp(width / (position || suggested || focus ? 220 : 520), 0.5, 2.4)
    draw()
  }
  const touches = new Map<number, Point>()
  function metrics() {
    const [a, b] = [...touches.values()]
    return {
      mid: b ? ([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point) : a,
      gap: b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0,
    }
  }
  function move(mult: number, from: Point = [0, 0], to = from) {
    const anchor = world(from)
    scale = clamp(scale * mult, 0.12, 14)
    center = limit([anchor[0] - to[0] / scale, anchor[1] - to[1] / scale])
    draw()
  }
  function at(e: MouseEvent): Point {
    const r = svg.getBoundingClientRect()
    return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]
  }
  let start: Point | null = null
  svg.onpointerdown = (e) => {
    if (e.button !== 0) return
    touches.set(e.pointerId, at(e))
    start = touches.size === 1 ? at(e) : null
    svg.setPointerCapture(e.pointerId)
  }
  svg.onpointermove = (e) => {
    if (!touches.has(e.pointerId)) return
    const next = at(e)
    if (start && Math.hypot(next[0] - start[0], next[1] - start[1]) < 5) return
    start = null
    const old = metrics()
    touches.set(e.pointerId, next)
    const now = metrics()
    move(old.gap && now.gap ? now.gap / old.gap : 1, old.mid, now.mid)
  }
  svg.onpointerup = (e) => {
    if (!touches.delete(e.pointerId)) return
    if (start) {
      const p = world(at(e))
      if (p.every((v, i) => v === limit(p)[i])) select([+p[0].toFixed(1), +p[1].toFixed(1)])
    }
    start = null
  }
  svg.onpointercancel = (e) => {
    touches.delete(e.pointerId)
    start = null
  }
  svg.onwheel = (e) => {
    e.preventDefault()
    move(e.deltaY > 0 ? 0.8 : 1.25, at(e))
  }
  new ResizeObserver(draw).observe(svg)
  return {
    reset,
    zoom: (factor: number) => move(factor),
    mark: (id: string, p: Point | null, t: Point | null, d: number | null) => {
      suggested = station(id)
      focus = followUp(id)?.center as Point | undefined
      position = p
      target = t
      heading = t && p ? bearing(p, t) : d
      update()
    },
  }
}
