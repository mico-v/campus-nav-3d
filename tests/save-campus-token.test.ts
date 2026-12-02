// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultCampusData } from '../src/data/campusData.ts'
import { saveCampus } from '../src/editor/api.ts'
import { setApiToken } from '../src/data/apiClient.ts'

function memoryStorage(): Storage {
  const values = new Map<string, string>()
  return {
    get length() { return values.size },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key) },
    setItem: (key, value) => { values.set(key, value) },
  }
}

let store: Storage
let originalLocalStorage: PropertyDescriptor | undefined

beforeEach(() => {
  store = memoryStorage()
  originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store })
  vi.stubEnv('VITE_API_TOKEN', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  store.clear()
  if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('saveCampus 令牌前置检查', () => {
  const data = createDefaultCampusData()

  it('后端 writable 且本地无 token：不发请求，给可读提示', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(saveCampus(data, true)).rejects.toThrow(/未填令牌.*请到建模页「写权限令牌」入口填写/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('本地有 token：正常发出写请求', async () => {
    setApiToken('runtime-secret')
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse(200, { ok: true, backupPath: null }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await saveCampus(data, true)

    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer runtime-secret')
  })

  it('401（填错 token）：文案含令牌不匹配并指路到入口', async () => {
    setApiToken('wrong')
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401, { error: 'token 无效' })))

    await expect(saveCampus(data, true)).rejects.toThrow(/令牌不匹配.*请到建模页「写权限令牌」入口填写/)
  })

  it('503（服务端没开写权限）：保留原有文案，不指路到本地令牌', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(503, { error: '写接口未启用：服务端未配置 API_TOKEN' })))

    await expect(saveCampus(data, false)).rejects.toThrow('写接口未启用：服务端未配置 API_TOKEN')
  })
})
