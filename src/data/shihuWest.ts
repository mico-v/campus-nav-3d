import type { Building, CanonicalCampusData, Road } from './campusData'

type Point = [number, number]
type Ring = Point[]

// West district revision from the annotated campus sheet, cells B5–E8.
// Access points are positions on the drawn paths, not surveyed doorways.
export type WestPlan = { approach: Point } & (
  | { kind: 'residence'; cluster: number; wing: number }
  | { kind: 'arcade'; lobby: Ring; cluster: number }
  | { kind: 'dining'; east: Ring; link: Ring; center: Point }
  | { kind: 'stand' | 'annex' }
)

export const parcelHost = 'osm-building-920093710'
export const parcelLabel = '西区菜鸟驿站'
const rect = (l:number, t:number, r:number, b:number): Ring => [[l,t],[r,t],[r,b],[l,b]]
const westId = (n:number) => 'osm-building-920093' + n
const clusters = [
  // Listed from north to south. Keep links to the former parcel station.
  { left:-96, right:0, side:-1, path:-129, ids:[711,713,712,710], numbers:[4,3,2,1] },
  { left:-278, right:-199, side:1, path:-171, ids:[716,715,714,'osm-building-356387818'], numbers:[3,2,1,4] },
  { left:-408, right:-328, side:1, path:-290.5, ids:['west-3-4','west-3-3',718,717], numbers:[4,3,2,1] },
  { left:-552, right:-486, side:1, path:-447, ids:[726,727,728,729], numbers:[1,2,3,4] },
  { left:-434, right:-331, side:1, path:-290.5, ids:[722,723,724,725], numbers:[1,2,3,4] },
]

// The track uses two 75-unit semicircles and a 112-unit straight.
// Parallel arcs keep the seating clear of lane eight, including at both ends.
export function standEdge(radius: number): Ring {
  const points: Ring = []
  for (const sign of [-1,1]) {
    for (let i=0;i<=12;i++) {
      const a = (sign<0 ? 12-i : i) * Math.PI/30
      points.push([-16-radius*Math.cos(a),872+sign*(56+radius*Math.sin(a))])
    }
  }
  return points
}
export const standStrip = (inner:number,outer:number): Ring => [...standEdge(inner),...standEdge(outer).reverse()]

export function groundRings(b: Building): Ring[] {
  const base = b.footprint ? [b.footprint] : []
  return b.west?.kind === 'dining' ? [...base,b.west.east] : base
}

function westBuildings() {
  const items = new Map<string,Building>()
  function add(id:string,name:string,category:Building['category'],footprint:Ring,height:number,west:WestPlan) {
    const xs = footprint.map(p=>p[0]), zs = footprint.map(p=>p[1])
    const l=Math.min(...xs), r=Math.max(...xs), t=Math.min(...zs), b=Math.max(...zs)
    const item: Building = {id, name, category, footprint, height, west, zoneId:'west-campus',
      position:[(l+r)/2,(t+b)/2], size:[r-l,b-t]}
    items.set(id,item)
    return item
  }
  clusters.forEach(({left,right,side,path,ids,numbers},i)=>{
    const cluster = i+1
    const rows = cluster<4 ? [535,578,621,664] : [842,899,956,1013]
    rows.forEach((z,j)=>{
      const source = ids[j]
      const id = typeof source==='number' ? westId(source) : source
      const wing = numbers[j]
      const b = add(id,'西区宿舍'+cluster+'组团'+wing+'号楼','dorm',rect(left,z-11,right,z+11),22,
        {kind:'residence',cluster,wing,approach:[path,z]})
      b.aliases = [cluster+'组团'+wing+'幢','西区'+cluster+'组团'+wing+'号楼']
      b.info = '同组四幢由首层连廊接入宿管大厅。楼号顺序和层高待核。'
      if (id===parcelHost) {
        b.aliases.push(parcelLabel,'西区快递点','一组团一幢')
        b.info = '西区菜鸟驿站设在一组团宿舍一楼。暂按1号楼南侧布置，具体门点待核。'
        b.indoorSource = 'draft'
        b.facilities = [parcelLabel+' · 1F']
        b.floors = [{level:0,name:'1F',height:3.8,footprint:b.footprint,rooms:[
          {id:'poi-m1-054',name:parcelLabel,aliases:['西区快递点','菜鸟驿站窗口（西区）'],kind:'service',polygon:rect(-94,655,-44,673)},
        ]}]
      }
    })
    const x=side===1?right:left, a=x+side*10, h=x+side*19
    const mid=(rows[1]+rows[2])/2, top=rows[0]-6, bottom=rows[3]+6
    const lobby = rect(Math.min(x,h),mid-13,Math.max(x,h),mid+13)
    const hall = add('west-hall-'+cluster,'西区'+cluster+'组团宿管大厅','service',
      [[x,top],[a,top],[a,mid-13],[h,mid-13],[h,mid+13],[a,mid+13],[a,bottom],[x,bottom]],5,
      {kind:'arcade',cluster,lobby,approach:[path,mid]})
    hall.aliases = ['西区宿舍'+cluster+'组团',cluster+'组团连廊','一二三四五'[i]+'组团']
    hall.info = '一层宿管大厅，两侧连廊连接本组四幢宿舍。'
  })
  add(westId(721),'员工宿舍','dorm',rect(-473,641,-431,676),18,
    {kind:'annex',approach:[-419,658]})
  const annex = add('west-canteen-side','西侧建筑（待核）','service',rect(-493,718,-458,781),9,
    {kind:'annex',approach:[-447,749]})
  annex.aliases = ['二食堂西侧','食堂西边建筑']
  annex.info = '二食堂西侧新增建筑，名称、用途与高度待核。'
  const stand = add('west-stand','西区田径场看台','sports',standStrip(78,101),14,
    {kind:'stand',approach:[-129,872]})
  stand.position=[-105,872]
  stand.aliases=['操场看台','西区看台','带顶看台','主席台']
  stand.info='沿跑道西侧直道及两端弯道布置的带顶阶梯看台，端部长度为示意。'
  return items
}

function dining(original: Building): Building {
  const left = rect(-426,713,-307,784), east = rect(-276,713,-224,784)
  const link = rect(-307,733,-276,765)
  const upper: Ring = [[-426,713],[-307,713],[-307,733],[-276,733],[-276,713],[-224,713],
    [-224,784],[-276,784],[-276,765],[-307,765],[-307,784],[-426,784]]
  const rooms: Record<string,Ring> = {
    'poi-m1-048':rect(-422,717,-373,749), 'noodle-stall':rect(-370,717,-342,749),
    'stir-fry-stall':rect(-339,717,-311,749),'canteen-1f-hall':rect(-422,754,-311,780),
    'canteen-1f-bakery':rect(-272,717,-228,780),'poi-m1-049':rect(-272,717,-228,780),
    'canteen-2f-court':rect(-422,717,-311,740),'canteen-2f-halal':rect(-422,745,-369,780),
    'canteen-2f-sunlight':rect(-365,745,-311,780),
  }
  return {...original,footprint:left,position:[-366.5,748.5],size:[202,71],height:13,
    info:'西厅较大，东厅较小。一楼中间道路南北贯通，二楼由空中连廊相连。档口位置为示意。',
    west:{kind:'dining',east,link,center:[(left[0][0]+east[2][0])/2,748.5],approach:[-290.5,749]},indoorSource:'draft',entrance:undefined,
    floors:original.floors?.map(f=>({
      level:f.level,name:f.level===0?'1F':'2F',height:6.5,footprint:f.level===0?left:upper,
      rooms:[...(f.rooms??[]).map(r=>({...r,polygon:rooms[r.id]??r.polygon})),
        ...(f.level===1?[{id:'west-canteen-link',name:'二层连廊',kind:'other' as const,polygon:link}]:[])],
    }))}
}

// Apply only to the public Shihu snapshot. Never move a saved editor object.
export function westDistrict(data: CanonicalCampusData) {
  const items = westBuildings()
  const buildings = data.buildings.map(b=>{
    const replacement=items.get(b.id)
    items.delete(b.id)
    return replacement ?? (b.id==='place-14'?dining(b):b)
  })
  buildings.push(...items.values())
  const targets: Record<string,string> = {
    'poi-m1-003':parcelHost, 'poi-m1-054':parcelHost, 'poi-m1-059':parcelHost,
    'poi-m1-005':'west-hall-2','poi-m1-029':'west-hall-1','poi-m1-030':'west-hall-3',
    'poi-m1-031':'west-hall-5','poi-m1-032':'west-hall-4','poi-m1-033':westId(721),
    'poi-m1-056':'west-hall-1','poi-m1-057':'west-hall-5','poi-m1-061':'west-hall-2',
  }
  const byId = new Map(buildings.map(b => [b.id,b]))
  const shops = new Map(byId.get('place-14')?.floors?.flatMap(f => (f.rooms ?? []).map(r => [r.id,r.polygon] as const)))
  const pois=data.pois.map(p=>{
    const b=byId.get(targets[p.id])
    if (b) return {...p,sourceBuildingId:b.id,position:[b.position[0],0,b.position[1]] as [number,number,number]}
    const ring=shops.get(p.id)
    return ring ? {...p,sourceBuildingId:'place-14',position:[(ring[0][0]+ring[2][0])/2,p.position[1],(ring[0][1]+ring[2][1])/2] as [number,number,number]}:p
  })
  return {buildings,pois}
}

export const westRoads: Record<string,Point[]> = {
  'road-11': [[-290.5,352],[-290.5,505],[-290.5,697],[-290.5,800],[-290.5,1060]],
  'road-12': [[-290.5,505],[-388,505],[-419,524],[-419,697],[-447,697],[-447,800],[-447,1060]],
  'road-13': [[-290.5,800],[-447,800],[-555,800],[-513,697],[-447,697]],
  'walk-west-dorm': [[-129,460],[-129,505],[-129,697],[-129,1030],[-145,1060]],
  'walk-west-dorm-cross': [[-290.5,505],[-171,505],[-129,505],[44,505]],
}

const paths: [string,string,Point[]][] = [
  ['bank','宿舍河西岸步道',[[-171,474],[-171,505],[-171,697],[-171,800],[-290.5,800]]],
  ['market','二食堂北路',[[-419,697],[-290.5,697],[-171,697],[-129,697],[44,697]]],
  ['loop','西南环路',[[-555,800],[-610,881],[-640,955],[-595,1012],[-538,1051],[-447,1060],[-290.5,1060],[-145,1060]]],
  ['north','一组团北侧河岸',[[-129,460],[-84,437],[-12,398],[44,398]]],
]
export const westWalks: Road[] = paths.map(([id,name,points])=>({
  id:'west-'+id,name,points,kind:'road',width:id==='market'?10:6,
  roadClass:'walkway',surface:'paving',sidewalk:false,access:{pedestrian:true,bicycle:false,vehicle:false},
}))
