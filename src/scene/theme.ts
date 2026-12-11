/**
 * 3D 场景视觉令牌与高度层序栈。
 *
 * 借鉴 NJUPT studev 的克制建筑白模语言：
 * - 日间以浅暖灰白石材体块为主，辅以低饱和类别色差与清晰檐口线，彻底淘汰刺眼高饱和纯色块；
 * - 夜间（深色主题）切换为深石板底图、炭灰建筑体量与暖色室内透光窗格；
 * - 室内剖切按功能分区（教室 / 自习阅览 / 实验室 / 餐饮 / 商铺 / 服务 / 办公 / 选中态）提供日夜双套色板。
 */

export type SceneThemeMode = 'light' | 'dark'

export const LAYER = {
  // Keep the ground below all authored map layers and building footprints.
  // This avoids coplanar depth competition when the camera moves around a building.
  ground: -0.2,
  zone: 0.02,
  field: 0.08,
  fieldSurface: 0.12,
  waterBed: 0.1,
  water: 0.18,
  waterBank: 0.24,
  waterShore: 0.3,
  roadSidewalk: 0.28,
  roadCasing: 0.34,
  road: 0.42,
  roadCurb: 0.46,
  roadMarking: 0.48,
  bridgeDeck: 0.9,
  bridgeRail: 2.5,
  building: 0.5,
  marker: 0.55,
  indoorSlab: 0.85,
} as const

export interface SceneThemePalette {
  background: string
  ground: string
  roof: string
  roofSelected: string
  selected: string
  road: string
  roadCasing: string
  buildingEdge: string
  selectedEdge: string
  plinth: string
  trim: string
  window: string
  windowEmissive: string
  windowEmissiveIntensity: number
  slab: string
  slabEdge: string
  shellGhost: string
  hemiSky: string
  hemiGround: string
  hemiIntensity: number
  keyLight: string
  keyIntensity: number
  fillLight: string
  fillIntensity: number
}

export const SCENE_PALETTE: Record<SceneThemeMode, SceneThemePalette> = {
  light: {
    background: '#eaf0f5',
    ground: '#e6ebe3',
    roof: '#fafbfd',
    roofSelected: '#fff1f3',
    selected: '#e11d48',
    road: '#9aa2a9',
    roadCasing: '#cfd5da',
    buildingEdge: '#64748b',
    selectedEdge: '#be123c',
    plinth: '#d5dde5',
    trim: '#f4f2ec',
    window: '#557187',
    windowEmissive: '#000000',
    windowEmissiveIntensity: 0,
    slab: '#f8fafc',
    slabEdge: '#64748b',
    shellGhost: '#cbd5e1',
    hemiSky: '#ffffff',
    hemiGround: '#c4cec9',
    hemiIntensity: 1.62,
    keyLight: '#fff8ec',
    keyIntensity: 1.48,
    fillLight: '#dcecf8',
    fillIntensity: 0.5,
  },
  dark: {
    background: '#0c1218',
    ground: '#111820',
    roof: '#2a3542',
    roofSelected: '#4c1d2e',
    selected: '#fb7185',
    road: '#28313b',
    roadCasing: '#1b222a',
    buildingEdge: '#4b5b6e',
    selectedEdge: '#fda4af',
    plinth: '#19222b',
    trim: '#354250',
    window: '#f2c98a',
    windowEmissive: '#e09f45',
    windowEmissiveIntensity: 0.42,
    slab: '#1a232d',
    slabEdge: '#52657a',
    shellGhost: '#334155',
    hemiSky: '#8ab4d8',
    hemiGround: '#0a0f14',
    hemiIntensity: 0.95,
    keyLight: '#b8d4f2',
    keyIntensity: 1.05,
    fillLight: '#385270',
    fillIntensity: 0.45,
  },
}

export const COLORS = {
  background: SCENE_PALETTE.light.background,
  ground: SCENE_PALETTE.light.ground,
  roof: SCENE_PALETTE.light.roof,
  roofSelected: SCENE_PALETTE.light.roofSelected,
  selected: SCENE_PALETTE.light.selected,
  road: SCENE_PALETTE.light.road,
  roadCasing: SCENE_PALETTE.light.roadCasing,
  buildingEdge: SCENE_PALETTE.light.buildingEdge,
  selectedEdge: SCENE_PALETTE.light.selectedEdge,
} as const

// 克制建筑白模分类色：以暖砂岩、浅灰白与低饱和青灰区分建筑组团，保持整体校园建筑质感统一。
export const BUILDING_COLOR: Record<string, string> = {
  dorm: '#dfe8f2',
  academic: '#eee5dc',
  landscape: '#3d8b78',
  sports: '#e4ebe7',
  service: '#eae5ed',
  admin: '#e2eae5',
  library: '#e4ecf0',
  gate: '#b84a4a',
  canteen: '#f0e3d5',
  poi: '#e2e7ed',
}

export const BUILDING_COLOR_DARK: Record<string, string> = {
  dorm: '#222e3c',
  academic: '#2c2927',
  landscape: '#245247',
  sports: '#222d2b',
  service: '#292935',
  admin: '#222e2a',
  library: '#22313d',
  gate: '#702f32',
  canteen: '#332b24',
  poi: '#252c34',
}

export const ROOM_PALETTE: Record<SceneThemeMode, Record<string, string>> = {
  light: {
    classroom: '#c4dff6',
    study: '#9de0d1',
    lab: '#c7d3f4',
    dining: '#f7d3aa',
    shop: '#f2c8de',
    service: '#b9e5e1',
    office: '#dcdFEA',
    restroom: '#d2dae3',
    other: '#e3e7ed',
    picked: '#e11d48',
  },
  dark: {
    classroom: '#214869',
    study: '#1b5c50',
    lab: '#293d6b',
    dining: '#634121',
    shop: '#572c48',
    service: '#1e524e',
    office: '#323846',
    restroom: '#29333e',
    other: '#2a303a',
    picked: '#fb7185',
  },
}
