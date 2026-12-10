/**
 * campus-pack-store —— 自托管部署用的 pack 存储层。
 *
 * 背景：dev 时的写接口是 `vite-plugin-campus-api.ts` 里的 Vite 插件，数据在**进程内存**里，
 * dev 一重启就丢，生产构建里根本没有 server。这里把它抽成一份与运行环境无关的实现：
 *  - `FilePackStore`：落盘到 `<dataDir>/<packId>/`（pack.json + campus.json），写用 .tmp + rename 原子替换；
 *  - `MemoryPackStore`：测试与 dev 加速用，接口与前者完全一致。
 *
 * 硬约束：零新依赖（node:fs/promises + node:path），dev 与部署共用同一份代码，不再两份逻辑。
 *
 * 坐标口径（与 tools/campus-store.ts、src/data/campusData.ts 完全一致）：
 *  - pack.json 存元信息（`schema` / `id` / `name` / `crs` / `origin` / `bounds` / `units` / `license` / `attribution`）；
 *  - campus.json 存静态几何，所有平面点均为 `local-meters` 世界坐标 `[x, z]`（不做 bounds.min 二次偏移）；
 *  - zones 在 pack 里存 `polygon`，运行时 CampusData 里用 `footprint`；
 *  - trees 在 pack 里存 `{ id, at }` 对象，运行时 CampusData 里用 `[x, z]` 点；
 *  - pois 在 pack 里存 `at: [x, z]`，运行时 CampusData 里用三维坐标 `position: [x, y, z]`。
 */
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { CampusData } from '../../../src/data/campusData.ts'
import { assertValidCampusData } from '../../../src/data/campusValidation.ts'
import { collectIndoorValidationErrors } from '../../../src/data/indoorValidation.ts'
import { normalizeCampusData } from '../../../src/data/roadNormalization.ts'

export interface PackSummary {
  id: string
  name: string
  updatedAt: string | null
  /** 目录里 pack.json 损坏/缺失；仍列出供导出与巡检，但不能读取内容。 */
  broken?: boolean
}

export interface PackStore {
  /** 列出所有 pack（只读） */
  list(): Promise<PackSummary[]>
  /** 读 pack 元信息（pack.json，原样） */
  readMeta(id: string): Promise<Record<string, unknown>>
  /** 读合并后的几何数据（世界坐标，编辑器直接用） */
  readCampus(id: string): Promise<CampusData>
  /** 整体写入几何数据（世界坐标），返回落盘后的数据 */
  writeCampus(id: string, data: unknown, now?: string): Promise<CampusData>
  /** 写入元信息（pack.json） */
  writeMeta(id: string, meta: Record<string, unknown>): Promise<void>
  /**
   * S13 导入专用：原样保存 GET /api/export 里的 meta + campus，保证再导出逐位一致。
   * 可选是为了不破坏现有测试里手写的 PackStore mock；不支持时导入回落到 writeMeta + writeCampus。
   */
  writePackSnapshot?(id: string, meta: Record<string, unknown>, campus: unknown): Promise<void>
}

export class PackNotFoundError extends Error {
  constructor(id: string) {
    super(`pack 不存在：${id}`)
    this.name = 'PackNotFoundError'
  }
}

export class PackValidationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'PackValidationError'
  }
}

/** pack id 白名单，与 vite 插件里的口径一致：只允许小写字母、数字、连字符 */
export const PACK_ID_PATTERN = /^[a-z0-9-]+$/

export function assertPackId(id: string): void {
  if (!PACK_ID_PATTERN.test(id)) {
    throw new PackValidationError(`非法 pack id：${id}`)
  }
}

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPointPair(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === 'number' && Number.isFinite(item))
}

function isPointTriple(value: unknown): value is [number, number, number] {
  return Array.isArray(value) && value.length === 3 && value.every((item) => typeof item === 'number' && Number.isFinite(item))
}

/** S13 导入快照：导出→导入→再导出要求逐位一致，故原样存一份快照 */
const SNAPSHOT_FILE = 'snapshot.json'

/** pack.json 里的元信息字段（保留 schema/id/branding，确保写回后仍通过 campus-validate） */
const META_KEYS = ['schema', 'id', 'name', 'crs', 'origin', 'bounds', 'units', 'license', 'attribution', 'branding'] as const
/** campus.json 里的几何字段 */
const GEOMETRY_KEYS = ['zones', 'buildings', 'roadNetwork', 'roads', 'pois', 'connectors', 'trees', 'waters', 'fields'] as const

function pickKeys(source: UnknownRecord, keys: readonly string[]): UnknownRecord {
  const picked: UnknownRecord = {}
  for (const key of keys) {
    if (key in source) picked[key] = source[key]
  }
  return picked
}

/** pack bounds（世界坐标）→ 编辑器需要的 width / depth */
function boundsToSize(bounds: unknown): { width: number; depth: number } {
  if (
    !isRecord(bounds) ||
    !Array.isArray(bounds.min) ||
    !Array.isArray(bounds.max) ||
    bounds.min.length !== 2 ||
    bounds.max.length !== 2
  ) {
    throw new PackValidationError('pack.json bounds 必须是 { min: [x,z], max: [x,z] }')
  }
  const width = Number(bounds.max[0]) - Number(bounds.min[0])
  const depth = Number(bounds.max[1]) - Number(bounds.min[1])
  if (!Number.isFinite(width) || !Number.isFinite(depth) || width <= 0 || depth <= 0) {
    throw new PackValidationError('pack.json bounds 无法得到有效 width/depth')
  }
  return { width, depth }
}

/** pack 的 trees（`{id, at}` 或裸点）→ 编辑器点 */
function packTreesToPoints(trees: unknown): [number, number][] {
  if (!Array.isArray(trees)) throw new PackValidationError('campus.json trees 必须是数组')
  return trees.map((tree, index) => {
    if (isPointPair(tree)) return [tree[0], tree[1]]
    if (isRecord(tree) && isPointPair(tree.at)) return [tree.at[0], tree.at[1]]
    throw new PackValidationError(`campus.json trees[${index}] 缺少可用坐标`)
  })
}

/** 编辑器点 → pack 的 trees，坐标没动的保留原对象（id / radius / color 不丢） */
function pointsToPackTrees(points: unknown, previous: unknown): unknown[] {
  const previousTrees = Array.isArray(previous) ? previous : []
  const next = packTreesToPoints(points)
  const unchanged =
    previousTrees.length === next.length &&
    previousTrees.every((tree, index) => {
      const at = isRecord(tree) ? tree.at : tree
      return isPointPair(at) && at[0] === next[index][0] && at[1] === next[index][1]
    })
  if (unchanged) return previousTrees

  const spare = new Map<string, UnknownRecord[]>()
  let maxIndex = 0
  for (const tree of previousTrees) {
    if (!isRecord(tree)) continue
    const match = /^tree-(\d+)$/.exec(String(tree.id ?? ''))
    if (match) maxIndex = Math.max(maxIndex, Number(match[1]))
    if (!isPointPair(tree.at)) continue
    const key = `${tree.at[0]},${tree.at[1]}`
    const bucket = spare.get(key) ?? []
    bucket.push(tree)
    spare.set(key, bucket)
  }

  return next.map(([x, z]) => {
    const kept = spare.get(`${x},${z}`)?.shift()
    if (kept) return kept
    maxIndex += 1
    return { id: `tree-${maxIndex}`, at: [x, z] }
  })
}

function rectFromCenterSize(center: unknown, size: unknown): [number, number][] | null {
  if (!isPointPair(center) || !isPointPair(size) || size[0] <= 0 || size[1] <= 0) return null
  const [x, z] = center
  const [width, depth] = size
  return [
    [x - width / 2, z - depth / 2],
    [x + width / 2, z - depth / 2],
    [x + width / 2, z + depth / 2],
    [x - width / 2, z + depth / 2],
  ]
}

/** pack 的 zone 用 polygon，编辑器用 footprint */
function packZonesToEditorZones(zones: unknown): unknown {
  if (!Array.isArray(zones)) return zones
  return zones.map((zone) => {
    if (!isRecord(zone)) return zone
    const { polygon, ...rest } = zone
    const footprint = Array.isArray(zone.footprint) ? zone.footprint : polygon
    return footprint !== undefined ? { ...rest, footprint } : { ...rest }
  })
}

/** 编辑器 zone 的 footprint → pack 的 polygon（缺 footprint 时按 center/size 合成矩形） */
function editorZonesToPackZones(zones: unknown): unknown {
  if (!Array.isArray(zones)) return zones
  return zones.map((zone) => {
    if (!isRecord(zone)) return zone
    const { footprint, ...rest } = zone
    const polygon =
      Array.isArray(footprint) && footprint.length >= 3
        ? footprint
        : Array.isArray(zone.polygon) && zone.polygon.length >= 3
          ? zone.polygon
          : rectFromCenterSize(zone.center, zone.size)
    return polygon ? { ...rest, polygon } : { ...rest }
  })
}

/** 纯 campus-pack/2 的 POI 可能只有 `at: [x, z]`，读到编辑器态时补齐 `[x, y, z]` 与 `kind` */
function packPoisToEditorPois(pois: unknown): unknown {
  if (!Array.isArray(pois)) return pois
  return pois.map((poi) => {
    if (!isRecord(poi)) return poi
    if (isPointTriple(poi.position) && typeof poi.kind === 'string') return { ...poi }
    const copy: UnknownRecord = { ...poi }
    if (!isPointTriple(copy.position) && isPointPair(copy.at)) {
      const elevation =
        typeof copy.elevation === 'number' && Number.isFinite(copy.elevation)
          ? copy.elevation
          : typeof copy.floor === 'number' && Number.isFinite(copy.floor)
            ? copy.floor * 4
            : 0
      copy.position = [copy.at[0], elevation, copy.at[1]]
    }
    if (typeof copy.kind !== 'string') {
      const tags = Array.isArray(copy.tags) ? copy.tags : []
      copy.kind = tags.includes('gate') ? 'gate' : tags.includes('service') ? 'service' : 'landmark'
    }
    if (copy.sourceBuildingId === undefined && typeof copy.building === 'string') {
      copy.sourceBuildingId = copy.building
    }
    return copy
  })
}

/** 编辑器 POI 写回 pack：把 `position: [x, y, z]` 同步回 `at: [x, z]`，并保留原 pack 附加字段 */
function editorPoisToPackPois(pois: unknown, previous: unknown): unknown {
  if (!Array.isArray(pois)) return pois
  const previousById = new Map<string, UnknownRecord>()
  if (Array.isArray(previous)) {
    for (const item of previous) {
      if (isRecord(item) && typeof item.id === 'string') previousById.set(item.id, item)
    }
  }
  return pois.map((poi) => {
    if (!isRecord(poi)) return poi
    const prior = typeof poi.id === 'string' ? previousById.get(poi.id) : undefined
    const merged: UnknownRecord = prior ? { ...prior, ...poi } : { ...poi }
    if (isPointTriple(poi.position)) {
      merged.at = [poi.position[0], poi.position[2]]
      const impliedByFloor = typeof merged.floor === 'number' && Number.isFinite(merged.floor) ? merged.floor * 4 : 0
      if ((prior && 'elevation' in prior) || 'elevation' in poi || poi.position[1] !== impliedByFloor) {
        merged.elevation = poi.position[1]
      }
    }
    if (merged.building === undefined) {
      merged.building = typeof poi.sourceBuildingId === 'string' ? poi.sourceBuildingId : null
    }
    return merged
  })
}

function polylineLength(points: unknown): number {
  if (!Array.isArray(points)) return 0
  let total = 0
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]
    const curr = points[i]
    if (isPointPair(prev) && isPointPair(curr)) {
      total += Math.hypot(curr[0] - prev[0], curr[1] - prev[1])
    }
  }
  return total
}

/** 读侧补齐 roadNetwork.nodes[].position 与 segments（兼容纯 edges 的 campus-pack/2） */
function packRoadNetworkToEditor(network: unknown): unknown {
  if (!isRecord(network)) return network
  const copy: UnknownRecord = { ...network }
  if (Array.isArray(network.nodes)) {
    copy.nodes = network.nodes.map((node) => {
      if (!isRecord(node)) return node
      if (isPointPair(node.position)) return { ...node }
      if (isPointPair(node.at)) return { ...node, position: [node.at[0], node.at[1]] }
      return { ...node }
    })
  }
  if (!Array.isArray(copy.segments) && Array.isArray(network.edges)) {
    copy.segments = network.edges.map((edge, index) => {
      if (!isRecord(edge)) return edge
      const fromNode = Array.isArray(copy.nodes)
        ? (copy.nodes as UnknownRecord[]).find((n) => isRecord(n) && n.id === edge.from)
        : undefined
      const toNode = Array.isArray(copy.nodes)
        ? (copy.nodes as UnknownRecord[]).find((n) => isRecord(n) && n.id === edge.to)
        : undefined
      const fallbackLine =
        fromNode && toNode && isPointPair(fromNode.position) && isPointPair(toNode.position)
          ? [fromNode.position, toNode.position]
          : []
      return {
        id: typeof edge.id === 'string' ? edge.id : `seg-${index + 1}`,
        from: edge.from,
        to: edge.to,
        centerline: Array.isArray(edge.centerline) ? edge.centerline : fallbackLine,
        width: typeof edge.width === 'number' && edge.width > 0 ? edge.width : 4,
        class: typeof edge.class === 'string' ? edge.class : 'walkway',
        surface: typeof edge.surface === 'string' ? edge.surface : 'paving',
        access: isRecord(edge.access) ? edge.access : { pedestrian: true, bicycle: true, vehicle: false },
        ...(Array.isArray(edge.sourceIds) ? { sourceIds: edge.sourceIds } : {}),
      }
    })
  }
  return copy
}

/** 写侧同步 roadNetwork.nodes[].at 与 edges，保证落盘后的 campus.json 始终通过 campus-validate */
function editorRoadNetworkToPack(network: unknown): unknown {
  if (!isRecord(network)) return network
  const copy: UnknownRecord = { ...network }
  if (Array.isArray(network.nodes)) {
    copy.nodes = network.nodes.map((node) => {
      if (!isRecord(node)) return node
      const pos = isPointPair(node.position) ? node.position : isPointPair(node.at) ? node.at : undefined
      return pos ? { ...node, position: [pos[0], pos[1]], at: [pos[0], pos[1]] } : { ...node }
    })
  }
  if (Array.isArray(network.segments)) {
    copy.edges = network.segments.map((seg) => {
      if (!isRecord(seg)) return seg
      const len = polylineLength(seg.centerline)
      const width = typeof seg.width === 'number' && seg.width > 0 ? seg.width : undefined
      const cost = len > 0 ? len : (width ?? 1)
      const edge: UnknownRecord = { from: String(seg.from), to: String(seg.to), cost }
      for (const key of ['kind', 'width', 'class', 'surface', 'access', 'centerline', 'sourceIds'] as const) {
        if (seg[key] !== undefined) edge[key] = seg[key]
      }
      return edge
    })
  }
  return copy
}

/** pack.json + campus.json → 编辑器与前端使用的 CampusData（世界坐标） */
export function mergePack(meta: unknown, geometry: unknown): CampusData {
  if (!isRecord(meta)) throw new PackValidationError('pack.json 必须是 JSON 对象')
  if (typeof meta.name !== 'string' || !meta.name.trim()) {
    throw new PackValidationError('pack.json name 必须是非空字符串')
  }
  const local = isRecord(geometry) ? geometry : {}
  const picked = pickKeys(local, GEOMETRY_KEYS)

  const merged: UnknownRecord = {
    ...picked,
    ...(local.zones !== undefined ? { zones: packZonesToEditorZones(local.zones) } : {}),
    ...(local.pois !== undefined ? { pois: packPoisToEditorPois(local.pois) } : {}),
    ...(local.roadNetwork !== undefined ? { roadNetwork: packRoadNetworkToEditor(local.roadNetwork) } : {}),
    trees: packTreesToPoints(Array.isArray(local.trees) ? local.trees : []),
    ...(typeof meta.id === 'string' ? { id: meta.id } : {}),
    name: meta.name,
    bounds: boundsToSize(meta.bounds),
  }
  return merged as unknown as CampusData
}

/** 编辑器数据 → { meta, geometry }（落盘到 pack.json + campus.json，保持 campus-pack/2 合法） */
export function splitPack(
  data: CampusData,
  currentMeta: UnknownRecord,
  currentGeometry: unknown,
): { meta: UnknownRecord; geometry: UnknownRecord } {
  const normalized = data as unknown as UnknownRecord

  const meta = pickKeys(currentMeta, META_KEYS)
  meta.name = normalized.name
  const fallbackSize = boundsToSize(currentMeta.bounds)
  const dataBounds = isRecord(normalized.bounds) ? normalized.bounds : undefined
  const width =
    typeof dataBounds?.width === 'number' && Number.isFinite(dataBounds.width) && dataBounds.width > 0
      ? dataBounds.width
      : fallbackSize.width
  const depth =
    typeof dataBounds?.depth === 'number' && Number.isFinite(dataBounds.depth) && dataBounds.depth > 0
      ? dataBounds.depth
      : fallbackSize.depth
  const currentBounds = currentMeta.bounds as { min: [number, number] }
  meta.bounds = {
    min: [currentBounds.min[0], currentBounds.min[1]],
    max: [currentBounds.min[0] + width, currentBounds.min[1] + depth],
  }

  const geometry = pickKeys(normalized, GEOMETRY_KEYS)
  if (Array.isArray(geometry.zones)) geometry.zones = editorZonesToPackZones(geometry.zones)
  if (Array.isArray(geometry.pois)) {
    geometry.pois = editorPoisToPackPois(
      geometry.pois,
      isRecord(currentGeometry) ? currentGeometry.pois : undefined,
    )
  }
  if (isRecord(geometry.roadNetwork)) {
    geometry.roadNetwork = editorRoadNetworkToPack(geometry.roadNetwork)
  }
  geometry.trees = pointsToPackTrees(
    normalized.trees ?? [],
    isRecord(currentGeometry) ? currentGeometry.trees : undefined,
  )
  return { meta, geometry }
}

/**
 * 保存前校验：室外结构校验（assertValidCampusData）+ 室内几何/门点/竖向交通校验。
 * 已通过拓扑校验的 roadNetwork 原样保留（与 tools/campus-store.ts 一致，避免丢掉无源道路记录的接驳段）。
 */
function validateAndNormalize(data: unknown): CampusData {
  try {
    assertValidCampusData(data)
  } catch (error) {
    throw new PackValidationError((error as Error).message)
  }
  const indoorErrors = collectIndoorValidationErrors(data as CampusData)
  if (indoorErrors.length > 0) {
    throw new PackValidationError(indoorErrors[0]!)
  }
  const normalized = normalizeCampusData(data as CampusData)
  if ((data as CampusData).roadNetwork !== undefined) {
    normalized.roadNetwork = (data as CampusData).roadNetwork!
  }
  return normalized
}

/** S13 导入预校验：与 writeCampus 共用同一条校验/归一化路径，不因为导入而放宽规则。 */
export function validateImportCampus(data: unknown): CampusData {
  return validateAndNormalize(data)
}

/** S13 导入 meta 校验：写进去的 pack 必须还能被 readMeta 读出来。 */
export function validateImportMeta(id: string, meta: unknown): void {
  assertPackId(id)
  if (!isRecord(meta)) throw new PackValidationError(`pack ${id} 的 meta 必须是 JSON 对象`)
  if (typeof meta.name !== 'string' || !meta.name.trim()) {
    throw new PackValidationError(`pack ${id} 的 meta.name 必须是非空字符串`)
  }
  boundsToSize(meta.bounds)
}

/**
 * 单进程写队列：避免并发写同一 pack 时半截文件被读到。
 * 按 pack id 串行，不做跨进程锁（部署按单进程设计）。
 */
class WriteQueue {
  private chains = new Map<string, Promise<unknown>>()

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.chains.get(key) ?? Promise.resolve()
    const next = previous.then(task, task)
    this.chains.set(
      key,
      next.catch(() => undefined),
    )
    return next
  }
}

async function atomicWriteJson(path: string, value: unknown): Promise<void> {
  const tmp = `${path}.tmp`
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(tmp, path)
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8')) as unknown
}

export interface FilePackStoreOptions {
  dataDir: string
  /** 种子包来源目录列表，启动时若 dataDir 里没有该 pack 就复制一份进来（不覆盖已有数据） */
  seedDirs?: string[]
}

/** 文件存储：`<dataDir>/<packId>/pack.json` + `<dataDir>/<packId>/campus.json` */
export class FilePackStore implements PackStore {
  private readonly dataDir: string
  private readonly seedDirs: string[]
  private readonly queue = new WriteQueue()

  constructor(options: FilePackStoreOptions) {
    this.dataDir = options.dataDir
    this.seedDirs = options.seedDirs ?? []
  }

  async ensureDataDir(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true })
  }

  /** 启动时把种子包导入 dataDir（已存在的 pack 不覆盖） */
  async seed(): Promise<string[]> {
    await this.ensureDataDir()
    const imported: string[] = []
    for (const seedDir of this.seedDirs) {
      let ids: string[]
      try {
        const entries = await readdir(seedDir, { withFileTypes: true })
        ids = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
      } catch {
        continue
      }
      for (const id of ids) {
        if (!PACK_ID_PATTERN.test(id)) continue
        const target = join(this.dataDir, id)
        try {
          await stat(join(target, 'pack.json'))
          continue // 已有，不动
        } catch {
          // 不存在，导入
        }
        let meta: unknown
        try {
          meta = await readJson(join(seedDir, id, 'pack.json'))
        } catch {
          continue
        }
        let geometry: unknown = null
        try {
          geometry = await readJson(join(seedDir, id, 'campus.json'))
        } catch {
          geometry = null
        }
        await mkdir(target, { recursive: true })
        await atomicWriteJson(join(target, 'pack.json'), meta)
        if (geometry !== null) await atomicWriteJson(join(target, 'campus.json'), geometry)
        imported.push(id)
      }
    }
    return imported
  }

  packDir(id: string): string {
    assertPackId(id)
    return join(this.dataDir, id)
  }

  async list(): Promise<PackSummary[]> {
    await this.ensureDataDir()
    const entries = await readdir(this.dataDir, { withFileTypes: true })
    const result: PackSummary[] = []
    for (const entry of entries) {
      if (!entry.isDirectory() || !PACK_ID_PATTERN.test(entry.name)) continue
      try {
        const meta = await this.readMeta(entry.name)
        const info = await stat(join(this.dataDir, entry.name, 'campus.json')).catch(() => null)
        const dirInfo = await stat(join(this.dataDir, entry.name)).catch(() => null)
        result.push({
          id: entry.name,
          name: typeof meta.name === 'string' ? meta.name : entry.name,
          updatedAt: info ? info.mtime.toISOString() : dirInfo ? dirInfo.mtime.toISOString() : null,
        })
      } catch {
        // 坏 pack 仍列出：导出与巡检能看到它，读取时按 PackValidationError 报错。
        const dirInfo = await stat(join(this.dataDir, entry.name)).catch(() => null)
        result.push({
          id: entry.name,
          name: entry.name,
          updatedAt: dirInfo ? dirInfo.mtime.toISOString() : null,
          broken: true,
        })
      }
    }
    return result.sort((a, b) => a.id.localeCompare(b.id))
  }

  async readMeta(id: string): Promise<UnknownRecord> {
    const dir = this.packDir(id)
    let meta: unknown
    try {
      meta = await readJson(join(dir, 'pack.json'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new PackNotFoundError(id)
      throw error
    }
    if (!isRecord(meta)) throw new PackValidationError('pack.json 必须是 JSON 对象')
    return meta
  }

  async readCampus(id: string): Promise<CampusData> {
    const meta = await this.readMeta(id)
    const snapshot = await this.readSnapshot(id)
    if (snapshot) return snapshot
    let geometry: unknown = null
    try {
      geometry = await readJson(join(this.packDir(id), 'campus.json'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        // 没有 campus.json 是允许的空包
      } else if (error instanceof SyntaxError) {
        throw new PackValidationError(`pack ${id} 的 campus.json 损坏：${error.message}`, { cause: error })
      } else if (error instanceof PackValidationError) {
        throw error
      } else {
        throw new PackValidationError(`pack ${id} 的 campus.json 读取失败：${(error as Error).message}`, { cause: error })
      }
    }
    return mergePack(meta, geometry)
  }

  private async readSnapshot(id: string): Promise<CampusData | null> {
    try {
      return await readJson(join(this.packDir(id), SNAPSHOT_FILE)) as CampusData
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      // 快照坏了就退回常规 pack 数据，不让它拖垮读取
      return null
    }
  }

  /** S13：原样写入导出包，snapshot.json 优先于 campus.json 被 readCampus 返回 */
  async writePackSnapshot(id: string, meta: Record<string, unknown>, campus: unknown): Promise<void> {
    assertPackId(id)
    if (!isRecord(meta)) throw new PackValidationError('pack.json 必须是 JSON 对象')
    await this.queue.run(id, async () => {
      const dir = this.packDir(id)
      await mkdir(dir, { recursive: true })
      let geometry: unknown = null
      try {
        geometry = splitPack(campus as CampusData, meta, null).geometry
      } catch {
        // 快照本身已经过校验；几何转换失败时只写 meta + snapshot，后续 PUT 会重建 campus.json
      }
      await atomicWriteJson(join(dir, 'pack.json'), meta)
      if (geometry !== null) await atomicWriteJson(join(dir, 'campus.json'), geometry)
      await atomicWriteJson(join(dir, SNAPSHOT_FILE), campus)
    })
  }

  async writeCampus(id: string, data: unknown, now = new Date().toISOString()): Promise<CampusData> {
    assertPackId(id)
    return this.queue.run(id, async () => {
      const validated = validateAndNormalize(data)
      const dir = this.packDir(id)
      const currentMeta = await this.readMeta(id)
      let currentGeometry: unknown = null
      try {
        currentGeometry = await readJson(join(dir, 'campus.json'))
      } catch {
        currentGeometry = null
      }
      const { meta, geometry } = splitPack(validated, currentMeta, currentGeometry)
      meta.id = id
      meta.updatedAt = now
      const merged = mergePack(meta, geometry)
      await atomicWriteJson(join(dir, 'campus.json'), geometry)
      await atomicWriteJson(join(dir, 'pack.json'), meta)
      // 导入快照只在回灌时有效；一旦本地编辑（PUT）就必须以新几何为准
      await rm(join(dir, SNAPSHOT_FILE), { force: true })
      return merged
    })
  }

  async writeMeta(id: string, meta: UnknownRecord): Promise<void> {
    assertPackId(id)
    await this.queue.run(id, async () => {
      if (!isRecord(meta)) throw new PackValidationError('pack.json 必须是 JSON 对象')
      const dir = this.packDir(id)
      await mkdir(dir, { recursive: true })
      await atomicWriteJson(join(dir, 'pack.json'), meta)
    })
  }
}

/** 内存存储：测试与 dev 加速用，与 FilePackStore 行为对齐 */
export class MemoryPackStore implements PackStore {
  private packs = new Map<string, { meta: UnknownRecord; geometry: unknown }>()
  private snapshots = new Map<string, unknown>()
  private updated = new Map<string, string>()
  private queue = new WriteQueue()

  /** `initial` 用编辑器形状（世界坐标）给种子，内部转换成 pack 形状存着，保证与 FilePackStore 同口径 */
  constructor(initial: Record<string, CampusData> = {}) {
    for (const [id, data] of Object.entries(initial)) {
      const currentMeta = {
        name: data.name ?? id,
        bounds: { min: [0, 0], max: [data.bounds?.width ?? 1, data.bounds?.depth ?? 1] },
      }
      const { meta, geometry } = splitPack(data, currentMeta, null)
      this.packs.set(id, { meta: { ...meta, id }, geometry })
    }
  }

  /** 从种子目录导入 pack（已存在的不覆盖），供 dev server 启动时装载真实校园数据 */
  async seed(seedDirs: string[]): Promise<string[]> {
    const imported: string[] = []
    for (const seedDir of seedDirs) {
      let ids: string[]
      try {
        const entries = await readdir(seedDir, { withFileTypes: true })
        ids = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
      } catch {
        continue
      }
      for (const id of ids) {
        if (!PACK_ID_PATTERN.test(id) || this.packs.has(id)) continue
        let meta: unknown
        try {
          meta = await readJson(join(seedDir, id, 'pack.json'))
        } catch {
          continue
        }
        if (!isRecord(meta)) continue
        let geometry: unknown = null
        try {
          geometry = await readJson(join(seedDir, id, 'campus.json'))
        } catch {
          geometry = null
        }
        this.packs.set(id, { meta: { ...meta, id }, geometry })
        imported.push(id)
      }
    }
    return imported
  }

  async list(): Promise<PackSummary[]> {
    return [...this.packs.keys()].sort().map((id) => {
      const entry = this.packs.get(id)!
      return {
        id,
        name: typeof entry.meta.name === 'string' ? (entry.meta.name as string) : id,
        updatedAt: this.updated.get(id) ?? null,
      }
    })
  }

  async readMeta(id: string): Promise<UnknownRecord> {
    const entry = this.packs.get(id)
    if (!entry) throw new PackNotFoundError(id)
    return { ...entry.meta }
  }

  async readCampus(id: string): Promise<CampusData> {
    const entry = this.packs.get(id)
    if (!entry) throw new PackNotFoundError(id)
    const snapshot = this.snapshots.get(id)
    if (snapshot) return snapshot as unknown as CampusData
    return mergePack(entry.meta, entry.geometry)
  }

  async writePackSnapshot(id: string, meta: Record<string, unknown>, campus: unknown): Promise<void> {
    assertPackId(id)
    if (!isRecord(meta)) throw new PackValidationError('pack.json 必须是 JSON 对象')
    await this.queue.run(id, async () => {
      let geometry: unknown = null
      try {
        geometry = splitPack(campus as CampusData, meta, null).geometry
      } catch {
        geometry = null
      }
      this.packs.set(id, { meta: { ...meta, id }, geometry })
      this.snapshots.set(id, campus)
    })
  }

  async writeCampus(id: string, data: unknown, now = new Date().toISOString()): Promise<CampusData> {
    assertPackId(id)
    return this.queue.run(id, async () => {
      const validated = validateAndNormalize(data)
      const current = this.packs.get(id)
      const currentMeta: UnknownRecord = current?.meta ?? {
        name: validated.name ?? id,
        bounds: { min: [0, 0], max: [validated.bounds?.width ?? 1, validated.bounds?.depth ?? 1] },
      }
      const { meta, geometry } = splitPack(validated, currentMeta, current?.geometry)
      meta.id = id
      meta.updatedAt = now
      this.packs.set(id, { meta, geometry })
      this.snapshots.delete(id)
      this.updated.set(id, now)
      return mergePack(meta, geometry)
    })
  }

  async writeMeta(id: string, meta: UnknownRecord): Promise<void> {
    assertPackId(id)
    await this.queue.run(id, async () => {
      if (!isRecord(meta)) throw new PackValidationError('pack.json 必须是 JSON 对象')
      const current = this.packs.get(id)
      this.packs.set(id, { meta, geometry: current?.geometry ?? null })
    })
  }
}
