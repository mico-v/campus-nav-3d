import { campusFromUrl, campuses, campusUrl, type CampusKey } from '../core/campuses'
import './campus-picker.css'

export function campusPicker(key: CampusKey): string {
  const options = Object.entries(campuses).map(([value, campus]) =>
    `<option value="${value}"${key === value ? ' selected' : ''}>${campus.name}${campus.ready ? '' : ' · 待绘制'}</option>`,
  )
  return `<label class="campus-picker">
    <span aria-hidden="true">${campuses[key].name.slice(0, 2)}<span class="campus-suffix">校区</span></span>
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <select aria-label="切换校区">${options.join('')}</select>
  </label>`
}

export function bindCampusPicker(key: CampusKey, view?: '2d' | '3d'): void {
  const select = document.querySelector<HTMLSelectElement>('.campus-picker select')!
  select.value = key
  select.addEventListener('change', () => {
    const next = select.value as CampusKey
    select.value = key
    if (next === key || !Object.hasOwn(campuses, next)) return
    const url = campusUrl(new URL(location.href), next)
    if (view) url.searchParams.set('view', view)
    location.assign(url)
  })
  // Safari may restore form values from history independently of the URL.
  window.addEventListener('pageshow', () => { select.value = key })
}

export function activeCampus(): CampusKey {
  const key = campusFromUrl(new URL(location.href))
  if (!key || !campuses[key].ready) throw new Error('校区地图尚未开放')
  return key
}
