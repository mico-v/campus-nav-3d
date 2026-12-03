/**
 * S14 线上验收：对真实部署只读检查（GET / OPTIONS），绝不发 PUT/POST。
 * 用法：node scripts/verify-deploy.mjs
 *   BASE 可覆盖目标，默认只在此处定义。
 *   无令牌时 ETag 组不再 SKIP：改用无需凭据的「字节稳定性」验证 ——
 *   同一资源两次 GET 必须返回逐字节相同内容（这正是不带 exportedAt 时间戳的 ETag 设计前提），
 *   再用故意错的 If-None-Match 断言「不会误判成 304」。有令牌则走完整 304 校验。
 */
const DEFAULT_BASE = 'https://map.st.mioc.cc'
const base = (process.env.BASE ?? DEFAULT_BASE).replace(/\/+$/, '')
const token = process.env.VERIFY_DEPLOY_TOKEN?.trim() ?? ''
const allowedOrigin = 'https://map.mioc.cc'
const timeoutMs = 10_000

let passed = 0
let failed = 0
let skipped = 0
let homeCommit = ''

class NetworkError extends Error {
  constructor(target, reason) {
    super(`连不上 ${target}：${reason}`)
    this.target = target
    this.reason = reason
  }
}

/**
 * 跨站版本探针：把已知「不该有 API 的静态站」（如 Pages 只读镜像）指进来，
 * 必须报 404。用来证明验收脚本本身有区分力 —— 否则「全绿」可能只是判断太松。
 * 用法：`npm run verify:deploy`（单站）| `CROSS_TARGET=https://map.mioc.cc npm run verify:deploy`（带对照）
 */
async function crossCheck(crossTarget, request) {
  const target = crossTarget.replace(/\/+$/, '')
  const url = `${target}/api/health`
  let status = 'ERR'
  let ok = false
  // 对照站是外部托管（Pages），偶发 TLS 抖动不算脚本判断失误 —— 重试 3 次再判红
  let lastError = null
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(15000) })
      status = response.status
      ok = response.status === 404
      lastError = null
      break
    } catch (error) {
      lastError = error
      status = 'ERR'
      ok = false
    }
  }
  if (lastError) {
    console.log(`[cross] ✗ ${target}：3 次请求均失败（${reasonOf(lastError)}）`)
    return false
  }
  console.log(`${ok ? '[cross] ✓' : '[cross] ✗'} ${target}：GET /api/health = ${status}（期望 404，证明脚本能区分真服务与纯静态站）`)
  return ok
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
    // 静态页的 x-release-commit 由 Caddy/部署侧注入，作为「线上跑的是哪个提交」的第一信源
    homeCommit = home.headers.get('x-release-commit')?.trim() ?? ''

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
    const header = response.headers.get('x-release-commit')?.trim() ?? ''
    if (header) e.check(header === commit, `x-release-commit=${header}（release.commit=${JSON.stringify(commit)}）`)
    else e.check(true, 'x-release-commit 未返回（按约定跳过一致性比对）')
    // 关键：API 与静态页必须报同一个提交，否则说明服务端和前端产物版本脱节
    const apiCommit = header || commit
    if (homeCommit) {
      e.check(apiCommit === homeCommit, `与首页 x-release-commit 一致（首页=${homeCommit}，API=${apiCommit}）`)
    } else {
      e.check(true, '首页未返回 x-release-commit（按约定跳过一致性比对）')
    }
  })

  await runCheck('缓存头', 'GET /api/packs = HTTP 200；cache-control 含 no-store', async (e) => {
    const response = await request('/api/packs')
    const cacheControl = response.headers.get('cache-control') ?? ''
    e.check(response.status === 200, `GET /api/packs = ${response.status}`)
    e.check(cacheControl.includes('no-store'), `cache-control=${cacheControl || '缺失'}`)
  })

  if (!token) {
    await runCheck(
      'ETag/字节稳定',
      '/api/campus 两次匿名 GET 逐字节一致；错误的 If-None-Match 不得被判成 304',
      async (e) => {
        const first = await request('/api/campus')
        const second = await request('/api/campus')
        e.check(first.status === 200, `首次 GET /api/campus = ${first.status}`)
        e.check(second.status === 200, `二次 GET /api/campus = ${second.status}`)
        e.check(
          first.text.length > 0 && first.text === second.text,
          `两次响应逐字节一致（${first.text.length} 字节）—— 时间戳字段会让此条红`,
        )
        const etag = second.headers.get('etag')
        e.check(true, `etag=${etag ?? '未返回'}（${etag ? '可用于条件请求' : '服务端未开 ETag，304 路径不适用'}）`)
        const probe = await request('/api/campus', { headers: { 'if-none-match': 'W/"kei-definitely-stale"' } })
        e.check(probe.status !== 304, `错误 if-none-match 未被误判 304（实际 ${probe.status}）`)
      },
    )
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
  if (process.env.CROSS_TARGET) {
    const crossOk = await crossCheck(process.env.CROSS_TARGET)
    if (!crossOk) failed += 1
  }
  console.log(`\n[verify] ${passed} passed, ${failed} failed, ${skipped} skipped`)
  process.exitCode = failed > 0 ? 1 : 0
}
