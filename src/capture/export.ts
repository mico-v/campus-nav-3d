import { Zip, ZipPassThrough, strToU8 } from 'fflate'
import { heading, type Shot } from './model'
import { baseMap, followUp, station } from './field-map'

function cell(value: unknown) {
  let text = String(value ?? '')
  if (typeof value === 'string' && /^\s*[=+@-]/.test(text)) text = "'" + text
  return '"' + text.replaceAll('"', '""') + '"'
}

export function indexFor(shots: Shot[]) {
  const photos = shots.map(({ thumbnail: _, ...s }, i) => {
    const number = String(i + 1).padStart(3, '0')
    const ext = s.type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'jpg'
    const file =
      'photos/' + number + '_' + (s.station || 'free') + '_' + s.id + '.' + (ext === 'jpeg' ? 'jpg' : ext)
    return {
      number,
      file,
      ...s,
      stationName: (station(s.station) ?? followUp(s.station))?.loc ?? null,
      heading: heading(s, s.direction),
    }
  })
  const csv =
    '\uFEFF' +
    [
      [
        '编号',
        '文件',
        '手册点号',
        '楼层',
        '拍摄时间',
        '来源',
        '纬度',
        '经度',
        '水平精度m',
        '站位来源',
        '图X',
        '图Z',
        '朝向度',
        '朝向来源',
        '北向参考',
        '目标X',
        '目标Z',
        '俯仰度',
        '备注',
        '原文件名',
      ],
      ...photos.map((s) => [
        s.number,
        s.file,
        s.station,
        s.floor,
        s.capturedAt,
        s.source,
        s.fix?.latitude,
        s.fix?.longitude,
        s.fix?.accuracyM,
        s.positionSource,
        s.position?.[0],
        s.position?.[1],
        s.heading?.degrees,
        s.heading?.source,
        s.heading?.reference,
        s.target?.[0],
        s.target?.[1],
        s.direction?.pitchDeg,
        s.note,
        s.originalName,
      ]),
    ]
      .map((row) => row.map(cell).join(','))
      .join('\r\n')
  const geo = {
    type: 'FeatureCollection',
    features: photos
      .filter((s) => s.fix)
      .map((s) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.fix!.longitude, s.fix!.latitude] },
        properties: {
          file: s.file,
          floor: s.floor,
          accuracyM: s.fix!.accuracyM,
          source: s.fix!.source,
          heading: s.heading?.degrees ?? null,
          reference: s.heading?.reference ?? null,
        },
      })),
  }
  const manifest = {
    version: 1,
    campus: 'shihu',
    exportedAt: new Date().toISOString(),
    coordinates:
      'position and target = local map [x east,z south], not GPS. fix = WGS84. All bearings clockwise from reference north. Pitch positive up. Timestamps in fix and direction are Unix ms.',
    photos,
  }
  return { photos, manifest, csv, geo }
}

function diagram(photos: ReturnType<typeof indexFor>['photos']) {
  const pins = photos.filter((s) => s.position)
  if (!pins.length) return ''
  const xs = pins.map((s) => s.position![0]),
    zs = pins.map((s) => s.position![1])
  const x = (Math.min(...xs) + Math.max(...xs)) / 2,
    z = (Math.min(...zs) + Math.max(...zs)) / 2
  const scale = Math.min(5, 1340 / (Math.max(...xs) - Math.min(...xs)), 810 / (Math.max(...zs) - Math.min(...zs)))
  const groups = new Map<string, string[]>()
  let arrows = ''
  for (const s of pins) {
    const [px, pz] = s.position!
    const at = [800 + (px - x) * scale, 540 + (pz - z) * scale].join(' ')
    const labels = groups.get(at) ?? []
    labels.push(s.number)
    groups.set(at, labels)
    if (s.heading)
      arrows +=
        '<path transform="translate(' +
        at +
        ') rotate(' +
        s.heading.degrees +
        ')" d="M0 -4V-54m-9 11 9-11 9 11" fill="none" stroke="#d4480f" stroke-width="4"/>'
  }
  const markers = [...groups]
    .map(
      ([at, nums]) =>
        '<g transform="translate(' +
        at +
        ')"><circle r="8" stroke="white" stroke-width="3" fill="#075b57"/>' +
        '<text x="11" y="18" font-size="18" stroke="white" stroke-width="5" paint-order="stroke" font-weight="bold" fill="#075b57">' +
        (nums.length > 4 ? nums[0] + ' 等 ' + nums.length + ' 张' : nums.join(' / ')) +
        '</text></g>',
    )
    .join('')
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1080" font-family="sans-serif">' +
    baseMap(1600, 1080, [x, z], scale) +
    arrows +
    markers +
    '<rect width="1600" height="54" fill="#113f3c"/><text x="30" y="36" font-size="23" fill="white">石湖取材　↑ 北　·　图上已标 ' +
    pins.length +
    ' / ' +
    photos.length +
    ' 张　·　照片序号见 photos.csv　·　方向为参考</text>' +
    '<text x="28" y="1062" font-size="16">示意图 · © OpenStreetMap contributors · ODbL · https://www.openstreetmap.org/copyright</text></svg>'
  )
}

// JPEGs are already compressed. Stream one original at a time through a store-only ZIP.
export async function bundle(shots: Shot[], load: (id: string) => Promise<Blob>, progress: (n: number) => void) {
  const { photos, manifest, csv, geo } = indexFor(shots)
  const chunks: Blob[] = []
  let error: Error | null = null
  const zip = new Zip((err, bytes) => {
    if (err) error = err
    else chunks.push(new Blob([bytes.slice().buffer]))
  })
  const add = (name: string, text: string) => {
    const entry = new ZipPassThrough(name)
    zip.add(entry)
    entry.push(strToU8(text), true)
  }
  add('manifest.json', JSON.stringify(manifest, null, 2))
  add('photos.csv', csv)
  add('gps.geojson', JSON.stringify(geo))
  const svg = diagram(photos)
  if (svg) add('positions.svg', svg)
  add(
    'README.txt',
    '石湖实景采集\n序号与照片文件一一对应。手册点号只是参照，positions.svg 只绘制手标站位。gps.geojson 只含有经纬度的照片。\nmanifest.json 保存完整记录，空值表示缺失。position、target 分别为站位和目标在示意图上的 [X 向东, Z 向南]。positionSource 的 tap 代表点图，station 代表采用手册建议点。fix 为 WGS84，accuracyM 为水平精度。\nheading 为采用方向，manual 为手输，target 为地图两点，优先于 direction 的设备或原图读数。角度自北顺时针，map 图北、magnetic 磁北、true 真北、device 设备绝对方向。pitchDeg 向上为正。\n拍摄时间不带时区时为相机原始时钟。网页相机使用视频帧，导入文件保留原始元数据。照片与位置仅供私下建模参考。',
  )
  for (const [i, s] of photos.entries()) {
    const image = await load(s.id)
    if (!image?.size) throw Error('缺少照片 ' + s.number)
    const entry = new ZipPassThrough(s.file)
    zip.add(entry)
    const size = 512 * 1024
    for (let p = 0; p < image.size; p += size) {
      entry.push(new Uint8Array(await image.slice(p, p + size).arrayBuffer()), p + size >= image.size)
      if (error) throw error
    }
    progress(i + 1)
  }
  zip.end()
  if (error) throw error
  return new File(chunks, 'shihu-' + new Date().toISOString().slice(0, 19).replace(/[-:]/g, '') + '.zip', {
    type: 'application/zip',
  })
}
