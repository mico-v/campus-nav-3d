/**
 * 多栋样板建筑的室内楼层、房间几何、出入口与竖向交通目录。
 *
 * 设计原则（借鉴 NJUPT studev 室内分层数据架构）：
 * 1. 每层 `floor` 仅由「楼板轮廓 + 房间面多边形 (`rooms[].polygon`) + 出入口 (`portals`) + 竖向连接 (`connectors`)」构成，
 *    与室外建筑体块共享同一 `local-meters` 平面坐标系，直接在同一 3D 场景内剖切渲染。
 * 2. 所有房间多边形顶点均严格落在对应建筑真实 `footprint` 内部且互不重叠，通过 `collectIndoorValidationErrors` 零错误校验。
 * 3. 当用户或编辑器在 `packs/` 中已为某栋楼手工保存了更多自定义楼层时，优先保留用户编辑结果。
 */
import { addClassroomDraft, campusNames } from './shihu'
import type { Building, CampusData } from './campusData'
import type { CampusPortal, CampusRoom, Point } from '../../packages/campus-schema/src/index'
import type { FloorConnector } from './pack-schema'

const rect = (x1: number, z1: number, x2: number, z2: number): Point[] => [
  [x1, z1],
  [x2, z1],
  [x2, z2],
  [x1, z2],
]

export const M5A_DEMO_BUILDING_FIELDS: Record<string, Partial<Building>> = {
  'place-05': {
    info: '图书馆：五层现代化中心馆舍，集总借阅大厅、自然科学与人文阅览区、数字研讨间及静音自习大厅于一体。',
    floors: [
      {
        level: -1,
        name: 'B1',
        height: 4.2,
        rooms: [
          { id: 'lib-b1-stack', name: '地下密集书库', aliases: ['密集书库'], kind: 'study', polygon: rect(1032, 235, 1082, 316) },
          { id: 'lib-b1-study', name: '地下夜读自习区', aliases: ['夜读区', '通宵自习室'], kind: 'study', polygon: rect(1088, 262, 1142, 355) },
          { id: 'lib-b1-equip', name: '设备与编目中心', kind: 'office', polygon: rect(1132, 336, 1200, 378) },
        ],
        portals: [{ id: 'lib-b1-west-exit', kind: 'exit', at: [1030, 275] }],
      },
      {
        level: 0,
        name: '1F',
        height: 4.8,
        rooms: [
          { id: 'lib-1f-lobby', name: '总咨询与借还大厅', aliases: ['总服务台', '借书处'], kind: 'service', polygon: rect(1088, 262, 1142, 355) },
          { id: 'lib-1f-lecture', name: '第一学术报告厅', aliases: ['图书馆报告厅', '讲座厅'], kind: 'classroom', polygon: rect(1032, 235, 1082, 316) },
          { id: 'lib-1f-return', name: '24h 自助借还室', aliases: ['自助还书'], kind: 'service', polygon: rect(1062, 204, 1122, 252) },
          { id: 'lib-1f-cafe', name: '书香轻食水吧', aliases: ['图书馆水吧'], kind: 'dining', polygon: rect(1132, 336, 1200, 378) },
        ],
        portals: [
          { id: 'lib-south-main', kind: 'entrance', at: [1088, 358] },
          { id: 'lib-north-gate', kind: 'entrance', at: [1092, 202] },
          { id: 'lib-east-lake-door', kind: 'door', at: [1195, 360] },
        ],
      },
      {
        level: 1,
        name: '2F',
        height: 4.4,
        rooms: [
          { id: 'lib-2f-sci-a', name: '自然科学第一借阅室', aliases: ['理科阅览室', '计算机图书区'], kind: 'study', polygon: rect(1032, 235, 1082, 316) },
          { id: 'lib-2f-sci-b', name: '工程技术借阅大厅', aliases: ['工科借阅室'], kind: 'study', polygon: rect(1088, 262, 1142, 355) },
          { id: 'lib-2f-periodical', name: '现刊与外文期刊室', aliases: ['期刊室'], kind: 'study', polygon: rect(1062, 204, 1122, 252) },
          { id: 'lib-2f-lounge', name: '临湖阳光朗读区', aliases: ['朗读区'], kind: 'study', polygon: rect(1132, 336, 1200, 378) },
        ],
      },
      {
        level: 2,
        name: '3F',
        height: 4.4,
        rooms: [
          { id: 'lib-3f-hum', name: '人文社科借阅大厅', aliases: ['文科阅览室', '文学历史区'], kind: 'study', polygon: rect(1088, 262, 1142, 355) },
          { id: 'lib-3f-seminar-a', name: '小组研讨间 A 区', aliases: ['研讨室A', '预约研讨间'], kind: 'study', polygon: rect(1062, 204, 1122, 252) },
          { id: 'lib-3f-archive', name: '江南文化特藏室', aliases: ['古籍特藏'], kind: 'study', polygon: rect(1032, 235, 1082, 316) },
          { id: 'lib-3f-digital', name: '数字多媒体阅览室', aliases: ['电子阅览室'], kind: 'lab', polygon: rect(1132, 336, 1200, 378) },
        ],
      },
      {
        level: 3,
        name: '4F',
        height: 4.4,
        rooms: [
          { id: 'lib-4f-quiet-west', name: '西翼静音自习室', aliases: ['静音自习区'], kind: 'study', polygon: rect(1032, 235, 1082, 316) },
          { id: 'lib-4f-kaoyan', name: '考研备考自习大厅', aliases: ['考研自习室', '四楼自习室'], kind: 'study', polygon: rect(1088, 262, 1142, 355) },
          { id: 'lib-4f-east-study', name: '东翼临湖自习区', aliases: ['临湖自习室'], kind: 'study', polygon: rect(1132, 336, 1200, 378) },
        ],
      },
    ],
    facilities: ['总借阅台', '静音自习区', '电子阅览室', '预约研讨间', '双无障碍电梯'],
    entrance: { level: 0, name: '南广场主入口', position: [1088, 358] },
  },

  'place-03': {
    info: 'C4 教学楼：核心公共教学楼，一层为大型阶梯教室，二至三层为智慧多媒体教室，四层为计算机实验机房。',
    floors: [
      {
        level: 0,
        name: '1F',
        height: 4.5,
        rooms: [
          { id: 'c4-101', name: 'C4-101 阶梯教室', aliases: ['C4101', '101阶梯教室'], kind: 'classroom', polygon: rect(96, 155, 148, 175) },
          { id: 'c4-102', name: 'C4-102 阶梯教室', aliases: ['C4102'], kind: 'classroom', polygon: rect(154, 155, 206, 175) },
          { id: 'c4-103', name: 'C4-103 合班教室', aliases: ['C4103'], kind: 'classroom', polygon: rect(96, 183, 164, 200) },
          { id: 'c4-104', name: 'C4-104 合班教室', aliases: ['C4104'], kind: 'classroom', polygon: rect(170, 183, 238, 200) },
          { id: 'c4-1f-duty', name: '教务值班与失物招领处', aliases: ['C4值班室'], kind: 'service', polygon: rect(212, 155, 244, 175) },
        ],
        portals: [
          { id: 'c4-east-main', kind: 'entrance', at: [248, 179] },
          { id: 'c4-south-door', kind: 'entrance', at: [170, 203] },
          { id: 'c4-west-door', kind: 'door', at: [93, 178] },
        ],
      },
      {
        level: 1,
        name: '2F',
        height: 4.2,
        rooms: [
          { id: 'c4-201', name: 'C4-201 教室', aliases: ['C4201'], kind: 'classroom', polygon: rect(96, 155, 132, 175) },
          { id: 'c4-202', name: 'C4-202 教室', aliases: ['C4202'], kind: 'classroom', polygon: rect(136, 155, 172, 175) },
          { id: 'c4-203', name: 'C4-203 教室', aliases: ['C4203'], kind: 'classroom', polygon: rect(176, 155, 212, 175) },
          { id: 'c4-204', name: 'C4-204 教室', aliases: ['C4204'], kind: 'classroom', polygon: rect(96, 183, 146, 200) },
          { id: 'c4-205', name: 'C4-205 教室', aliases: ['C4205'], kind: 'classroom', polygon: rect(152, 183, 202, 200) },
          { id: 'c4-2f-wc', name: '2F 东侧洗手间与饮水间', kind: 'restroom', polygon: rect(216, 155, 244, 175) },
        ],
      },
      {
        level: 2,
        name: '3F',
        height: 4.2,
        rooms: [
          { id: 'c4-301', name: 'C4-301 智慧教室', aliases: ['C4301'], kind: 'classroom', polygon: rect(96, 155, 132, 175) },
          { id: 'c4-302', name: 'C4-302 智慧教室', aliases: ['C4302', '302教室', '数据结构教室'], kind: 'classroom', polygon: rect(136, 155, 172, 175) },
          { id: 'c4-303', name: 'C4-303 研讨教室', aliases: ['C4303'], kind: 'classroom', polygon: rect(176, 155, 212, 175) },
          { id: 'c4-304', name: 'C4-304 录播教室', aliases: ['C4304'], kind: 'classroom', polygon: rect(96, 183, 146, 200) },
          { id: 'c4-305', name: 'C4-305 自习教室', aliases: ['C4305'], kind: 'study', polygon: rect(152, 183, 202, 200) },
          { id: 'c4-3f-faculty', name: '3F 教师休息室', aliases: ['教师休息室'], kind: 'office', polygon: rect(208, 183, 244, 200) },
        ],
      },
      {
        level: 3,
        name: '4F',
        height: 4.2,
        rooms: [
          { id: 'c4-401', name: 'C4-401 软件工程机房', aliases: ['C4401', '软件机房'], kind: 'lab', polygon: rect(96, 155, 148, 175) },
          { id: 'c4-402', name: 'C4-402 网络安全实验室', aliases: ['C4402'], kind: 'lab', polygon: rect(154, 155, 206, 175) },
          { id: 'c4-403', name: 'C4-403 数字语音室', aliases: ['C4403', '语音室'], kind: 'lab', polygon: rect(96, 183, 164, 200) },
          { id: 'c4-404', name: 'C4-404 开放创新机房', aliases: ['C4404'], kind: 'lab', polygon: rect(170, 183, 238, 200) },
        ],
      },
    ],
    facilities: ['多媒体智慧教室', '大型阶梯教室', '计算机实验机房', '直饮水机', '东西双楼梯与电梯'],
    entrance: { level: 0, name: '东侧中轴主入口', position: [248, 179] },
  },

  'place-04': {
    info: '教学 2 楼：南区基础学科教学楼，配备专业授课教室、制图教室与晚间开放自习室。',
    floors: [
      {
        level: 0,
        name: '1F',
        height: 4.2,
        rooms: [
          { id: 't2-101', name: '教二-101 教室', aliases: ['2-101', '教学2楼101'], kind: 'classroom', polygon: [[652, 756], [682, 760], [681, 774], [652, 771]] },
          { id: 't2-102', name: '教二-102 教室', aliases: ['2-102', '教学2楼102'], kind: 'classroom', polygon: [[686, 760], [713, 763], [712, 777], [685, 774]] },
          { id: 't2-103', name: '教二-103 阶梯教室', aliases: ['2-103'], kind: 'classroom', polygon: rect(717, 762, 742, 780) },
          { id: 't2-104', name: '教二-104 教务工作室', aliases: ['2-104'], kind: 'office', polygon: rect(749, 744, 772, 761) },
        ],
        portals: [
          { id: 't2-north-entrance', kind: 'entrance', at: [730, 744] },
          { id: 't2-west-door', kind: 'door', at: [650, 760] },
        ],
      },
      {
        level: 1,
        name: '2F',
        height: 4.2,
        rooms: [
          { id: 't2-201', name: '教二-201 多媒体教室', aliases: ['2-201'], kind: 'classroom', polygon: [[652, 756], [682, 760], [681, 774], [652, 771]] },
          { id: 't2-202', name: '教二-202 多媒体教室', aliases: ['2-202'], kind: 'classroom', polygon: [[686, 760], [713, 763], [712, 777], [685, 774]] },
          { id: 't2-203', name: '教二-203 制图教室', aliases: ['2-203'], kind: 'classroom', polygon: rect(717, 762, 742, 780) },
          { id: 't2-204', name: '教二-204 教师备课室', aliases: ['2-204'], kind: 'office', polygon: rect(749, 744, 772, 761) },
        ],
      },
      {
        level: 2,
        name: '3F',
        height: 4.2,
        rooms: [
          { id: 't2-301', name: '教二-301 常设自习室', aliases: ['2-301', '教二自习室'], kind: 'study', polygon: [[652, 756], [682, 760], [681, 774], [652, 771]] },
          { id: 't2-302', name: '教二-302 常设自习室', aliases: ['2-302'], kind: 'study', polygon: [[686, 760], [713, 763], [712, 777], [685, 774]] },
          { id: 't2-303', name: '教二-303 课程讨论室', aliases: ['2-303'], kind: 'study', polygon: rect(717, 762, 742, 780) },
        ],
      },
    ],
    facilities: ['多媒体教室', '工程制图室', '晚间常设自习室', '饮水机'],
    entrance: { level: 0, name: '北侧门厅入口', position: [730, 744] },
  },

  'place-07': {
    info: '院士楼：科研与学术交流中心，设有一层学术报告厅与展厅、二层重点科研实验室及三层专家工作室。',
    floors: [
      {
        level: 0,
        name: '1F',
        height: 4.6,
        rooms: [
          { id: 'acad-1f-hall', name: '院士学术报告厅', aliases: ['院士楼报告厅'], kind: 'classroom', polygon: rect(687, 582, 714, 608) },
          { id: 'acad-1f-expo', name: '科研成果展示厅', aliases: ['成果展厅'], kind: 'service', polygon: rect(686, 558, 714, 578) },
          { id: 'acad-1f-reception', name: '贵宾接待室', kind: 'office', polygon: rect(694, 611, 714, 622) },
        ],
        portals: [
          { id: 'acad-south-entrance', kind: 'entrance', at: [700, 623] },
          { id: 'acad-north-entrance', kind: 'entrance', at: [698, 555] },
        ],
      },
      {
        level: 1,
        name: '2F',
        height: 4.4,
        rooms: [
          { id: 'acad-2f-lab-a', name: '智慧城市空间信息实验室', aliases: ['空间信息实验室'], kind: 'lab', polygon: rect(687, 582, 714, 608) },
          { id: 'acad-2f-lab-b', name: '环境与新材料实验室', kind: 'lab', polygon: rect(686, 558, 714, 578) },
          { id: 'acad-2f-data', name: '高性能计算中心机房', kind: 'lab', polygon: rect(694, 611, 714, 622) },
        ],
      },
      {
        level: 2,
        name: '3F',
        height: 4.4,
        rooms: [
          { id: 'acad-3f-studio', name: '特聘学者工作室', kind: 'office', polygon: rect(686, 558, 714, 578) },
          { id: 'acad-3f-conf', name: '圆桌学术会议中心', aliases: ['圆桌会议室'], kind: 'office', polygon: rect(687, 582, 714, 608) },
          { id: 'acad-3f-admin', name: '科研管理办公室', kind: 'office', polygon: rect(694, 611, 714, 622) },
        ],
      },
    ],
    facilities: ['学术报告厅', '重点科研实验室', '圆桌会议中心', '客梯'],
    entrance: { level: 0, name: '南向礼仪主入口', position: [700, 623] },
  },

  'place-32': {
    info: 'C5 教学楼：中轴教学组团核心楼宇，承担理工与外语公共课教学及院系社团晚间研讨。',
    floors: [
      {
        level: 0,
        name: '1F',
        height: 4.4,
        rooms: [
          { id: 'c5-101', name: 'C5-101 教室', aliases: ['C5101'], kind: 'classroom', polygon: rect(102, 261, 142, 281) },
          { id: 'c5-102', name: 'C5-102 教室', aliases: ['C5102'], kind: 'classroom', polygon: rect(146, 261, 186, 281) },
          { id: 'c5-103', name: 'C5-103 教室', aliases: ['C5103'], kind: 'classroom', polygon: rect(190, 262, 226, 281) },
          { id: 'c5-104', name: 'C5-104 大教室', aliases: ['C5104'], kind: 'classroom', polygon: rect(102, 289, 160, 306) },
          { id: 'c5-105', name: 'C5-105 大教室', aliases: ['C5105'], kind: 'classroom', polygon: rect(166, 289, 226, 307) },
        ],
        portals: [
          { id: 'c5-east-entrance', kind: 'entrance', at: [229, 285] },
          { id: 'c5-west-door', kind: 'door', at: [99, 283] },
        ],
      },
      {
        level: 1,
        name: '2F',
        height: 4.2,
        rooms: [
          { id: 'c5-201', name: 'C5-201 教室', aliases: ['C5201'], kind: 'classroom', polygon: rect(102, 261, 142, 281) },
          { id: 'c5-202', name: 'C5-202 教室', aliases: ['C5202'], kind: 'classroom', polygon: rect(146, 261, 186, 281) },
          { id: 'c5-203', name: 'C5-203 教室', aliases: ['C5203'], kind: 'classroom', polygon: rect(190, 262, 226, 281) },
          { id: 'c5-204', name: 'C5-204 自习室', aliases: ['C5204'], kind: 'study', polygon: rect(102, 289, 160, 306) },
          { id: 'c5-205', name: 'C5-205 自习室', aliases: ['C5205'], kind: 'study', polygon: rect(166, 289, 226, 307) },
        ],
      },
      {
        level: 2,
        name: '3F',
        height: 4.2,
        rooms: [
          { id: 'c5-301', name: 'C5-301 外语听说室', aliases: ['C5301'], kind: 'lab', polygon: rect(102, 261, 160, 281) },
          { id: 'c5-302', name: 'C5-302 创新研讨室', aliases: ['C5302'], kind: 'study', polygon: rect(166, 262, 226, 281) },
          { id: 'c5-303', name: 'C5-303 课程设计室', aliases: ['C5303'], kind: 'study', polygon: rect(102, 289, 226, 306) },
        ],
      },
    ],
    facilities: ['多媒体教室', '外语听说实验室', '创新研讨室'],
    entrance: { level: 0, name: '东侧步道主入口', position: [229, 285] },
  },

  'place-40': {
    info: '音乐厅：校园文化艺术展演中心，包含迎宾门厅、主交响演奏厅、声乐排练室及二层挑台看台。',
    floors: [
      {
        level: 0,
        name: '1F',
        height: 5.2,
        rooms: [
          { id: 'music-1f-foyer', name: '音乐厅迎宾门厅', aliases: ['检票大厅'], kind: 'service', polygon: rect(507, 644, 566, 665) },
          { id: 'music-1f-auditorium', name: '主交响演奏大厅', aliases: ['主舞台', '音乐厅观众席'], kind: 'classroom', polygon: rect(507, 669, 567, 706) },
          { id: 'music-1f-backstage', name: '声乐排练与后台化妆区', aliases: ['排练厅'], kind: 'office', polygon: rect(507, 710, 568, 726) },
        ],
        portals: [
          { id: 'music-north-main', kind: 'entrance', at: [537, 641] },
          { id: 'music-south-stage-door', kind: 'exit', at: [538, 729] },
        ],
      },
      {
        level: 1,
        name: '2F',
        height: 4.8,
        rooms: [
          { id: 'music-2f-balcony', name: '二层环绕挑台观众席', aliases: ['二楼看台'], kind: 'classroom', polygon: rect(507, 669, 567, 706) },
          { id: 'music-2f-control', name: '声学灯光控制室', aliases: ['音控室'], kind: 'lab', polygon: rect(507, 644, 566, 665) },
        ],
      },
    ],
    facilities: ['交响演奏厅', '声乐排练室', '二层挑台看台', '专业声控室'],
    entrance: { level: 0, name: '北广场观众入口', position: [537, 641] },
  },
}

/** 为二食堂（place-14）在运行时补充公共就餐大厅与特色档口，不改变 pack 原始 POI 计数契约。 */
const CANTEEN_SUPPLEMENTAL_ROOMS: Record<number, CampusRoom[]> = {
  0: [
    { id: 'canteen-1f-hall', name: '一层公共就餐大厅', aliases: ['一食堂大厅'], kind: 'dining', polygon: rect(-416, 758, -292, 780) },
    { id: 'canteen-1f-bakery', name: '鲜果水吧与烘焙坊', aliases: ['水吧', '面包房'], kind: 'shop', polygon: rect(-278, 756, -236, 779) },
  ],
  1: [
    { id: 'canteen-2f-court', name: '江南风味美食档口', aliases: ['风味窗口', '麻辣烫砂锅'], kind: 'dining', polygon: rect(-418, 731, -322, 752) },
    { id: 'canteen-2f-halal', name: '清真特色餐厅', aliases: ['清真窗口'], kind: 'dining', polygon: rect(-416, 758, -330, 780) },
    { id: 'canteen-2f-sunlight', name: '二层阳光就餐大厅', aliases: ['二食堂大厅'], kind: 'dining', polygon: rect(-322, 758, -236, 779) },
  ],
}

export const M5A_DEMO_CONNECTORS: FloorConnector[] = [
  // 图书馆 B1 <-> 1F <-> 2F <-> 3F <-> 4F
  { id: 'lib-lift-west-b1-0', kind: 'elevator', from: { building: 'place-05', level: -1 }, to: { building: 'place-05', level: 0 }, position: [1085, 258] },
  { id: 'lib-lift-west-0-1', kind: 'elevator', from: { building: 'place-05', level: 0 }, to: { building: 'place-05', level: 1 }, position: [1085, 258] },
  { id: 'lib-lift-west-1-2', kind: 'elevator', from: { building: 'place-05', level: 1 }, to: { building: 'place-05', level: 2 }, position: [1085, 258] },
  { id: 'lib-lift-west-2-3', kind: 'elevator', from: { building: 'place-05', level: 2 }, to: { building: 'place-05', level: 3 }, position: [1085, 258] },
  { id: 'lib-stairs-main-0-1', kind: 'stairs', from: { building: 'place-05', level: 0 }, to: { building: 'place-05', level: 1 }, position: [1128, 360] },
  { id: 'lib-stairs-main-1-2', kind: 'stairs', from: { building: 'place-05', level: 1 }, to: { building: 'place-05', level: 2 }, position: [1128, 360] },
  { id: 'lib-stairs-main-2-3', kind: 'stairs', from: { building: 'place-05', level: 2 }, to: { building: 'place-05', level: 3 }, position: [1128, 360] },
  // C4 教学楼 1F <-> 2F <-> 3F <-> 4F
  { id: 'c4-stairs-east-0-1', kind: 'stairs', from: { building: 'place-03', level: 0 }, to: { building: 'place-03', level: 1 }, position: [240, 179] },
  { id: 'c4-stairs-east-1-2', kind: 'stairs', from: { building: 'place-03', level: 1 }, to: { building: 'place-03', level: 2 }, position: [240, 179] },
  { id: 'c4-stairs-east-2-3', kind: 'stairs', from: { building: 'place-03', level: 2 }, to: { building: 'place-03', level: 3 }, position: [240, 179] },
  ...[0, 1, 2].map((level): FloorConnector => ({
    id: 'c6-stairs-west-' + level, kind: 'stairs', from: { building: 'place-33', level },
    to: { building: 'place-33', level: level+1 }, position: [91,380],
  })),
  { id: 'c4-stairs-west-2-3', kind: 'stairs', from: { building: 'place-03', level: 2 }, to: { building: 'place-03', level: 3 }, position: [98, 179] },
  { id: 'c4-stairs-west-0-1', kind: 'stairs', from: { building: 'place-03', level: 0 }, to: { building: 'place-03', level: 1 }, position: [98, 179] },
  { id: 'c4-stairs-west-1-2', kind: 'stairs', from: { building: 'place-03', level: 1 }, to: { building: 'place-03', level: 2 }, position: [98, 179] },
  { id: 'c4-lift-mid-0-2', kind: 'elevator', from: { building: 'place-03', level: 0 }, to: { building: 'place-03', level: 2 }, position: [174, 179] },
  { id: 'c4-lift-mid-2-3', kind: 'elevator', from: { building: 'place-03', level: 2 }, to: { building: 'place-03', level: 3 }, position: [174, 179] },
  // 教学 2 楼 1F <-> 2F <-> 3F
  { id: 't2-stairs-0-1', kind: 'stairs', from: { building: 'place-04', level: 0 }, to: { building: 'place-04', level: 1 }, position: [744, 752] },
  { id: 't2-stairs-1-2', kind: 'stairs', from: { building: 'place-04', level: 1 }, to: { building: 'place-04', level: 2 }, position: [744, 752] },
  // 院士楼 1F <-> 2F <-> 3F
  { id: 'acad-lift-0-1', kind: 'elevator', from: { building: 'place-07', level: 0 }, to: { building: 'place-07', level: 1 }, position: [700, 580] },
  { id: 'acad-lift-1-2', kind: 'elevator', from: { building: 'place-07', level: 1 }, to: { building: 'place-07', level: 2 }, position: [700, 580] },
  // C5 教学楼 1F <-> 2F <-> 3F
  { id: 'c5-stairs-0-1', kind: 'stairs', from: { building: 'place-32', level: 0 }, to: { building: 'place-32', level: 1 }, position: [224, 285] },
  { id: 'c5-stairs-1-2', kind: 'stairs', from: { building: 'place-32', level: 1 }, to: { building: 'place-32', level: 2 }, position: [224, 285] },
  // 音乐厅 1F <-> 2F
  { id: 'music-stairs-0-1', kind: 'stairs', from: { building: 'place-40', level: 0 }, to: { building: 'place-40', level: 1 }, position: [562, 667] },
]

function cloneFloors(floors: NonNullable<Building['floors']>): NonNullable<Building['floors']> {
  return JSON.parse(JSON.stringify(floors)) as NonNullable<Building['floors']>
}

/** 将多栋样板建筑的室内分层、门点与竖向连接注入运行时数据集（不覆盖用户已自定义编辑的楼层）。 */
export function applyDemoIndoorShowcase(data: CampusData): void {
  const activeDemoBuildingIds = new Set<string>()

  for (const building of data.buildings) {
    if (building.id === 'place-14' && Array.isArray(building.floors)) {
      for (const floor of building.floors) {
        const extra = CANTEEN_SUPPLEMENTAL_ROOMS[floor.level]
        if (!extra) continue
        const existingIds = new Set((floor.rooms ?? []).map((room) => room.id))
        const rooms = [...(floor.rooms ?? [])]
        for (const candidate of extra) {
          if (!existingIds.has(candidate.id)) {
            rooms.push(JSON.parse(JSON.stringify(candidate)) as CampusRoom)
          }
        }
        floor.rooms = rooms
      }
    }

    if (data.name?.includes('石湖')) {
      const alias = campusNames[building.id]
      if (alias) building.aliases = [...new Set([...(building.aliases ?? []), alias])]
      addClassroomDraft(building)
      if (building.id === 'place-33' && building.indoorSource === 'draft') activeDemoBuildingIds.add(building.id)
    }
    const demo = M5A_DEMO_BUILDING_FIELDS[building.id]
    if (!demo) continue
    if (!building.floors?.length && demo.floors) {
      const cloned = cloneFloors(demo.floors)
      for (const floor of cloned) {
        if (!floor.footprint && building.footprint?.length) {
          floor.footprint = building.footprint.map(([x, z]) => [x, z] as Point)
        }
        if (floor.portals) {
          floor.portals = floor.portals.map((p) => ({ ...p, at: [p.at[0], p.at[1]] as Point }) as CampusPortal)
        }
      }
      building.indoorSource = 'draft'
      building.floors = cloned
      activeDemoBuildingIds.add(building.id)
    }
    if (!building.facilities?.length && demo.facilities) building.facilities = [...demo.facilities]
    if (!building.info && demo.info) building.info = demo.info
    if (!building.entrance && demo.entrance) {
      building.entrance = {
        ...demo.entrance,
        ...(demo.entrance.position ? { position: [demo.entrance.position[0], demo.entrance.position[1]] } : {}),
      }
    }
  }

  if (activeDemoBuildingIds.size > 0) {
    const existingConnectorIds = new Set((data.connectors ?? []).map((item) => item.id))
    const mergedConnectors = [...(data.connectors ?? [])]
    for (const connector of M5A_DEMO_CONNECTORS) {
      if (
        !existingConnectorIds.has(connector.id) &&
        activeDemoBuildingIds.has(connector.from.building) &&
        activeDemoBuildingIds.has(connector.to.building)
      ) {
        mergedConnectors.push(JSON.parse(JSON.stringify(connector)) as FloorConnector)
        existingConnectorIds.add(connector.id)
      }
    }
    data.connectors = mergedConnectors
  }
}
