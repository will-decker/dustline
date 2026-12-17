import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {pathToFileURL} from 'node:url'
import {browserSession} from './browser.mjs'

const [address='http://127.0.0.1:5195/',dir='.cache/expansion/photo',res='1440',mode='chase']=process.argv.slice(2)
const w=+res,h=Math.round(w*9/16)
const base=address==='offline'?pathToFileURL('DUSTLINE.html').href:address
mkdirSync(dir,{recursive:true})
const {browser,page,gpu,errors}=await browserSession(w,h)
const results={gpu,w,h,errors,checks:[]}
const view=async name=>page.screenshot({path:dir+'/'+name+'.png'})
const check=async(label)=>{
  const stats=await page.evaluate(()=>{
    const s=window.describe()
    const mem=window.stage.renderer.info.memory
    return {state:s.screen,at:+s.elapsed.toFixed(5),hits:s.hits,energy:s.charge,outcome:s.state,selected:document.querySelector('#frame-select').valueAsNumber,
      photo:document.body.classList.contains('editing'),hud:!document.querySelector('#hud').hidden,cam:window.stage.camera.position.toArray().map(k=>+k.toFixed(3)),
      fov:window.stage.camera.fov,textures:mem.textures,geometries:mem.geometries}
  })
  results.checks.push({label,...stats})
  return stats
}
const save=async(name)=>{
  const t=performance.now()
  const download=page.waitForEvent('download',{timeout:35000})
  await page.locator('#save-photo').click()
  const d=await download
  await d.saveAs(dir+'/'+name+'.png')
  const f=readFileSync(dir+'/'+name+'.png')
  const r=[f.readUInt32BE(16),f.readUInt32BE(20)]
  assert.ok(f.length>4e5)
  assert.ok(r[0]>w&&r[1]>h)
  if(w===1920||w===1440)assert.deepEqual(r,[3840,2160])
  const ms=Math.round(performance.now()-t)
  console.log(name,r,ms+' ms',f.length)
  results.checks.push({label:name,ms,r,size:f.length})
}
try{
  await page.goto(base+'?test&mode='+mode+'&noReplay')
  await page.waitForFunction(()=>window.loop&&document.querySelector('#boot').hidden,null,{timeout:40000})
  await page.keyboard.down('w')
  await page.evaluate(()=>{
    let fire=-2
    const f=window.stage.film,render=f.render
    f.render=(_,c)=>c.updateMatrixWorld(true)
    // Fast-forward a completed run with the reference path. Restore the
    // live renderer before opening the photo editor or capturing any views.
    try{
      for(let i=0;i<5800&&window.describe().screen==='driving';i++){
        const s=window.describe()
        const shot=!!s.target&&s.visible&&(s.air>.62||s.warning>.13||s.mode==='duel')&&s.elapsed>fire+1.21
        if(shot)fire=s.elapsed
        window.loop(10,0,shot)
      }
    }finally{f.render=render}
    window.paintFrame(0)
  })
  await page.keyboard.up('w')
  const first=await check('before')
  console.log('Result',first)
  assert.equal(first.state,'result')
  await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('#interrupt')).opacity)>.99)
  await view('result')
  await page.locator('#picture').click()
  const start=await check('editor')
  assert.ok(start.photo&&!start.hud)
  await view('editor')
  await save('wide')
  const b=await check('printed')
  assert.equal(start.textures,b.textures)
  assert.equal(start.geometries,b.geometries)
  assert.deepEqual(start.cam,b.cam)
  await page.locator('#frame-select').focus()
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(i=>window.describe().replay.progress>i/360,start.selected)
  const next=await check('tick')
  assert.equal(next.selected,start.selected+1)
  assert.ok(next.at>start.at)
  await page.keyboard.press('Home')
  await page.waitForFunction(()=>window.describe().replay.progress===0)
  const early=await check('rewind')
  assert.ok(early.at<start.at)
  await page.keyboard.press('End')
  await page.waitForFunction(()=>window.describe().replay.progress===1)
  const end=await check('late')
  assert.ok(end.at>start.at)
  await view('last')
  await page.locator('#compose-reset').click()
  await page.locator('#compose').click()
  await page.mouse.move(w*.29,h*.47)
  await page.mouse.down()
  await page.mouse.move(w*.565,h*.546,{steps:7})
  await page.mouse.up()
  await page.locator('#closer').click()
  await page.waitForFunction(f=>window.stage.camera.fov<f,start.fov)
  const close=await check('composed')
  assert.notDeepEqual(close.cam,start.cam)
  await view('orbit')
  await save('rover')
  await page.locator('#wider').click()
  await page.locator('#compose-reset').click()
  const back=await check('reset')
  assert.deepEqual(back.cam,start.cam)
  assert.equal(back.at,start.at)
  assert.equal(back.fov,start.fov)
  await page.locator('#frame-select').focus()
  await page.keyboard.press('Escape')
  const last=await check('after')
  for(const f of ['at','energy','outcome','hits','state'])assert.equal(last[f],first[f])
  assert.ok(!last.photo)
  await page.locator('#picture').click()
  await page.locator('#photo-close').click()
  await page.locator('#watch').click()
  await page.evaluate(()=>{for(let i=0;i<78;i++)window.loop(10,-1)})
  assert.equal((await check('watched')).state,'result')
  await page.keyboard.press('r')
  assert.equal((await check('restart')).state,'driving')
  await view('restart')
  assert.deepEqual(errors,[])
  results.passed=true
  console.log('Editor OK')
}finally{
  writeFileSync(dir+'/photo-check.json',JSON.stringify(results,null,2)+'\n')
  await browser.close()
}
