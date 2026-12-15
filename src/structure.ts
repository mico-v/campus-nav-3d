import './structure.css'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { libraryPanel } from './data/libraryPlan'
import { structureModel, type StructureMode } from './scene/structureModel'

const modes = { floor: '单层剖面', stack: '整楼分解', hall: '阶梯教室', court: '围合庭院' }
const floors = Array.from({length:11}, (_,i) => i + 1)
const param = Number(new URLSearchParams(location.search).get('floor'))
let floor = floors.includes(param) ? param : 3
let mode: StructureMode = 'floor'
let selected = -1
const el = (id: string) => document.getElementById(id)!
el('structure').innerHTML = `
  <header>
    <div class="brand row"><div class="logo"><svg width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.7" viewBox="0 0 24 24"><path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/></svg></div>
      <div><h1>石湖图书馆</h1><small>苏州科技大学 · 空间研究</small></div>
    </div>
    <nav aria-label="展示模式">${Object.entries(modes).map(([m,title])=>`<button data-mode="${m}">${title}</button>`).join('')}</nav>
  </header>
  <main>
    <div class="tools"><strong id="viewname"></strong>
      <div class="row" id="tools">
        <button class="zoom" id="less" aria-label="缩小">−</button><button class="zoom" id="more" aria-label="放大">+</button>
        <button id="top">俯视</button><button id="reset">复位</button>
      </div>
    </div>
    <div id="stage"><div id="markers"></div></div>
    <div id="legend" class="legend"></div>
  </main>
  <aside>
    <div class="headline"><h2 id="title"></h2><p class="muted" id="desc"></p></div>
    <div class="floors" id="floors">${floors.map(n=>`<button data-floor="${n}">${n}F</button>`).join('')}</div>
    <input type="search" id="find" aria-label="搜索馆内区域" placeholder="查馆内区域">
    <div id="details"></div><footer id="foot"></footer>
  </aside>`
const search = el('find') as HTMLInputElement
const stage = el('stage')
const markers = el('markers')
const scene = new THREE.Scene()
const camera = new THREE.OrthographicCamera(-250,250,250,-250,1,4000)
let renderer: THREE.WebGLRenderer | undefined
let controls: OrbitControls | undefined
let model: ReturnType<typeof structureModel> | undefined
const ray = new THREE.Raycaster()

function render() {
  if (!renderer) return
  renderer.render(scene,camera)
  const placed: { x: number; y: number }[] = []
  const size = Math.min(26, markers.firstElementChild?.getBoundingClientRect().height || 26)
  const { clientWidth, clientHeight } = stage
  model?.labels.forEach((item,i)=>{
    const marker = markers.children[i] as HTMLElement
    const p = item.position.clone().project(camera)
    const x = p.x * clientWidth / 2, y = p.y * clientHeight / 2
    // When the view is edge-on or zoomed out, overlapping badges obscure the model.
    const crowded = placed.some(pos => Math.hypot(pos.x - x, pos.y - y) < size)
    marker.style.visibility = crowded ? 'hidden' : 'visible'
    if (!crowded) placed.push({ x, y })
    marker.style.left = (p.x+1)*50 + '%'
    marker.style.top = (1-p.y)*50 + '%'
  })
}
function fit() {
  if (!renderer) return
  const w = Math.max(1,stage.clientWidth), h = Math.max(1,stage.clientHeight)
  const aspect = w/h
  const stack = mode === 'stack'
  const size = Math.max(stack ? 696 : 335, (stack ? 554 : 477) / aspect)
  camera.top = size/2
  camera.bottom = -size/2
  camera.right = size*aspect/2
  camera.left = -camera.right
  camera.updateProjectionMatrix()
  renderer.setSize(w,h)
  render()
}
function reset(top = false) {
  if (!controls) return
  const sample = mode === 'court' || mode === 'hall'
  controls.target.set(0, sample ? 42 : 0,0)
  const position = top ? [0,950,.01] : mode === 'stack' ? [370,235,980]
    : sample ? [360,720,770] : [160,990,555]
  camera.position.fromArray(position)
  camera.zoom = 1
  controls.update()
  fit()
}
function zoom(factor:number) {
  camera.zoom = THREE.MathUtils.clamp(camera.zoom*factor,.6,5)
  camera.updateProjectionMatrix()
  render()
}
function choose(n:number, index=-1) {
  const changeView = mode !== 'floor'
  mode = 'floor'
  floor = n
  selected = index
  search.value = ''
  update(changeView)
  el('details').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
}
function mount() {
  try {
    renderer = new THREE.WebGLRenderer({alpha:true, antialias:true})
  } catch {
    el('tools').hidden = true
    document.querySelectorAll<HTMLButtonElement>('nav button').forEach(b => b.disabled = b.dataset.mode !== 'floor')
    return
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  const canvas = renderer.domElement
  stage.prepend(canvas)
  const light = new THREE.DirectionalLight(0xfff9eb,1.9)
  light.position.set(-350,690,400)
  scene.add(new THREE.HemisphereLight(0xf6fbff,0xc2d1db,1.8),light)
  controls = new OrbitControls(camera,canvas)
  controls.minZoom = .6
  controls.maxZoom = 5
  controls.maxPolarAngle = Math.PI / 2.05
  controls.addEventListener('change',render)
  let start: number[] | null = null
  canvas.addEventListener('pointerdown', e=>{ start = e.isPrimary ? [e.clientX,e.clientY] : null })
  canvas.addEventListener('click',e=>{
    if (!model || !start || Math.hypot(e.clientX-start[0],e.clientY-start[1])>5) return
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera)
    const hit = ray.intersectObjects(model.picks,false)[0]?.object.userData
    if (hit) choose(hit.floor,hit.room ?? -1)
  })
  new ResizeObserver(fit).observe(stage)
  el('reset').onclick = () => reset()
  el('top').onclick = () => reset(true)
  el('less').onclick = () => zoom(1/1.25)
  el('more').onclick = () => zoom(1.25)
}
function list() {
  const query = search.value.trim()
  const items = (query ? floors : [floor]).flatMap(n => libraryPanel(n).zones.flatMap((zone,i) =>
    zone.name.includes(query) ? [`<button data-room="${i}" data-at="${n}" aria-pressed="${n===floor && i===selected}"><b>${query?n+'F':i+1}</b>${zone.name}</button>`] : []))
  el('details').innerHTML = items.join('') || '<p>未找到该区域，请试试“阅览”或“自修”。</p>'
}
function update(reframe=true) {
  el('structure').dataset.mode = mode
  const { zones, openings, unnamed } = libraryPanel(floor)
  const sample = mode === 'hall' || mode === 'court'
  const stack = mode === 'stack'
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b=>b.setAttribute('aria-pressed', String(mode===b.dataset.mode)))
  document.querySelectorAll<HTMLButtonElement>('[data-floor]').forEach(b=>b.setAttribute('aria-pressed', String(floor===Number(b.dataset.floor))))
  search.hidden = el('floors').hidden = sample
  el('details').scrollTop = 0
  if (sample) {
    el('title').textContent = mode==='hall' ? '跨两层的教室' : '三层围合庭院'
    el('desc').textContent = '独立结构示例 · 非图书馆实况'
    el('viewname').textContent = '结构示例'
    el('details').innerHTML = mode==='hall'
      ? '<p>二层楼板沿教室四周布置，讲台上方留空。九排座位逐排升高，最后一排与二层平台齐平。</p><p>切到俯视可观察二层开口与座位的关系。</p>'
      : '<p>三层楼板在同一位置留出院子，周围用回廊连接四面房间。俯视时，能从最高层直接看到庭院里的树。</p><p>改变每一层的开口范围，还能表示退台或局部挑空。</p>'
    el('legend').textContent = '拖动旋转 · 双指缩放'
    el('foot').textContent = '仅演示结构关系，未对应校内具体建筑。'
  } else {
    el('title').textContent = floor + 'F · 图书馆'
    el('desc').textContent = zones.length+' 个标注区'+(floor>=10?' · 10、11 层共图':floor>=8?' · 8、9 层共图':' · 导览图转绘')
    el('viewname').textContent = !renderer ? '平面图 · 东向上' : stack ? '分层 · 点击楼板' : '单层 · 拖动旋转'
    el('legend').innerHTML = !renderer ? '当前设备使用二维示意' : stack ? '11 层 · 楼板间距已放大' :
      '<span><i></i>导览蓝区</span>' + (floor<=2?'<span><i class="orange"></i>导览橙区</span>':'') +
      (openings.length?'<span><i class="atrium"></i>中庭示意</span>':'')+'<span>俯视图东向上</span>'
    el('foot').textContent = '示意模型 · 未测量。' + (floor===2?'总服务台为文字估位。':floor>=8?'8–11 层双中庭待核。':floor>=5?'5–7 层单中庭待核。':'留白处未推定通道。')
    list()
    const active = el('floors').querySelector<HTMLElement>('[aria-pressed=true]')!
    el('floors').scrollLeft += active.getBoundingClientRect().left - el('floors').getBoundingClientRect().left - el('floors').clientWidth/2 + active.clientWidth/2
  }
  if (!renderer) {
    stage.innerHTML = `<svg class="diagram" viewBox="0 0 380 230">${zones.map((z,i)=>`<polygon data-room="${i}" data-at="${floor}" points="${z.points.join(' ')}" fill="${selected===i?'#00736b':z.orange?'#ef9d5e':'#72c2d3'}"/>`).join('')}${openings.map(p=>`<polygon fill="none" stroke="#168681" stroke-width="2" stroke-dasharray="4 2" points="${p.join(' ')}"/>`).join('')}${unnamed.map(p=>`<polygon fill="#efad76" points="${p.join(' ')}"/>`).join('')}</svg>`
    return
  }
  if (model) {
    scene.remove(model.group)
    model.group.traverse(o=>{
      if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
        o.geometry.dispose()
        o.material.dispose()
      }
    })
  }
  model = structureModel(mode, floor, selected)
  scene.add(model.group)
  markers.innerHTML = model.labels.map(({index,text})=>stack
    ? `<button class="${index===floor?'hot':''}" data-jump="${index}">${text}</button>`
    : `<button class="${index===selected?'hot':''}" data-room="${index}" data-at="${floor}" aria-label="${zones[index].name}">${text}</button>`).join('')
  if (reframe) reset()
  else render()
}
search.addEventListener('input',list)
el('structure').addEventListener('click',e=>{
  const target = (e.target as Element).closest<HTMLElement>('[data-mode],[data-floor],[data-room],[data-jump]')
  if (!target) return
  const d = target.dataset
  if (d.mode) { mode=d.mode as StructureMode; search.value=''; update() }
  else if (d.floor || d.jump) choose(Number(d.floor ?? d.jump))
  else if (d.room !== undefined) choose(Number(d.at),Number(d.room))
})
mount()
update()
