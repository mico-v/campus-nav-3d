import type { CanonicalCampusData, Road } from './campusData'
import { addCampusLandscape } from './campusEnhancements'
import { teachingCourts } from './teachingCourts'
import { westDistrict, westRoads, westWalks } from './shihuWest'
import { buildRoadNetwork } from './roadNetwork'

// Schematic centre lines traced against the displayed footprints. Only use
// these on the bundled Shihu map. Editor and server datasets retain authority.
type Line = [number, number][]
const alignments: Record<string, Line> = {
  ...westRoads,
  'road-9': [[-352,353],[46,353]],
  'road-14': [[970,-100],[1255,320]],
  'road-15': [[1073,-112],[1347,320]],
  'road-4': [[73,-121],[86,-108],[86,24],[79,115],[80,140]],
  'road-5': [[-50,340],[-50,249],[-35,215],[-35,180],[-46,172],[-10,100],[73,58],[86,24]],
  'road-6': [[-156,32],[-123,50],[86,49],[327,42],[329,-51],[309,-77],[202,-130],[112,-139],[73,-121],[-80,-120],[-156,32]],
  'road-node-m1-04': [[746,1013],[866,1013],[914,965],[969,959]],
  'road-node-m1-07': [[136,403],[148,422],[205,422],[215,444]],
  'road-node-m1-08': [[76,353],[76,403],[300,403],[316,410],[335,421],[335,439]],
  'road-node-m1-09': [[250,403],[250,309],[250,271],[250,145]],
  'walk-c-spine': [[470,120],[424,120],[424,145],[424,162],[424,300],[424,390],[400,470]],
  'walk-c-north': [[250,145],[424,145]],
  'walk-c-middle': [[250,309],[424,309]],
  'walk-library-lake': [[1010,330],[1008,358],[1022,395],[1040,407],[1110,416],[1160,416]],
  'walk-lake-loop': [[1214,320],[1390,320],[1510,335],[1580,390],[1580,490],[1570,590],
    [1510,665],[1370,690],[1250,675],[1180,610],[1160,510],[1160,416],[1204,410],[1214,320]],
  'walk-south-academic': [[600,640],[720,660],[795,655],[885,655],[934,675],[980,675]],
  'walk-south-dorm': [[780,760],[840,780],[889,813],[896,850],[896,965],[866,1013]],
  'road-node-m1-03': [[603,604],[603,706],[610,737]],
  'road-node-m1-06': [[647,505],[705,505],[750,527],[764,562],[764,604],[730,604]],
  'road-node-m1-12': [[1110,442],[1110,416]],
  'road-node-m1-13': [[1109,537],[1085,537],[1073,549],[1049,549],[1025,553],[1010,553]],
  'walk-c-south': [[400,390],[470,418],[540,418],[560,470],[560,495]],
}

const links: [string, string, Line][] = [
  ['c4-entry','学知楼西侧院口',[[47,177],[85,177]]],
  ['c5-entry','学思楼西侧院口',[[46,265],[85,265]]],
  ['c6-entry','学行楼西侧院口',[[46,353],[76,353],[85,353]]],
  ['arts', '艺术区步道', [[470,620],[585,620],[600,640]]],
  ['hall', '音乐厅南侧步道', [[603,604],[647,604],[647,505],[620,505],[610,549]]],
  ['quad', '南区教学楼间步道', [[764,562],[780,562],[780,575],[945,575],[945,553],[1010,553]]],
  ['east', '南区东侧步道', [[1109,537],[1160,537]]],
  ['south', '南区宿舍西侧步道', [[746,1013],[746,798],[790,798],[790,656]]],
  ['north', '北侧教学区步道', [[470,88],[557,26],[620,20],[621,88]]],
  ['north-gate', '北侧路口', [[700,-65],[700,-71]]],
  ['central', '教学区步道', [[470,300],[492,300],[492,231],[517,231],[517,271],[470,271]]],
  ['teaching', '教学楼南侧步道', [[610,737],[676,737],[730,727],[790,727],[790,763]]],
  ['library', '图书馆北侧步道', [[990,230],[1011,185],[1148,185],[1180,206],[1210,253]]],
  ['staff', '教工区步道', [[560,495],[620,495],[620,505]]],
]

export function shihuWalks(data: CanonicalCampusData): CanonicalCampusData {
  const roads: Road[] = data.roads.map(r => alignments[r.id] ? { ...r, points: alignments[r.id] } : r)
  for (const [id, name, points] of links) {
    roads.push({ id: 'draft-' + id, name: name + '（示意）', points, width: 4, kind: 'road',
      roadClass: 'walkway', surface: 'paving', sidewalk: false,
      access: { pedestrian: true, bicycle: false, vehicle: false } })
  }
  roads.push(...westWalks)
  const base = { ...data, ...westDistrict(data), roads, roadNetwork: buildRoadNetwork(roads) }
  const current = { ...base, ...teachingCourts(base) }
  current.trees = []
  addCampusLandscape(current)
  return current
}
