/** 页面侧读取构建清单：与 /api/health 的 release 字段同源，失败则静默隐藏角标。 */
export interface ReleaseInfo {
  commit: string
  commitFull?: string
  buildTime?: string
  source?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 相对 Vite base 定位 build-info.json，兼容仓库根部署与 GitHub Pages 项目路径。 */
export function releaseInfoUrl(base = import.meta.env?.BASE_URL ?? './'): string {
  return `${base.replace(/\/?$/, '/')}build-info.json`
}

export async function fetchReleaseInfo(fetchFn: typeof fetch = fetch): Promise<ReleaseInfo | null> {
  try {
    const response = await fetchFn(releaseInfoUrl(), { headers: { Accept: 'application/json' } })
    if (!response.ok) return null
    const payload: unknown = await response.json()
    if (!isRecord(payload) || typeof payload.commit !== 'string' || !payload.commit) return null
    const info: ReleaseInfo = { commit: payload.commit }
    if (typeof payload.commitFull === 'string') info.commitFull = payload.commitFull
    if (typeof payload.buildTime === 'string') info.buildTime = payload.buildTime
    if (typeof payload.source === 'string') info.source = payload.source
    return info
  } catch {
    return null
  }
}
