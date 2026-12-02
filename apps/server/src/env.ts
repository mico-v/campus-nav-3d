/**
 * 环境变量解析：部署脚本、systemd unit、测试三处共用同一份口径，
 * 别再让「文档写 A、代码读 B」这种坑上线时爆出来。
 *
 *   PORT=8080                 监听端口
 *   HOST=0.0.0.0              监听地址（反代在后面时建议 127.0.0.1）
 *   DATA_DIR=./data           pack 落盘目录，启动时 mkdir -p，不可写直接退出
 *   API_TOKEN=…               写接口令牌；不配则写接口 503（只读模式）
 *   SEED_DIR=./packs          种子包目录
 *   CORS_ORIGIN=https://a,https://b   跨域白名单；空 = 不放行跨域
 *   PUBLIC_READ=0             设为 0 时读接口也要令牌
 *   DIST_DIR=./dist           静态产物目录，默认仓库根 dist
 */

export interface ServerEnv {
  port: number
  host: string
  dataDir: string
  seedDir: string
  distDir: string
  token?: string
  corsOrigins: string[]
  publicRead: boolean
}

export function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean)
}

function parsePort(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const value = Number.parseInt(raw, 10)
  if (!Number.isFinite(value) || value < 0 || value > 65535) {
    throw new Error(`PORT 非法：${raw}（需要 0~65535 的整数）`)
  }
  return value
}

/** 只做解析与校验，不碰磁盘；路径由调用方按 repoRoot 解析 */
export function readServerEnv(env: NodeJS.ProcessEnv = process.env): ServerEnv {
  const token = env.API_TOKEN?.trim()
  return {
    port: parsePort(env.PORT, 8080),
    host: env.HOST?.trim() || '0.0.0.0',
    dataDir: env.DATA_DIR?.trim() || 'data',
    seedDir: env.SEED_DIR?.trim() || 'packs',
    distDir: env.DIST_DIR?.trim() || 'dist',
    token: token ? token : undefined,
    corsOrigins: parseCorsOrigins(env.CORS_ORIGIN),
    publicRead: env.PUBLIC_READ !== '0',
  }
}
