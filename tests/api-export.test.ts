// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ServerResponse } from 'node:http'
import { FilePackStore, PackValidationError } from '../packages/campus-pack-store/src/index.ts'
import { createPackApi, exportEtagOf, buildExport } from '../packages/campus-pack-store/src/api.ts'

interface Res {
  status: number
  headers: Record<string, string>
  body: string
}

function fakeRes(): { res: ServerResponse; result: () => Res } {
  const result: Res = { status: 200, headers: {}, body: '' }
  const res = {
    writeHead(code: number, h?: Record<string, string | number>) {
      result.status = code
      if (h) for (const [k, v] of Object.entries(h)) result.headers[k.toLowerCase()] = String(v)
      return res
    },
    end(body?: string) { result.body = body ?? '' },
  } as unknown as ServerResponse
  return { res, result: () => ({ ...result, headers: { ...result.headers } }) }
}

function req(url: string, headers: Record<string, string> = {}) {
  return { url, method: 'GET', headers } as Parameters<ReturnType<typeof createPackApi>['handle']>[0]
}

const created: string[] = []

async function writePack(dir: string, id: string, meta: unknown, campus: unknown): Promise<void> {
  await mkdir(join(dir, id), { recursive: true })
  await writeFile(join(dir, id, 'pack.json'), JSON.stringify(meta))
  await writeFile(join(dir, id, 'campus.json'), JSON.stringify(campus))
}

beforeEach(async () => {
  const root = await mkdtemp(join(tmpdir(), 'api-export-'))
  created.push(root)
  await writePack(root, 'pack-a', { id: 'pack-a', name: 'A', bounds: { min: [0, 0], max: [10, 10] } }, { zones: [] })
  await writePack(root, 'pack-b', { id: 'pack-b', name: 'B', bounds: { min: [0, 0], max: [10, 10] } }, { zones: [{ id: 'z1' }] })
})

afterEach(async () => {
  while (created.length) await rm(created.pop()!, { recursive: true, force: true })
})

function api(dataDir: string, overrides: Record<string, unknown> = {}) {
  return createPackApi({ store: new FilePackStore({ dataDir }), version: 'v1', ...overrides })
}

describe('GET /api/export', () => {
  it('返回所有 pack 的 meta 与 campus，带 ISO 时间、版本和缓存头', async () => {
    const { res, result } = fakeRes()
    await api(created[0]!).handle(req('/api/export'), res)

    expect(result().status).toBe(200)
    expect(result().headers['content-type']).toBe('application/json; charset=utf-8')
    expect(result().headers['cache-control']).toBe('no-store')
    expect(result().headers.etag).toMatch(/^W\/"/)
    const body = JSON.parse(result().body)
    expect(body.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(body.version).toBe('v1')
    expect(Object.keys(body.packs).sort()).toEqual(['pack-a', 'pack-b'])
    expect(body.packs['pack-a'].meta).toMatchObject({ id: 'pack-a', name: 'A' })
    expect(body.packs['pack-b'].campus).toBeDefined()
  })

  it('单个 pack 读失败只记 error，不拖垮整个请求', async () => {
    await writeFile(join(created[0]!, 'pack-b', 'campus.json'), '{ 坏 JSON')
    const { res, result } = fakeRes()
    await api(created[0]!).handle(req('/api/export'), res)

    expect(result().status).toBe(200)
    const body = JSON.parse(result().body)
    expect(body.packs['pack-a'].meta.id).toBe('pack-a')
    expect(body.packs['pack-b'].error).toContain('campus.json 损坏')
  })

  it('PUBLIC_READ=false 时要求 token，带对 token 才放行', async () => {
    const dataDir = created[0]!
    const denied = fakeRes()
    await api(dataDir, { publicRead: false, token: 's3cret' }).handle(req('/api/export'), denied.res)
    expect(denied.result().status).toBe(401)

    const allowed = fakeRes()
    await api(dataDir, { publicRead: false, token: 's3cret' }).handle(req('/api/export', { authorization: 'Bearer s3cret' }), allowed.res)
    expect(allowed.result().status).toBe(200)

    const header = fakeRes()
    await api(dataDir, { publicRead: false, token: 's3cret' }).handle(req('/api/export', { 'x-api-token': 's3cret' }), header.res)
    expect(header.result().status).toBe(200)
  })

  it('If-None-Match 命中弱 ETag 返回 304 且无 body', async () => {
    const dataDir = created[0]!
    const first = fakeRes()
    await api(dataDir).handle(req('/api/export'), first.res)
    const etag = first.result().headers.etag

    const second = fakeRes()
    await api(dataDir).handle(req('/api/export', { 'if-none-match': etag }), second.res)
    expect(second.result().status).toBe(304)
    expect(second.result().body).toBe('')
    expect(second.result().headers.etag).toBe(etag)
  })
})

describe('pack 数据读取', () => {
  it('单 pack campus 解析失败返回 400，不是 500', async () => {
    await writeFile(join(created[0]!, 'pack-a', 'campus.json'), '{ 坏 JSON')
    const { res, result } = fakeRes()
    await api(created[0]!).handle(req('/api/campus/pack-a'), res)

    expect(result().status).toBe(400)
    expect(JSON.parse(result().body).error).toContain('campus.json 损坏')
  })

  it('PackValidationError 保留 cause 供上层定位', async () => {
    const error = new PackValidationError('oops', { cause: new Error('root') })
    expect(error.name).toBe('PackValidationError')
    expect((error.cause as Error).message).toBe('root')
  })

  it('buildExport 的 ETag 不受 exportedAt 影响', async () => {
    const first = await buildExport({ store: new FilePackStore({ dataDir: created[0]! }), version: 'v1' })
    const second = await buildExport({ store: new FilePackStore({ dataDir: created[0]! }), version: 'v1' })
    expect(exportEtagOf(first.body as never)).toBe(exportEtagOf(second.body as never))
  })
})
