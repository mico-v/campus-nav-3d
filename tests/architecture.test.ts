import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { Building } from '../src/data/campusData'
import { skyline } from '../src/scene/shihu-landscape'
import { buildingCaption } from '../src/ui/map-labels'

it('scales building captions, shortens them at a distance and protects the selection', () => {
  const label = (span: number, selected = false) => buildingCaption('C4教学楼', span, 4, selected, true)
  const far = label(32)
  const mid = label(120)
  const near = label(240)
  expect([far.text, mid.text, near.text]).toEqual(['C4', 'C4教学楼', 'C4教学楼 · 4层'])
  expect(far.font).toBeLessThan(mid.font)
  expect(mid.font).toBeLessThan(near.font)
  expect(mid.width).toBeLessThan(near.width)
  expect(label(2000).font).toBe(17)
  expect(buildingCaption('商学院', 16, 0, false, false).visible).toBe(false)
  expect(buildingCaption('商学院', 16, 0, true, false)).toMatchObject({ visible: true, font: 13 })
  expect(label(32, true).text).toBe('C4教学楼')
})

it('changes only exterior presentation and leaves the original navigation data intact', () => {
  const source = { id: 'place-05', category: 'library', position: [10, 20], height: 40,
    floors: [{ level: 1, height: 4 }], entrance: { position: [9, 18] } } as Building
  const before = structuredClone(source)
  const model = skyline(source)
  expect(model.height).toBeGreaterThan(source.height)
  expect(model.position).toEqual(before.position)
  expect(model.entrance).toEqual(before.entrance)
  expect(model.floors).toEqual(before.floors)
  expect(source).toEqual(before)
  expect(skyline({ ...source, category: 'gate' }).height).toBe(40)
})

it.each([
  'shihu/courts/c1', 'shihu/courts/c2', 'shihu/courts/c3', 'shihu/courts/c7', 'shihu/courts/gate',
  'shihu/courts/c4', 'shihu/courts/c5', 'shihu/courts/c6',
  'shihu/c4', 'shihu/c5', 'shihu/c6', 'shihu/library',
  'tianping/library', 'tianping/canteen', 'tianping/teaching-1',
])('ships a batched Blender exterior for %s', name => {
  const glb = readFileSync('public/models/' + name + '.glb')
  expect(glb.toString('ascii', 0, 4)).toBe('glTF')
  expect(glb.readUInt32LE(8)).toBe(glb.length)
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  expect(json.asset.generator).toContain('Blender')
  expect(json.meshes.length).toBeLessThan(16)
  expect(json.materials.map((m: { name: string }) => m.name)).toEqual(expect.arrayContaining(['glass', 'stone', name.startsWith('shihu/') ? 'bronze' : 'brick']))
})
