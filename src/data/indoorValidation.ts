/**
 * 统一的室内数据（房间 / 门点 / 竖向交通）保存前错误收集。
 *
 * 供建模页前端（保存 / 导出 / 校验按钮）与后端存储层（FilePackStore / MemoryPackStore / 导入接口）
 * 共用同一套红线口径：
 * - error 级别问题（少于 3 点的多边形、越出楼板轮廓、重复 ID、非法类型/坐标、悬空楼层连接）阻断落盘；
 * - warning 级别提醒（尚未描轮廓的占位房间、门点落在楼层外接台阶等）允许保存并在面板提示。
 */
import type { CampusData } from './campusData.ts'
import { validateConnectors } from '../editor/connectorOps.ts'
import { validateDoors, validateRooms } from '../editor/roomOps.ts'

export function collectIndoorValidationErrors(data: CampusData): string[] {
  const errors: string[] = []

  for (const issue of validateRooms(data)) {
    if (issue.level === 'error') {
      errors.push(`室内数据不合法：${issue.message}`)
    }
  }

  for (const building of data.buildings) {
    for (const floor of building.floors ?? []) {
      for (const issue of validateDoors(data, building.id, floor.level)) {
        // outside-footprint 是台阶/外廊门口提醒，不阻断保存；其余结构性错误必须拦截。
        if (issue.code !== 'outside-footprint') {
          errors.push(`室内门点不合法（${building.id} ${floor.level}F）：${issue.message}`)
        }
      }
    }
  }

  if (Array.isArray((data as { connectors?: unknown }).connectors)) {
    for (const issue of validateConnectors(data)) {
      if (issue.level === 'error') {
        errors.push(`竖向交通不合法：${issue.message}`)
      }
    }
  }

  return errors
}
