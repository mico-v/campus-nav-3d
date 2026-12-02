#!/usr/bin/env node
// 实现选择：Node 内置 zlib.gzipSync + 手写 tar 头，不依赖系统 tar 命令，也不引第三方包。
// 用法：node scripts/backup.mjs --data-dir=<dir> --out=<dir> [--keep=7] [--dry-run]

import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

const STAMP_RE = /^backup-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)\.tar\.gz$/

function parseArgs(argv) {
  const options = { dataDir: '', out: '', keep: 7, dryRun: false }
  for (const arg of argv) {
    if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg.startsWith('--data-dir=')) {
      options.dataDir = arg.slice('--data-dir='.length)
    } else if (arg.startsWith('--out=')) {
      options.out = arg.slice('--out='.length)
    } else if (arg.startsWith('--keep=')) {
      options.keep = Number(arg.slice('--keep='.length))
    }
  }
  if (!options.dataDir || !options.out) {
    throw new Error('缺少 --data-dir 或 --out')
  }
  if (!Number.isInteger(options.keep) || options.keep < 0) {
    throw new Error(`--keep 必须是非负整数，收到 ${options.keep}`)
  }
  return options
}

function octal(value, size) {
  return String(value.toString(8)).padStart(size, '0').slice(-size)
}

function checksum(header) {
  let sum = 0
  for (const byte of header) sum += byte
  return octal(sum, 6) + '\0 '
}

/** 最小 USTAR 头：name(100) + mode/uid/gid/size/mtime + chksum + typeflag + magic。 */
function tarHeader(name, bytes) {
  const header = Buffer.alloc(512, 0)
  header.write(name, 0, 100, 'utf8')
  header.write(octal(0o644, 7) + '\0', 100, 8, 'ascii')
  header.write(octal(0, 7) + '\0', 108, 8, 'ascii')
  header.write(octal(0, 7) + '\0', 116, 8, 'ascii')
  header.write(octal(bytes.length, 11) + '\0', 124, 12, 'ascii')
  header.write(octal(0, 11) + '\0', 136, 12, 'ascii')
  header.fill(0x20, 148, 156)
  header.write('0', 156, 1, 'ascii')
  header.write('ustar\0', 257, 6, 'ascii')
  header.write('00', 263, 2, 'ascii')
  header.write(checksum(header), 148, 8, 'ascii')
  return header
}

function packTar(entries) {
  const parts = []
  for (const { name, bytes } of entries) {
    parts.push(tarHeader(name, bytes))
    parts.push(bytes)
    const padding = (512 - (bytes.length % 512)) % 512
    if (padding) parts.push(Buffer.alloc(padding, 0))
  }
  parts.push(Buffer.alloc(1024, 0))
  return Buffer.concat(parts)
}

function unpackTar(tar) {
  if (tar.length < 1024) throw new Error('tar 内容过短')
  const entries = new Map()
  let offset = 0
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '')
    const rawSize = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim()
    const size = parseInt(rawSize, 8)
    if (!Number.isFinite(size)) throw new Error(`tar 条目 ${name} 的 size 非法`)
    const start = offset + 512
    entries.set(name, tar.subarray(start, start + size))
    offset = start + size + ((512 - (size % 512)) % 512)
  }
  return entries
}

async function collectPacks(dataDir) {
  const entries = await readdir(dataDir, { withFileTypes: true })
  const packs = []
  for (const entry of entries.filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const files = []
    for (const file of ['pack.json', 'campus.json']) {
      const path = join(dataDir, entry.name, file)
      try {
        files.push({ name: `${entry.name}/${file}`, bytes: await readFile(path) })
      } catch (error) {
        throw new Error(`pack ${entry.name} 缺少 ${file}：${error.message}`)
      }
    }
    const meta = JSON.parse(files[0].bytes.toString('utf8'))
    if (!meta || typeof meta.id !== 'string' || meta.id !== entry.name) {
      throw new Error(`pack ${entry.name} 的 pack.json id 与目录名不一致`)
    }
    packs.push({ id: entry.name, files })
  }
  return packs
}

async function verify(tar, expectedPackCount) {
  const entries = unpackTar(tar)
  let packCount = 0
  let jsonCount = 0
  for (const [name, bytes] of entries) {
    if (!name.endsWith('.json')) continue
    try {
      JSON.parse(bytes.toString('utf8'))
    } catch (error) {
      throw new Error(`备份包内 ${name} JSON 解析失败：${error.message}`)
    }
    jsonCount += 1
    if (/\/pack\.json$/.test(name)) packCount += 1
  }
  if (packCount !== expectedPackCount) {
    throw new Error(`备份包 pack 数不一致：期望 ${expectedPackCount}，实际 ${packCount}`)
  }
  return { packCount, jsonCount }
}

async function prune(outDir, keep) {
  const entries = await readdir(outDir, { withFileTypes: true })
  const backups = entries
    .filter((entry) => entry.isFile() && STAMP_RE.test(entry.name))
    .map((entry) => ({ name: entry.name, stamp: STAMP_RE.exec(entry.name)[1] }))
    .sort((a, b) => b.stamp.localeCompare(a.stamp))
  const removed = []
  for (const backup of backups.slice(keep)) {
    await rm(join(outDir, backup.name))
    removed.push(backup.name)
  }
  return removed
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const packs = await collectPacks(options.dataDir)
  const stamp = new Date().toISOString().replace(/:/g, '-')
  const outputPath = join(options.out, `backup-${stamp}.tar.gz`)
  const summary = `data-dir=${options.dataDir} packs=${packs.length} out=${outputPath}`

  if (options.dryRun) {
    console.log(`[dry-run] 计划备份：${summary} keep=${options.keep}`)
    return
  }

  await mkdir(options.out, { recursive: true })
  const compressed = gzipSync(packTar(packs.flatMap((pack) => pack.files)))
  await writeFile(outputPath, compressed)

  try {
    const verified = await verify(gunzipSync(await readFile(outputPath)), packs.length)
    console.log(`备份成功：${outputPath}`)
    console.log(`校验通过：pack=${verified.packCount} json=${verified.jsonCount}`)
    const removed = await prune(options.out, options.keep)
    console.log(`保留最近 ${options.keep} 份，清理 ${removed.length} 份`)
  } catch (error) {
    await rm(outputPath, { force: true })
    console.error(`校验失败，已删除坏包：${outputPath}`)
    throw error
  }
}

main().catch((error) => {
  console.error(`backup failed: ${error.message}`)
  process.exitCode = 1
})
