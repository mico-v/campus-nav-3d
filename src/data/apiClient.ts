/**
 * 编辑后端的地址解析与请求封装。
 *
 * 两种运行形态共用这一份代码：
 *  - **同源**（默认，dev server 或自托管服务同进程托管）：`API_BASE = ''`，请求 `/api/campus`；
 *  - **独立后端**（前端静态托管在别处、API 在另一台机器）：构建时给 `VITE_API_BASE`，
 *    请求 `${base}/api/campus`，写操作带 `Authorization: Bearer <token>`。
 *
 * 自托管部署的写接口必须配 `API_TOKEN`，没配就是 503 —— 这里把 503 单独翻译成一句人话，
 * 免得建模页只报「保存失败：503」。
 */

const RAW_BASE = (import.meta.env?.VITE_API_BASE as string | undefined) ?? ''
/** 构建时注入的令牌；运行时保存值优先。每次读取以便测试可 stub env */
function buildToken(): string {
  return ((import.meta.env?.VITE_API_TOKEN as string | undefined) ?? '').trim()
}

/** 运行时令牌的 localStorage 键名。固定为 `campus-editor:api-token`，别在 UI 里散写字面量。 */
export const API_TOKEN_STORAGE_KEY = 'campus-editor:api-token'

export type ApiTokenSource = 'runtime' | 'build' | 'none'

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** 运行时保存的令牌；坏值（非字符串/空串）一律按「没设置」处理，不抛异常 */
function runtimeToken(): string {
  const store = storage()
  if (!store) return ''
  try {
    const raw = store.getItem(API_TOKEN_STORAGE_KEY)
    return typeof raw === 'string' ? raw.trim() : ''
  } catch {
    return ''
  }
}

/** 后端根地址，去尾斜杠；空串代表同源 */
export function apiBase(): string {
  return RAW_BASE.replace(/\/+$/, '')
}

/** 是否指向独立后端（静态托管 + 独立 API 的形态） */
export function isRemoteApi(): boolean {
  return apiBase() !== ''
}

/** 令牌解析顺序：运行时保存 > 构建时 env > 空 */
export function apiToken(): string {
  return runtimeToken() || buildToken()
}

/** 当前令牌来源，供建模页状态展示 */
export function apiTokenSource(): ApiTokenSource {
  if (runtimeToken()) return 'runtime'
  if (buildToken()) return 'build'
  return 'none'
}

/** 保存运行时令牌；空值等同清除，避免往 localStorage 塞空串 */
export function setApiToken(token: string): void {
  const store = storage()
  if (!store) return
  const value = typeof token === 'string' ? token.trim() : ''
  try {
    if (value) store.setItem(API_TOKEN_STORAGE_KEY, value)
    else store.removeItem(API_TOKEN_STORAGE_KEY)
  } catch {
    // 隐私模式 / 配额满：保存失败不致命，状态栏会在刷新后显示真实情况
  }
}

/** 清除运行时令牌，回落到构建时 env */
export function clearApiToken(): void {
  const store = storage()
  if (!store) return
  try {
    store.removeItem(API_TOKEN_STORAGE_KEY)
  } catch {
    // 同上
  }
}

/** 拼一个 API 路径，处理同源与独立后端两种前缀 */
export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${apiBase()}${normalized}`
}

/** 带令牌的请求头（同源且无令牌时返回空对象，不污染普通 GET） */
export function authHeaders(method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET'): Record<string, string> {
  const token = apiToken()
  if (!token) return {}
  if (method === 'GET') return {}
  return { Authorization: `Bearer ${token}` }
}

export interface HealthResult {
  ok: boolean
  version: string
  writable: boolean
  /** 写操作是否必须携带令牌（生产自托管 writable=true 时恒为 true；本地 Vite dev 未设 API_TOKEN 时为 false） */
  authRequired: boolean
  storage: string
}

/** 探一下后端是否在线，用于建模页决定要不要进只读模式 */
export async function probeHealth(fetchFn: typeof fetch = fetch): Promise<HealthResult | null> {
  try {
    const response = await fetchFn(apiUrl('/api/health'), { headers: { Accept: 'application/json' } })
    if (!response.ok) return null
    const contentType = response.headers.get('content-type') ?? ''
    if (!contentType.includes('application/json')) return null
    const payload = (await response.json()) as Partial<HealthResult>
    const writable = payload.writable === true
    return {
      ok: payload.ok === true,
      version: typeof payload.version === 'string' ? payload.version : 'unknown',
      writable,
      authRequired: typeof payload.authRequired === 'boolean' ? payload.authRequired : writable,
      storage: typeof payload.storage === 'string' ? payload.storage : 'unknown',
    }
  } catch {
    return null
  }
}
