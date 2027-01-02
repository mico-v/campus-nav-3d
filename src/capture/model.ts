export type Point = [number, number]
export type Fix = {
  latitude: number
  longitude: number
  accuracyM: number | null
  altitudeM: number | null
  timestamp: number | null
  source: 'geolocation' | 'exif'
}
export type Direction = {
  degrees: number
  reference: 'magnetic' | 'true' | 'device' | 'unknown'
  source: 'ios' | 'absolute' | 'exif'
  accuracyDeg: number | null
  pitchDeg: number | null
  timestamp: number | null
}
export type Mark = {
  station: string
  floor: string
  note: string
  positionSource: 'tap' | 'station' | null
  position: Point | null
  target: Point | null
  manualDeg: number | null
}
export type Shot = Mark & {
  id: string
  source: 'camera' | 'file'
  recordedAt: string
  capturedAt: string | null
  originalName: string
  bytes: number
  width: number
  height: number
  type: string
  fix: Fix | null
  direction: Direction | null
  thumbnail: Blob
}

export function blank(): Mark {
  return { station: '', floor: '', note: '', positionSource: null, position: null, target: null, manualDeg: null }
}

export const normalize = (n: number) => (((Math.round(n * 10) % 3600) + 3600) % 3600) / 10
export const label = (degrees: number) =>
  ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][Math.round(degrees / 45) % 8] +
  ' ' +
  (Math.round(degrees) % 360) +
  '°'

export function bearing(from: Point, to: Point): number | null {
  if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 0.1) return null
  return normalize((Math.atan2(to[0] - from[0], from[1] - to[1]) * 180) / Math.PI)
}

export function heading(data: Mark, measured: Direction | null) {
  if (data.manualDeg !== null) return { degrees: data.manualDeg, source: 'manual', reference: 'map' }
  if (data.position && data.target) {
    const degrees = bearing(data.position, data.target)
    if (degrees !== null) return { degrees, source: 'target', reference: 'map' }
  }
  return measured
}

export type Orientation = Pick<DeviceOrientationEvent, 'absolute' | 'alpha' | 'beta' | 'gamma'> & {
  webkitCompassHeading?: number
  webkitCompassAccuracy?: number
}

// Rear optical axis is -Z, independent of screen rotation. Rotate Z-X'-Y''
// into east, north, up. Relative alpha and the GPS travel course are not bearings.
export function rearDirection(e: Orientation, timestamp: number): Direction | null {
  const { alpha, beta, gamma, webkitCompassHeading: compass, webkitCompassAccuracy: accuracy } = e
  if (beta == null || gamma == null || !Number.isFinite(beta + gamma)) return null
  const ios = typeof compass === 'number' && compass >= 0 && compass <= 360
  if (ios && accuracy != null && accuracy < 0) return null
  if (!ios && (!e.absolute || alpha == null || !Number.isFinite(alpha))) return null
  const rad = Math.PI / 180
  const b = beta * rad,
    g = gamma * rad
  const east = -Math.sin(g),
    north = Math.sin(b) * Math.cos(g)
  if (Math.hypot(east, north) < 0.25) return null
  return {
    degrees: normalize((ios ? compass : -alpha!) + Math.atan2(east, north) / rad),
    pitchDeg: Math.round((Math.asin(-Math.cos(b) * Math.cos(g)) / rad) * 10) / 10,
    source: ios ? 'ios' : 'absolute',
    reference: ios ? 'magnetic' : 'device',
    accuracyDeg: ios && Number.isFinite(accuracy) ? accuracy! : null,
    timestamp,
  }
}

export function fresh<T extends { timestamp: number | null }>(
  sample: T | null,
  now: number,
  limit: number,
): T | null {
  if (sample?.timestamp == null) return null
  const age = now - sample.timestamp
  return age >= 0 && age <= limit ? sample : null
}

export function exifFields(meta: Record<string, unknown>) {
  const {
    latitude,
    longitude,
    GPSHPositioningError: radius,
    GPSImgDirection: angle,
    GPSImgDirectionRef: ref,
    DateTimeOriginal: time,
    OffsetTimeOriginal: offset,
  } = meta
  const fix: Fix | null =
    typeof latitude === 'number' &&
    Math.abs(latitude) <= 90 &&
    typeof longitude === 'number' &&
    Math.abs(longitude) <= 180
      ? {
          latitude,
          longitude,
          source: 'exif',
          timestamp: null,
          altitudeM: null,
          accuracyM: typeof radius === 'number' && Number.isFinite(radius) && radius >= 0 ? radius : null,
        }
      : null
  const direction: Direction | null =
    typeof angle === 'number' && angle >= 0 && angle <= 360
      ? {
          degrees: normalize(angle),
          source: 'exif',
          reference: ref === 'T' ? 'true' : ref === 'M' ? 'magnetic' : 'unknown',
          timestamp: null,
          accuracyDeg: null,
          pitchDeg: null,
        }
      : null
  // Camera clocks without timezone must not be interpreted as UTC.
  const parts = typeof time === 'string' && /^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})/.exec(time)
  const capturedAt = parts
    ? parts[1] +
      '-' +
      parts[2] +
      '-' +
      parts[3] +
      'T' +
      parts[4] +
      (typeof offset === 'string' && /^[+-]\d\d:\d\d$/.test(offset) ? offset : '')
    : null
  return { fix, direction, capturedAt }
}
