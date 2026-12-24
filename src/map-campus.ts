import { validateFloorPack } from './data/pack-validate'
import type { CampusPack } from '../packages/campus-schema/src/index'
import { createDataSource, toCampusData } from './data/adapter'
import { loadLiveCampusOrFallback } from './data/liveCampus'
import { normalizeCampusData } from './data/roadNormalization'
import { shihuWalks } from './data/shihu-walks'
import { campuses, type CampusKey } from './core/campuses'

// The editor API and Shihu enrichment rules are still single-campus.
export function prepareTianpingPack(input: unknown) {
  const validation = validateFloorPack(input)
  if (!validation.ok) throw new Error(validation.issues.map(i => i.path + ' ' + i.message).join('，'))
  const pack = input as CampusPack
  if (pack.id !== campuses.tianping.packId || !pack.name.includes(campuses.tianping.name)) {
    throw new Error('天平校区数据包标识不匹配')
  }
  if (!pack.buildings?.length) throw new Error('天平校区尚未录入建筑')
  if (pack.buildings.some(b => !b.position || !b.size)) throw new Error('天平建筑缺少中心或尺寸')
  return { pack, data: normalizeCampusData(toCampusData(pack)) }
}

export async function loadMapCampus(key: CampusKey) {
  if (key === 'tianping') {
    const [meta, content] = await Promise.all([
      import('../packs/usts-tianping-campus/pack.json'),
      import('../packs/usts-tianping-campus/campus.json'),
    ])
    return prepareTianpingPack({ ...content.default, ...meta.default })
  }
  const pack = await createDataSource({ kind: 'static' }).load()
  const fallback = toCampusData(pack)
  const loaded = await loadLiveCampusOrFallback(fallback)
  return { pack, data: loaded === fallback ? shihuWalks(loaded) : loaded }
}
