import { describe, expect, it } from 'vitest'
import meta from '../packs/usts-tianping/pack.json'
import pack from '../packs/usts-tianping/campus.json'
import { guideSteps, type GuidePoint } from '../src/navigation/guide'

const route = (geometry: GuidePoint[]) => ({ geometry, stops: [] })

describe('Shihu navigation evidence', () => {
  it('corrects the visible campus without claiming a GPS reference or breaking the existing pack ID', () => {
    expect(meta.name).toContain('石湖校区')
    expect('origin' in meta).toBe(false)
    expect(meta.id).toBe('usts-tianping')
  })

  it('keeps a traceable OSM way on reconciled building outlines and the canonical/legacy copies agree', () => {
    const models = pack.buildings.filter((b) => 'footprintSource' in b)
    expect(models.length).toBe(35)
    for (const building of models) {
      expect(building.footprintSource).toMatch(/openstreetmap\.org\/way\/\d+$/)
      expect(building.footprint.length).toBeGreaterThanOrEqual(3)
      const alias = pack.places.find((p) => p.id === building.id)
      if (alias) expect(alias.footprint).toEqual(building.footprint)
    }
  })

  it('uses the X-east/Z-south plane for preview turn direction', () => {
    expect(guideSteps(route([[0, 0], [0, -35], [35, -35]])).map((s) => s.type)).toEqual(['start', 'right', 'finish'])
    expect(guideSteps(route([[0, 0], [0, -40], [-45, -40]])).map((s) => s.type)).toEqual(['start', 'left', 'finish'])
  })

  it('skips duplicate points, tiny wiggles and malformed lines', () => {
    expect(guideSteps(route([[0, 0], [0, 0], [22, 0], [23, 1], [43, 0]])).map((s) => s.type)).toEqual(['start', 'finish'])
    expect(guideSteps(route([[0, 0], [NaN, 5]]))).toEqual([])
  })
})
