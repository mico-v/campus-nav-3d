import { describe, expect, it } from 'vitest'
import { bearing, blank, exifFields, fresh, heading, label, normalize, rearDirection } from '../src/capture/model'

describe('Shihu survey bearings', () => {
  it('uses drawing north (-z), clockwise positive, and rejects coincident targets', () => {
    expect(bearing([1, 2], [1, 1])).toBe(0)
    expect(bearing([1, 2], [2, 2])).toBe(90)
    expect(bearing([1, 2], [1, 3])).toBe(180)
    expect(bearing([1, 2], [0, 2])).toBe(270)
    expect(bearing([1, 2], [1, 2])).toBeNull()
    expect(normalize(359.99)).toBe(0)
    expect(label(359.8)).toBe('北 0°')
  })

  const upright = { absolute: true, alpha: 270, beta: 90, gamma: 0 }
  it('projects the rear camera axis for portrait, landscape and tilted shots', () => {
    expect(rearDirection(upright, 1)?.degrees).toBe(90)
    expect(rearDirection({ ...upright, beta: 0, gamma: 90 }, 1)?.degrees).toBe(0)
    expect(rearDirection({ ...upright, beta: 120 }, 1)?.pitchDeg).toBe(30)
    expect(rearDirection({ ...upright, absolute: false, webkitCompassHeading: 0 }, 1)).toMatchObject({
      degrees: 0,
      source: 'ios',
    })
  })

  it('rejects relative angles, flat phones, missing readings and invalid accuracy', () => {
    expect(rearDirection({ ...upright, absolute: false }, 1)).toBeNull()
    expect(rearDirection({ ...upright, beta: 0 }, 1)).toBeNull()
    expect(rearDirection({ ...upright, gamma: null }, 1)).toBeNull()
    expect(rearDirection({ ...upright, webkitCompassHeading: 37, webkitCompassAccuracy: -1 }, 1)).toBeNull()
    expect(fresh({ timestamp: 0 }, 3000, 3000)).toEqual({ timestamp: 0 })
    expect(fresh({ timestamp: 0 }, 3001, 3000)).toBeNull()
    expect(fresh({ timestamp: null }, 3001, 3000)).toBeNull()
    expect(fresh({ timestamp: 10 }, 9, 3000)).toBeNull()
  })

  it('keeps measurements intact when a map or typed bearing is preferred', () => {
    const measured = rearDirection(upright, 1)
    const mark = blank()
    mark.position = [0, 0]
    mark.target = [0, 1]
    expect(heading(mark, measured)).toMatchObject({ degrees: 180, source: 'target' })
    mark.manualDeg = 0
    expect(heading(mark, measured)).toMatchObject({ degrees: 0, source: 'manual' })
    expect(heading(blank(), measured)?.degrees).toBe(90)
  })

  it('reads EXIF direction and time independently of travel course and import time', () => {
    const meta = { latitude: 31.25, longitude: 120.57, GPSTrack: 75, DateTimeOriginal: '2026:05:22 09:01:10' }
    const sample = exifFields(meta)
    expect(sample.fix).toMatchObject({ latitude: 31.25, longitude: 120.57, source: 'exif', timestamp: null })
    expect(sample.capturedAt).toBe('2026-05-22T09:01:10')
    expect(sample.direction).toBeNull()
    const complete = exifFields({
      ...meta,
      GPSImgDirection: 0,
      GPSImgDirectionRef: 'T',
      OffsetTimeOriginal: '+08:00',
    })
    expect(complete.direction).toMatchObject({ degrees: 0, reference: 'true' })
    expect(complete.capturedAt).toBe('2026-05-22T09:01:10+08:00')
    expect(exifFields({ latitude: 98, longitude: 4, GPSImgDirection: -1 })).toEqual({
      fix: null,
      direction: null,
      capturedAt: null,
    })
  })
})
