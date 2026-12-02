// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const script = join(process.cwd(), 'scripts/backup.mjs')
const created: string[] = []

async function seedDataDir(root: string, count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    const id = `pack-${i}`
    await mkdir(join(root, id), { recursive: true })
    await writeFile(join(root, id, 'pack.json'), JSON.stringify({ id, name: id }))
    await writeFile(join(root, id, 'campus.json'), JSON.stringify({ zones: [] }))
  }
}

beforeEach(async () => {
  const root = await mkdtemp(join(tmpdir(), 'backup-script-'))
  created.push(root)
})
afterEach(async () => {
  while (created.length) await rm(created.pop()!, { recursive: true, force: true })
})

describe('scripts/backup.mjs', () => {
  it('备份成功打印路径与校验结果，按 keep 清理旧包', async () => {
    const root = created[0]!
    const dataDir = join(root, 'data')
    const out = join(root, 'out')
    await seedDataDir(dataDir, 2)
    const { stdout } = await run(process.execPath, [script, `--data-dir=${dataDir}`, `--out=${out}`, '--keep=2'])
    expect(stdout).toContain('备份成功：')
    expect(stdout).toContain('校验通过：pack=2 json=4')
    expect((await readdir(out)).filter((name) => name.endsWith('.tar.gz'))).toHaveLength(1)
  })

  it('--dry-run 只打印计划不落盘', async () => {
    const root = created[0]!
    const dataDir = join(root, 'data')
    const out = join(root, 'out')
    await seedDataDir(dataDir, 1)
    const { stdout } = await run(process.execPath, [script, `--data-dir=${dataDir}`, `--out=${out}`, '--dry-run'])
    expect(stdout).toContain('[dry-run]')
    await expect(readdir(out)).rejects.toThrow()
  })

  it('源 JSON 坏掉时退出码 1，不留坏包', async () => {
    const root = created[0]!
    const dataDir = join(root, 'data')
    const out = join(root, 'out')
    await seedDataDir(dataDir, 1)
    await writeFile(join(dataDir, 'pack-0', 'campus.json'), '{ 坏 JSON')
    let failed = false
    try {
      await run(process.execPath, [script, `--data-dir=${dataDir}`, `--out=${out}`, '--keep=2'])
    } catch (error) {
      failed = true
      expect((error as { code: number }).code).toBe(1)
    }
    expect(failed).toBe(true)
    expect(await readdir(out)).toEqual([])
  })
})
