import { fresh, rearDirection, type Direction, type Fix, type Orientation } from './model'

export function instruments() {
  let fix: Fix | null = null,
    direction: Direction | null = null
  let watch: number | undefined,
    session = 0
  let gps = '',
    compass = '',
    rear = false
  function orientation(event: Event) {
    const e = event as unknown as Orientation
    if (!e.absolute && e.webkitCompassHeading == null) return
    direction = rearDirection(e, Date.now())
    compass = direction ? '' : '请竖起手机'
  }
  function stop() {
    session++
    window.removeEventListener('deviceorientationabsolute', orientation)
    window.removeEventListener('deviceorientation', orientation)
    if (watch !== undefined) navigator.geolocation.clearWatch(watch)
    watch = undefined
    direction = fix = null
    gps = compass = ''
  }
  function start(enabled: boolean) {
    stop()
    const id = session
    rear = false
    if (!enabled) {
      gps = compass = '未启用'
      return
    }
    gps = '定位中'
    compass = '待测方向'
    const sensor = window.DeviceOrientationEvent as
      | (typeof DeviceOrientationEvent & {
          requestPermission?: (absolute?: boolean) => Promise<string>
        })
      | undefined
    function listen(permission: string) {
      if (session !== id) return
      if (permission !== 'granted') {
        compass = '方向不可用'
        return
      }
      window.addEventListener('deviceorientationabsolute', orientation)
      window.addEventListener('deviceorientation', orientation)
    }
    // Safari requires the request in the original user gesture, before any await.
    try {
      if (!sensor) compass = '方向不可用'
      else if (sensor.requestPermission) sensor.requestPermission(true).then(listen, () => listen('denied'))
      else listen('granted')
    } catch {
      compass = '方向不可用'
    }
    try {
      watch = navigator.geolocation.watchPosition(
        (p) => {
          if (session !== id) return
          const c = p.coords
          fix = {
            latitude: c.latitude,
            longitude: c.longitude,
            accuracyM: c.accuracy,
            altitudeM: c.altitude,
            timestamp: p.timestamp,
            source: 'geolocation',
          }
          gps = '定位过期'
        },
        (err) => {
          if (id !== session) return
          gps = err.code === 1 ? '未授权' : '定位不可用'
          fix = null
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
      )
    } catch {
      gps = '定位不可用'
    }
  }
  function read(now: number) {
    const f = fresh(fix, now, 15000)
    const d = rear ? fresh(direction, now, 3000) : null
    return { fix: f, direction: d, gps, compass: !rear ? '请手动标记' : compass || '方向过期' }
  }
  return {
    start,
    stop,
    read,
    setRear: (v: boolean) => {
      rear = v
    },
  }
}

export async function openCamera() {
  const video = { width: { ideal: 4096 }, height: { ideal: 3072 }, facingMode: { exact: 'environment' } }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false })
    const facing = stream.getVideoTracks()[0].getSettings().facingMode
    return {
      stream,
      rear:
        facing === 'environment' || (!facing && !!navigator.mediaDevices.getSupportedConstraints?.().facingMode),
    }
  } catch (err) {
    if (!(err instanceof DOMException && ['OverconstrainedError', 'NotFoundError'].includes(err.name))) throw err
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { ...video, facingMode: { ideal: 'environment' } },
      audio: false,
    })
    return { stream, rear: stream.getVideoTracks()[0].getSettings().facingMode === 'environment' }
  }
}

function jpeg(source: CanvasImageSource, width: number, height: number, quality: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx || !width || !height) throw Error('图像尚未就绪')
  ctx.drawImage(source, 0, 0, width, height)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => {
        canvas.width = canvas.height = 0
        if (blob) resolve(blob)
        else reject(Error('图片编码失败'))
      },
      'image/jpeg',
      quality,
    ),
  )
}

export function capture(video: HTMLVideoElement) {
  return jpeg(video, video.videoWidth, video.videoHeight, 0.96)
}

export async function inspect(blob: Blob) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const width = image.naturalWidth,
      height = image.naturalHeight
    const scale = Math.min(1, 240 / Math.max(width, height))
    const thumbnail = await jpeg(
      image,
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale)),
      0.78,
    )
    return { thumbnail, width, height }
  } finally {
    URL.revokeObjectURL(url)
  }
}
