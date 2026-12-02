// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FilePackStore, PackValidationError } from '../packages/campus-pack-store/src/index.ts'

const created: string[] = []

async function seed(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'pack-degrade-'))
  created.push(dir)
  await mkdir(join(dir, 'ok'))
  await writeFile(join(dir, 'ok', 'pack.json'), JSON.stringify({ id: 'ok', name: '完好包' }))
  await writeFile(join(dir, 'ok', 'campus.json'), JSON.stringify({ zones: [] }))
  await writeFile(join(dir, 'bad.json'), '{ 坏 JSON')
  return dir
}

beforeEach(async () => { await seed() })
afterEach(async () => {
  while (created.length) await rm(created.pop()!, { recursive: true, force: true })
})

describe('FilePackStore.list() 损坏 pack 降级', () => {
  it('坏包仍然列出，name 用目录名，updatedAt 取目录时间，带 broken=true', async () => {
    const root = created[0]!
    const dir = join(root, 'bad')
    await mkdir(dir)
    await writeFile(join(dir, 'pack.json'), '{ 坏 JSON')
    const stamp = new Date('2026-06-01T12:00:00.000Z')
    await utimes(dir, stamp, stamp)

    const list = await new FilePackStore({ dataDir: root }).list()
    const bad = list.find((item) => item.id === 'bad')
    expect(bad).toMatchObject({ id: 'bad', name: 'bad', broken: true })
    expect(bad?.updatedAt).toBe(stamp.toISOString())
    expect(list.find((item) => item.id === 'ok')).toMatchObject({ name: '完好包' })
    expect(list.find((item) => item.id === 'ok')?.broken).toBeUndefined()
  })

  it('campus.json 语法错误抛 PackValidationError，消息带 id 与原因', async () => {
    const root = created[0]!
    const store = new FilePackStore({ dataDir: root })
    const dir = join(root, 'broken-campus')
    await mkdir(dir)
    await writeFile(join(dir, 'pack.json'), JSON.stringify({ id: 'broken-campus', name: '坏几何' }))
    await writeFile(join(dir, 'campus.json'), '{ 坏 JSON')
    await expect(store.readCampus('broken-campus')).rejects.toThrow(PackValidationError)
    await expect(store.readCampus('broken-campus')).rejects.toThrow(/pack broken-campus 的 campus.json 损坏/)
  })

  it('拒绝越界 pack id', async () => {
    const store = new FilePackStore({ dataDir: created[0]! })
    await expect(store.readMeta('../escape')).rejects.toThrow(PackValidationError)
  })
})
