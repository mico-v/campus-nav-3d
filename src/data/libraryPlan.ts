import type { CampusFloor, CampusRoom, Point } from '../../packages/campus-schema/src/index'
import type { Building } from './campusData'

// Manual transcription of the nine panels on the user's library directory.
// Normalized sign coordinates: 380 × 230, east up, south to the right.
// Polygons describe coloured zones, not measured rooms or accessible routes.
type Zone = {
  key: string
  name: string
  kind: CampusRoom['kind']
  points: Point[]
  orange?: boolean
}
const box = (a: number, b: number, c: number, d: number): Point[] => [[a,b],[c,b],[c,d],[a,d]]
const zone = (key: string, name: string, points: Point[], kind: Zone['kind'] = 'study', orange = false): Zone =>
  ({ key, name, points, kind, orange })

const panels: Record<number, Zone[]> = {
  1: [
    zone('acquisitions', '文献建设部', [[46,100],[116,100],[116,144],[78,144],[78,178],[46,178]], 'office'),
    zone('property', '物业办公室', [[89,153],[132,153],[132,144],[146,144],[146,178],[89,178]], 'office'),
    zone('stacks', '密集书库', box(147,144,187,196), 'other', true),
    zone('tea', '茶吧', box(216,181,270,206), 'dining', true),
    zone('study-south', '自修室', box(271,148,326,196)),
    zone('lecture', '报告厅', [[260,14],[307,14],[307,84],[268,84],[268,46],[260,46]], 'classroom', true),
    zone('study-east', '自修室', box(308,7,337,104)),
  ],
  2: [
    zone('faculty', '教师研究生阅览室', box(44,100,127,179)),
    zone('desk', '总服务台', box(196,121,268,142), 'service'),
    zone('social-1', '社会科学图书借阅室（一）', [[193,145],[273,145],[273,113],[321,113],[321,197],[274,197],[274,227],[193,227]]),
    zone('study', '自修室', [[284,6],[334,6],[334,95],[305,95],[305,46],[284,46]]),
  ],
  3: [
    zone('social-4', '社会科学图书借阅室（四）', box(45,100,127,179)),
    zone('social-3', '社会科学图书借阅室（三）', [[238,13],[273,13],[273,5],[334,5],[334,95],[238,95]]),
    zone('social-2', '社会科学图书借阅室（二）', [[192,145],[273,145],[273,113],[321,113],[321,197],[274,197],[274,227],[192,227]]),
  ],
  4: [
    zone('foreign', '外文图书借阅室', box(45,100,130,178)),
    zone('science', '自然科学图书借阅室', [[237,13],[272,13],[272,5],[334,5],[334,92],[237,92]]),
    zone('periodicals', '期刊阅览室', [[196,143],[275,143],[275,111],[323,111],[323,194],[278,194],[278,224],[196,224]]),
  ],
  5: [
    zone('tech', '技术服务部', [[66,5],[318,5],[318,70],[121,70],[121,129],[66,129]], 'office'),
    zone('digital', '数字文献阅览室', [[66,135],[280,135],[280,110],[318,110],[318,221],[66,221]]),
  ],
  6: [
    zone('machine', '机房', [[65,4],[180,4],[180,70],[120,70],[120,223],[65,223]], 'other'),
    zone('authors', '本校教师专著陈列室', box(186,4,320,70)),
    zone('special', '特藏阅览室', [[136,137],[289,137],[289,112],[318,112],[318,224],[136,224]]),
  ],
  7: [
    zone('meeting', '会议室', box(63,8,119,224), 'office'),
    zone('staff', '馆员之家', box(129,7,252,63), 'service'),
    zone('printing', '文印室', box(129,168,252,224), 'service'),
    zone('office', '馆长室 / 办公室', box(262,6,318,224), 'office'),
  ],
  8: [
    zone('theses', '本校硕博论文库', box(5,5,45,222)),
    zone('papers', '过报库', box(54,5,138,61)),
    zone('meeting', '会议室', box(53,166,138,222), 'office'),
    zone('training', '培训教室 / 信息咨询部', box(147,5,187,222), 'classroom'),
    zone('art', '美术展厅', [[192,5],[278,5],[278,61],[232,61],[232,222],[192,222]], 'other'),
    zone('relics', '文物室', box(239,166,324,222), 'other'),
    zone('suzhou', '苏州文化名人作品展厅', [[285,5],[372,5],[372,222],[331,222],[331,61],[285,61]], 'other'),
  ],
  10: [
    zone('network-center', '网络与教育技术中心机房', [[5,4],[186,4],[186,108],[146,108],[146,60],[44,60],[44,166],[5,166]], 'other'),
    zone('journal', '学报编辑部', [[5,168],[146,168],[146,117],[186,117],[186,222],[5,222]], 'office'),
    zone('operations', '网络运行部', [[191,5],[277,5],[277,61],[231,61],[231,162],[191,162]], 'office'),
    zone('training', '教师培训室 / 用户体验室', box(288,5,372,61), 'classroom'),
    zone('video', '电视制作部', box(327,68,372,112), 'office'),
    zone('apps', '应用开发部', box(327,117,372,163), 'office'),
    zone('director', '主任办公室', box(193,169,277,222), 'office'),
    zone('resources', '教学服务部 / 教学资源部', box(287,169,372,222), 'office'),
  ],
}

export function libraryPanel(floor: number) {
  const source = floor === 9 || floor === 11 ? floor - 1 : floor
  const zones = panels[source]
  if (!zones) throw new RangeError('图书馆导览图只标出 1–11 层')
  // Provisional atria from the sign and site feedback. The two groups do not align.
  const openings = floor >= 8 ? [box(99,82,130,125), box(288,82,319,125)]
    : floor >= 5 ? [box(199,83,241,126)] : []
  // The orange patch adjacent to 2F study has no readable name.
  const unnamed: Point[][] = floor === 2 ? [[[258,30],[282,30],[282,48],[303,48],[303,85],[266,85],[266,46],[258,46]]] : []
  const plate = floor >= 5 && floor <= 7 ? box(58,0,326,230) : box(0,0,380,230)
  return { zones, plate, openings, unnamed, source }
}

export const libraryNote = '据馆内总平面图转绘 · 中庭范围、尺寸与通行关系待核验'
export function applyLibraryPlan(building: Building): void {
  if (building.id !== 'place-05' || building.name !== '图书馆' || building.floors?.length) return
  const [cx, cz] = building.position
  const scale = Math.min(building.size[0] / 230, building.size[1] / 380) * 0.9
  const project = ([u,v]: Point): Point => [cx + (115 - v) * scale, cz + (u - 190) * scale]
  building.indoorSource = 'draft'
  building.info ||= '导览图覆盖 1–11 层。总服务台在 2 层，期刊阅览室在 4 层，数字文献阅览室在 5 层。8、9 层共用一图，10、11 层共用一图。'
  building.floors = Array.from({ length: 11 }, (_, level): CampusFloor => {
    const n = level + 1
    const panel = libraryPanel(n)
    return {
      level, name: n + 'F', footprint: panel.plate.map(project),
      openings: panel.openings.map(ring => ring.map(project)),
      rooms: panel.zones.map(({ key, name, kind, points }) => ({
        id: 'lib-' + n + 'f-' + key, name, kind, polygon: points.map(project),
        aliases: [n + '楼' + name, ...name.split(' / ').filter(s => s !== name),
          ...(name === '自修室' ? ['自习室'] : []), ...(key === 'lecture' ? ['图书馆报告厅'] : [])],
      })),
    }
  })
}

export const isLibraryPlan = (b?: Building) => b?.id === 'place-05' && b.indoorSource === 'draft'
  && b.floors?.length === 11 && b.floors[0].rooms?.some(r => r.id === 'lib-1f-acquisitions')
