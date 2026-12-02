#!/usr/bin/env node
/** 生成 dist/build-info.json：版本可见性的唯一数据源。 */
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function resolveBuildInfoPath(outDir = resolve(repoRoot, 'dist')) {
  return resolve(outDir, 'build-info.json')
}

/** 生成构建信息：commit 来自本地 git，构建时刻在这里定格，来源由 DIST_SOURCE 指定。 */
export async function writeBuildInfo({
  outDir = process.env.BUILD_INFO_OUT ? resolve(process.env.BUILD_INFO_OUT) : resolve(repoRoot, 'dist'),
  now = new Date(),
} = {}) {
  const git = (args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  let commitFull
  try {
    commitFull = git(['rev-parse', 'HEAD'])
  } catch {
    throw new Error('无法读取 git HEAD，请在仓库内构建')
  }
  const commit = git(['rev-parse', '--short=7', 'HEAD'])
  const source = process.env.DIST_SOURCE?.trim() || 'local'
  const info = { commit, commitFull, buildTime: now.toISOString(), source }
  const path = resolveBuildInfoPath(outDir)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(info)}\n`, 'utf8')
  return info
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const from = process.env.BUILD_INFO_OUT ? resolve(process.env.BUILD_INFO_OUT) : resolve(repoRoot, 'dist')
  const info = await writeBuildInfo({ outDir: from })
  console.log(`[build-info] ${resolveBuildInfoPath(from)} ${JSON.stringify(info)}`)
}
