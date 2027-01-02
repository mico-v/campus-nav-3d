(() => {
  const D = window.SHIHU_SURVEY
  const M = window.SurveyMap
  const $ = id => document.getElementById(id)
  const map = $('map'), dialog = $('modal'), pts = M.stations
  const key = 'shihu.survey.1'
  let states = {}, saved = '', persistent=true, timer
  try {
    const a = JSON.parse(localStorage.getItem(key)||'{}')
    if(a && typeof a==='object' && a.points && typeof a.points==='object'){
      states=a.points
      saved=a.id
    }
  } catch { persistent=false }
  let point, group, zoom=1, pan=[0,0], road=-1
  function toast(s) {
    clearTimeout(timer)
    $('notice').textContent=s
    $('notice').style.display='block'
    timer=setTimeout(()=>$('notice').style.display='none',3200)
  }
  function save() {
    try {
      localStorage.setItem(key,JSON.stringify({id:point.id,points:states}))
    } catch { persistent=false }
    if(!persistent) toast('本机无法保存进度，请在关闭前导出记录')
  }
  function draw() {
    const width=map.clientWidth,height=map.clientHeight
    if(!width||!height||!group)return
    pan=[width,height].map((v,i)=>Math.max(-v*(zoom-1)/2,Math.min(v*(zoom-1)/2,pan[i])))
    map.setAttribute('viewBox','0 0 '+width+' '+height)
    map.innerHTML=M.render({group,width,height,zoom,pan,states,active:point.id,road}).svg
  }
  const count = list => list.filter(p=>states[p.id]?.s==='已拍').length
  const data = () => states[point.id] ||= {}
  const dir = p => M.heading(p)
  const currentStatus = p => states[p.id]?.s||'未拍'
  const code = i => 'R'+String(i+1).padStart(2,'0')
  function status(){
    $('total').textContent=count(pts)+' / '+pts.length
    $('count').textContent='本区已拍 '+count(group.p)+' / '+group.p.length
    $('state').textContent=currentStatus(point)
    $('skip').textContent=currentStatus(point)==='未拍'?'待补':'重置状态'
    $('done').textContent=currentStatus(point)==='已拍'?'下一未拍点':'已拍，下一点'
    draw()
  }
  function roads(){
    $('roads').innerHTML=point.r.length ? '<b>沿线补拍</b>　<small>点路名查看紫线，通行待核</small><br>'+
      point.r.map(i=>'<button data-road="'+i+'" class="'+(road===i?'lit':'')+'">'+code(i)+' '+D.roads[i].name+'</button>').join('') :
      '<b>补录支路</b>　<small>拍实际来路、分岔与出口，记下连到哪栋楼。</small>'
  }
  function openPoint(id){
    const p=pts.find(v=>v.id===id)||pts[0]
    const same=point?.id===p.id
    point=p
    group=D.groups.find(g=>g.key===p.id[0])
    if(location.hash!=='#'+p.id){
      try{history.replaceState(null,'','#'+p.id)}catch{/* local reader */}
    }
    if(!same){zoom=1;pan=[0,0];road=-1}
    $('choose').textContent=group.key+' · '+group.name
    $('camera').href='../capture.html?station='+p.id
    $('id').textContent=p.id
    $('heading').textContent='朝'+dir(p)+' '+['↑','↗','→','↘','↓','↙','←','↖'][M.bearing(p)/45]
    $('where').textContent=p.loc
    $('subject').textContent='对准'+p.aim
    $('shot').textContent=p.shot+'。'
    $('files').value=states[p.id]?.f||''
    $('memo').value=states[p.id]?.m||''
    $('way').textContent=group.way
    $('tip').textContent=group.tip
    $('prev').disabled=p===pts[0]
    $('next').disabled=p===pts.at(-1)
    document.querySelector('.scroll').scrollTop=0
    roads()
    status()
    save()
  }
  for(const [id,k] of [['files','f'],['memo','m']]) $(id).oninput=e=>{
    data()[k]=e.target.value
    save()
  }
  $('roads').onclick=e=>{
    const s=e.target.closest('[data-road]')?.dataset.road
    if(s===undefined)return
    road=road===Number(s)?-1:Number(s)
    roads()
    draw()
  }
  function move(n){
    const other=pts[pts.indexOf(point)+n]
    if(other)openPoint(other.id)
  }
  $('prev').onclick=()=>move(-1)
  $('next').onclick=()=>move(1)
  $('skip').onclick=()=>{
    const skip=currentStatus(point)==='未拍'
    data().s=skip?'待补':''
    save()
    status()
    if(skip)move(1)
  }
  $('done').onclick=()=>{
    const done=currentStatus(point)==='已拍'
    data().s='已拍'
    status()
    save()
    const i=pts.indexOf(point)
    const next=done?[...pts.slice(i+1),...pts.slice(0,i)].find(p=>currentStatus(p)!=='已拍'):pts[i+1]
    if(!next)return toast('已记下。请导出记录，检查待补点。')
    if(next.id[0]!==group.key)toast('已切换至 '+next.id[0]+' 区，可先导出本次记录')
    openPoint(next.id)
  }
  function modal(title,html){
    $('title').textContent=title
    $('sheet').innerHTML=html
    dialog.showModal()
    $('sheet').scrollTop=0
  }
  $('close').onclick=()=>dialog.close()
  $('guide').onclick=()=>modal('现场拍法与回传',$('manual').innerHTML)
  const row=p=>'<button class="row '+(point===p?'active':'')+'" data-id="'+p.id+'"><b>'+p.id+'</b><span>'+p.loc+' · 朝'+dir(p)+'</span><small>'+currentStatus(p)+'</small></button>'
  $('queue').onclick=()=>modal(group.key+' · '+group.name,'<p>'+group.way+'</p><p>'+group.tip+'</p>'+group.p.map(row).join(''))
  $('choose').onclick=()=>{
    const html='<svg role="group" aria-label="全校分区索引" viewBox="0 0 660 340">'+M.render({mode:'index',width:660,height:340}).svg+'</svg>'+
      D.groups.map(g=>'<button class="row '+(group===g?'active':'')+'" data-id="'+g.p[0].id+'"><b>'+g.key+'</b>'+g.name+'<small>'+count(g.p)+' / '+g.p.length+'</small></button>').join('')
    modal('全校分区 · 点字母进入','<div class="search"><input type="search" id="search" placeholder="查 A07、图书馆、C6 或待补"></div><div id="results">'+html+'</div>')
    $('search').oninput=e=>{
      const q=e.target.value.trim().toUpperCase()
      const hits=pts.filter(p=>[p.id,p.loc,p.aim,p.shot,currentStatus(p),...p.b.map(i=>D.build[i].name),...p.r.map(i=>code(i)+D.roads[i].name)].join(' ').toUpperCase().includes(q))
      $('results').innerHTML=q ? hits.map(row).join('')||'<p>未匹配，请试试点号或楼名。</p>' : html
      $('sheet').scrollTop=0
    }
  }
  $('sheet').onclick=e=>{
    const el=e.target.closest('[data-id],[data-point]')
    if(el){
      dialog.close()
      openPoint(el.dataset.id||el.dataset.point+'01')
    }
  }
  $('export').onclick=()=>{
    const csv=[['分区','点号','站位','镜头','目标','要点','状态','原始照片编号','现场备注','相关道路']]
    for(const g of D.groups)for(const p of g.p){
      const v=states[p.id]||{}
      csv.push([g.name,p.id,p.loc,dir(p),p.aim,p.shot,currentStatus(p),v.f||'',v.m||'',p.r.map(code).join(' ')])
    }
    const quote=s=>'"'+(/^[\s]*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
    const url=URL.createObjectURL(new Blob(['\uFEFF'+csv.map(a=>a.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
    const a=document.createElement('a')
    a.href=url
    a.download='石湖取材-'+new Date().toISOString().slice(0,10)+'-'+count(pts)+'点.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(()=>URL.revokeObjectURL(url),60000)
    toast('已生成全校记录，请将 CSV 与原图一同保存')
  }
  function resize(f,x=0,y=0){
    const z=Math.min(8,Math.max(1,zoom*f))
    pan=[x,y].map((v,i)=>v+(pan[i]-v)*z/zoom)
    zoom=z
    draw()
  }
  $('plus').onclick=()=>resize(1.5)
  $('minus').onclick=()=>resize(1/1.5)
  $('fit').onclick=()=>resize(0)
  const touches=new Map()
  let tapped='', first
  function center(){
    const [a,b]=Array.from(touches.values())
    return b?[(a[0]+b[0])/2,(a[1]+b[1])/2,Math.hypot(b[0]-a[0],b[1]-a[1])]:[...a,0]
  }
  function coords(e){
    const r=map.getBoundingClientRect()
    return [e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2]
  }
  map.onpointerdown=e=>{
    if(e.button!==0)return
    touches.set(e.pointerId,coords(e))
    first=coords(e)
    tapped=touches.size===1?e.target.closest('[data-point]')?.dataset.point:''
    map.setPointerCapture(e.pointerId)
  }
  map.onpointermove=e=>{
    if(!touches.has(e.pointerId))return
    const [x,y,d]=center()
    const a=coords(e)
    if(Math.hypot(first[0]-a[0],first[1]-a[1])>6)tapped=''
    touches.set(e.pointerId,a)
    const [u,v,s]=center()
    pan[0]+=u-x
    pan[1]+=v-y
    resize(d?s/d:1,u,v)
  }
  map.onpointerup=e=>{
    touches.delete(e.pointerId)
    if(tapped)openPoint(tapped)
    tapped=''
  }
  map.onpointercancel=e=>{touches.delete(e.pointerId);tapped=''}
  map.onwheel=e=>{e.preventDefault();resize(e.deltaY<0?1.2:1/1.2,...coords(e))}
  document.onkeydown=e=>{
    const a=e.target.closest('[data-point]')
    if(a&&['Enter',' '].includes(e.key)){
      e.preventDefault()
      if(dialog.open)dialog.close()
      openPoint(a.dataset.point.length===1?a.dataset.point+'01':a.dataset.point)
    }
  }
  function load(){openPoint(location.hash.slice(1).toUpperCase()||saved)}
  window.addEventListener('hashchange',load)
  load()
  new ResizeObserver(draw).observe(map)
})()
