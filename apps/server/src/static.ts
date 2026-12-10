/**
 * 静态托管：把 `dist/` 按原样吐出去，SPA 回落到 index.html。
 * S2 会在这里补 `/editor` 路由与缓存头，S1 先给出能跑的最小实现。
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { cacheControlFor } from './cachePolicy.ts'
import { readBuildInfo } from '../../../packages/campus-pack-store/src/build-info.ts'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
}

export interface StaticHandlerOptions {
  distDir: string
  spaFallback?: string
}

/**
 * 路径 → dist 里的文件。
 * 构建产物是 `editor.html`（不在 `editor/` 目录下），所以 `/editor` 与 `/editor/` 要映射到
 * `editor.html`；其余多入口页（`/demo`、`/plan`）同理。带 `.html` 后缀的请求原样处理。
 */
const PAGE_ALIASES: Record<string, string> = {
  '': 'index.html',
  editor: 'editor.html',
  demo: 'demo.html',
  plan: 'plan.html',
}

/** 把请求路径映射成 dist 相对路径；映射不上返回 null（走 SPA 回落） */
export function resolveAssetPath(requestPath: string, fallback = 'index.html'): string | null {
  const trimmed = requestPath.replace(/^\/+|\/+$/g, '')
  if (trimmed === '') return fallback
  if (Object.hasOwn(PAGE_ALIASES, trimmed)) return PAGE_ALIASES[trimmed]
  return trimmed
}

function sendFile(
  method: string,
  res: ServerResponse,
  path: string,
  size: number,
  relative: string,
  releaseCommit?: string,
): void {
  const ext = extname(path).toLowerCase()
  const contentType = MIME[ext] ?? 'application/octet-stream'
  const headers: Record<string, string | number> = {
    'content-type': contentType,
    'content-length': size,
    'cache-control': cacheControlFor(relative, contentType),
    'x-campus-api': '1',
  }
  if (releaseCommit) headers['x-release-commit'] = releaseCommit
  const isHead = method === 'HEAD'
  if (isHead) delete headers['content-length']
  res.writeHead(200, headers)
  if (isHead) {
    res.end()
    return
  }
  createReadStream(path).pipe(res)
}

export function createStaticHandler(options: StaticHandlerOptions) {
  const root = resolve(options.distDir)
  const fallback = options.spaFallback ?? 'index.html'
  let releaseCommit: string | undefined
  // 构建清单读一次；老产物没有清单时不加头，不影响静态托管。
  void readBuildInfo(root).then((info) => {
    releaseCommit = info?.commit
  })

  return (req: IncomingMessage, res: ServerResponse): void => {
    const method = (req.method ?? 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: 'method not allowed' }))
      return
    }

    let pathname: string
    try {
      pathname = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/')
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('bad request: malformed URI')
      return
    }
    const mapped = resolveAssetPath(pathname, fallback)
    const relative = mapped ? normalize(mapped).replace(/^([/\\])+/, '') : ''
    const candidates = relative ? [join(root, relative)] : [join(root, fallback)]

    const tryServe = (index: number): void => {
      const candidate = candidates[index]
      if (!candidate) {
        // 没命中：SPA 回落
        const spaPath = join(root, fallback)
        stat(spaPath).then(
          (info) => sendFile(method, res, spaPath, info.size, fallback, releaseCommit),
          () => {
            res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
            res.end('not found（dist/ 还没构建？先跑 npm run build）')
          },
        )
        return
      }
      if (!resolve(candidate).startsWith(root + sep) && resolve(candidate) !== root) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
        res.end('forbidden')
        return
      }
      stat(candidate).then(
        (info) => {
          if (info.isDirectory()) {
            candidates[index] = join(candidate, fallback)
            tryServe(index)
            return
          }
          sendFile(method, res, candidate, info.size, relative || fallback, releaseCommit)
        },
        () => tryServe(index + 1),
      )
    }

    tryServe(0)
  }
}
