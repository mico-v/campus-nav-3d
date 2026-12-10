/**
 * 地图页（demo.html）的在线数据探测与静默回落。
 *
 * 设计约束：
 *  1. 纯静态托管（GitHub Pages / `vite preview` / 静态验收服务器）下绝不能请求不存在的 `/api/campus`，
 *     否则浏览器控制台会记一条 404 资源错误；因此同源非 dev 环境先对当前页面路径发一次 `HEAD`（恒为 200），
 *     仅当响应头带 `x-campus-api: 1` 或 `x-served-by: campus-nav-edge` 时才拉取 `/api/campus`。
 *  2. 本地 `npm run dev` 或配置了 `VITE_API_BASE` 的独立后端直接拉取 `/api/campus`，
 *     让编辑器保存后的建筑、路网与室内楼层改动在地图页刷新即可见。
 *  3. 任何网络异常、鉴权拒绝（如 `PUBLIC_READ=0` 且未填令牌）或数据校验失败均静默回落到静态包数据。
 */
import { apiToken, apiUrl, isRemoteApi } from './apiClient.ts'
import { prepareCampusData, type CanonicalCampusData, type PoiMarker } from './campusData.ts'
import { assertValidCampusData } from './campusValidation.ts'
import { M5A_DEMO_BUILDING_FIELDS } from './m5aDemoFields.ts'

export interface LiveCampusLoadOptions {
  fetchFn?: typeof fetch
  isDev?: boolean
  pathname?: string
}

async function hasSameOriginCampusApi(fetchFn: typeof fetch, pathname: string): Promise<boolean> {
  try {
    const head = await fetchFn(pathname || '/', { method: 'HEAD', cache: 'no-store' })
    if (!head.ok) return false
    return (
      head.headers.get('x-campus-api') === '1' ||
      head.headers.get('x-served-by') === 'campus-nav-edge'
    )
  } catch {
    return false
  }
}

/** 补齐室内房间派生 POI 与演示楼层兜底，保持与静态包 `createDefaultCampusData()` 行为一致。 */
function enrichRuntimeCampusData(data: CanonicalCampusData): CanonicalCampusData {
  const poiIds = new Set(data.pois.map((poi) => poi.id))
  const indoorPois: PoiMarker[] = []

  for (const building of data.buildings) {
    const demo = M5A_DEMO_BUILDING_FIELDS[building.id]
    if (demo) {
      if (!building.floors?.length && demo.floors) building.floors = demo.floors
      if (!building.facilities?.length && demo.facilities) building.facilities = demo.facilities
      if (!building.info && demo.info) building.info = demo.info
      if (!building.entrance && demo.entrance) building.entrance = demo.entrance
    }

    for (const floor of building.floors ?? []) {
      const level = typeof floor.level === 'number' ? floor.level : 0
      for (const room of floor.rooms ?? []) {
        if (typeof room?.id !== 'string' || typeof room.name !== 'string' || poiIds.has(room.id)) continue
        poiIds.add(room.id)
        const aliases = Array.isArray(room.aliases)
          ? room.aliases.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          : undefined
        indoorPois.push({
          id: room.id,
          name: room.name,
          ...(aliases?.length ? { aliases } : {}),
          kind: typeof room.kind === 'string' && ['service', 'dining', 'shop'].includes(room.kind) ? 'service' : 'landmark',
          position: [building.position[0], level * 4, building.position[1]],
          sourceBuildingId: building.id,
          info: room.name,
        })
      }
    }
  }

  if (indoorPois.length > 0) {
    data.pois = [...data.pois, ...indoorPois]
  }
  return data
}

export async function loadLiveCampusOrFallback(
  fallback: CanonicalCampusData,
  options: LiveCampusLoadOptions = {},
): Promise<CanonicalCampusData> {
  const fetchFn = options.fetchFn ?? (typeof fetch === 'function' ? fetch : undefined)
  if (!fetchFn) return fallback

  const isDev = options.isDev ?? Boolean(import.meta.env?.DEV)
  if (!isDev && !isRemoteApi()) {
    const pathname = options.pathname ?? (typeof window !== 'undefined' ? window.location.pathname || '/' : '/')
    const available = await hasSameOriginCampusApi(fetchFn, pathname)
    if (!available) return fallback
  }

  try {
    const token = apiToken()
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    const response = await fetchFn(apiUrl('/api/campus'), { headers, cache: 'no-store' })
    if (!response.ok) return fallback
    const contentType = response.headers.get('content-type') ?? ''
    if (!contentType.includes('application/json')) return fallback
    const raw: unknown = await response.json()
    assertValidCampusData(raw)
    return enrichRuntimeCampusData(prepareCampusData(raw))
  } catch {
    return fallback
  }
}
