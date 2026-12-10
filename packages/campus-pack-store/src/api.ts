/**
 * 与运行环境无关的 HTTP handler：`(req, res) => Promise<boolean>`。
 *
 * 由两处复用同一份实现（这是方案里的硬约束，不许复制逻辑）：
 *  - `vite-plugin-campus-api.ts`：dev server 的 Connect 中间件；
 *  - `apps/server`：自托管部署的 node:http server。
 *
 * 路由：
 *  - `GET  /api/health`      → { ok, version, uptime, storage }
 *  - `GET  /api/packs`       → [{ id, name, updatedAt }]
 *  - `GET  /api/campus/:id`  → CampusData
 *  - `GET  /api/campus`      → 默认 pack 的 CampusData
 *  - `PUT  /api/campus/:id`  → 写盘（需 token，未配置则 503）
 *  - `POST /api/campus`      → 同 PUT，body 里必须带 id
 *  - `POST /api/import`      → 全量回灌导出包（先全量校验，再落盘；需 token）
 */
import { timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { etagOf, ifNoneMatchHit, mergeVary, varyFor } from './cache.ts'
import {
  PACK_ID_PATTERN,
  PackNotFoundError,
  PackValidationError,
  validateImportCampus,
  validateImportMeta,
  type PackStore,
} from './index.ts'
import type { CampusData } from '../../../src/data/campusData.ts'
import { readRelease } from './build-info.ts'

export interface ApiHandlerOptions {
  store: PackStore
  /** 写操作令牌；未配置时所有写接口返回 503（除非显式开启本地开发 allowAnonymousWrite） */
  token?: string
  /** 仅限本地 Vite dev server：未配置 token 时允许内存写操作，生产部署绝不开启 */
  allowAnonymousWrite?: boolean
  /** 默认 pack id（GET /api/campus 无 id 时用） */
  defaultPackId?: string
  /** 存储形态描述，回在 /api/health 里 */
  storage?: string
  version?: string
  now?: () => number
  /** 只读接口是否公开（默认 true，与 Pages 静态一致）；false 时 GET /api/campus 也要令牌 */
  publicRead?: boolean
  /** 允许跨域的前端来源白名单（独立后端形态） */
  corsOrigins?: string[]
  /** 静态产物目录，用于 /api/health 的 release 字段；不配则不暴露构建信息 */
  distDir?: string
}

export interface ApiResult {
  status: number
  body: unknown
}

/** S9：全量导出。单 pack 读失败只体现在自己的 error 字段里。 */
export interface PackExportEntry {
  meta?: Record<string, unknown>
  campus?: Record<string, unknown>
  error?: string
}

export interface PackExportBody {
  exportedAt: string
  version: string
  packs: Record<string, PackExportEntry>
}

/** S13：导入响应。imported 是真正落盘的 id；skipped 是包里带 error 的条目（无数据可写）；failed 是不可写的条目与可读原因。 */
export interface PackImportFailure {
  id: string
  reason: string
}

export interface PackImportBody {
  imported: string[]
  skipped: string[]
  failed: PackImportFailure[]
}

const MAX_BODY_BYTES = 32 * 1024 * 1024

function corsHeaders(req: IncomingMessage, allowedOrigins: string[]): Record<string, string> {
  const origin = req.headers.origin
  const headers: Record<string, string> = {
    'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization,x-api-token',
    'access-control-max-age': '600',
  }
  if (typeof origin === 'string' && allowedOrigins.includes(origin)) {
    headers['access-control-allow-origin'] = origin
  }
  return headers
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
    size += buf.length
    if (size > MAX_BODY_BYTES) throw new PackValidationError('请求体过大')
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function parseJsonBody(raw: string): unknown {
  if (!raw.trim()) return null
  try {
    return JSON.parse(raw) as unknown
  } catch {
    throw new PackValidationError('请求体不是合法 JSON')
  }
}

function tokenOf(req: IncomingMessage): string | null {
  const header = req.headers.authorization
  if (typeof header === 'string' && header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim()
  }
  const alt = req.headers['x-api-token']
  if (typeof alt === 'string') return alt.trim()
  return null
}

function tokenMatches(provided: string | null, expected: string): boolean {
  if (provided === null) return false
  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

function splitPath(url: string): string[] {
  const pathname = url.split('?')[0] ?? '/'
  return pathname.split('/').filter(Boolean)
}

/** 进程启动时刻，用于 /api/health 的 uptime（运行秒数） */
export const PROCESS_STARTED_AT = Date.now()

function ensureReadAuth(req: IncomingMessage, options: ApiHandlerOptions): ApiResult | null {
  if (options.publicRead !== false) return null
  if (!options.token) {
    return { status: 503, body: { error: '只读接口已关闭：服务端未配置 API_TOKEN' } }
  }
  if (!tokenMatches(tokenOf(req), options.token)) {
    return { status: 401, body: { error: 'token 无效' } }
  }
  return null
}

function ensureWriteAuth(req: IncomingMessage, options: ApiHandlerOptions): ApiResult | null {
  if (!options.token) {
    if (options.allowAnonymousWrite) return null
    return { status: 503, body: { error: '写接口未启用：服务端未配置 API_TOKEN' } }
  }
  if (!tokenMatches(tokenOf(req), options.token)) {
    return { status: 401, body: { error: 'token 无效' } }
  }
  return null
}

/**
 * 构造导出响应。ETag 只覆盖 version + packs，不含 exportedAt（时间戳每次都不同），
 * 这样内容没变时 If-None-Match 仍然能命中 304；用现有 cache.ts 的弱 ETag 口径。
 */
export async function buildExport(options: ApiHandlerOptions): Promise<ApiResult> {
  const summaries = await options.store.list()
  const packs: Record<string, PackExportEntry> = {}
  for (const summary of summaries) {
    try {
      const [meta, campus] = await Promise.all([
        options.store.readMeta(summary.id),
        options.store.readCampus(summary.id),
      ])
      packs[summary.id] = { meta, campus: campus as unknown as Record<string, unknown> }
    } catch (error) {
      packs[summary.id] = { error: error instanceof Error ? error.message : String(error) }
    }
  }
  return {
    status: 200,
    body: {
      exportedAt: new Date().toISOString(),
      version: options.version ?? '0.0.0',
      packs,
    } satisfies PackExportBody,
  }
}

/** 与 buildExport 同口径的 ETag，供条件请求复用，不受 exportedAt 影响。 */
export function exportEtagOf(body: PackExportBody): string {
  return etagOf(JSON.stringify({ version: body.version, packs: body.packs }))
}

/**
 * S13：构造导入响应。全程先校验所有 pack，再统一落盘：
 * 任何一条不合法就整包 400 拒绝，一个字节都不写。
 *
 * 只新增/覆盖包里出现的 pack，绝不删除包里没有的 pack —— 导入是回灌不是同步，
 * 备份里没出现的本地 pack 必须原样保留。
 */
export async function buildImport(options: ApiHandlerOptions, payload: unknown): Promise<ApiResult> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !('packs' in payload)) {
    throw new PackValidationError('包格式不对：缺少 packs')
  }
  const packs = (payload as { packs: unknown }).packs
  if (!packs || typeof packs !== 'object' || Array.isArray(packs)) {
    throw new PackValidationError('包格式不对：packs 必须是对象')
  }

  const entries = Object.entries(packs as Record<string, unknown>)
  const failures: PackImportFailure[] = []
  const skipped: string[] = []
  const pending: Array<{ id: string; meta?: Record<string, unknown>; campus?: CampusData; original: unknown }> = []

  for (const [id, rawEntry] of entries) {
    if (!PACK_ID_PATTERN.test(id)) {
      failures.push({ id, reason: `非法 pack id：${id}` })
      continue
    }
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      failures.push({ id, reason: `pack ${id} 的条目必须是 JSON 对象` })
      continue
    }
    const entry = rawEntry as PackExportEntry
    if (entry.error !== undefined && entry.meta === undefined && entry.campus === undefined) {
      // 导出时该 pack 读失败，备份里只有 error，没有可回灌的数据；跳过而不是当成有效包覆盖。
      skipped.push(id)
      continue
    }
    try {
      const meta = entry.meta
      validateImportMeta(id, meta)
      // 校验走归一化后的结果（与 writeCampus 同口径），但回灌必须保留导出时的原始字节，
      // 否则 roadNetwork 的浮点计算会在 import→export 之间产生极微小漂移。
      const campus = validateImportCampus(entry.campus)
      pending.push({ id, meta, campus, original: entry.campus })
    } catch (error) {
      failures.push({ id, reason: `pack ${id}：${(error as Error).message}` })
    }
  }

  if (failures.length) {
    return {
      status: 400,
      body: {
        error: '导入包校验失败，未写入任何 pack',
        imported: [],
        skipped,
        failed: failures,
      } satisfies PackImportBody & { error: string },
    }
  }

  const imported: string[] = []
  for (const { id, meta, campus, original } of pending) {
    if (options.store.writePackSnapshot) {
      // 导出包原样回灌：snapshot.json 优先被读回，保证再导出逐位一致。
      await options.store.writePackSnapshot(id, meta!, original)
    } else {
      // 手写 PackStore mock 没有快照能力：退回常规写路径，语义一致但不承诺逐位一致。
      await options.store.writeMeta(id, meta!)
      await options.store.writeCampus(id, campus, (meta!.updatedAt as string | undefined) ?? undefined)
    }
    imported.push(id)
  }
  return { status: 200, body: { imported, skipped, failed: [] } satisfies PackImportBody }
}

export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  options: ApiHandlerOptions,
): Promise<boolean> {
  const segments = splitPath(req.url ?? '/')
  if (segments[0] !== 'api') return false

  const method = (req.method ?? 'GET').toUpperCase()
  const headers = corsHeaders(req, options.corsOrigins ?? [])
  const varyHeader = mergeVary(varyFor({ origins: options.corsOrigins ?? [], readsAuth: true }), headers.vary)

  const send = (result: ApiResult, init?: { conditional?: boolean }): void => {
    const payload = JSON.stringify(result.body ?? null)
    const etag = etagOf(payload)
    const { vary: _hinted, ...rest } = headers
    const base: Record<string, string | number> = {
      'content-type': 'application/json; charset=utf-8',
      // 读接口随鉴权变、跨域随 Origin 变：CDN 不能把带 token 的 200 缓存给匿名请求
      etag,
      ...rest,
      vary: varyHeader,
    }
    // GET + 200 才走条件请求；错误与写接口不缓存
    if (init?.conditional && result.status === 200 && ifNoneMatchHit(req, etag)) {
      res.writeHead(304, { ...base, 'cache-control': 'no-store' })
      res.end()
      return
    }
    res.writeHead(result.status, {
      ...base,
      'content-length': Buffer.byteLength(payload),
      'cache-control': 'no-store',
    })
    res.end(payload)
  }

  if (method === 'OPTIONS') {
    // 预检不鉴权，但白名单外的 Origin 要明确拒掉（403），否则浏览器侧只会看到「预检失败」这种含糊错误
    const origin = req.headers.origin
    const allowed = options.corsOrigins ?? []
    if (typeof origin === 'string' && allowed.length > 0 && !allowed.includes(origin)) {
      res.writeHead(403, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        vary: 'Origin',
      })
      res.end(JSON.stringify({ ok: false, error: 'origin_not_allowed', origin }))
      return true
    }
    res.writeHead(204, {
      ...headers,
      ...(typeof origin === 'string' && allowed.includes(origin) ? { vary: 'Origin' } : {}),
    })
    res.end()
    return true
  }

  const now = options.now ?? (() => Date.now())

  try {
    // /api/health
    if (segments[1] === 'health' && segments.length === 2 && method === 'GET') {
      send({
        status: 200,
        body: {
          ok: true,
          version: options.version ?? '0.0.0',
          // uptime 是「已运行秒数」，不是时间戳
          uptime: Math.round((now() - PROCESS_STARTED_AT) / 1000),
          storage: options.storage ?? 'unknown',
          writable: Boolean(options.token || options.allowAnonymousWrite),
          authRequired: Boolean(options.token),
          ...(options.distDir ? { release: await readRelease(options.distDir) } : {}),
        },
      })
      return true
    }

    // /api/packs
    if (segments[1] === 'packs' && segments.length === 2 && method === 'GET') {
      const denied = ensureReadAuth(req, options)
      if (denied) {
        send(denied)
        return true
      }
      send({ status: 200, body: await options.store.list() }, { conditional: true })
      return true
    }

    // S9 全量导出：GET /api/export，鉴权口径与读接口一致
    if (segments[1] === 'export' && segments.length === 2 && method === 'GET') {
      const denied = ensureReadAuth(req, options)
      if (denied) {
        send(denied)
        return true
      }
      const result = await buildExport(options)
      const etag = exportEtagOf(result.body as PackExportBody)
      const { vary: _hinted, ...rest } = headers
      const head: Record<string, string | number> = {
        ...rest,
        'content-type': 'application/json; charset=utf-8',
        etag,
        vary: varyHeader,
      }
      if (ifNoneMatchHit(req, etag)) {
        res.writeHead(304, { ...head, 'cache-control': 'no-store' })
        res.end()
        return true
      }
      const payload = JSON.stringify(result.body)
      res.writeHead(result.status, {
        ...head,
        'content-length': Buffer.byteLength(payload),
        'cache-control': 'no-store',
      })
      res.end(payload)
      return true
    }

    // S13 全量导入：POST /api/import，与 /api/export 同层（都在 campus 分支之前）。
    if (segments[1] === 'import' && segments.length === 2 && method === 'POST') {
      const denied = ensureWriteAuth(req, options)
      if (denied) {
        send(denied)
        return true
      }
      send(await buildImport(options, parseJsonBody(await readBody(req))))
      return true
    }

    // 前缀配错了要明确 404；但写接口的鉴权必须先判 —— 否则匿名请求探一遍路径就能区分
    // 「路由不存在」和「鉴权失败」，等于免费送了个接口地图。
    if (segments[1] !== 'campus' || segments.length > 3) {
      const isWrite = method === 'PUT' || method === 'POST' || method === 'DELETE'
      if (isWrite && options.token && !tokenMatches(tokenOf(req), options.token)) {
        send({ status: 401, body: { error: 'token 无效' } })
        return true
      }
      send({ status: 404, body: { error: 'not found' } })
      return true
    }

    const packId = segments[2]

    if (method === 'GET') {
      const denied = ensureReadAuth(req, options)
      if (denied) {
        send(denied)
        return true
      }
      const id = packId ?? options.defaultPackId
      if (!id) {
        send({ status: 400, body: { error: '缺少 pack id' } })
        return true
      }
      if (!PACK_ID_PATTERN.test(id)) {
        send({ status: 400, body: { error: `非法 pack id：${id}` } })
        return true
      }
      send({ status: 200, body: await options.store.readCampus(id) }, { conditional: true })
      return true
    }

    if (method === 'PUT' || method === 'POST') {
      const denied = ensureWriteAuth(req, options)
      if (denied) {
        send(denied)
        return true
      }
      const body = parseJsonBody(await readBody(req))
      const rawBodyId = body && typeof body === 'object' && !Array.isArray(body) ? (body as { id?: unknown }).id : undefined
      const idFromBody = typeof rawBodyId === 'string' && rawBodyId.trim() ? rawBodyId.trim() : undefined
      const id = packId ?? idFromBody ?? (method === 'PUT' ? options.defaultPackId : undefined)
      if (!id) {
        send({ status: 400, body: { error: '缺少 pack id' } })
        return true
      }
      if (!PACK_ID_PATTERN.test(id)) {
        send({ status: 400, body: { error: `非法 pack id：${id}` } })
        return true
      }
      const saved = await options.store.writeCampus(id, body)
      send({ status: 200, body: saved })
      return true
    }

    send({ status: 405, body: { error: `不支持的 method：${method}` } })
    return true
  } catch (error) {
    if (error instanceof PackNotFoundError) {
      send({ status: 404, body: { error: error.message } })
      return true
    }
    if (error instanceof PackValidationError) {
      send({ status: 400, body: { error: error.message } })
      return true
    }
    send({ status: 500, body: { error: (error as Error).message } })
    return true
  }
}


/**
 * S9 独立 API  façade：`createPackApi` 把导出与单包读取包成一个可挂到中间件的 handler。
 * 与 `handleApiRequest` 共用同一套鉴权与缓存头口径，便于 dev server 直接挂 `handle`。
 */
export interface PackApiOptions {
  store: PackStore
  version?: string
  publicRead?: boolean
  token?: string
  allowAnonymousWrite?: boolean
  defaultPackId?: string
  storage?: string
  corsOrigins?: string[]
  distDir?: string
  now?: () => Date
}

export function createPackApi(options: PackApiOptions) {
  const base: ApiHandlerOptions = {
    store: options.store,
    version: options.version,
    publicRead: options.publicRead,
    token: options.token,
    allowAnonymousWrite: options.allowAnonymousWrite,
    defaultPackId: options.defaultPackId,
    storage: options.storage,
    corsOrigins: options.corsOrigins,
    distDir: options.distDir,
    now: options.now ? () => options.now?.().getTime() ?? Date.now() : undefined,
  }

  const handle = async (req: IncomingMessage, res: ServerResponse, next?: () => void): Promise<void> => {
    const handled = await handleApiRequest(req, res, base)
    if (!handled) next?.()
  }

  return { handle }
}
