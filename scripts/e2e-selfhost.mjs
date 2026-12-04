/**
 * S10 全链路 E2E：build → 起服务 → 静态/跨域/鉴权 → 重启 → 数据仍在。
 * 零新依赖，只用 node 内置模块；NODE_OPTIONS 里的 --experimental-strip-types 会被
 * TypeScript 编译器判为无效，所以 build 前显式清掉，以免 CI 环境带着它跑。
 */
import { spawn } from 'node:child_process'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const repoRoot = resolve(import.meta.dirname, '..')
const token = 'e2e-selfhost-token'
const packId = 'usts-tianping'
const expectedOrigin = 'https://map.mioc.cc'
// 父进程可显式设 CORS_ORIGIN 做「故意弄坏」的反例；默认按正文锁 map.mioc.cc
const corsOrigin = process.env.CORS_ORIGIN ?? expectedOrigin
const skipBuild = process.argv.includes('--no-build')

let server = null
let dataDir = null
let currentStep = 'init'

function log(step, detail) {
  console.log(`[e2e] ✓ ${step}${detail ? `：${detail}` : ''}`)
}

function at(step) {
  currentStep = step
}

function fail(step, reason) {
  const oneLine = String(reason).split('\n').map((line) => line.trim()).filter(Boolean).join(' | ')
  console.error(`[e2e] ✗ ${step}：${oneLine}`)
}

function run(command, args, options = {}) {
  return new Promise((done, reject) => {
    const child = spawn(command, args, { cwd: repoRoot, stdio: 'inherit', ...options })
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (code === 0) done()
      else reject(new Error(`${command} ${args.join(' ')} 退出 ${signal ? `signal ${signal}` : code}`))
    })
  })
}

/** 起服务：PORT=0 让内核分配空闲端口，从 stdout 的 listening 行取回实际端口 */
async function startServer() {
  const child = spawn(process.execPath, ['--experimental-strip-types', 'apps/server/src/main.ts'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: '0',
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      DIST_DIR: join(repoRoot, 'dist'),
      API_TOKEN: token,
      CORS_ORIGIN: corsOrigin,
      // 子进程若从父进程继承到 NODE_OPTIONS 的 strip-types 会与新 Node 冲突，清掉
      NODE_OPTIONS: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server = child

  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
  const port = await new Promise((done, reject) => {
    let stdout = ''
    const timer = setTimeout(() => reject(new Error(`等待服务启动超时 15s\n${stdout}\n${stderr}`)), 15_000)
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString()
      const match = /listening on http:\/\/[^:]+:(\d+)/.exec(stdout)
      if (match) {
        clearTimeout(timer)
        done(Number(match[1]))
      }
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      reject(new Error(`服务提前退出（${signal ?? code}）：${stdout}\n${stderr}`))
    })
  })
  return { child, port, base: `http://127.0.0.1:${port}` }
}

async function stopServer(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  await new Promise((done) => {
    child.once('exit', done)
    child.kill('SIGTERM')
    setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') }, 5_000).unref()
  })
  server = null
}

/** fetch 包装：超时 5s，返回 { status, headers, text, json() } */
async function request(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(5_000) })
  const text = await response.text()
  return {
    status: response.status,
    headers: response.headers,
    text,
    json() { return JSON.parse(text) },
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function waitHealth(base) {
  const deadline = Date.now() + 15_000
  let last = ''
  while (Date.now() < deadline) {
    try {
      const response = await request(`${base}/api/health`)
      if (response.status === 200) {
        const body = response.json()
        assert(body.ok === true, `health.ok 不是 true：${response.text}`)
        assert(typeof body.uptime === 'number' && body.uptime >= 0 && body.uptime <= 60, `uptime 越界：${body.uptime}`)
        return body
      }
      last = `HTTP ${response.status}`
    } catch (error) {
      last = error instanceof Error ? error.message : String(error)
    }
    await delay(200)
  }
  throw new Error(`15s 内 health 未就绪：${last}`)
}

try {
  log('环境', `CORS_ORIGIN=${corsOrigin}`)

  // 1. 构建
  at('build')
  if (skipBuild) {
    log('构建', '按 --no-build 跳过，复用已有 dist/')
  } else {
    const buildEnv = { ...process.env }
    delete buildEnv.NODE_OPTIONS
    await run('npm', ['run', 'build'], { env: buildEnv })
    const index = await stat(join(repoRoot, 'dist', 'index.html'))
    assert(index.isFile() && index.size > 0, 'dist/index.html 不存在或为空')
    log('构建', `dist/index.html ${index.size} 字节`)
  }

  dataDir = await mkdtemp(join(tmpdir(), 'e2e-selfhost-'))
  log('临时数据目录', dataDir)

  // 2. 起服务
  at('server')
  let runtime = await startServer()
  // 3. health
  at('health')
  const health = await waitHealth(runtime.base)
  log('起服务', `port=${runtime.port} health uptime=${health.uptime}s storage=${health.storage}`)

  // 4. 静态资源与缓存头
  at('static')
  const home = await request(`${runtime.base}/`)
  assert(home.status === 200, `GET / 返回 ${home.status}`)
  assert(home.headers.get('content-type')?.includes('text/html'), `GET / content-type 不对：${home.headers.get('content-type')}`)
  assert(home.headers.get('cache-control')?.includes('no-cache'), `GET / cache-control 不对：${home.headers.get('cache-control')}`)
  const asset = /\/assets\/[^"'\s]+\.(?:js|mjs)\b/.exec(home.text)?.[0]
  assert(asset, '首页 HTML 找不到 hashed JS 资源地址')
  const assetResponse = await request(`${runtime.base}${asset}`)
  assert(assetResponse.status === 200, `GET ${asset} 返回 ${assetResponse.status}`)
  assert(assetResponse.headers.get('cache-control')?.includes('immutable'), `${asset} cache-control 不对：${assetResponse.headers.get('cache-control')}`)
  log('静态缓存', `GET / no-cache，${asset} immutable`)

  // 5. 跨域预检
  at('cors')
  const allowed = await request(`${runtime.base}/api/packs`, { method: 'OPTIONS', headers: { Origin: expectedOrigin } })
  assert([200, 204].includes(allowed.status), `白名单预检返回 ${allowed.status}`)
  assert(allowed.headers.get('access-control-allow-origin') === expectedOrigin, `白名单预检未回显 Origin：${allowed.headers.get('access-control-allow-origin')}`)
  const denied = await request(`${runtime.base}/api/packs`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } })
  assert(denied.status === 403, `恶意 Origin 预检应返回 403，实际 ${denied.status}`)
  log('跨域预检', `白名单 ${allowed.status} 回显 ${expectedOrigin}，恶意 403`)

  // 6. 鉴权 + 写入合法数据（从种子数据派生，避免手写 fixture 与 schema 漂移）
  at('auth/write')
  const source = await request(`${runtime.base}/api/campus/usts-tianping`)
  assert(source.status === 200, `读取种子 pack 失败：${source.status} ${source.text}`)
  const seed = source.json()
  assert(Array.isArray(seed.buildings) && seed.buildings.length > 0, '种子 pack 没有 buildings')
  const marker = `e2e-${Date.now()}`
  const buildingId = seed.buildings[0].id
  const payload = {
    ...seed,
    name: marker,
    buildings: seed.buildings.map((building, index) => index === 0 ? { ...building, name: marker } : building),
  }
  const anonymous = await request(`${runtime.base}/api/campus/${packId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  assert(anonymous.status === 401, `无 token PUT 应返回 401，实际 ${anonymous.status}`)
  const written = await request(`${runtime.base}/api/campus/${packId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-api-token': token },
    body: JSON.stringify(payload),
  })
  assert(written.status === 200, `带 token PUT 应返回 200，实际 ${written.status}：${written.text}`)
  log('鉴权写入', `匿名 401，带 token 200，标记 name=${marker} building=${buildingId}`)

  // 7. 重启后数据仍在
  at('restart')
  await stopServer(runtime.child)
  runtime = await startServer()
  at('restart-health')
  await waitHealth(runtime.base)
  at('persist')
  const reloaded = await request(`${runtime.base}/api/campus/${packId}`)
  assert(reloaded.status === 200, `重启后 GET 返回 ${reloaded.status}：${reloaded.text}`)
  const after = reloaded.json()
  assert(after.name === marker, `重启后 name 不持久：${after.name}`)
  const persisted = after.buildings?.find((building) => building.id === buildingId)
  assert(persisted?.name === marker, `重启后 building ${buildingId} 的 name 不持久`)
  log('重启持久化', `同一 DATA_DIR 下 name=${after.name}，building ${persisted.id}.name=${persisted.name}`)

  // 8. 收尾
  at('cleanup')
  await stopServer(runtime.child)
  await rm(dataDir, { recursive: true, force: true })
  dataDir = null
  console.log('[e2e] all passed')
  process.exitCode = 0
} catch (error) {
  fail(currentStep, error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  if (server) await stopServer(server).catch(() => {})
  if (dataDir) await rm(dataDir, { recursive: true, force: true }).catch(() => {})
  if (process.exitCode === undefined) process.exitCode = 1
}
