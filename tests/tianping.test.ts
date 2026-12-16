import { expect, it } from 'vitest'
import { loadMapCampus } from '../src/map-campus'
import { planRoute } from '../src/navigation/route'
import { validateCampusDataValue } from '../src/data/campusValidation'
import { searchEntities } from '../src/ui/panel'
import { pointInWorldPolygon } from '../src/scene/displayRules'

const { data, pack } = await loadMapCampus('tianping')

it('isolates Tianping buildings, search and geometry from Shihu', () => {
  expect(pack.origin).toBeUndefined()
  expect(validateCampusDataValue(data)).toEqual([])
  expect(data.buildings.every(b => b.id.startsWith('tp-'))).toBe(true)
  expect(data.buildings.filter(b => b.category === 'dorm')).toHaveLength(16)
  for (const q of ['西门', '一教', '16号宿舍', '菜鸟驿站', '医务室', '外卖柜', '足球场']) {
    expect(searchEntities(data,q).length, q).toBeGreaterThan(0)
  }
  expect(searchEntities(data,'C4-302')).toHaveLength(0)
})

it('connects the west gate to each outdoor destination by schematic footpaths', () => {
  const west = data.buildings.findIndex(b => b.id === 'tp-west-gate')
  const failures = data.buildings.filter((_,i) => i !== west && !planRoute(data,west,i).route)
  expect(failures.map(b=>b.name)).toEqual([])
  expect(planRoute(data, west, data.buildings.findIndex(b=>b.id==='tp-library'), {mode:'vehicle'}).route).toBeNull()
})

it('keeps path centerlines out of buildings and off the running track', () => {
  const obstacles = [...data.buildings.filter(b => b.category !== 'gate'), ...data.fields]
  const conflicts = new Set<string>()
  for (const segment of data.roadNetwork.segments) {
    for (const [i, [x,z]] of segment.centerline.slice(1).entries()) {
      const [u,v] = segment.centerline[i]
      const steps = Math.ceil(Math.hypot(x-u,z-v))
      for (let j=0; j<=steps; j++) {
        const t = j / steps
        for (const o of obstacles) {
          if (pointInWorldPolygon([u+t*(x-u),v+t*(z-v)],o.footprint!)) conflicts.add(segment.sourceIds+' / '+o.name)
        }
      }
    }
  }
  expect([...conflicts]).toEqual([])
})
