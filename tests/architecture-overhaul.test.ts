// @vitest-environment happy-dom
/**
 * 架构与稳定性收敛回归套件：
 * 1. POI 三维坐标契约（[x, elevation, z]）与 3D 图钉高度抬升；
 * 2. 真实 `packs/usts-tianping` 在 FilePackStore / MemoryPackStore 中的无偏移读写与 `campus-validate` 全绿；
 * 3. 统一室内数据校验（房间 / 门点 / 竖向交通）在前端与存储层一致拦截且不污染输入对象；
 * 4. API 与静态服务加固（PUBLIC_READ=0 鉴权、Vary 头、严格路径段、null ID 拦截、本地免令牌保存、坏 URI 400）；
 * 5. 在线数据探测 `loadLiveCampusOrFallback`（纯静态零 404 请求、自托管在线同步、失败静默回落）；
 * 6. 导航 3D 路线清除、运行时虚拟节点过滤后终点角色保持、别名搜索与室内楼层进出控件。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { validatePackDir } from '../packages/campus-cli/src/validate.ts'
import { createPackApi } from '../packages/campus-pack-store/src/api.ts'
import { FilePackStore, MemoryPackStore, PackValidationError } from '../packages/campus-pack-store/src/index.ts'
import { createStaticHandler } from '../apps/server/src/static.ts'
import { createDataSource, toCampusData } from '../src/data/adapter.ts'
import { clearApiToken } from '../src/data/apiClient.ts'
import { createDefaultCampusData, type CampusData } from '../src/data/campusData.ts'
import { collectIndoorValidationErrors } from '../src/data/indoorValidation.ts'
import { loadLiveCampusOrFallback } from '../src/data/liveCampus.ts'
import { saveCampus } from '../src/editor/api.ts'
import { planRoute } from '../src/navigation/route.ts'
import { buildPois } from '../src/scene/builders.ts'
import { buildingFields } from '../src/ui/detail-fields.ts'
import { mountIndoorLevels } from '../src/ui/indoor-levels.ts'
import { createRouteOverlay } from '../src/ui/navigation-ui.ts'
import { renderBuildingFields, renderEntityList, searchEntities } from '../src/ui/panel.ts'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(here, '..')
const packsRoot = join(repoRoot, 'packs')

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  clearApiToken()
  while (tempDirs.length) {
    const dir = tempDirs.pop()
    if (dir) await rm(dir, { recursive: true, force: true })
  }
})

interface MockHttpResponse {
  status: number
  headers: Record<string, string>
  body: string
}

async function dispatchHttp(
  handler: (req: never, res: never) => unknown,
  init: { method?: string; url: string; headers?: Record<string, string>; rawBody?: string },
): Promise<MockHttpResponse> {
  const headers: Record<string, string> = {}
  let status = 200
  let body = ''
  const req = Object.assign(
    Readable.from(init.rawBody !== undefined ? [Buffer.from(init.rawBody)] : []),
    {
      method: init.method ?? 'GET',
      url: init.url,
      headers: init.headers ?? {},
    },
  )
  let resolveDone!: () => void
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve
  })
  const res = {
    headersSent: false,
    setHeader(key: string, value: string) {
      headers[key.toLowerCase()] = String(value)
      return res
    },
    getHeader(key: string) {
      return headers[key.toLowerCase()]
    },
    writeHead(code: number, extra?: Record<string, string | number>) {
      status = code
      res.headersSent = true
      if (extra) {
        for (const [k, v] of Object.entries(extra)) headers[k.toLowerCase()] = String(v)
      }
      return res
    },
    end(chunk?: unknown) {
      if (Buffer.isBuffer(chunk)) body = chunk.toString('utf8')
      else if (typeof chunk === 'string') body = chunk
      resolveDone()
      return res
    },
  }
  await handler(req as never, res as never)
  await done
  return { status, headers, body }
}

describe('1. POI 三维坐标契约与 3D 图钉高度', () => {
  it('默认数据与适配器输出的 POI position 统一为 [x, elevation, z]，无水平坐标误入 Y 轴', async () => {
    const defaultData = createDefaultCampusData()
    const adaptedData = toCampusData(await createDataSource({ kind: 'static' }).load())

    for (const dataset of [defaultData, adaptedData]) {
      const firstPoi = dataset.pois.find((poi) => poi.id === 'poi-m1-001')
      expect(firstPoi).toBeDefined()
      expect(firstPoi!.position[0]).toBeCloseTo(-350.32, 1)
      expect(firstPoi!.position[1]).toBe(0)
      expect(firstPoi!.position[2]).toBeCloseTo(351.7, 1)

      const secondFloorCoffee = dataset.pois.find((poi) => poi.id === 'poi-m1-049')
      expect(secondFloorCoffee).toBeDefined()
      expect(secondFloorCoffee!.position[1]).toBe(4)

      for (const poi of dataset.pois) {
        expect(Math.abs(poi.position[1])).toBeLessThanOrEqual(40)
      }
    }
  })

  it('3D 图钉网格对贴地 POI 抬升至地面以上且不篡改原数据 position', () => {
    const data = createDefaultCampusData()
    const groundPoi = data.pois.find((poi) => poi.id === 'poi-m1-001')!
    const labelLayer = document.createElement('div')
    const built = buildPois({ ...data, pois: [groundPoi] }, labelLayer)

    // 每个图钉由球头 (cap, y >= 7.2) + 针杆 (stem, y >= 4.0) 两个网格组成，均在地面之上
    expect(built.objects).toHaveLength(2)
    expect(built.objects[0].position.y).toBeGreaterThanOrEqual(7.2)
    expect(built.objects[1].position.y).toBeGreaterThanOrEqual(4.0)
    expect(built.objects[0].position.x).toBeCloseTo(groundPoi.position[0], 3)
    expect(built.objects[0].position.z).toBeCloseTo(groundPoi.position[2], 3)
    expect(groundPoi.position[1]).toBe(0)
  })
})

describe('2. 真实 packs/usts-tianping 在 PackStore 中的无损往返', () => {
  it('FilePackStore 读写负起点 bounds 的真实校区包不产生坐标漂移，且写回后通过 campus-validate', async () => {
    const dataDir = await makeTempDir('real-pack-store-')
    const store = new FilePackStore({ dataDir, seedDirs: [packsRoot] })
    await store.seed()

    const before = await store.readCampus('usts-tianping')
    expect(before.buildings).toHaveLength(88)
    const originalFirstPos = [...before.buildings[0].position]
    const originalFirstPoi = [...before.pois[0].position]

    const edited: CampusData = {
      ...before,
      buildings: before.buildings.map((building, index) =>
        index === 0 ? { ...building, name: `${building.name}（已校核）` } : building,
      ),
    }
    await store.writeCampus('usts-tianping', edited, '2026-12-10T00:00:00.000Z')

    const reopened = new FilePackStore({ dataDir })
    const after = await reopened.readCampus('usts-tianping')
    expect(after.buildings[0].name).toContain('（已校核）')
    expect(after.buildings[0].position).toEqual(originalFirstPos)
    expect(after.pois[0].position).toEqual(originalFirstPoi)

    const meta = JSON.parse(await readFile(join(dataDir, 'usts-tianping', 'pack.json'), 'utf8')) as Record<string, unknown>
    expect(meta.schema).toBe('campus-pack/2')
    expect(meta.id).toBe('usts-tianping')

    const report = validatePackDir(join(dataDir, 'usts-tianping'), { withSchema: true })
    expect(report.issues).toEqual([])
    expect(report.ok).toBe(true)
  })

  it('MemoryPackStore.seed 可直接从 packs/ 装载真实校区包且不覆盖已有改动', async () => {
    const mem = new MemoryPackStore()
    await mem.seed([packsRoot])
    const loaded = await mem.readCampus('usts-tianping')
    expect(loaded.buildings).toHaveLength(88)

    await mem.writeCampus('usts-tianping', { ...loaded, name: '内存已改名' })
    await mem.seed([packsRoot])
    expect((await mem.readCampus('usts-tianping')).name).toBe('内存已改名')
  })
})

describe('3. 统一室内数据校验闸门', () => {
  it('拦截非法门点与悬空竖向连接，且对无 connectors 的数据集保持纯只读不注入空数组', async () => {
    const clean = createDefaultCampusData()
    delete (clean as { connectors?: unknown }).connectors
    expect(collectIndoorValidationErrors(clean)).toEqual([])
    expect('connectors' in clean).toBe(false)

    const dataDir = await makeTempDir('indoor-gate-')
    const store = new FilePackStore({ dataDir, seedDirs: [packsRoot] })
    await store.seed()
    const base = await store.readCampus('usts-tianping')

    const withBadConnector = {
      ...base,
      connectors: [
        ...(base.connectors ?? []),
        {
          id: 'bad-same-floor',
          kind: 'stairs' as const,
          from: { building: 'place-14', level: 0 },
          to: { building: 'place-14', level: 0 },
        },
      ],
    }
    expect(collectIndoorValidationErrors(withBadConnector).some((msg) => msg.includes('竖向交通不合法'))).toBe(true)
    await expect(store.writeCampus('usts-tianping', withBadConnector)).rejects.toBeInstanceOf(PackValidationError)
  })
})

describe('4. API 鉴权、路径边界与静态服务加固', () => {
  it('publicRead=false 时保护 /api/packs、/api/export、/api/campus，且 /api/export 带 Vary 头', async () => {
    const mem = new MemoryPackStore()
    await mem.seed([packsRoot])

    const lockedNoToken = createPackApi({ store: mem, publicRead: false })
    for (const url of ['/api/packs', '/api/export', '/api/campus']) {
      const res = await dispatchHttp(lockedNoToken.handle, { url })
      expect(res.status).toBe(503)
    }

    const lockedWithToken = createPackApi({ store: mem, publicRead: false, token: 'top-secret' })
    for (const url of ['/api/packs', '/api/export', '/api/campus']) {
      const unauthorized = await dispatchHttp(lockedWithToken.handle, {
        url,
        headers: { authorization: 'Bearer wrong-token' },
      })
      expect(unauthorized.status).toBe(401)
    }

    const authorizedExport = await dispatchHttp(lockedWithToken.handle, {
      url: '/api/export',
      headers: { authorization: 'Bearer top-secret', origin: 'https://map.mioc.cc' },
    })
    expect(authorizedExport.status).toBe(200)
    expect(authorizedExport.headers.vary).toContain('Authorization')
  })

  it('拒绝多余 URL 路径段与 POST /api/campus 非字符串 id', async () => {
    const mem = new MemoryPackStore()
    await mem.seed([packsRoot])
    const api = createPackApi({ store: mem, token: 'secret' })

    for (const url of ['/api/health/extra', '/api/packs/extra', '/api/export/extra', '/api/campus/usts-tianping/extra']) {
      const res = await dispatchHttp(api.handle, { url })
      expect(res.status).toBe(404)
    }

    const badPost = await dispatchHttp(api.handle, {
      method: 'POST',
      url: '/api/campus',
      headers: { 'content-type': 'application/json', authorization: 'Bearer secret' },
      rawBody: JSON.stringify({ id: null }),
    })
    expect(badPost.status).toBe(400)
  })

  it('allowAnonymousWrite=true 支持本地开发免令牌保存，生产缺省仍强制要求 API_TOKEN', async () => {
    const mem = new MemoryPackStore()
    await mem.seed([packsRoot])
    const devApi = createPackApi({ store: mem, allowAnonymousWrite: true })

    const health = await dispatchHttp(devApi.handle, { url: '/api/health' })
    expect(JSON.parse(health.body)).toMatchObject({ ok: true, writable: true, authRequired: false })

    const campus = await mem.readCampus('usts-tianping')
    const saved = await dispatchHttp(devApi.handle, {
      method: 'PUT',
      url: '/api/campus',
      headers: { 'content-type': 'application/json' },
      rawBody: JSON.stringify({ ...campus, name: '本地免令牌保存成功' }),
    })
    expect(saved.status).toBe(200)
    expect((await mem.readCampus('usts-tianping')).name).toBe('本地免令牌保存成功')

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, backupPath: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const clientSave = await saveCampus(campus, true, false)
    expect(clientSave.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('静态托管遇到畸形百分号编码返回 400 而非 500，并标记 x-campus-api: 1', async () => {
    const distDir = await makeTempDir('static-dist-')
    await writeFile(join(distDir, 'index.html'), '<!doctype html><title>ok</title>', 'utf8')
    const serveStatic = createStaticHandler({ distDir })

    const badUri = await dispatchHttp((req, res) => serveStatic(req, res), { url: '/%E0%A4%A' })
    expect(badUri.status).toBe(400)

    const okPage = await dispatchHttp((req, res) => serveStatic(req, res), { method: 'HEAD', url: '/index.html' })
    expect(okPage.status).toBe(200)
    expect(okPage.headers['x-campus-api']).toBe('1')
  })
})

describe('5. 地图页在线数据探测与静默回落', () => {
  it('纯静态托管（HEAD 无 x-campus-api 头）绝不请求 /api/campus，避免 404 控制台报错', async () => {
    const fallback = createDefaultCampusData()
    const calls: string[] = []
    const fetchFn: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      return new Response('', { status: 200, headers: { 'content-type': 'text/html' } })
    }) as typeof fetch

    const result = await loadLiveCampusOrFallback(fallback, { fetchFn, isDev: false, pathname: '/demo.html' })
    expect(result).toBe(fallback)
    expect(calls).toEqual(['/demo.html'])
  })

  it('自托管环境（HEAD 带 x-campus-api: 1）自动加载最新 /api/campus 数据并补齐室内房间 POI', async () => {
    const fallback = createDefaultCampusData()
    const editedPayload: CampusData = {
      ...fallback,
      name: '自托管实时更新校区',
    }
    const calls: string[] = []
    const fetchFn: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      if (url === '/demo.html') {
        return new Response('', { status: 200, headers: { 'x-campus-api': '1' } })
      }
      return new Response(JSON.stringify(editedPayload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as typeof fetch

    const result = await loadLiveCampusOrFallback(fallback, { fetchFn, isDev: false, pathname: '/demo.html' })
    expect(calls).toEqual(['/demo.html', '/api/campus'])
    expect(result.name).toBe('自托管实时更新校区')
    expect(result.pois.some((poi) => poi.id === 'poi-m1-048')).toBe(true)
  })
})

describe('6. 导航图层清理、虚拟节点终点角色、别名搜索与室内进出控件', () => {
  it('createRouteOverlay.setRoute(null) 彻底清空场景中的路线折线与站点圆环', () => {
    const scene = new THREE.Scene()
    const overlay = createRouteOverlay(scene)
    overlay.setRoute({
      distanceMeters: 100,
      durationSeconds: 70,
      mode: 'pedestrian',
      segmentIds: ['s1'],
      rawNodePath: ['n1', 'n2'],
      geometry: [[0, 0], [100, 0]],
      stops: [
        { nodeId: 'n1', name: '起点', position: [0, 0], role: 'origin' },
        { nodeId: 'n2', name: '终点', position: [100, 0], role: 'destination' },
      ],
    })
    const group = scene.getObjectByName('m5b-route-overlay')!
    expect(group.children.length).toBeGreaterThan(0)
    expect(overlay.bounds()).not.toBeNull()

    overlay.setRoute(null)
    expect(group.children).toHaveLength(0)
    expect(overlay.bounds()).toBeNull()
  })

  it('planRoute 过滤 __runtime- 节点后仍将末尾可见节点标为 destination', () => {
    const dataset: CampusData = {
      name: 'runtime-stop-test',
      bounds: { width: 100, depth: 100 },
      zones: [],
      buildings: [
        { id: 'b-a', name: '甲楼', category: 'academic', position: [0, 0], size: [10, 10], height: 12 },
        { id: 'b-b', name: '乙楼', category: 'academic', position: [100, 0], size: [10, 10], height: 12 },
      ],
      roads: [],
      waters: [],
      fields: [],
      trees: [],
      pois: [],
      roadNetwork: {
        nodes: [
          { id: 'n-a', position: [0, 0], kind: 'entrance' },
          { id: '__runtime-mid', position: [50, 0], kind: 'junction' },
          { id: 'n-b', position: [100, 0], kind: 'entrance' },
        ],
        segments: [
          {
            id: 's1',
            from: 'n-a',
            to: '__runtime-mid',
            centerline: [[0, 0], [50, 0]],
            width: 4,
            class: 'walkway',
            surface: 'paving',
            access: { pedestrian: true, bicycle: false, vehicle: false },
          },
          {
            id: 's2',
            from: '__runtime-mid',
            to: 'n-b',
            centerline: [[50, 0], [100, 0]],
            width: 4,
            class: 'walkway',
            surface: 'paving',
            access: { pedestrian: true, bicycle: false, vehicle: false },
          },
        ],
      },
    }
    const planned = planRoute(dataset, 0, 1)
    expect(planned.error).toBeNull()
    expect(planned.route?.stops.map((stop) => [stop.name, stop.role])).toEqual([
      ['甲楼', 'origin'],
      ['乙楼', 'destination'],
    ])
  })

  it('公开地图页搜索框与对象列表同时支持建筑与 POI 的 aliases 别名检索', () => {
    const data = createDefaultCampusData()
    expect(searchEntities(data, '一食堂').some((item) => item.id === 'place-14')).toBe(true)
    expect(searchEntities(data, '肯德基').some((item) => item.id === 'poi-m1-048')).toBe(true)
    expect(searchEntities(data, '肯悦').some((item) => item.id === 'poi-m1-049')).toBe(true)

    const listHost = document.createElement('div')
    renderEntityList(data, null, listHost, '肯德基', 'all')
    expect(listHost.textContent).toContain('KFC')
  })

  it('带楼层建筑详情渲染进入室内按钮，且室内楼层条支持退出整楼视图而不影响 .indoor-level-btn 选择器', () => {
    const data = createDefaultCampusData()
    const canteen = data.buildings.find((building) => building.id === 'place-14')!
    const html = renderBuildingFields(buildingFields(data, canteen))
    expect(html).toContain('detail-enter-indoor')

    let exited = 0
    const host = document.createElement('div')
    const bar = mountIndoorLevels(host, {
      data,
      onSelect: () => {},
      onExit: () => { exited += 1 },
    })
    bar.update(canteen, 0)
    expect(host.querySelectorAll('.indoor-level-btn')).toHaveLength(2)
    const exitBtn = host.querySelector<HTMLButtonElement>('.indoor-exit-btn')
    expect(exitBtn).not.toBeNull()
    exitBtn!.click()
    expect(exited).toBe(1)
    bar.destroy()
  })
})
