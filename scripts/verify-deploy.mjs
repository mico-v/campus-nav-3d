/**
 * S14 线上验收：对真实部署只读检查（GET / OPTIONS），绝不发 PUT/POST。
 * 用法：node scripts/verify-deploy.mjs
 *   BASE 可覆盖目标，默认只在此处定义；VERIFY_DEPLOY_TOKEN 可选，缺失时 ETag 组显式 SKIP。
 */
const DEFAULT_BASE = 'https://map.st.mioc.cc'
const base = (process.env.BASE ?? DEFAULT_BASE).replace(/\/+$/, '')
const token = process.env.VERIFY_DEPLOY_TOKEN?.trim() ?? ''
const allowedOrigin = 'https://map.mioc.cc'
const timeoutMs = 10_000

let passed = 0
let failed = 0
let skipped = 0

class NetworkError extends Error {
  constructor(target, reason) {
    super(`连不上 ${target}：${reason}`)
    this.target = target
    this.reason = reason
  }
}

function reasonOf(error) {
  const cause = error?.cause
  const code = cause?.code ?? ''
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError' || code === 'ABORT_ERR') return '超时（10s）'
  if (code === 'ECONNREFUSED') return '连接被拒绝'
  if (code === 'ENOTFOUND') return '域名解析失败'
  if (code === 'ECONNRESET') return '连接被重置'
  if (code === 'CERT_HAS_EXPIRED') return '证书已过期'
  return cause?.message ?? error?.message ?? String(error)
}

function urlOf(path) {
  if (/^https?:\/\//i.test(path)) return path
  // 保留 BASE 的路径前缀：BASE 指到子目录时，全部检查都落在该前缀下
  return `${base}/${path.replace(/^\/+/, '')}`
}

async function request(path, init = {}) {
  let response
  try {
    response = await fetch(urlOf(path), { ...init, signal: AbortSignal.timeout(timeoutMs) })
    const text = await response.text()
    return {
      status: response.status,
      headers: response.headers,
      text,
      json() { return JSON.parse(text) },
    }
  } catch (error) {
    throw new NetworkError(base, reasonOf(error))
  }
}

class Expectation {
  constructor(label, expected) {
    this.label = label
    this.expected = expected
    this.actual = []
    this.ok = true
  }

  check(condition, actual) {
    this.actual.push(actual)
    if (!condition) this.ok = false
    return condition
  }

  done() {
    const actual = this.actual.join('；') || '无实际值'
    if (this.ok) {
      passed += 1
      console.log(`[verify] ✓ ${this.label}：期望 ${this.expected}，实际 ${actual}`)
    } else {
      failed += 1
      console.error(`[verify] ✗ ${this.label}：期望 ${this.expected}，实际 ${actual}`)
    }
  }
}

async function runCheck(label, expected, fn) {
  const expectation = new Expectation(label, expected)
  try {
    await fn(expectation)
  } catch (error) {
    if (error instanceof NetworkError) throw error
    expectation.check(false, `执行异常：${error instanceof Error ? error.message : String(error)}`)
  }
  expectation.done()
}

try {
  console.log(`[verify] 目标 ${base}`)
  console.log('[verify] 模式 只读（无 PUT/POST）')

  await runCheck('首页', 'HTTP 200；text/html；no-cache；hashed JS 资源 200 且 immutable', async (e) => {
    const home = await request('/')
    e.check(home.status === 200, `GET / = ${home.status}`)
    const contentType = home.headers.get('content-type') ?? ''
    e.check(contentType.includes('text/html'), `content-type=${contentType || '缺失'}`)
    const cacheControl = home.headers.get('cache-control') ?? ''
    e.check(cacheControl.includes('no-cache'), `cache-control=${cacheControl || '缺失'}`)

    const asset = /(?:\.\/|\/)assets\/[^"'\s]+\.(?:js|mjs)\b/.exec(home.text)?.[0]
    if (!e.check(Boolean(asset), `hashed JS 资源=${asset ?? '未找到'}`)) return
    const assetResponse = await request(asset, { headers: { 'Cache-Control': 'no-cache' } })
    const assetCache = assetResponse.headers.get('cache-control') ?? ''
    e.check(assetResponse.status === 200, `GET ${asset} = ${assetResponse.status}`)
    e.check(assetCache.includes('immutable'), `${asset} cache-control=${assetCache || '缺失'}`)
  })

  await runCheck('编辑器', 'HTTP 200；text/html', async (e) => {
    const editor = await request('/editor')
    const contentType = editor.headers.get('content-type') ?? ''
    e.check(editor.status === 200, `GET /editor = ${editor.status}`)
    e.check(contentType.includes('text/html'), `content-type=${contentType || '缺失'}`)
  })

  await runCheck('health', 'HTTP 200；ok=true；release.commit 为 7 位 hex；x-release-commit 一致（若存在）', async (e) => {
    const response = await request('/api/health')
    e.check(response.status === 200, `GET /api/health = ${response.status}`)
    const body = response.json()
    e.check(body.ok === true, `ok=${JSON.stringify(body.ok)}`)
    const commit = body.release?.commit
    e.check(typeof commit === 'string' && /^[0-9a-f]{7}$/.test(commit), `release.commit=${JSON.stringify(commit)}`)
    const header = response.headers.get('x-release-commit')
    if (header) e.check(header === commit, `x-release-commit=${header}（release.commit=${JSON.stringify(commit)}）`)
    else e.check(true, 'x-release-commit 未返回（按约定跳过一致性比对）')
  })

  await runCheck('缓存头', 'GET /api/packs = HTTP 200；cache-control 含 no-store', async (e) => {
    const response = await request('/api/packs')
    const cacheControl = response.headers.get('cache-control') ?? ''
    e.check(response.status === 200, `GET /api/packs = ${response.status}`)
    e.check(cacheControl.includes('no-store'), `cache-control=${cacheControl || '缺失'}`)
  })

  if (!token) {
    skipped += 1
    console.log('[verify] · ETag：SKIP 未配置 VERIFY_DEPLOY_TOKEN，/api/export 条件请求未执行（不计通过）')
  } else {
    await runCheck('ETag', 'GET /api/export 200 且带 etag；if-none-match 返回 304 且 body 为空', async (e) => {
      const auth = { Authorization: `Bearer ${token}` }
      const first = await request('/api/export', { headers: auth })
      const etag = first.headers.get('etag')
      e.check(first.status === 200, `GET /api/export = ${first.status}`)
      if (!e.check(Boolean(etag), `etag=${etag ?? '缺失'}`)) return
      const second = await request('/api/export', { headers: { ...auth, 'if-none-match': etag } })
      e.check(second.status === 304, `条件请求 = ${second.status}`)
      e.check(second.text === '', `body=${second.text ? `非空（${second.text.length} 字节）` : '空'}`)
    })
  }

  await runCheck('CORS', '白名单 Origin 2xx 且回显；恶意 Origin 403', async (e) => {
    const allowed = await request('/api/packs', { method: 'OPTIONS', headers: { Origin: allowedOrigin } })
    const echoed = allowed.headers.get('access-control-allow-origin')
    e.check(allowed.status >= 200 && allowed.status < 300, `白名单预检 = ${allowed.status}`)
    e.check(echoed === allowedOrigin, `access-control-allow-origin=${echoed ?? '缺失'}`)
    const denied = await request('/api/packs', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } })
    e.check(denied.status === 403, `恶意 Origin 预检 = ${denied.status}`)
  })
} catch (error) {
  if (error instanceof NetworkError) {
    console.error(`\n${error.message}`)
    failed += 1
  } else {
    console.error(`\n[verify] ✗ 未预期错误：${error instanceof Error ? error.message : String(error)}`)
    failed += 1
  }
} finally {
  console.log(`\n[verify] ${passed} passed, ${failed} failed, ${skipped} skipped`)
  process.exitCode = failed > 0 ? 1 : 0
}
