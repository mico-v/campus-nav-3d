// Size in CSS pixels. Keep small labels readable by shortening them, then
// suppress minor places when even the short caption would cover the building.
export function buildingCaption(name: string, span: number, floors: number, selected: boolean, landmark: boolean) {
  const font = Math.max(selected ? 13 : 10, Math.min(17, 8.8 + .022 * span))
  const short = name.match(/^C\d+(?=教学楼)/)?.[0] ?? name
    .replace(/^第([一二三四])教学楼$/, '$1教')
    .replace(/^西区宿舍(\d+)组团(\d+)号楼$/, '$1组团$2幢')
    .replace(/^西区(\d+)组团宿管大厅$/, '$1组团大厅')
    .replace(/^西区田径场看台$/, '西看台')
    .replace(/^学生宿舍(\d+)号楼$/, '$1舍')
    .replace(/^综合服务中心＆超市$/, '超市')
  const fullWidth = /^西区(\d+组团宿管大厅|田径场看台)$/.test(name) ? 235
    : /^(学生宿舍|西区宿舍)/.test(name) ? 145 : 84
  const caption = span < fullWidth && !selected ? short : name
  const text = floors && span > 170 ? caption + ' · ' + floors + '层' : caption
  const units = Array.from(text).reduce((sum,c) => sum + (c.charCodeAt(0) < 128 ? .62 : 1), 0)
  const width = Math.ceil(font*(units+1.55)+3)
  return { text, font, width, height: Math.ceil(font*1.8+2),
    visible: selected || landmark || span >= Math.max(37,width*.9) }
}
