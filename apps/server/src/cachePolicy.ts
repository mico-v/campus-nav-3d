/**
 * 缓存策略：前端会在 map.mioc.cc 前面套一层 CDN 边缘缓存，所以头必须按「能直接上线」写：
 *
 *  - hashed 构建产物（`/assets/app-abc123.js`）→ `public, max-age=31536000, immutable`
 *  - HTML（含 SPA 回落、多入口页）与 `build-info.json` → `no-cache`（换版立刻生效）
 *  - 其它静态文件（`/packs/*.json`、`/public/*` 等）→ `public, max-age=300, must-revalidate`
 *    （没带 hash，不敢长缓存；短 TTL + ETag 折中）
 *
 * API 侧见 `packages/campus-pack-store/src/cache.ts`：`no-store` + ETag/304 + `Vary`。
 */

/** Vite 默认的 hashed 资源目录：`assets/<name>-<hash8>.js` */
const HASHED_ASSET = /^assets\/[^/]+[-.][A-Za-z0-9_-]{8,}\.(?:js|mjs|css|woff2?|png|jpe?g|webp|svg|glb|gltf|wasm)$/

export type CacheClass = 'immutable' | 'html' | 'revalidate'

export function classifyCache(relativePath: string, contentType = ''): CacheClass {
  if (relativePath.toLowerCase().endsWith('build-info.json')) return 'html'
  if (contentType.startsWith('text/html') || relativePath.toLowerCase().endsWith('.html')) return 'html'
  if (HASHED_ASSET.test(relativePath.replace(/^\/+/, ''))) return 'immutable'
  return 'revalidate'
}

export function cacheControlFor(relativePath: string, contentType = ''): string {
  switch (classifyCache(relativePath, contentType)) {
    case 'immutable':
      return 'public, max-age=31536000, immutable'
    case 'html':
      return 'no-cache'
    default:
      return 'public, max-age=300, must-revalidate'
  }
}
