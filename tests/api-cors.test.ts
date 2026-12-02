// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { handleApiRequest } from '../packages/campus-pack-store/src/api.ts'
import { mergeVary } from '../packages/campus-pack-store/src/cache.ts'
import type { PackStore } from '../packages/campus-pack-store/src/index.ts'

interface FakeResult {
  status: number
  headers: Record<string, string | number>
  body: string
}

const store: PackStore = {
  async list() {
    return []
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

const ALLOWED = 'https://map.mioc.cc'

async function call(
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; token?: string; origins?: string[] } = {},
): Promise<FakeResult> {
  const req = Object.assign(Readable.from(init.body ? [Buffer.from(init.body)] : []), {
    method: init.method ?? 'GET',
    url: path,
    headers: init.headers ?? {},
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
    corsOrigins: init.origins ?? [ALLOWED],
    publicRead: true,
    ...(init.token ? { token: init.token } : {}),
  })
  expect(handled).toBe(true)
  return { status, headers: outHeaders, body: chunks.join('') }
}

describe('CORS 预检', () => {
  it('白名单 Origin 的预检返回 204 且放行本文档的头部', async () => {
    const res = await call('/api/packs', {
      method: 'OPTIONS',
      headers: { origin: ALLOWED, 'access-control-request-method': 'PUT' },
    })
    expect(res.status).toBe(204)
    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED)
    expect(String(res.headers['access-control-allow-headers']).toLowerCase()).toContain('x-api-token')
    expect(String(res.headers['access-control-allow-methods'])).toContain('PUT')
    expect(String(res.headers.vary)).toBe('Origin')
  })

  it('白名单外 Origin 的预检直接 403，不让浏览器猜', async () => {
    const res = await call('/api/packs', {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example' },
    })
    expect(res.status).toBe(403)
    expect(res.body).toContain('origin_not_allowed')
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('未配白名单时不拦预检（本机/反代同源场景）', async () => {
    const res = await call('/api/packs', { method: 'OPTIONS', headers: { origin: 'http://127.0.0.1:18083' }, origins: [] })
    expect(res.status).toBe(204)
  })
})

describe('跨域响应头', () => {
  it('普通 GET 带 allow-origin，且 Vary 不被覆盖', async () => {
    const res = await call('/api/packs', { headers: { origin: ALLOWED } })
    expect(res.status).toBe(200)
    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED)
    const vary = String(res.headers.vary)
    expect(vary).toContain('Origin')
    expect(vary).toContain('Accept-Encoding')
    expect(vary).toContain('Authorization')
    expect(vary).toContain('X-Api-Token')
  })

  it('白名单外的普通请求不吐 allow-origin', async () => {
    const res = await call('/api/packs', { headers: { origin: 'https://evil.example' } })
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
  })
})

describe('写接口 token 双通道', () => {
  const write = (headers: Record<string, string>) =>
    call('/api/campus/demo', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ zones: [], buildings: [], trees: [], roads: [] }),
      token: 'secret-token',
    })

  it('Authorization: Bearer 通道可写', async () => {
    const res = await write({ authorization: 'Bearer secret-token' })
    expect(res.status).toBeLessThan(300)
  })

  it('X-Api-Token 通道同样可写', async () => {
    const res = await write({ 'x-api-token': 'secret-token' })
    expect(res.status).toBeLessThan(300)
  })

  it('两通道都错时 401/403，且不带 ETag 缓存语义', async () => {
    const res = await write({ authorization: 'Bearer wrong' })
    expect([401, 403]).toContain(res.status)
    expect(res.headers['cache-control']).toBe('no-store')
  })
})

describe('mergeVary', () => {
  it('去重合并、保留首次大小写', () => {
    expect(mergeVary('Origin, Accept-Encoding', ['authorization', 'Origin'], 'X-Api-Token')).toBe(
      'Origin, Accept-Encoding, authorization, X-Api-Token',
    )
  })

  it('遇到 * 直接返回 *', () => {
    expect(mergeVary('Origin', '*')).toBe('*')
  })

  it('空输入给空串，不吐多余逗号', () => {
    expect(mergeVary(undefined, '')).toBe('')
  })
})
