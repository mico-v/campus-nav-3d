/**
 * 竖向交通（楼梯 / 电梯 / 坡道）的编辑操作：纯数据变换，由 store.mutate 包一层 undo。
 *
 * 现状：`FloorConnector` 早就进了 pack schema，校验（campusValidation）也查它，
 * 但编辑器里只能看不能改 —— 建模页的连接表是只读的。这里补上增删改，
 * 让「校验通过能存进 pack」这条链在竖向交通上也成立。
 */
import type { CampusData } from '../data/campusData.ts'
import type { FloorConnector, FloorConnectorKind } from '../data/pack-schema.ts'

export const CONNECTOR_KINDS: readonly FloorConnectorKind[] = ['stairs', 'elevator', 'ramp']

export interface ConnectorIssue {
  level: 'error' | 'warning'
  code:
    | 'duplicate-id'
    | 'empty-id'
    | 'bad-id'
    | 'bad-kind'
    | 'same-endpoint'
    | 'unknown-building'
    | 'unknown-level'
    | 'unreachable-floor'
  message: string
  connectorId?: string
}

/** 包内唯一 id：小写 slug，允许数字与连字符 */
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

type ConnectorHost = CampusData & { connectors?: FloorConnector[] }

function hostList(data: CampusData): FloorConnector[] {
  const host = data as ConnectorHost
  if (!Array.isArray(host.connectors)) host.connectors = []
  return host.connectors
}

export function listConnectors(data: CampusData): FloorConnector[] {
  return hostList(data)
}

export function findConnector(data: CampusData, id: string): FloorConnector | undefined {
  return hostList(data).find((connector) => connector.id === id)
}

/** 新增一条竖向连接；id 重复或不合规时返回 null（不写脏数据） */
export function addConnector(
  data: CampusData,
  input: {
    id: string
    kind: string
    from: { building: string; level: number }
    to: { building: string; level: number }
  },
): FloorConnector | null {
  const id = input.id.trim()
  if (!ID_PATTERN.test(id)) return null
  const list = hostList(data)
  if (list.some((connector) => connector.id === id)) return null
  if (!CONNECTOR_KINDS.includes(input.kind as FloorConnectorKind)) return null
  const connector: FloorConnector = {
    id,
    kind: input.kind as FloorConnectorKind,
    from: { building: input.from.building, level: input.from.level },
    to: { building: input.to.building, level: input.to.level },
  }
  list.push(connector)
  return connector
}

/** 改一条连接（kind / 两端）。id 不允许改，改 id 请删掉重建 */
export function updateConnector(
  data: CampusData,
  id: string,
  patch: {
    kind?: string
    from?: { building: string; level: number }
    to?: { building: string; level: number }
  },
): boolean {
  const connector = findConnector(data, id)
  if (!connector) return false
  if (patch.kind !== undefined) {
    if (!CONNECTOR_KINDS.includes(patch.kind as FloorConnectorKind)) return false
    connector.kind = patch.kind as FloorConnectorKind
  }
  if (patch.from) connector.from = { building: patch.from.building, level: patch.from.level }
  if (patch.to) connector.to = { building: patch.to.building, level: patch.to.level }
  return true
}

export function deleteConnector(data: CampusData, id: string): boolean {
  const list = hostList(data)
  const index = list.findIndex((connector) => connector.id === id)
  if (index < 0) return false
  list.splice(index, 1)
  return true
}

/** 竖向交通校验：id 合规且唯一、kind 合法、两端都存在（楼 + 层）、两端不能是同一处 */
export function validateConnectors(data: CampusData): ConnectorIssue[] {
  const issues: ConnectorIssue[] = []
  const seen = new Set<string>()
  const buildings = new Map(data.buildings.map((building) => [building.id, building]))

  for (const connector of listConnectors(data)) {
    const push = (code: ConnectorIssue['code'], level: ConnectorIssue['level'], message: string) =>
      issues.push({ code, level, message, connectorId: connector.id })

    if (!connector.id) {
      push('empty-id', 'error', '竖向连接缺少 id')
    } else if (!ID_PATTERN.test(connector.id)) {
      push('bad-id', 'error', `竖向连接 id 不合规（要小写 slug）：${connector.id}`)
    } else if (seen.has(connector.id)) {
      push('duplicate-id', 'error', `竖向连接 id 重复：${connector.id}`)
    }
    if (connector.id) seen.add(connector.id)

    if (!CONNECTOR_KINDS.includes(connector.kind)) {
      push('bad-kind', 'error', `竖向连接 ${connector.id} 类型不合法：${String(connector.kind)}（只能 stairs / elevator / ramp）`)
    }

    const samePlace =
      connector.from.building === connector.to.building && connector.from.level === connector.to.level
    if (samePlace) {
      push('same-endpoint', 'error', `竖向连接 ${connector.id} 两端是同一层，没有连接任何楼层`)
    }

    for (const [side, endpoint] of [
      ['from', connector.from],
      ['to', connector.to],
    ] as const) {
      const building = buildings.get(endpoint.building)
      if (!building) {
        push('unknown-building', 'error', `竖向连接 ${connector.id} 的 ${side} 指向不存在的楼：${endpoint.building}`)
        continue
      }
      const floors = building.floors ?? []
      if (floors.length === 0) {
        push('unreachable-floor', 'warning', `竖向连接 ${connector.id} 的 ${side} 所在楼 ${building.id} 还没有楼层数据`)
        continue
      }
      if (!floors.some((floor) => floor.level === endpoint.level)) {
        push(
          'unknown-level',
          'error',
          `竖向连接 ${connector.id} 的 ${side} 指向 ${building.id} 不存在的层 ${endpoint.level}`,
        )
      }
    }
  }
  return issues
}
