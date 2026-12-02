// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { CampusData } from '../src/data/campusData.ts'
import { createDefaultCampusData } from '../src/data/campusData.ts'
import { FilePackStore, type PackStore } from '../packages/campus-pack-store/src/index.ts'
import { handleApiRequest, type ApiHandlerOptions, type PackExportEntry } from '../packages/campus-pack-store/src/api.ts'

interface FakeResult {
  status: number
  headers: Record<string, string | number>
  body: string
}

const created: string[] = []

function fakeStore(overrides: Partial<PackStore> = {}): PackStore {
  return {
    async list() { return [] },
    async readMeta() { return { name: 'demo' } },
    async readCampus() { return minimalCampus('demo') },
    async writeCampus(data: unknown) { return data as CampusData },
    async writeMeta() { /* noop */ },
    ...overrides,
  }
}

function minimalCampus(name = 'Demo'): CampusData {
  return {
    name,
    bounds: { width: 10, depth: 10 },
    zones: [],
    buildings: [],
    roads: [],
    waters: [],
    fields: [],
    trees: [],
    pois: [],
  } as CampusData
}

function entryFor(id: string, name = id): PackExportEntry {
  return {
    meta: { id, name, bounds: { min: [0, 0], max: [10, 10] } },
    campus: minimalCampus(name) as unknown as Record<string, unknown>,
  }
}

async function call(
  store: PackStore,
  options: Partial<ApiHandlerOptions>,
  init: { url?: string; method?: string; headers?: Record<string, string>; rawBody?: string } = {},
): Promise<FakeResult> {
  const req = Object.assign(Readable.from(init.rawBody ? [Buffer.from(init.rawBody)] : []), {
    url: init.url ?? '/api/import',
    method: init.method ?? 'POST',
    headers: init.headers ?? {},
  }) as unknown as IncomingMessage
  const result: FakeResult = { status: 0, headers: {}, body: '' }
  const res = {
    writeHead(code: number, headers?: Record<string, string | number>) {
      result.status = code
      result.headers = headers ?? {}
      return res
    },
    end(chunk?: string) {
      result.body = chunk ?? ''
      return res
    },
  } as unknown as ServerResponse
  const handled = await handleApiRequest(req, res, { store, ...options })
  expect(handled).toBe(true)
  return result
}

function json(init: FakeResult): Record<string, any> {
  return JSON.parse(init.body) as Record<string, any>
}

async function post(store: PackStore, payload: unknown, options: Partial<ApiHandlerOptions> = {}, headers: Record<string, string> = {}) {
  return call(store, { token: 'T', version: 'v1', ...options }, {
    rawBody: JSON.stringify(payload),
    headers: { authorization: 'Bearer T', ...headers },
  })
}

async function exportBody(store: PackStore): Promise<Record<string, any>> {
  const result = await call(store, { version: 'v1' }, { url: '/api/export', method: 'GET' })
  expect(result.status).toBe(200)
  return json(result)
}

async function seedPackDir(dir: string, id: string, name: string): Promise<void> {
  await mkdir(join(dir, id), { recursive: true })
  await writeFile(join(dir, id, 'pack.json'), JSON.stringify({ id, name, bounds: { min: [0, 0], max: [10, 10] } }))
}

async function stripExportedAt(body: Record<string, any>): Promise<string> {
  const copy = JSON.parse(JSON.stringify(body)) as Record<string, any>
  delete copy.exportedAt
  return JSON.stringify(copy)
}

beforeEach(async () => {
  created.push(await mkdtemp(join(tmpdir(), 'import-api-')))
})

afterEach(async () => {
  while (created.length) await rm(created.pop()!, { recursive: true, force: true })
})

describe('POST /api/import round-trip', () => {
  it('导出→导入→再导出逐位一致（含真实 roadNetwork），返回 imported/skipped/failed', async () => {
    const dataDir = created[0]!
    const store = new FilePackStore({ dataDir })
    const meta = JSON.parse(await readFile('packs/usts-tianping/pack.json', 'utf8')) as Record<string, unknown>
    await seedPackDir(dataDir, 'pack-a', 'A')
    await seedPackDir(dataDir, 'pack-b', 'B')
    await store.writeMeta('pack-a', { ...meta, id: 'pack-a' })
    await store.writeMeta('pack-b', { ...meta, id: 'pack-b' })

    const data = createDefaultCampusData()
    for (const id of ['pack-a', 'pack-b']) {
      const put = await call(store, { token: 'T', version: 'v1' }, {
        url: `/api/campus/${id}`,
        method: 'PUT',
        rawBody: JSON.stringify(data),
        headers: { authorization: 'Bearer T' },
      })
      expect(put.status).toBe(200)
    }

    const before = await exportBody(store)
    expect(Object.keys(before.packs).sort()).toEqual(['pack-a', 'pack-b'])
    const imported = await post(store, before)
    expect(imported.status).toBe(200)
    expect(json(imported)).toEqual({ imported: ['pack-a', 'pack-b'], skipped: [], failed: [] })

    const after = await exportBody(store)
    expect(await stripExportedAt(after)).toBe(await stripExportedAt(before))
    expect(Object.keys(after.packs).sort()).toEqual(['pack-a', 'pack-b'])
  })

  it('只新增/覆盖包里出现的 pack，绝不删除包里没有的 pack', async () => {
    const store = new FilePackStore({ dataDir: created[0]! })
    await seedPackDir(created[0]!, 'pack-a', 'A')
    await seedPackDir(created[0]!, 'pack-b', 'B')
    await store.writeMeta('pack-a', entryFor('pack-a').meta!)
    await store.writeMeta('pack-b', entryFor('pack-b').meta!)
    await post(store, { packs: { 'pack-a': entryFor('pack-a'), 'pack-b': entryFor('pack-b') } })

    const before = await exportBody(store)
    const payload = { packs: { 'pack-c': { ...entryFor('pack-a'), meta: { ...entryFor('pack-a').meta, id: 'pack-c' } } } }
    const imported = await post(store, payload)
    expect(imported.status).toBe(200)
    expect(json(imported).imported).toEqual(['pack-c'])

    const after = await exportBody(store)
    expect(Object.keys(after.packs).sort()).toEqual(['pack-a', 'pack-b', 'pack-c'])
    expect(JSON.stringify(after.packs['pack-a'])).toBe(JSON.stringify(before.packs['pack-a']))
    expect(JSON.stringify(after.packs['pack-b'])).toBe(JSON.stringify(before.packs['pack-b']))
  })
})

describe('POST /api/import 坏包拒绝', () => {
  it('非 JSON 与缺 packs 都返回 400 并带可读原因', async () => {
    const store = fakeStore()
    const badJson = await call(store, { token: 'T' }, { rawBody: '{坏', headers: { authorization: 'Bearer T' } })
    expect(badJson.status).toBe(400)
    expect(json(badJson).error).toContain('请求体不是合法 JSON')

    const noPacks = await call(store, { token: 'T' }, { rawBody: '{}', headers: { authorization: 'Bearer T' } })
    expect(noPacks.status).toBe(400)
    expect(json(noPacks).error).toContain('包格式不对：缺少 packs')
  })

  it('任一 entry 不合法则整包 400，一个字节都不写', async () => {
    const store = new FilePackStore({ dataDir: created[0]! })
    await seedPackDir(created[0]!, 'pack-a', 'A')
    await seedPackDir(created[0]!, 'pack-b', 'B')
    await store.writeMeta('pack-a', entryFor('pack-a').meta!)
    await store.writeMeta('pack-b', entryFor('pack-b').meta!)
    await post(store, { packs: { 'pack-a': entryFor('pack-a'), 'pack-b': entryFor('pack-b') } })
    const before = await exportBody(store)

    const payload = {
      packs: {
        'pack-a': entryFor('pack-a'),
        'pack-b': { meta: entryFor('pack-b').meta, campus: 'not an object' },
        'pack-c': { ...entryFor('pack-a'), meta: { ...entryFor('pack-a').meta, id: 'pack-c' } },
      },
    }
    const result = await post(store, payload)
    expect(result.status).toBe(400)
    expect(json(result).failed).toEqual([
      { id: 'pack-b', reason: expect.stringContaining('campus data 必须是对象') },
    ])

    const after = await exportBody(store)
    expect(await stripExportedAt(after)).toBe(await stripExportedAt(before))
    expect(Object.keys(after.packs).sort()).toEqual(['pack-a', 'pack-b'])
  })

  it('非法 pack id 进 failed，400 拒绝且不落盘', async () => {
    const store = new FilePackStore({ dataDir: created[0]! })
    await seedPackDir(created[0]!, 'pack-a', 'A')
    await store.writeMeta('pack-a', entryFor('pack-a').meta!)
    const before = await exportBody(store)

    const result = await post(store, { packs: { 'Bad_ID': entryFor('Bad_ID'), 'pack-b': entryFor('pack-b') } })
    expect(result.status).toBe(400)
    expect(json(result).failed).toEqual([
      { id: 'Bad_ID', reason: '非法 pack id：Bad_ID' },
    ])
    expect(await stripExportedAt(await exportBody(store))).toBe(await stripExportedAt(before))
  })

  it('导出时读失败的 pack 没有可回灌数据，记入 skipped', async () => {
    const store = fakeStore()
    const result = await post(store, { packs: { 'pack-x': { error: '读失败' } } })
    expect(result.status).toBe(200)
    expect(json(result)).toEqual({ imported: [], skipped: ['pack-x'], failed: [] })
  })

  it('超大 body 返回 400，沿用 32MB 上限', async () => {
    const store = fakeStore()
    const result = await call(store, { token: 'T' }, { rawBody: 'x'.repeat(32 * 1024 * 1024 + 1), headers: { authorization: 'Bearer T' } })
    expect(result.status).toBe(400)
    expect(json(result).error).toContain('请求体过大')
  })
})

describe('POST /api/import 鉴权', () => {
  it('未配置 token → 503；令牌错 → 401；正确令牌可读可写', async () => {
    const store = new FilePackStore({ dataDir: created[0]! })
    await seedPackDir(created[0]!, 'pack-a', 'A')
    await store.writeMeta('pack-a', entryFor('pack-a').meta!)
    const payload = { packs: { 'pack-a': entryFor('pack-a') } }

    const missing = await call(store, {}, { rawBody: JSON.stringify(payload) })
    expect(missing.status).toBe(503)
    expect(json(missing).error).toContain('写接口未启用')

    const wrong = await call(store, { token: 'T' }, {
      rawBody: JSON.stringify(payload),
      headers: { authorization: 'Bearer wrong' },
    })
    expect(wrong.status).toBe(401)
    expect(json(wrong).error).toBe('token 无效')

    const right = await post(store, payload)
    expect(right.status).toBe(200)
    expect(json(right).imported).toEqual(['pack-a'])
  })

  it('publicRead:false 不额外特殊化：带令牌即可导入，错令牌仍 401', async () => {
    const store = new FilePackStore({ dataDir: created[0]! })
    await seedPackDir(created[0]!, 'pack-a', 'A')
    await store.writeMeta('pack-a', entryFor('pack-a').meta!)
    const payload = { packs: { 'pack-a': entryFor('pack-a') } }

    const denied = await call(store, { token: 'T', publicRead: false }, {
      rawBody: JSON.stringify(payload),
      headers: { authorization: 'Bearer wrong' },
    })
    expect(denied.status).toBe(401)

    const allowed = await post(store, payload, { publicRead: false })
    expect(allowed.status).toBe(200)
    expect(json(allowed).imported).toEqual(['pack-a'])
  })

  it('未在服务端配 token 时，带 x-api-token 也不能绕过 503', async () => {
    const store = fakeStore()
    const result = await call(store, {}, { rawBody: '{}', headers: { 'x-api-token': 'T' } })
    expect(result.status).toBe(503)
  })
})
