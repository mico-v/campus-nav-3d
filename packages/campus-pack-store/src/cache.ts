/**
 * API 的缓存与条件请求口径。
 *
 *  - `Cache-Control: no-store`：写接口、鉴权失败、错误一律不缓存；GET 读取接口同样 no-store，
 *    因为 pack 内容随编辑随时变，宁可每次回源（本地 Node 服务，成本可忽略）。
 *  - `ETag` + `If-None-Match` → 304：GET 命中同样的内容时省掉 body，CDN 也能据此透传 304。
 *  - `Vary`：跨域放行随 Origin 变、读接口随 Authorization / X-Api-Token 变，
 *    不加 Vary 会让 CDN 把「带 token 的 200」缓存给匿名请求（或反过来）。
 */
import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

export function etagOf(payload: string | Buffer): string {
  const hash = createHash('sha1').update(payload).digest('base64url').slice(0, 27)
  return `W/"${Buffer.byteLength(payload)}-${hash}"`
}

/** If-None-Match 与当前 ETag 是否匹配（支持逗号分隔多值、W/ 弱比较、*） */
export function ifNoneMatchHit(req: IncomingMessage, etag: string): boolean {
  const raw = req.headers['if-none-match']
  if (!raw) return false
  const candidates = String(raw).split(',').map((s) => s.trim())
  if (candidates.includes('*')) return true
  const strip = (v: string): string => v.replace(/^W\//, '')
  return candidates.some((c) => strip(c) === strip(etag))
}

/** API 响应该带的 Vary：跨域 + 鉴权维度都要声明 */
export function varyFor(options: { origins: string[]; readsAuth: boolean }): string {
  const parts = ['Origin']
  if (options.origins.length > 0) parts.push('Accept-Encoding')
  if (options.readsAuth) parts.push('Authorization', 'X-Api-Token')
  return parts.join(', ')
}

/** `Vary` 头合并：多个来源各声明一份时按头名去重合并，避免后写覆盖前面 */
export function mergeVary(...values: Array<string | string[] | undefined>): string {
  const seen = new Map<string, string>()
  for (const value of values) {
    if (!value) continue
    const list = Array.isArray(value) ? value : value.split(',')
    for (const raw of list) {
      const name = raw.trim()
      if (!name || name === '*') {
        if (name === '*') return '*'
        continue
      }
      const key = name.toLowerCase()
      if (!seen.has(key)) seen.set(key, name)
    }
  }
  return [...seen.values()].join(', ')
}
