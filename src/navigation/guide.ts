import type { RouteSummary } from './route'

export type GuidePoint = [number, number]

export interface GuideStep {
  at: GuidePoint
  type: 'start' | 'left' | 'right' | 'turn-around' | 'finish' | 'via'
  text: string
}

const distance = (a: GuidePoint, b: GuidePoint): number => Math.hypot(a[0] - b[0], a[1] - b[1])

/** A schematic road preview, not live instructions or an indoor location fix. */
export function guideSteps(route: Pick<RouteSummary, 'geometry' | 'stops'>): GuideStep[] {
  if (route.geometry.some((p) => !p.every(Number.isFinite))) return []
  const via = new Map(route.stops.flatMap(s => s.viaVertex === undefined ? [] : [[route.geometry[s.viaVertex], s.name] as const]))
  const points = route.geometry.filter((p, i, all) => i === 0 || distance(p, all[i - 1]) > 1e-6)
  if (points.length < 2) return []
  const steps: GuideStep[] = [{ at: points[0], type: 'start', text: `从${route.stops[0]?.name ?? '起点'}附近出发` }]
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]]
    const stop = via.get(b)
    if (stop) {
      steps.push({ at:b, type:'via', text:'途经' + stop + '附近' })
      continue
    }
    // Short vertices often describe a curved line rather than a turn. Use a
    // minimum look-ahead and do not show individual bearings on a curve.
    if (distance(a, b) < 7 || distance(b, c) < 7) continue
    const [ux, uz] = [b[0] - a[0], b[1] - a[1]]
    const [vx, vz] = [c[0] - b[0], c[1] - b[1]]
    const angle = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz) * 180 / Math.PI
    if (Math.abs(angle) < 42 || distance(steps[steps.length - 1].at, b) < 17) continue
    if (Math.abs(angle) >= 155) steps.push({ at: b, type: 'turn-around', text: '在此折返' })
    else steps.push({ at: b, type: angle > 0 ? 'right' : 'left', text: angle > 0 ? '在此向右' : '在此向左' })
  }
  steps.push({ at: points[points.length - 1], type: 'finish', text: `到达${route.stops.at(-1)?.name ?? '目的地'}附近` })
  return steps
}

/** Cue names are schematic references. The route itself stays on the walk graph. */
export function walkingGuide(route: Pick<RouteSummary, 'geometry' | 'stops'>,
  buildings: { position: GuidePoint; name: string }[], shihu: boolean): GuideStep[] {
  return guideSteps(route).map((step, i) => {
    if (step.type === 'start' || step.type === 'finish' || step.type === 'via') return step
    const [x,z] = step.at
    const action = step.type === 'left' ? '左转' : step.type === 'right' ? '右转' : '折返'
    if (shihu && Math.hypot(x-46,z-354) < 16) return { ...step, text: '范公桥旁路口' + action }
    let nearest = 125
    let landmark = ''
    for (const b of buildings) {
      const d = distance(b.position,step.at)
      if (d < nearest) { nearest = d; landmark = b.name }
    }
    return { ...step, text: (landmark ? landmark + '附近' : '第 ' + i + ' 处转向点') + action }
  })
}
