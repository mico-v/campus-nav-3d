import { describe, expect, it } from 'vitest'
import { createDataSource, toCampusData } from '../src/data/adapter'
import { exterior, pointOnly } from '../src/data/shihu'
import { indoorDraft } from '../src/navigation/indoor-route'
import { walkingGuide } from '../src/navigation/guide'
import { planRoute, planRouteWithVia } from '../src/navigation/route'
import { pointInWorldPolygon } from '../src/scene/displayRules'

const data = toCampusData(await createDataSource({ kind: 'static' }).load())
const index = (name: string) => data.buildings.findIndex(b => b.name === name)
const gate = index('二号门')
const c4 = index('C4教学楼')
const c5 = index('C5教学楼')
const c6 = index('C6教学楼')

describe('石湖室外步行预览', () => {
  it('保留旧建筑数据，四个具名轮廓仅用于外观', () => {
    for (const i of [c4,c5,c6,index('图书馆')]) {
      const b = data.buildings[i]
      expect(exterior(b).footprint).not.toEqual(b.footprint)
      const changed = { ...b, footprint: b.footprint!.slice(1) }
      expect(exterior(changed)).toBe(changed)
    }
  })
  it('经范公桥到 C4 西侧，不绕道东区或穿过显示的楼体', () => {
    const route = planRoute(data,gate,c4).route!
    expect(route.geometry.every(([x]) => x < 65)).toBe(true)
    expect(walkingGuide(route,data.buildings,true).map(s => s.text)).toContain('范公桥旁路口左转')
    for (const b of data.buildings.filter(b => b.category !== 'gate' && !pointOnly(b))) {
      const shape = exterior(b).footprint!
      for (let i = 1; i < route.geometry.length; i++) {
        const [x,z] = route.geometry[i-1], [a,c] = route.geometry[i]
        for (let t = 0; t <= 1; t += .01) {
          if (pointInWorldPolygon([x+(a-x)*t,z+(c-z)*t],shape)) throw Error(b.name)
        }
      }
    }
    expect(planRoute(data,c4,gate).route!.distanceMeters).toBeCloseTo(route.distanceMeters)
  })
  it('同一节点附近的两栋楼可分别接入步道', () => {
    const result = planRoute(data,index('教学2楼'),index('教学3楼'))
    expect(result.error).toBeNull()
    expect(result.route!.distanceMeters).toBeGreaterThan(0)
    expect(result.route!.stops.every(s => !s.nodeId.startsWith('__runtime'))).toBe(true)
  })
  it('途经点与路线几何共用投影', () => {
    const result = planRouteWithVia(data,{originIndex:gate,via:[c5],destinationIndex:c4,mode:'pedestrian'})
    const route = result.route!
    expect(route.stops.map(s => s.name)).toEqual(['二号门','C5教学楼','C4教学楼'])
    for (const s of route.stops) expect(route.geometry).toContainEqual(s.position)
  })
})
describe('推测楼层不参与实地路线', () => {
  it('逐层生成楼梯和教室门点，走廊终点在门边', () => {
    for (const i of [c4,c6]) {
      const building = data.buildings[i]
      expect(building.indoorSource).toBe('draft')
      for (const floor of building.floors!) {
        for (const room of floor.rooms!) {
          const steps = indoorDraft(data,building,room.name)
          expect(steps,room.name).toHaveLength(floor.level+1)
        }
      }
    }
    expect(indoorDraft(data,data.buildings[c4],'C4-302 智慧教室').at(-1)?.points.at(-1)).toEqual([154,175])
  })
  it('C5 静态样板不借车库或台阶穿楼', () => {
    const b = data.buildings[c5]
    for (const floor of b.floors!) {
      for (const room of floor.rooms!) expect(indoorDraft(data,b,room.name)).toEqual([])
    }
  })
  it('缺失楼梯或编辑过的正式楼层不能套用样板', () => {
    const b = data.buildings[c4]
    expect(indoorDraft({...data,connectors:[]},b,'C4-302 智慧教室')).toEqual([])
    expect(indoorDraft(data,{...b,indoorSource:undefined},'C4-302 智慧教室')).toEqual([])
  })
})
