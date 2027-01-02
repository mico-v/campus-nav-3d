import { heading, label, type Shot } from './model'
import { bundle } from './export'

export const el = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T

export function library(load: (id: string) => Promise<Blob>, edit: (s: Shot) => void) {
  const dialog = el<HTMLDialogElement>('library')
  const download = el<HTMLAnchorElement>('download')
  const items = el('items')
  const urls: string[] = []
  const chosen = new Set<string>()
  let list: Shot[] = [],
    busy = false,
    file: File | undefined
  function reset() {
    if (file) URL.revokeObjectURL(download.href)
    file = undefined
    download.removeAttribute('href')
    el('ready').hidden = true
  }
  function refresh() {
    reset()
    el('pack').disabled = !chosen.size
    el('all').textContent = chosen.size === list.length ? '取消全选' : '全选'
    const mb = list.reduce((n, s) => n + (chosen.has(s.id) ? s.bytes : 0), 0) / 1048576
    el('summary').textContent =
      '已选 ' +
      chosen.size +
      ' / ' +
      list.length +
      ' 张 · ' +
      mb.toFixed(1) +
      ' MB · ' +
      (mb > 100 ? '建议分批导出。' : '点照片可补标。') +
      '含原图与位置，请私下分享。'
  }
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  dialog.onclose = () => {
    reset()
    urls.splice(0).forEach((url) => URL.revokeObjectURL(url))
    items.replaceChildren()
  }
  el('all').onclick = () => {
    const select = chosen.size !== list.length
    chosen.clear()
    if (select) list.forEach((s) => chosen.add(s.id))
    items.querySelectorAll('input').forEach((box) => {
      box.checked = select
    })
    refresh()
  }
  el('pack').onclick = async () => {
    const selected = list.filter((s) => chosen.has(s.id)).reverse()
    if (busy || !selected.length) return
    reset()
    busy = true
    dialog.querySelectorAll('button,input').forEach((e) => e.setAttribute('disabled', ''))
    const update = (n: number) => {
      el('summary').textContent = '正在打包 ' + n + ' / ' + selected.length + ' 张，请保持页面打开'
    }
    update(0)
    try {
      file = await bundle(selected, load, update)
      download.href = URL.createObjectURL(file)
      download.download = file.name
      el('share').hidden = !navigator.canShare?.({ files: [file] })
      el('ready').hidden = false
      el('summary').textContent =
        '已打包 ' + selected.length + ' 张 · ' + (file.size / 1048576).toFixed(1) + ' MB，下载后再清理本机记录。'
    } catch {
      el('summary').textContent = '打包失败，请减少勾选的张数后重试。'
    } finally {
      busy = false
      dialog.querySelectorAll('button,input').forEach((e) => e.removeAttribute('disabled'))
    }
  }
  el('share').onclick = async () => {
    if (!file) return
    try {
      await navigator.share({ files: [file] })
    } catch {
      el('summary').textContent = '未分享，可改用下载 ZIP。'
    }
  }
  return (shots: Shot[]) => {
    if (dialog.open) return
    list = shots
    chosen.clear()
    items.replaceChildren()
    if (!list.length) items.textContent = '暂无照片。按快门拍摄，或从相册导入。'
    for (const s of list) {
      const row = document.createElement('div')
      row.className = 'item'
      const check = document.createElement('input')
      check.type = 'checkbox'
      check.checked = true
      check.setAttribute('aria-label', '选择 ' + (s.station || s.recordedAt))
      chosen.add(s.id)
      check.onchange = () => {
        if (check.checked) chosen.add(s.id)
        else chosen.delete(s.id)
        refresh()
      }
      const button = document.createElement('button')
      const thumb = new Image()
      thumb.alt = ''
      thumb.src = URL.createObjectURL(s.thumbnail)
      urls.push(thumb.src)
      const title = document.createElement('span')
      const angle = heading(s, s.direction)
      title.textContent = [s.station || '自由拍摄', s.floor, angle ? label(angle.degrees) : '缺朝向']
        .filter(Boolean)
        .join(' · ')
      const info = document.createElement('small')
      const date = s.capturedAt ? new Date(s.capturedAt).toLocaleString('zh-CN', { hour12: false }) : '时间未知'
      info.textContent = [date, s.position ? '已标站位' : s.fix ? '仅经纬度' : '缺位置', s.note.slice(0, 36)]
        .filter(Boolean)
        .join(' · ')
      title.append(info)
      button.append(thumb, title)
      button.onclick = () => {
        dialog.close()
        edit(s)
      }
      row.append(check, button)
      items.append(row)
    }
    el('all').hidden = el('pack').hidden = !list.length
    refresh()
    dialog.showModal()
    items.scrollTop = 0
  }
}
