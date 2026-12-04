// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { CampusData, MapDataset } from '../src/data/campusData.ts'
import { FilePackStore } from '../packages/campus-pack-store/src/index.ts'
import { createPackApi } from '../packages/campus-pack-store/src/api.ts'
import { addConnector, findConnector, listConnectors } from '../src/editor/connectorOps.ts'
import { addDoor, moveDoor } from '../src/editor/roomOps.ts'

/**
 * s15b 端到端：编辑器改出来的室内数据（房间多边形 / 门点 / 竖向交通）
 * 经 /api/export 落盘、再经 /api/import 读回后，逐位一致。
 *
 * 数据层各自的 pack 往返用例已经有了（connector-ops / room-doors），
 * 这里补的是跨 API 边界那一段 —— 也就是自托管部署真正走的那条路。
 */

const created: string[] = []

afterEach(async () => {
  await Promise.all(created.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 's15b-rt-'))
  created.push(dir)
  return dir
}

interface FakeResult {
  status: number
  body: string
}

/**
 * 用 createPackApi 走完整路由 —— 跟自托管服务真正用的入口一致。
 * 手搓 IncomingMessage 容易漏字段（options 会被当成 req 吞掉），这里统一走 handle(req, res)。
 */
function makeApi(dataDir: string, overrides: Record<string, unknown> = {}) {
  const store = new FilePackStore({ dataDir })
  const api = createPackApi({ store, version: 'v1', token: 't', ...overrides })
  return async (init: {
    url: string
    method?: string
    headers?: Record<string, string>
    rawBody?: string
  }): Promise<FakeResult> => {
    const result: FakeResult = { status: 0, body: '' }
    const res = {
      writeHead(code: number) { result.status = code; return res },
      setHeader() { return res },
      getHeader() { return undefined },
      end(chunk?: string) { result.body = chunk ?? ''; return res },
    }
    const method = init.method ?? 'GET'
    const req = Object.assign(Readable.from(init.rawBody ? [Buffer.from(init.rawBody)] : []), {
      url: init.url,
      method,
      headers: init.headers ?? {},
    })
    await api.handle(req as never, res as never)
    return result
  }
}

/** 编辑器里能改出来的最小楼：两层、一个房间多边形、一个门点、一条竖向交通。 */
function editedData(): MapDataset {
  return {
    name: 'roundtrip',
    bounds: { width: 100, depth: 100 },
    zones: [],
    buildings: [
      {
        id: 'lib',
        name: '图书馆',
        category: 'academic',
        position: [0, 0],
        size: [40, 20],
        height: 20,
        floors: [
          {
            level: 1,
            rooms: [
              {
                id: 'lib-101',
                name: '阅览室',
                polygon: [[2, 2], [18, 2], [18, 12], [2, 12]],
              },
            ],
            portals: [],
          },
          { level: 2, rooms: [], portals: [] },
        ],
      },
    ],
    roads: [],
    roadNetwork: { nodes: [], segments: [] },
    pois: [],
    waters: [],
    fields: [],
    trees: [],
  } as unknown as MapDataset
}

function snapshot(data: CampusData | MapDataset) {
  const buildings = data.buildings as Array<{
    id: string
    floors?: Array<{
      level: number
      rooms?: Array<{ id?: string; polygon?: number[][] }>
      portals?: Array<{ id: string; kind: string; at: [number, number]; to?: string | null }>
    }>
  }>
  return {
    rooms: buildings[0]?.floors?.[0]?.rooms?.map((room) => ({ id: room.id, polygon: room.polygon })),
    portals: buildings[0]?.floors?.[0]?.portals?.map((p) => ({ id: p.id, kind: p.kind, at: p.at, to: p.to })),
    connectors: listConnectors(data as CampusData).map((c) => ({
      id: c.id,
      kind: c.kind,
      from: c.from,
      to: c.to,
    })),
  }
}

describe('s15b 室内编辑跨 API 边界往返', () => {
  it('房间多边形 / 门点 / 竖向交通经 export→import 后逐位一致', async () => {
    const data = editedData()
    const floor = (data.buildings[0] as unknown as { floors: Array<{ portals: unknown[]; rooms: Array<{ polygon: number[][] }> }> }).floors[0]

    // 编辑器里做的三件事
    addDoor(data as CampusData, 'lib', 1, {
      id: 'lib-101-door',
      kind: 'door',
      at: [10, 2],
      to: 'lib-101',
    })
    addConnector(data as CampusData, {
      id: 'lib-stairs-1',
      kind: 'stairs',
      from: { building: 'lib', level: 1 },
      to: { building: 'lib', level: 2 },
    })
    // 拖动顶点：改了 polygon 的一个角
    const room = (floor as unknown as { rooms: Array<{ polygon: number[][] }> }).rooms[0]
    room.polygon[2] = [20, 12]
    moveDoor(data as CampusData, 'lib', 1, 'lib-101-door', [11, 3])

    const before = snapshot(data as CampusData)
    expect(before.rooms?.[0]?.polygon).toContainEqual([20, 12])
    expect(before.portals).toHaveLength(1)
    expect(before.connectors).toHaveLength(1)

    // 编辑器产物 → 静态 pack
    // 走真实链路：写盘 → GET /api/export → POST /api/import 到另一个 store → 读回
    const srcDir = await tempDir()
    const srcStore = new FilePackStore({ dataDir: srcDir })
    await srcStore.writeMeta('rt', {
      name: 'roundtrip',
      bounds: { min: [0, 0], max: [100, 100] },
      updatedAt: new Date().toISOString(),
    })
    await srcStore.writeCampus('rt', data)
    const auth = { 'content-type': 'application/json', 'x-api-token': 't' }
    const srcCall = makeApi(srcDir, { defaultPackId: 'rt' })

    const exported = await srcCall({ url: '/api/export', headers: auth })
    expect(exported.status).toBe(200)
    const exportBody = JSON.parse(exported.body) as { packs?: Record<string, unknown> }
    expect(Object.keys(exportBody.packs ?? {})).toContain('rt')

    // 回灌到干净的 store：这一步就是「换台机器恢复」的真实路径
    const dstDir = await tempDir()
    const dstCall = makeApi(dstDir, { defaultPackId: 'rt' })
    const imported = await dstCall({
      url: '/api/import',
      method: 'POST',
      headers: auth,
      rawBody: exported.body,
    })
    expect(imported.status).toBeLessThan(300)
    expect(JSON.parse(imported.body)).toMatchObject({ imported: ['rt'] })

    const readBack = await dstCall({ url: '/api/campus/rt', headers: auth })
    expect(readBack.status).toBe(200)
    const back = JSON.parse(readBack.body) as CampusData
    const after = snapshot(back)

    expect(after).toEqual(before)
    // 抽查具体值，别只靠整体相等把空数据也判过
    expect(after.portals?.[0]).toEqual({ id: 'lib-101-door', kind: 'door', at: [11, 3], to: 'lib-101' })
    expect(findConnector(back, 'lib-stairs-1')?.to).toEqual({ building: 'lib', level: 2 })
    expect(after.rooms?.[0]?.polygon).toEqual([[2, 2], [18, 2], [20, 12], [2, 12]])
  })
})
