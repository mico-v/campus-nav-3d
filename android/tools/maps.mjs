import { createServer } from 'vite'
import { cp, mkdir, writeFile, readFile } from 'node:fs/promises'
// Coordinates are illustrative. Store 2 decimals and use the same rounding for
// every step, so independently packaged legs can be joined without gaps.
const encode = obj => JSON.stringify(obj, (_,v) => typeof v === 'number' ? Math.round(v*100)/100 : v)
const assets = 'android/app/src/main/assets'
await mkdir(assets, {recursive:true})
const vite = await createServer({configFile:false,server:{middlewareMode:true,hmr:false},appType:'custom'})
try {
  const {loadMapCampus} = await vite.ssrLoadModule('/src/map-campus.ts')
  const {walkingGuide} = await vite.ssrLoadModule('/src/navigation/guide.ts')
  const {planRoute} = await vite.ssrLoadModule('/src/navigation/route.ts')
  const {exterior, campusNames, pointOnly} = await vite.ssrLoadModule('/src/data/shihu.ts')
  const {parcelHost} = await vite.ssrLoadModule('/src/data/shihuWest.ts')
  const {sportsPlans} = await vite.ssrLoadModule('/src/data/shihuSports.ts')
  const {buildingCaption} = await vite.ssrLoadModule('/src/ui/map-labels.ts')
  for (const key of ['shihu','tianping']) {
    const {data} = await loadMapCampus(key)
    const buildings = data.buildings.map(b => ({
      id:b.id,name:b.name,category:b.category,center:b.position,
      outline:key==='shihu' && pointOnly(b) ? [] : (key==='shihu'?exterior(b):b).footprint ?? [],
      court:b.court && {wings:b.court.wings, spine:b.court.spine, garden:b.court.garden},
      extraOutline:b.west?.east, overhead:b.court?.overhead ?? b.west?.link, lobby:b.west?.lobby,
      caption:b.id===parcelHost ? '菜鸟驿站 · 1F' : b.west ? buildingCaption(b.name,70,0,false,false).text : undefined,
      terms:[campusNames[b.id], ...(b.aliases ?? []), ...(b.floors?.flatMap(f =>
        f.rooms?.flatMap(r => b.court?.garden ? [r.name, ...(r.aliases ?? [])] : [r.name]) ?? []) ?? [])].filter(Boolean),
    }))
    await mkdir(assets+'/'+key,{recursive:true})
    for (const [i,origin] of buildings.entries()) {
      const routes = {}
      for (const [j,target] of buildings.entries()) {
        if (i === j) continue
        const {route} = planRoute(data,i,j)
        if (!route) continue
        const steps = walkingGuide(route,data.buildings,key==='shihu')
        if (steps.length) routes[target.id] = {line:route.geometry, steps}
      }
      if (!/^[a-zA-Z0-9_-]+$/.test(origin.id)) throw Error(origin.id)
      await writeFile(assets+'/'+key+'/'+origin.id+'.json',encode(routes))
    }
    const roads = data.roadNetwork.segments.filter(s=>s.access.pedestrian && s.kind!=='canal')
      .map(s=>s.centerline)
    const water = data.waters.map(w=>w.footprint??w.polygon??[])
    const plans = key === 'shihu' ? sportsPlans(data.fields) : null
    const fields = data.fields.map(f=>plans?.get(f.id)?.areas[0]?.points ?? f.footprint ?? [])
    console.log(key,buildings.length,roads.length,water.length, fields.length)
    await writeFile(assets+'/'+key+'.json',encode({buildings,roads,water,fields,trees:data.trees}))
  }
} finally { await vite.close() }
for (const file of ['demo.html','structure.html','assets','models','favicon.svg']) {
  await cp('dist/'+file,assets+'/map/'+file,{recursive:true})
}

// The native toolbar owns campus switching, 2D and the return action.
const page = assets + '/map/demo.html'
const html = await readFile(page, 'utf8')
await writeFile(page, html.replace('</head>', '<style>.appbar :is(.brand,.site-nav,.campus-picker,.map-flat-link),.flat-bar :is(.flat-brand,.campus-picker,.flat-mode){display:none!important}</style></head>'))
