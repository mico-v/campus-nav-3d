// The campus pack contains our schematic redrawing, not a live third-party map.
export const tianpingSource = 'https://www.makeamap.cn/map_share.html?id=4fffb745-cd84-4766-a062-f55eb8fa08c6&share=true&darkmode=1'

export const tianpingHighlights = new Set([
  'tp-west-gate', 'tp-library', 'tp-teaching-1', 'tp-canteen', 'tp-admin', 'tp-parcel',
])

export function tianpingLandmark(id: string): boolean {
  return tianpingHighlights.has(id) || /^tp-(teaching-[234]|dorm-(1|10|16))$/.test(id)
}
