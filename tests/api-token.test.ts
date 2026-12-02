// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  API_TOKEN_STORAGE_KEY,
  apiToken,
  apiTokenSource,
  authHeaders,
  clearApiToken,
  setApiToken,
} from '../src/data/apiClient.ts'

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
})

afterEach(() => {
  vi.unstubAllEnvs()
  store.clear()
  if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

describe('apiToken 解析顺序', () => {
  it('默认（无 env、无本地值）返回空串，写请求头也为空', () => {
    vi.stubEnv('VITE_API_TOKEN', '')

    expect(apiToken()).toBe('')
    expect(apiTokenSource()).toBe('none')
    expect(authHeaders('POST')).toEqual({})
    expect(authHeaders('PUT')).toEqual({})
    expect(authHeaders('DELETE')).toEqual({})
  })

  it('运行时 token 进入写请求头，GET 仍为空', () => {
    vi.stubEnv('VITE_API_TOKEN', '')
    setApiToken('  runtime-secret  ')

    expect(apiToken()).toBe('runtime-secret')
    expect(apiTokenSource()).toBe('runtime')
    expect(store.getItem(API_TOKEN_STORAGE_KEY)).toBe('runtime-secret')
    expect(authHeaders('POST')).toEqual({ Authorization: 'Bearer runtime-secret' })
    expect(authHeaders('PUT')).toEqual({ Authorization: 'Bearer runtime-secret' })
    expect(authHeaders('DELETE')).toEqual({ Authorization: 'Bearer runtime-secret' })
    expect(authHeaders('GET')).toEqual({})
    expect(authHeaders()).toEqual({})
  })

  it('运行时 token 优先于 env，清除后回落到 env', () => {
    vi.stubEnv('VITE_API_TOKEN', 'build-secret')
    setApiToken('runtime-secret')

    expect(apiToken()).toBe('runtime-secret')
    expect(apiTokenSource()).toBe('runtime')

    clearApiToken()

    expect(apiToken()).toBe('build-secret')
    expect(apiTokenSource()).toBe('build')
    expect(authHeaders('POST')).toEqual({ Authorization: 'Bearer build-secret' })
  })

  it('空值保存等同清除；空白 token 按没设置处理', () => {
    vi.stubEnv('VITE_API_TOKEN', '')
    setApiToken('123')
    setApiToken('   ')

    expect(store.getItem(API_TOKEN_STORAGE_KEY)).toBeNull()
    expect(apiToken()).toBe('')
    expect(apiTokenSource()).toBe('none')
  })

  it('本地存储里的坏值（非字符串/空串）不抛异常', () => {
    vi.stubEnv('VITE_API_TOKEN', '')
    // localStorage 只会存字符串，这里塞个对象模拟被篡改的存储实现
    store.setItem(API_TOKEN_STORAGE_KEY, { bad: true } as unknown as string)
    expect(() => apiToken()).not.toThrow()
    expect(apiToken()).toBe('')

    store.setItem(API_TOKEN_STORAGE_KEY, '   ')
    expect(apiToken()).toBe('')

    store.setItem(API_TOKEN_STORAGE_KEY, 'good')
    expect(apiToken()).toBe('good')
  })

  it('localStorage 不可用（抛异常）时按空 token 处理', () => {
    vi.stubEnv('VITE_API_TOKEN', '')
    vi.spyOn(store, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(store, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(store, 'removeItem').mockImplementation(() => { throw new Error('blocked') })

    expect(() => apiToken()).not.toThrow()
    expect(apiToken()).toBe('')
    expect(() => setApiToken('x')).not.toThrow()
    expect(() => clearApiToken()).not.toThrow()
  })
})
