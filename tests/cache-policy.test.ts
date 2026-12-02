// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { cacheControlFor, classifyCache } from '../apps/server/src/cachePolicy.ts'
import { etagOf, ifNoneMatchHit, varyFor } from '../packages/campus-pack-store/src/cache.ts'
import { PROCESS_STARTED_AT, handleApiRequest } from '../packages/campus-pack-store/src/api.ts'
import type { PackStore } from '../packages/campus-pack-store/src/index.ts'

const IMMUTABLE = 'public, max-age=31536000, immutable'

describe('静态资源缓存策略', () => {
  it('hashed 构建产物长缓存 immutable', () => {
    for (const p of [
      'assets/index-4f2a9c1b.js',
      'assets/App.7d3e1f09.css',
      'assets/hero-9a8b7c6d.webp',
      'assets/basemap-1a2b3c4d.glb',
    ]) {
      expect(classifyCache(p), p).toBe('immutable')
      expect(cacheControlFor(p), p).toBe(IMMUTABLE)
    }
  })

  it('HTML 一律 no-cache（索引换版要立刻生效）', () => {
    expect(cacheControlFor('index.html')).toBe('no-cache')
    expect(cacheControlFor('/editor.html', 'text/html; charset=utf-8')).toBe('no-cache')
    // SPA 回落也按 html 走
    expect(cacheControlFor('packs/demo/index.html')).toBe('no-cache')
  })

  it('未带 hash 的静态文件短 TTL + 允许校验', () => {
    expect(cacheControlFor('packs/demo/pack.json', 'application/json')).toBe('public, max-age=300, must-revalidate')
    expect(cacheControlFor('favicon.ico')).toBe('public, max-age=300, must-revalidate')
    // 名字像 hash 但目录不对，不当作不可变资源
    expect(cacheControlFor('packs/index-4f2a9c1b.js')).toBe('public, max-age=300, must-revalidate')
  })
})

describe('API 条件请求', () => {
  it('ETag 稳定且随内容变', () => {
    expect(etagOf('{"a":1}')).toBe(etagOf('{"a":1}'))
    expect(etagOf('{"a":1}')).not.toBe(etagOf('{"a":2}'))
    expect(etagOf('{"a":1}')).toMatch(/^W\/"/)
  })

  it('If-None-Match 支持弱比较与多值', () => {
    const etag = etagOf('x')
    const req = (value?: string): IncomingMessage => ({ headers: value ? { 'if-none-match': value } : {} }) as unknown as IncomingMessage
    expect(ifNoneMatchHit(req(etag), etag)).toBe(true)
    expect(ifNoneMatchHit(req(`"zzz", ${etag}`), etag)).toBe(true)
    expect(ifNoneMatchHit(req('*'), etag)).toBe(true)
    expect(ifNoneMatchHit(req(etagOf('y')), etag)).toBe(false)
    expect(ifNoneMatchHit(req(), etag)).toBe(false)
  })

  it('Vary 覆盖跨域与鉴权维度', () => {
    expect(varyFor({ origins: ['https://map.mioc.cc'], readsAuth: true })).toBe(
      'Origin, Accept-Encoding, Authorization, X-Api-Token',
    )
    expect(varyFor({ origins: [], readsAuth: false })).toBe('Origin')
  })
})

interface FakeResult {
  status: number
  headers: Record<string, string | number>
  body: string
}

const store: PackStore = {
  async list() {
    return [{ id: 'demo', name: 'demo', updatedAt: '2026-12-01T00:00:00.000Z' }]
  },
  async readMeta() {
    return { name: 'demo' }
  },
  async readCampus() {
    return { zones: [], buildings: [], trees: [], roads: [] } as never
  },
  async writeCampus() {
    return { zones: [], buildings: [], trees: [], roads: [] } as never
  },
  async writeMeta() {
    /* noop */
  },
}

async function call(path: string, headers: Record<string, string> = {}, now?: () => number): Promise<FakeResult> {
  const req = Object.assign(Readable.from([]), {
    method: 'GET',
    url: path,
    headers,
  }) as unknown as IncomingMessage
  let status = 0
  let outHeaders: Record<string, string | number> = {}
  const chunks: string[] = []
  const res = {
    writeHead(code: number, h?: Record<string, string | number>) {
      status = code
      outHeaders = h ?? {}
      return res
    },
    end(chunk?: string) {
      if (chunk) chunks.push(chunk)
      return res
    },
  } as unknown as ServerResponse
  const handled = await handleApiRequest(req, res, {
    store,
    corsOrigins: ['https://map.mioc.cc'],
    publicRead: true,
    ...(now ? { now } : {}),
  })
  expect(handled).toBe(true)
  return { status, headers: outHeaders, body: chunks.join('') }
}

describe('GET /api 读取接口的头', () => {
  it('200 带 no-store + ETag + Vary', async () => {
    const res = await call('/api/packs', { origin: 'https://map.mioc.cc' })
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(String(res.headers.etag)).toMatch(/^W\//)
    expect(String(res.headers.vary).toLowerCase()).toContain('origin')
    expect(String(res.headers.vary).toLowerCase()).toContain('authorization')
    expect(res.headers['access-control-allow-origin']).toBe('https://map.mioc.cc')
  })

  it('带 If-None-Match 命中返回 304 且无 body', async () => {
    const first = await call('/api/packs')
    const second = await call('/api/packs', { 'if-none-match': String(first.headers.etag) })
    expect(second.status).toBe(304)
    expect(second.body).toBe('')
    expect(second.headers['cache-control']).toBe('no-store')
  })

  it('内容变了 ETag 不匹配，仍然 200', async () => {
    const res = await call('/api/packs', { 'if-none-match': 'W/"stale"' })
    expect(res.status).toBe(200)
    expect(res.body).toContain('demo')
  })
})

describe('/api/health 的 uptime', () => {
  it('是已运行秒数，不是时间戳', async () => {
    let t = PROCESS_STARTED_AT
    const clock = () => t
    const res = await call('/api/health', {}, clock)
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body).uptime).toBe(0)
    t += 5_000
    const later = await call('/api/health', {}, clock)
    expect(JSON.parse(later.body).uptime).toBe(5)
  })
})
