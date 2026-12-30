import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { readFile } from 'node:fs/promises'

const server = process.env.CAMPUS_TEST_URL ? null : await preview({preview:{host:'127.0.0.1',port:4188,strictPort:true}})
const url = (process.env.CAMPUS_TEST_URL ?? 'http://127.0.0.1:4188') + '/survey/index.html'
const browser = await chromium.launch({executablePath:process.env.CAMPUS_CHROME_EXECUTABLE})
try {
  const page = await browser.newPage({viewport:{width:393,height:852},isMobile:true,hasTouch:true})
  const issues = []
  page.on('pageerror', e => issues.push(e.message))
  await page.goto(url+'#A01')
  const data = await page.evaluate(() => {
    const {groups,build,water,roads,env,boundary} = window.SHIHU_SURVEY
    const points = groups.flatMap(g=>g.p)
    const inside = (p,r) => r.filter(([x,y],i)=>{
      const [a,b] = r[(i+1)%r.length]
      return (y>p.y)!==(b>p.y) && p.x<x+(a-x)*(p.y-y)/(b-y)
    }).length%2
    return {
      ids:points.map(p=>p.id),
      invalid:points.filter(p=>!Number.isFinite(window.SurveyMap.bearing(p)) ||
        window.SurveyMap.bearing(p)<0 || !p.loc || !p.aim || !p.shot || !inside(p,boundary) ||
        water.some(r=>inside(p,r)) || build.some(b=>inside(p,b.ring)||inside(p,b.extra))).map(p=>p.id),
      missing:[[build,'b'],[roads,'r'],[env,'env']].map(([list,key])=>list.filter((_,i)=>!points.some(p=>p[key].includes(i))).length),
      sizes:[groups.length,points.length,build.length,roads.length,env.length]
    }
  })
  assert.deepEqual(data.sizes,[19,225,97,59,12])
  assert.equal(new Set(data.ids).size,data.ids.length)
  assert.deepEqual(data.invalid,[])
  assert.deepEqual(data.missing,[0,0,0])
  const get = id=>page.locator('#'+id)
  await page.locator('[data-point="A07"]').tap({timeout:4000})
  assert.equal(await get('id').textContent(),'A07')
  await get('files').fill('IMG_4120–4125')
  await get('memo').fill('=1+2, "说明"')
  await get('done').tap()
  await page.reload()
  assert.equal(await get('id').textContent(),'A08')
  await get('prev').tap()
  assert.equal(await get('files').inputValue(),'IMG_4120–4125')
  assert.equal(await get('state').textContent(),'已拍')
  await page.locator('#roads button').first().tap()
  assert.equal(await page.locator('#map path[stroke="#8f3f9f"]').count(),1)
  await get('choose').tap()
  await get('search').fill('L07')
  await page.locator('[data-id="L07"]').tap()
  assert.equal(await get('heading').textContent(),'朝北 ↑')
  await get('skip').tap()
  const download = page.waitForEvent('download')
  await get('export').tap()
  const csv = await readFile(await (await download).path(),'utf8')
  assert.equal(csv.trim().split('\r\n').length,226)
  assert.ok(csv.includes('IMG_4120–4125') && csv.includes('待补') && csv.includes("'=1+2"))
  for(const [width,height] of [[320,568],[390,844],[844,390],[1280,800]]) {
    await page.setViewportSize({width,height})
    await page.waitForTimeout(130)
    const bad = await page.evaluate(()=>{
      const el = document.querySelector('#map')
      const {width,height,x,y} = el.getBoundingClientRect()
      const reserved = [...document.querySelectorAll('.tools,.north')].map(o=>o.getBoundingClientRect())
      const problems = []
      for(const group of window.SHIHU_SURVEY.groups){
        const {loc} = window.SurveyMap.render({group,width,height})
        loc.forEach(([a,b],i)=>{
          if(reserved.some(r=>a+x>r.left-6 && a+x<r.right+6 && b+y>r.top-6 && b+y<r.bottom+6))problems.push(group.p[i].id)
        })
      }
      if(document.documentElement.scrollWidth>innerWidth || document.querySelector('footer').getBoundingClientRect().bottom>innerHeight+1)problems.push('overflow')
      return problems
    })
    console.log(width,height,bad)
    assert.deepEqual(bad,[])
  }
  assert.deepEqual(issues,[])
  console.log('PASS survey coverage, map pins, search, status, local persistence and CSV')
} finally {
  await browser.close()
  if(server) await new Promise(resolve=>server.httpServer.close(resolve))
}
