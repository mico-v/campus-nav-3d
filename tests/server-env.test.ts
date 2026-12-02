// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { parseCorsOrigins, readServerEnv } from '../apps/server/src/env.ts'

describe('readServerEnv', () => {
  it('空环境给一套能跑起来又不裸奔的默认值', () => {
    const env = readServerEnv({})
    expect(env).toMatchObject({
      port: 8080,
      host: '0.0.0.0',
      dataDir: 'data',
      seedDir: 'packs',
      distDir: 'dist',
      token: undefined,
      corsOrigins: [],
      publicRead: true,
    })
  })

  it('读全量配置', () => {
    const env = readServerEnv({
      PORT: '18083',
      HOST: '127.0.0.1',
      DATA_DIR: '/var/lib/campus-nav/data',
      SEED_DIR: '/opt/campus-nav-3d/packs',
      DIST_DIR: '/opt/campus-nav-3d/dist',
      API_TOKEN: 'tok',
      CORS_ORIGIN: 'https://map.mioc.cc, https://map.st.mioc.cc/',
      PUBLIC_READ: '0',
    })
    expect(env.port).toBe(18083)
    expect(env.host).toBe('127.0.0.1')
    expect(env.dataDir).toBe('/var/lib/campus-nav/data')
    expect(env.seedDir).toBe('/opt/campus-nav-3d/packs')
    expect(env.distDir).toBe('/opt/campus-nav-3d/dist')
    expect(env.token).toBe('tok')
    expect(env.corsOrigins).toEqual(['https://map.mioc.cc', 'https://map.st.mioc.cc'])
    expect(env.publicRead).toBe(false)
  })

  it('PORT 非法直接报错，不是静默回落到 8080', () => {
    expect(() => readServerEnv({ PORT: 'abc' })).toThrow(/PORT/)
    expect(() => readServerEnv({ PORT: '70000' })).toThrow(/PORT/)
  })

  it('空白 API_TOKEN 视作未配置（避免空令牌变成「谁都能写」）', () => {
    expect(readServerEnv({ API_TOKEN: '   ' }).token).toBeUndefined()
  })
})

describe('parseCorsOrigins', () => {
  it('去空白、去尾部斜杠、丢空项', () => {
    expect(parseCorsOrigins(' https://a.cc/ ,, https://b.cc ')).toEqual(['https://a.cc', 'https://b.cc'])
  })

  it('不配就是空数组（不放行任何跨域）', () => {
    expect(parseCorsOrigins(undefined)).toEqual([])
    expect(parseCorsOrigins('')).toEqual([])
  })
})
