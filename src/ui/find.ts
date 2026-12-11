/**
 * 借鉴 NJUPT studev 的归一化校园检索引擎：
 *  - `plainName`：统一大小写、去空格/连字符/括号标点、中文数字转阿拉伯数字（如「教二」↔「教学2楼」、「一食堂」↔「1食堂」）；
 *  - `scoreMatch`：精确命中 > 前缀命中 > 反向包含 > 子串命中，叠加实体权重（带室内 3D 楼栋 > 建筑 > 室内房间 > 室外 POI）；
 *  - 统一检索建筑、7 栋样板建筑内的全部 3D 房间（如 `C4-302`、`考研自习`、`报告厅`）以及室外地标/校门/服务点。
 */
import type { CampusData } from '../data/campusData'
import { ROOM_KIND_LABELS } from '../scene/indoorModel'
import { CATEGORY_LABELS } from './detail-fields'

export interface CampusSearchHit {
  kind: 'building' | 'poi' | 'room'
  id: string
  name: string
  subtitle: string
  index?: number
  buildingIndex?: number
  level?: number
  score: number
}

const CN_DIGIT_MAP: Record<string, string> = {
  零: '0',
  〇: '0',
  一: '1',
  二: '2',
  两: '2',
  三: '3',
  四: '4',
  五: '5',
  六: '6',
  七: '7',
  八: '8',
  九: '9',
}

function normalizeChineseNumerals(input: string): string {
  // 处理「十一..十九」「二十..九十九」「十」
  let out = input.replace(/([一二三四五六七八九])十([一二三四五六七八九])/g, (_, a: string, b: string) => `${CN_DIGIT_MAP[a]}${CN_DIGIT_MAP[b]}`)
  out = out.replace(/([一二三四五六七八九])十/g, (_, a: string) => `${CN_DIGIT_MAP[a]}0`)
  out = out.replace(/十([一二三四五六七八九])/g, (_, b: string) => `1${CN_DIGIT_MAP[b]}`)
  out = out.replace(/十/g, '10')
  out = out.replace(/[零〇一二两三四五六七八九]/g, (ch) => CN_DIGIT_MAP[ch] ?? ch)
  return out
}

/** 归一化查询词或名称：去符号、小写化、中文数字转阿拉伯数字。 */
export function plainName(raw: string): string {
  if (!raw) return ''
  const lowered = normalizeChineseNumerals(raw.trim().toLocaleLowerCase())
  return lowered.replace(/[\s\-_·•.，,。/\\()（）【】[\]「」『』:：;；'"+]+/g, '')
}

/** 为「教学2楼」等常见校内命名派生「教2」「2教」等自然口语键。 */
function expandKeys(texts: Array<string | undefined>): string[] {
  const keys = new Set<string>()
  for (const text of texts) {
    if (!text) continue
    const p = plainName(text)
    if (!p) continue
    keys.add(p)
    const teachMatch = /^教学(\d+)楼?$/.exec(p)
    if (teachMatch) {
      keys.add(`教${teachMatch[1]}`)
      keys.add(`${teachMatch[1]}教`)
      keys.add(`教${teachMatch[1]}楼`)
    }
  }
  return [...keys]
}

function isOrderedSubsequence(needle: string, haystack: string): boolean {
  if (needle.length < 2 || needle.length > haystack.length) return false
  let cursor = 0
  for (let i = 0; i < needle.length; i += 1) {
    const idx = haystack.indexOf(needle[i], cursor)
    if (idx < 0) return false
    cursor = idx + 1
  }
  return true
}

export function scoreMatch(queryPlain: string, candidateKeys: string[]): number {
  if (!queryPlain || candidateKeys.length === 0) return 0
  let best = 0
  for (const key of candidateKeys) {
    if (!key) continue
    let score = 0
    if (key === queryPlain) {
      score = 100
    } else if (key.startsWith(queryPlain)) {
      score = Math.max(70, 88 - Math.min(16, key.length - queryPlain.length))
    } else if (queryPlain.startsWith(key) && key.length >= 2) {
      score = Math.max(60, 74 - Math.min(14, queryPlain.length - key.length))
    } else if (key.includes(queryPlain)) {
      score = Math.max(48, 66 - Math.min(16, key.length - queryPlain.length))
    } else if (queryPlain.length >= 3 && isOrderedSubsequence(queryPlain, key)) {
      score = Math.max(38, 54 - Math.min(14, key.length - queryPlain.length))
    }
    if (score > best) best = score
  }
  return best
}

export function searchCampus(data: CampusData, query: string): CampusSearchHit[] {
  const trimmed = query.trim()
  if (!trimmed) return []
  const qPlain = plainName(trimmed)
  const qLower = trimmed.toLocaleLowerCase()
  if (!qPlain && !qLower) return []

  const hits: CampusSearchHit[] = []
  const poiIds = new Set(data.pois.map((p) => p.id))

  // 1. 建筑检索
  data.buildings.forEach((b, index) => {
    const categoryCn = CATEGORY_LABELS[b.category] ?? b.category
    const hasIndoor = Array.isArray(b.floors) && b.floors.length > 0
    const keys = expandKeys([b.name, b.id, b.category, categoryCn, ...(b.aliases ?? [])])
    let score = scoreMatch(qPlain, keys)
    if (score === 0) {
      const fallbackHaystack = `${b.name} ${b.id} ${b.category} ${categoryCn} ${(b.aliases ?? []).join(' ')}`.toLocaleLowerCase()
      if (fallbackHaystack.includes(qLower)) score = 52
    }
    if (score > 0) {
      const indoorSuffix = hasIndoor ? ` · ${b.floors!.length}层3D室内` : ''
      hits.push({
        kind: 'building',
        index,
        buildingIndex: index,
        id: b.id,
        name: b.name,
        subtitle: `建筑 · ${categoryCn}${indoorSuffix}`,
        score: score + (hasIndoor ? 6 : 3),
      })
    }

    // 2. 室内房间检索（排除已映射进 data.pois 的店面，避免同一 KFC 出现两条）
    if (hasIndoor) {
      for (const floor of b.floors!) {
        const floorLabel = floor.name || (floor.level < 0 ? `B${-floor.level}` : `${floor.level + 1}F`)
        for (const room of floor.rooms ?? []) {
          if (poiIds.has(room.id)) continue
          const roomKindCn = ROOM_KIND_LABELS[room.kind ?? 'other'] ?? '室内空间'
          const roomKeys = expandKeys([
            room.name,
            room.id,
            roomKindCn,
            `${b.name}${room.name}`,
            ...(room.aliases ?? []),
          ])
          let roomScore = scoreMatch(qPlain, roomKeys)
          if (roomScore === 0) {
            const hay = `${room.name} ${room.id} ${roomKindCn} ${b.name} ${(room.aliases ?? []).join(' ')}`.toLocaleLowerCase()
            if (hay.includes(qLower)) roomScore = 46
          }
          if (roomScore > 0) {
            hits.push({
              kind: 'room',
              id: room.id,
              name: room.name,
              buildingIndex: index,
              level: floor.level,
              subtitle: `室内 · ${b.name} · ${floorLabel} · ${roomKindCn}`,
              score: roomScore + 2,
            })
          }
        }
      }
    }
  })

  hits.push(...searchPoiHits(data, qPlain, qLower))
  return hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'zh-CN'))
}

export function resolvePoiParentBuildingIndex(
  data: CampusData,
  poi: CampusData['pois'][number] | undefined,
): number {
  if (!poi) return -1
  if (poi.sourceBuildingId) {
    const byId = data.buildings.findIndex((b) => b.id === poi.sourceBuildingId || b.name === poi.sourceBuildingId)
    if (byId >= 0) return byId
  }
  return data.buildings.findIndex((b) => b.floors?.some((f) => f.rooms?.some((r) => r.id === poi.id)))
}

export function resolvePoiIndoorLevel(
  poi: CampusData['pois'][number],
  parentBuilding: CampusData['buildings'][number] | undefined,
): number {
  const matchedFloor = parentBuilding?.floors?.find((f) => f.rooms?.some((r) => r.id === poi.id))
  if (matchedFloor) return matchedFloor.level
  const inferred = Math.round((poi.position[1] ?? 0) / 4)
  if (parentBuilding?.floors?.some((f) => f.level === inferred)) return inferred
  return parentBuilding?.floors?.[0]?.level ?? 0
}

function searchPoiHits(data: CampusData, qPlain: string, qLower: string): CampusSearchHit[] {
  const hits: CampusSearchHit[] = []
  for (const poi of data.pois) {
    const parentBuildingIndex = resolvePoiParentBuildingIndex(data, poi)
    const parentBuilding = parentBuildingIndex >= 0 ? data.buildings[parentBuildingIndex] : undefined
    const keys = expandKeys([poi.name, poi.id, poi.kind, ...(poi.aliases ?? [])])
    let score = scoreMatch(qPlain, keys)
    if (score === 0) {
      const hay = `${poi.name} ${poi.id} ${poi.kind} ${(poi.aliases ?? []).join(' ')}`.toLocaleLowerCase()
      if (hay.includes(qLower)) score = 50
    }
    if (score > 0) {
      const poiLevel = parentBuilding ? resolvePoiIndoorLevel(poi, parentBuilding) : undefined
      const floorObj = poiLevel !== undefined ? parentBuilding?.floors?.find((f) => f.level === poiLevel) : undefined
      const floorLabel = floorObj?.name ?? (typeof poiLevel === 'number' ? `${poiLevel + 1}F` : '')
      const subtitle = parentBuilding
        ? `室内店面 · ${parentBuilding.name}${floorLabel ? ` · ${floorLabel}` : ''}`
        : `地标 · ${poi.kind}`
      hits.push({
        kind: 'poi',
        id: poi.id,
        name: poi.name,
        buildingIndex: parentBuildingIndex >= 0 ? parentBuildingIndex : undefined,
        level: poiLevel,
        subtitle,
        score: score + 1,
      })
    }
  }
  return hits
}
