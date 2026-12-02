/** 构建产物里的版本清单；服务只读它，不在启动时现算构建时间。 */
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

export interface BuildInfo {
  commit: string
  commitFull?: string
  buildTime?: string
  source?: string
}

export const UNKNOWN_RELEASE = { commit: 'unknown' } as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 读 dist/build-info.json；读不到（老产物/权限/坏 JSON）一律降级，不抛错。 */
export async function readBuildInfo(distDir: string): Promise<BuildInfo | null> {
  try {
    const raw = await readFile(join(resolve(distDir), 'build-info.json'), 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || typeof parsed.commit !== 'string' || !parsed.commit) return null
    const info: BuildInfo = { commit: parsed.commit }
    if (typeof parsed.commitFull === 'string') info.commitFull = parsed.commitFull
    if (typeof parsed.buildTime === 'string') info.buildTime = parsed.buildTime
    if (typeof parsed.source === 'string') info.source = parsed.source
    return info
  } catch {
    return null
  }
}

/** health 响应里的 release：缺清单时为 `{ commit: 'unknown' }`。 */
export async function readRelease(distDir: string): Promise<BuildInfo | typeof UNKNOWN_RELEASE> {
  return (await readBuildInfo(distDir)) ?? UNKNOWN_RELEASE
}
