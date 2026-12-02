// @vitest-environment node
/** s11 版本可见：验收 1~5 的定向测试，只新增断言，不动老用例。 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startServer } from '../apps/server/src/main.ts'
import { readBuildInfo, readRelease } from '../packages/campus-pack-store/src/build-info.ts'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const created: string[] = []
const servers: Array<() => Promise<void>> = []
const FIXED_TIME = new Date('2026-12-02T14:50:00.000Z')

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  created.push(dir)
  return dir
}

afterEach(async () => {
  vi.unstubAllEnvs()
  while (servers.length) await servers.pop()!()
  while (created.length) {
    const dir = created.pop()
    if (dir) await rm(dir, { recursive: true, force: true })
  }
})

const runBuildInfo = (outDir: string) =>
  execFileSync(process.execPath, [join(repoRoot, 'scripts/write-build-info.mjs')], {
    cwd: repoRoot,
    env: { ...process.env, BUILD_INFO_OUT: outDir },
    encoding: 'utf8',
  })

describe('验收 1：build-info 由构建脚本生成', () => {
  it('字段齐全，commit 来自 git，时间与来源可指定', async () => {
    const outDir = await tempDir('s11-build-info-')
    vi.stubEnv('DIST_SOURCE', 'cnb-artifact')
    runBuildInfo(outDir)
    const raw = await readFile(join(outDir, 'build-info.json'), 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim()
    const short = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim()

    expect(parsed).toEqual({
      commit: short,
      commitFull: head,
      buildTime: expect.any(String),
      source: 'cnb-artifact',
    })
    expect(new Date(String(parsed.buildTime)).toISOString()).toBe(String(parsed.buildTime))
  })
})

describe('验收 4：build-info 缺失时 health 降级', () => {
  it('readRelease 返回 unknown，不抛错', async () => {
    const emptyDir = await tempDir('s11-empty-dist-')
    expect(await readRelease(emptyDir)).toEqual({ commit: 'unknown' })

    await writeFile(join(emptyDir, 'build-info.json'), '{ broken', 'utf8')
    expect(await readRelease(emptyDir)).toEqual({ commit: 'unknown' })
  })
})

describe('验收 2/3：服务透出 release，静态头带 commit', () => {
  async function startWithDist(distDir: string) {
    const dataDir = await tempDir('s11-data-')
    const runtime = await startServer({
      dataDir,
      distDir,
      seedDir: '/nonexistent-seed',
      port: 0,
      host: '127.0.0.1',
    })
    servers.push(() => runtime.close())
    return `http://127.0.0.1:${runtime.port}`
  }

  it('health 带 release，老字段不变；HEAD / 带 X-Release-Commit，index.html no-cache', async () => {
    const distDir = await tempDir('s11-dist-')
    const info = { commit: 'abc1234', commitFull: 'a'.repeat(40), buildTime: FIXED_TIME.toISOString(), source: 'local' }
    await writeFile(join(distDir, 'build-info.json'), JSON.stringify(info), 'utf8')
    await writeFile(join(distDir, 'index.html'), '<html><meta http-equiv="Cache-Control" content="no-cache"></html>', 'utf8')
    const base = await startWithDist(distDir)

    const health = await fetch(`${base}/api/health`)
    expect(health.status).toBe(200)
    const body = (await health.json()) as Record<string, unknown>
    expect(body).toMatchObject({
      ok: true,
      version: '0.1.0',
      storage: 'file',
      writable: false,
      release: info,
    })
    expect(typeof body.uptime).toBe('number')

    const head = await fetch(`${base}/`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('x-release-commit')).toBe('abc1234')
    expect(head.headers.get('cache-control')).toBe('no-cache')

    const html = await readFile(join(distDir, 'index.html'), 'utf8')
    expect(html).toContain('http-equiv="Cache-Control"')
    expect(html).toContain('no-cache')
  })

  it('老产物没有 build-info.json 时 health 仍 200 且降级，不加 X-Release-Commit', async () => {
    const distDir = await tempDir('s11-legacy-dist-')
    await writeFile(join(distDir, 'index.html'), '<html>legacy</html>', 'utf8')
    const base = await startWithDist(distDir)

    const health = await fetch(`${base}/api/health`)
    expect(health.status).toBe(200)
    expect(((await health.json()) as { release: unknown }).release).toEqual({ commit: 'unknown' })

    const head = await fetch(`${base}/`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('x-release-commit')).toBeNull()
  })
})

describe('验收 1/5：写脚本可被 vitest 直接调用', () => {
  it('readBuildInfo 能读回脚本落盘内容', async () => {
    const outDir = await tempDir('s11-read-info-')
    await mkdir(outDir, { recursive: true })
    runBuildInfo(outDir)
    const info = await readBuildInfo(outDir)
    expect(info).toMatchObject({ commit: expect.stringMatching(/^[0-9a-f]{7}$/), source: 'local' })
  })
})
