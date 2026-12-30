// Campus [x,z] projection. Bearings follow the drawing, never a GPS or device heading.
window.SurveyMap = (() => {
  const D = window.SHIHU_SURVEY
  const groups = D.groups
  const stations = groups.flatMap(g => g.p)
  const dirs = ['N','NE','E','SE','S','SW','W','NW']
  const bearing = p => dirs.indexOf(p.o) * 45
  const heading = p => ['北','东北','东','东南','南','西南','西','西北'][dirs.indexOf(p.o)]
  const colors = {
    academic:'#c6dcef', dorm:'#efd9b4', gate:'#81c2b1', library:'#97ceca',
    canteen:'#efbeaa', service:'#f4cbba', sports:'#cbcbe4', landscape:'#b1d6ad'
  }
  const round = n => +n.toFixed(2)
  const path = points => 'M' + points.map(a=>a.join(',')).join(' ')
  const poly = (points,fill) => points?.length ? `<path d="${path(points)}Z" fill="${fill}"/>` : ''
  const lines = (points,stroke,width) => `<path d="${path(points)}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`
  const field = f => poly(f.ring,'#a1cda8') + f.fills.map(([s,p])=>poly(p,s==='track'?'#e8b3a6':s==='court'?'#a1c9dc':'#99c99f')).join('') +
    f.lines.map(r=>lines(r,'#ffffff',.85)).join('')
  const base = [
    poly(D.boundary,'#e6eee1'),
    ...D.water.map(p=>poly(p,'#a6d8e8')),
    ...D.field.map(field),
    ...[true,false].flatMap(edge => D.roads.map(r=>lines(r.path,edge?'#bdcfcc':'#fffffd',r.w+(edge?1.5:0)))),
    '<g stroke="#718e9c" stroke-width=".88">',
    ...D.build.map(b=>poly(b.ring,b.wings.length?'#93caba':colors[b.kind]||'#c8daea')+
      b.wings.map(w=>poly(w,colors.academic)).join('')+poly(b.extra,'#efbeaa')+poly(b.link,'#4f9792')),
    '</g>'
  ].join('')
  const whole = [-755,-469,2448,1150]
  // Index anchors are deliberately separate from camera stations.
  const anchors = [[-153,360],[158,230],[375,340],[-173,153],[150,-18],[-219,571],[-419,874],[96,822],
    [540,373],[651,102],[1080,-1],[1082,295],[1368,531],[639,649],[941,594],[890,933],[1567,151],[2101,-224],[1914,60]]
  function render({group,width:w,height:h,active='',states={},zoom=1,pan=[0,0],mode='zone',paper=false,road=-1}){
    const index = mode==='index', full = mode==='full'
    const points = index ? groups.map((g,i)=>({id:g.key,x:anchors[i][0],y:anchors[i][1],aim:g.name})) : full ? stations : group.p
    const [l,t,r,b] = index||full ? whole : group.lim
    const margin = full ? 24 : paper ? 22 : 10
    const usable = w - (paper || index ? 0 : 40)
    const k = Math.min((usable-2*margin)/(r-l),(h-2*margin)/(b-t))*zoom
    const ox = usable/2-(l+r)/2*k+pan[0], oy = h/2-(t+b)/2*k+pan[1]
    const xy = (x,y) => [round(x*k+ox),round(y*k+oy)]
    const loc = points.map(p=>xy(p.x,p.y))
    const fs = full ? 24 : paper ? 16 : 11
    const ideal = full ? 25 : paper ? (index ? 23 : 18) : index ? Math.min(17,Math.max(9,w/45)) : Math.min(17,Math.max(12,w/40))
    const rad = loc.map(([x,y],i) => {
      const gap=Math.min(...loc.map(([a,b],j)=>i===j?Infinity:Math.hypot(a-x,b-y)))
      return Math.min(ideal,Math.max(paper ? 12 : 9.7,gap/(index?2.25:3.12)))
    })
    const overlay = road>=0 ? lines(D.roads[road].path,'#8f3f9f',5/k) : ''
    let svg = `<rect width="${w}" height="${h}" fill="#f3f6f1"/><g stroke-linejoin="round" stroke-linecap="round" transform="translate(${ox},${oy}) scale(${k})">${base}${overlay}</g>`
    const boxes = loc.map(([x,y],i)=>[x,y,rad[i]*(index?1.2:2.05),rad[i]*(index?1.2:2.05)])
    if (!paper && !index) {
      boxes.push([w-19,h-60,22,65],[w-19,17,20,20])
    }
    const highlighted = new Set(points.find(p=>p.id===active)?.b||[])
    const buildings = D.build.map((b,i)=>({b,i})).sort((a,b)=>Number(highlighted.has(b.i))-Number(highlighted.has(a.i)))
    for (const {b,i} of buildings) {
      if (index) continue
      const [x,y]=xy(...b.pos)
      const text = b.n
      const font = highlighted.has(i) ? fs*1.12 : fs
      const width = Array.from(text).reduce((u,c)=>u+(c.charCodeAt(0)<128?.62:1),0)*font/2+2
      const xs=b.ring.map(q=>q[0])
      if (b.kind!=='gate' && !highlighted.has(i) && !paper && (!xs.length || (Math.max(...xs)-Math.min(...xs))*k < width*1.18)) continue
      const candidates = [[x,y]]
      if (b.wings.length) {
        for(const wing of b.wings)candidates.push(xy((wing[0][0]+wing[2][0])/2,(wing[0][1]+wing[2][1])/2))
      }
      if (b.kind==='gate') candidates.push([x,y-2*font],[x,y+2*font])
      const pos=candidates.find(([a,b])=>a>=width&&a<=w-width&&b>=font&&b<=h-font&&
        !boxes.some(([s,t,u,v])=>Math.abs(a-s)<width+u && Math.abs(b-t)<font*.65+v))
      if (!pos) continue
      boxes.push([...pos,width,font*.65])
      svg+=`<text x="${pos[0]}" y="${pos[1]+font*.345}" font-size="${font}" text-anchor="middle" stroke="#f7fbf6" stroke-width="${fs*.28}" paint-order="stroke" font-weight="650" fill="${highlighted.has(i)?'#004a46':'#395964'}">${text}</text>`
    }
    let cone=''
    const glyphs=points.map((p,i)=>{
      const [x,y]=loc[i],r=rad[i], d=index?0:bearing(p)
      const current=p.id===active
      const status=states[p.id]?.s
      const fill=current?'#ad3b15':status==='已拍'?'#18815a':status==='待补'?'#855d96':'#064f50'
      const label=index||full?p.id:p.id.slice(1)
      const attr=paper?'':`data-point="${p.id}" role="button" tabindex="0" aria-label="${p.id} ${p.aim}"`
      if(current)cone=`<path transform="translate(${x} ${y}) rotate(${d})" d="M0,0 L-30,-72 Q0,-84 30,-72 Z" fill="#ed7b32" opacity=".22"/>`
      const triangle=`<g transform="rotate(${d})">
        <path d="M-8,-13 L0,-26 8,-13 Z" fill="#d74a13" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></g>`
      return `<g ${attr} transform="translate(${x} ${y}) scale(${r/12})">
        <circle r="17" fill="transparent"/>
        ${current?'<circle r="15" fill="#ffc797" stroke="#ff8332"/>':''}
        <circle r="12" fill="${fill}" stroke="white" stroke-width="1.6"/>
        <text y="${full?3.1:3.7}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${full?9:index?13:11}" font-weight="700" fill="white">${label}</text>
        ${index?'':triangle}
        ${!index&&status?'<circle cx="9" cy="9" r="4.3" stroke="#fff" fill="'+(status==='已拍'?'#169557':'#855d96')+'"/>':''}
      </g>`
    })
    const idx=points.findIndex(p=>p.id===active)
    if(idx>=0)glyphs.push(...glyphs.splice(idx,1))
    return {svg:svg+cone+glyphs.join(''),k,xy,loc,rad,ox,oy}
  }
  return {render,heading,bearing,stations,whole}
})()
