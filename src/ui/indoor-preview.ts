import type { Building } from '../data/campusData'
import { corridors } from '../data/shihu'
import type { DraftLeg } from '../navigation/indoor-route'
import { escapeHtml as esc } from './panel'

export function draftPanel(b: Building, legs: DraftLeg[], name: string, index: number): string {
  const leg = legs[index]
  const hall = corridors[b.id]
  const rooms = b.floors?.find(f => f.level === leg.level)?.rooms ?? []
  const view = b.court
    ? [b.footprint![0][0]-5,b.footprint![0][1]-5,b.size[0]+10,b.size[1]+10]
    : [hall.west-5,hall.z-30,hall.east-hall.west+10,60]
  const [stairX,stairZ] = b.court?.stairs ?? [hall.stairs,hall.z]
  const [x,y] = leg.points.at(-1)!
  const buttons = legs.map((item,i) =>
    `<button type="button" data-floor-step="${i}" aria-pressed="${i === index}">${item.level + 1}F</button>`).join('')
  const url = new URL(location.href)
  url.search = ''
  url.searchParams.set('view','3d')
  url.searchParams.set('building',b.id)
  url.searchParams.set('level', String(leg.level))
  const target = rooms.find(r => r.name === name)
  if (target) url.searchParams.set('draftRoom',target.id)
  return `<div class="draft-title"><strong>室内推测 · 仅供核对</strong><a href="${esc(url.href)}">查看三维楼层 ↗</a></div>
    <p>楼门、楼梯和门牌均待核实，请以现场为准。</p>
    <div class="draft-floors">${buttons}</div>
    <svg viewBox="${view.join(' ')}" role="img" aria-label="推测楼层图，北向上">
      ${b.court ? `<polygon points="${b.footprint!.join(' ')}"/>
        <text x="${b.position[0]}" y="${b.court.axis+1.6}">内院 · 西侧敞开</text>` : ''}
      ${rooms.map(room => {
        if (!room.polygon?.length) return ''
        const px = room.polygon.reduce((s,p) => s+p[0],0)/room.polygon.length
        const py = room.polygon.reduce((s,p) => s+p[1],0)/room.polygon.length
        const label = room.name.match(/^C\d-\d+/)?.[0] ?? room.name.slice(0,5)
        return `<polygon points="${room.polygon.join(' ')}" class="${room.name === name ? 'target-room' : ''}"/>
          <text x="${px}" y="${py+1.6}">${esc(label)}</text>`
      }).join('')}
      <rect x="${stairX-2}" y="${stairZ-2}" width="4" height="4" fill="var(--accent)"/>
      <polyline points="${leg.points.join(' ')}" fill="none" stroke="var(--route)" stroke-width="1.4"/>
      <circle cx="${x}" cy="${y}" r="2" fill="var(--route)"/>
    </svg>
    <strong>${leg.level+1}F · ${esc(leg.text)}</strong>
    <button type="button" class="flat-primary" data-floor-step="${index+1}">${index+1===legs.length ? '返回室外路线' : '下一层 ↑'}</button>`
}
