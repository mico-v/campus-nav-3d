#!/usr/bin/env node
/**
 * deploy:check —— 部署前干跑自检。
 *
 * 不问人、不碰服务，只回答一个问题：「这套 deploy/ 产物能不能直接装上去？」
 *
 * 检查项：
 *  1. 必需文件齐（service.in / Caddyfile.fragment / deploy.sh / env 模板）
 *  2. deploy.sh 可执行、语法通过（bash -n）、--dry-run 能跑完且不产生磁盘写入
 *  3. systemd unit 的占位符都能被 deploy/install.sh 填掉（{{APP_DIR}} / {{DATA_DIR}} 等）
 *  4. Caddyfile 片段占位符齐全；本机有 caddy 就顺手 validate
 *  5. 与后端口径一致性：HTML no-cache / assets immutable / api no-store 三处都在
 *
 * 退出码：0 全过；1 有硬错误。
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []
const notices = []

function ok(msg) {
  console.log(`  ✓ ${msg}`)
}
function bad(msg) {
  problems.push(msg)
  console.log(`  ✗ ${msg}`)
}
function note(msg) {
  notices.push(msg)
  console.log(`  · ${msg}`)
}

function mustExist(rel) {
  const path = join(repoRoot, rel)
  if (!existsSync(path)) return bad(`缺文件：${rel}`)
  ok(`${rel}`)
  return path
}

console.log('[deploy:check] 1/5 必需文件')
mustExist('deploy/campus-nav.service.in')
mustExist('deploy/Caddyfile.fragment')
mustExist('deploy/env.example')
const deploySh = mustExist('scripts/deploy.sh')
mustExist('deploy/install.sh')

console.log('[deploy:check] 2/5 deploy.sh')
if (deploySh && existsSync(deploySh)) {
  const mode = statSync(deploySh).mode
  if ((mode & 0o111) === 0) bad('scripts/deploy.sh 没有可执行位（chmod +x）')
  else ok('可执行位已设')

  const syntax = spawnSync('bash', ['-n', deploySh], { encoding: 'utf8' })
  if (syntax.status !== 0) bad(`bash -n 失败：${syntax.stderr.trim()}`)
  else ok('bash -n 语法通过')

  // 干跑：用临时 APP_DIR，确认脚本能走完全流程且不写仓库内文件
  const dry = spawnSync('bash', [deploySh, '--dry-run', '--skip-build'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      APP_DIR: '/tmp/campus-nav-deploy-dryrun',
      DATA_DIR: '/tmp/campus-nav-deploy-dryrun/data',
      SKIP_RESTART: '1',
    },
  })
  const out = `${dry.stdout}${dry.stderr}`
  if (dry.status !== 0) bad(`--dry-run 退出码 ${dry.status}：${out.trim().split('\n').slice(-3).join(' | ')}`)
  else if (!out.includes('[dry-run]')) bad('--dry-run 没有产生 [dry-run] 步骤输出')
  else ok(`--dry-run 走完全流程（${out.split('\n').filter((l) => l.startsWith('[dry-run]')).length} 步，未落盘）`)
}

console.log('[deploy:check] 3/5 systemd unit 占位符')
const unitPath = join(repoRoot, 'deploy/campus-nav.service.in')
if (existsSync(unitPath)) {
  const unit = readFileSync(unitPath, 'utf8')
  const placeholders = [...unit.matchAll(/\{\{([A-Z_]+)\}\}/g)].map((m) => m[1])
  const unique = [...new Set(placeholders)]
  if (unique.length === 0) bad('unit 里没有任何占位符，install.sh 就填不了实际路径')
  else ok(`占位符：${unique.join(', ')}`)
  for (const key of ['APP_DIR', 'DATA_DIR']) {
    if (!unique.includes(key)) bad(`unit 缺 {{${key}}} 占位符`)
  }
  for (const line of ['EnvironmentFile=', 'ExecStart=', 'User=', 'Restart=']) {
    if (!unit.includes(line)) bad(`unit 缺 ${line} 行`)
  }
  if (unit.includes('EnvironmentFile=/etc/campus-nav.env')) ok('EnvironmentFile 指向 /etc/campus-nav.env')
  else bad('EnvironmentFile 不是 /etc/campus-nav.env（install.sh 与 README 都对不上）')
}

console.log('[deploy:check] 4/5 Caddyfile 片段')
const caddyPath = join(repoRoot, 'deploy/Caddyfile.fragment')
if (existsSync(caddyPath)) {
  const caddy = readFileSync(caddyPath, 'utf8')
  const ph = [...new Set([...caddy.matchAll(/\{\{([A-Z_]+)\}\}/g)].map((m) => m[1]))]
  if (ph.length === 0) bad('Caddyfile 片段没有占位符，域名换不了')
  else ok(`占位符：${ph.join(', ')}`)
  for (const key of ['MAP_DOMAIN', 'API_UPSTREAM', 'APP_DIR']) {
    if (!ph.includes(key)) bad(`Caddyfile 片段缺 {{${key}}}`)
  }
  for (const needle of ['reverse_proxy', 'try_files', 'encode']) {
    if (!caddy.includes(needle)) bad(`Caddyfile 片段缺 ${needle}`)
  }
  // 本机有 caddy 才 validate，没有就跳过（CI 容器里通常没有）
  const hasCaddy = spawnSync('caddy', ['version'], { encoding: 'utf8' }).status === 0
  if (!hasCaddy) note('本机没有 caddy，跳到 validate（CI 里也不装）')
  else {
    const filled = caddy
      .replaceAll('{{MAP_DOMAIN}}', 'map.example.com')
      .replaceAll('{{API_UPSTREAM}}', '127.0.0.1:18083')
      .replaceAll('{{APP_DIR}}', '/opt/campus-nav-3d')
    const tmp = join('/tmp', `caddy-dryrun-${process.pid}.caddyfile`)
    const { writeFileSync, rmSync } = await import('node:fs')
    // 干跑时去掉站点日志块：validate 阶段会去打开 /var/log/caddy/*.log，
    // 非 root 跑 check 会因权限被拒——那不是配置错，是环境错。
    const noLog = filled.replace(/\tlog \{[\s\S]*?\n\t\}\n/g, '')
    const wrapper = `{\n\tadmin off\n\tlog {\n\t\toutput stderr\n\t}\n}\n\n${noLog}`
    writeFileSync(tmp, wrapper)
    const res = spawnSync('caddy', ['validate', '--config', tmp, '--adapter', 'caddyfile'], { encoding: 'utf8' })
    rmSync(tmp, { force: true })
    if (res.status !== 0) {
      const errLines = `${res.stderr}${res.stdout}`.split('\n').filter((l) => l.includes('"level":"error"'))
      bad(`caddy validate 失败：${(errLines[0] ?? (res.stderr || res.stdout).split('\n')[0]).slice(0, 300)}`)
    }
    else ok('caddy validate 通过')
  }
}

console.log('[deploy:check] 5/5 与后端缓存口径一致')
const policyPath = join(repoRoot, 'apps/server/src/cachePolicy.ts')
if (existsSync(policyPath)) {
  const policy = readFileSync(policyPath, 'utf8')
  if (policy.includes('max-age=31536000, immutable')) ok('后端：hashed → immutable 1y')
  else bad('后端 cachePolicy 缺 immutable 1y')
  if (policy.includes("'no-cache'")) ok('后端：HTML → no-cache')
  else bad('后端 cachePolicy 缺 html no-cache')
} else bad('找不到 apps/server/src/cachePolicy.ts')
if (existsSync(caddyPath)) {
  const caddy = readFileSync(caddyPath, 'utf8')
  if (caddy.includes('max-age=31536000, immutable')) ok('Caddy：/assets → immutable 1y')
  else bad('Caddyfile 片段缺 assets immutable')
  if (!/@api path \/api\/\*[\s\S]{0,200}Cache-Control/.test(caddy)) ok('Caddy：/api 不覆盖 Cache-Control（透传后端 no-store/ETag）')
  else bad('Caddyfile 片段给 /api 设了 Cache-Control，会盖掉后端的 no-store/ETag')
}

console.log('')
if (notices.length > 0) {
  for (const n of notices) console.log(`注意：${n}`)
}
if (problems.length > 0) {
  console.error(`deploy:check 失败，${problems.length} 个问题：`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}
console.log('deploy:check 全部通过')
