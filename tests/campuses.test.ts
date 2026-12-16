import { describe, expect, it, vi } from 'vitest'
import { campusFromUrl, campuses, campusUrl } from '../src/core/campuses'
import { loadMapCampus, prepareTianpingPack } from '../src/map-campus'
import meta from '../packs/usts-tianping-campus/pack.json'
import content from '../packs/usts-tianping-campus/campus.json'
import { validateFloorPack } from '../src/data/pack-validate'

const base = 'https://example.org/campus-nav-3d/demo.html'
describe('public campus selection', () => {
  it('keeps legacy links on Shihu and uses a separate ID for Tianping', () => {
    expect(campusFromUrl(new URL(base + '?building=place-03'))).toBe('shihu')
    expect(campuses.shihu.packId).toBe('usts-tianping')
    expect(campuses.tianping.packId).toBe(meta.id)
    expect(campusFromUrl(new URL(base + '?campus=tianping'))).toBe('tianping')
  })

  it.each(['', 'other', '__proto__', 'constructor', 'shihu&campus=tianping'])('rejects invalid or ambiguous campus %s', key => {
    expect(campusFromUrl(new URL(base + '?campus=' + key))).toBeNull()
  })

  it('keeps the mode and shell but drops cross-campus state, even on Pages subpaths', () => {
    const url = new URL(base + '?campus=shihu&view=2d&shell=1&from=a&via=b&to=c&mode=vehicle&q=room&step=3&building=d&level=2&draftRoom=s#old')
    const next = campusUrl(url, 'tianping')
    expect(next.href).toBe(base + '?campus=tianping&view=2d&shell=1')
    expect(campusUrl(next, 'shihu').href).toBe(base + '?campus=shihu&view=2d&shell=1')
    expect(campusUrl(new URL(base), 'tianping').href).toBe(base + '?campus=tianping&view=3d')
  })
})

describe('Tianping data isolation', () => {
  it('accepts a valid empty template but does not serve a Shihu fallback', async () => {
    expect(validateFloorPack({ ...meta, ...content }).ok).toBe(true)
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    try {
      if (campuses.tianping.ready) {
        const { data } = await loadMapCampus('tianping')
        expect(data.buildings.length).toBeGreaterThan(0)
      } else {
        expect(content.buildings).toHaveLength(0)
        await expect(loadMapCampus('tianping')).rejects.toThrow('尚未录入建筑')
      }
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('loads synthetic geometry without injecting Shihu places, showcase rooms or paths', () => {
    const example = {
      ...meta, buildings: [{
        id: 'tp-example', name: '示例楼', category: 'academic', height: 12,
        position: [10, 5], size: [20, 10], footprint: [[0, 0], [20, 0], [20, 10], [0, 10]],
      }], roads: [{ id: 'tp-test-road', width: 3, points: [[0, 15], [20, 15]] }],
    }
    const { data } = prepareTianpingPack(example)
    expect(data.buildings.map(b => b.id)).toEqual(['tp-example'])
    expect(data.buildings[0].floors).toBeUndefined()
    expect(data.roadNetwork.segments).toHaveLength(1)
    expect(data.pois).toHaveLength(0)
    expect(() => prepareTianpingPack({ ...example, id: campuses.shihu.packId })).toThrow('标识不匹配')
  })
})
