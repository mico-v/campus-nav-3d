import { campuses, campusUrl, type CampusKey } from '../core/campuses'
import { bindCampusPicker, campusPicker } from './campus-picker'
import '../theme/tokens.css'
import './campus-waiting.css'

// A schematic icon, deliberately unrelated to either campus's actual geometry.
const mapIcon = `<svg class="waiting-map" viewBox="0 0 280 174" fill="none" aria-hidden="true">
  <ellipse cx="139" cy="143" rx="101" ry="14" fill="currentColor" opacity=".08"/>
  <g stroke="currentColor" stroke-width="2" stroke-linejoin="round">
    <path d="M22 133L55 58l57-19-17 75zM163 140l16-77 55-19 26 72z" fill="var(--primary-soft)"/>
    <path d="M95 114l17-75 67 24-16 77z" fill="var(--surface)"/>
    <path d="M46 122q20-42 60-30t46 9q18-4 41-14" stroke-dasharray="4 6" stroke-linecap="round" stroke-width="3"/>
    <path d="M192 88s-25-28-25-44a25 25 0 0 1 50 0c0 16-25 44-25 44Z" fill="currentColor"/>
    <circle cx="192" cy="44" r="9" fill="var(--surface)"/>
    <path d="M56 27h16m-8-8v16m163 100h12m-6-6v12" stroke-linecap="round"/>
  </g>
</svg>`

export function showWaiting(key: CampusKey | null) {
  const name = key ? campuses[key].name : '未找到该校区'
  document.title = name + ' · CampusNav'
  document.querySelector('#app')!.innerHTML = `
    <main class="campus-waiting">
      <header><a href="./index.html" aria-label="返回项目首页">CampusNav <span>3D</span></a>
        ${key ? campusPicker(key) : ''}
      </header>
      <section>
        ${mapIcon}
        <p class="waiting-kicker">苏州科技大学</p>
        <h1>${name}</h1>
        <p>${key ? '地图待绘制，暂未开放地点搜索和路线规划。' : '请检查链接中的校区名称。'}</p>
        <a id="open-shihu">打开石湖校区地图 <span aria-hidden="true">→</span></a>
      </section>
    </main>`
  document.querySelector<HTMLAnchorElement>('#open-shihu')!.href = campusUrl(new URL(location.href), 'shihu').href
  if (key) bindCampusPicker(key)
}
