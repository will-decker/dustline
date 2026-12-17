import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {browserSession} from './browser.mjs'

const [base='http://127.0.0.1:5189/',dest='.cache/expansion/ui',variant='menu']=process.argv.slice(2)
const offline=base==='offline'
const launch=offline?pathToFileURL('DUSTLINE.html').href:base
const {browser,page,errors,gpu}=await browserSession(1440,900)
mkdirSync(dest,{recursive:true})
const report={gpu,offline,variant,errors,missing:[],network:[],pass:false,issues:[],screens:{}}
let scene=page
const inspect=p=>{
  p.on('requestfailed',r=>report.missing.push(r.url().slice(0,150)))
  p.on('response',r=>{if(r.status()>=400)report.missing.push(r.url().slice(0,150))})
  p.on('request',r=>{const u=new URL(r.url());if(u.protocol.startsWith('http')&&(offline||u.origin!==new URL(launch).origin))report.network.push(u.origin)})
  if(p!==page)p.on('pageerror',e=>errors.push(e.message))
}
const boot=async(p=scene)=>{
  inspect(p)
  if(offline)await p.context().setOffline(true)
  const start=performance.now()
  await p.goto(launch+(variant==='test'?'?test':''))
  await p.waitForFunction(()=>document.querySelector('#boot').hidden||!document.querySelector('#retry-load').hidden,null,{timeout:48000})
  assert.equal(await p.locator('#boot').isHidden(),true)
  await p.evaluate(()=>document.fonts.ready)
  console.log('Boot in '+Math.round(performance.now()-start)+' ms')
}
const click=async css=>scene.locator(css).click({timeout:3500})
const screen=async name=>scene.waitForFunction(name=>document.body.dataset.screen===name,name,{timeout:5000})
const snap=async name=>{
  await scene.waitForTimeout(370)
  const state=await scene.evaluate(()=>{
    const controls=[...document.querySelectorAll('button,#download,#invite,#stats,#objective,#advice,#room-hint,#legend,#network-scope,.site,h1,h2')]
      .map(e=>{const r=e.getBoundingClientRect();return {id:e.id||e.title||e.textContent.trim().slice(0,14),x:r.x,y:r.y,w:r.width,h:r.height,tag:e.tagName}})
      .filter(a=>a.w>0&&a.h>0)
    const issues=[]
    for(const [i,a] of controls.entries()){
      if(a.x< -1||a.y< -1||a.x+a.w>innerWidth+1||a.y+a.h>innerHeight+1)issues.push('clipped '+a.id)
      for(const b of controls.slice(i+1)){
        if(Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>2&&Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>2)
          issues.push(a.id+' overlaps '+b.id)
      }
    }
    return {selector:document.body.dataset.screen,w:innerWidth,h:innerHeight,issues,buttons:controls.length,touch:matchMedia('(pointer:coarse)').matches}
  })
  report.screens[name]=state
  for(const issue of state.issues)report.issues.push([name,issue])
  await scene.screenshot({path:dest+'/'+name+'.jpg',quality:94})
}
const size=async(w,h)=>scene.setViewportSize({width:w,height:h})
const key=async k=>scene.keyboard.press(k)
const mode=async name=>click('[data-mode="'+name+'"]')
try{
  await boot()
  if(variant==='test'){
    const read=()=>scene.evaluate(()=>window.describe())
    await key('v');assert.equal(await scene.locator('#lens').getAttribute('aria-pressed'),'true')
    await key('Enter');await screen('driving')
    const advance=()=>scene.evaluate(()=>{window.loop(12);return window.describe()})
    assert.equal((await advance()).seat,true)
    await scene.keyboard.down('q')
    const reverse=await advance()
    assert.ok(reverse.rear&&!reverse.seat)
    await scene.keyboard.up('q')
    assert.equal((await advance()).seat,true)
    await key('v')
    assert.equal((await advance()).seat,false)
    await scene.evaluate(()=>{for(let i=0;i<160&&window.describe().screen==='driving';i++)window.loop(106,0)})
    const f=await read();assert.equal(f.state,'discharged');assert.equal(f.screen,'result')
    await snap('failure');await click('#again')
    const retry=await read()
    assert.ok(retry.s>=420&&retry.sector>0&&retry.charge>0&&retry.shots===0)
    await key('p');await snap('pause-checkpoint')
    await click('#restart');assert.equal((await read()).sector,retry.sector)
    await key('r');assert.equal((await read()).sector,0)
    await key('p');await click('#home')
    await mode('quick');await key('Enter')
    await scene.evaluate(()=>{for(let i=0;i<61&&window.describe().screen==='driving';i++)window.loop(94,1)})
    assert.equal((await read()).screen,'replay')
    await snap('relay');await key('Escape')
    assert.equal((await read()).state,'delivered')
    await click('#watch');await screen('replay')
    await scene.evaluate(()=>window.loop(274))
    await snap('replay');await key('Escape')
    assert.equal((await read()).state,'delivered')
    const views=[[1440,900],[1280,720],[1024,768],[844,390],[667,375],[390,844],[360,740],[320,568]]
    for(const [w,h] of views){await size(w,h);await snap('result-'+w)}
    await click('#home');await size(1366,768);await mode('duel');await key('Enter')
    await scene.keyboard.down('w');await scene.evaluate(()=>window.loop(330));await scene.keyboard.up('w')
    await key('r');await scene.evaluate(()=>window.loop(3))
    const a=await read();assert.ok(a.elapsed>2.5&&a.points.length===2)
    await scene.evaluate(()=>{for(let i=0;i<320&&window.describe().screen==='driving';i++)window.loop(91)})
    assert.equal((await read()).screen,'replay')
    await key('Escape');await screen('result');assert.equal((await read()).state,'lost')
    await snap('loss')
    await click('#again');assert.deepEqual((await read()).points,[0,0])
    await key('p');await click('#home');await mode('chase')
    await scene.evaluate(()=>window.snap(126))
    await snap('approach')
    report.tested=['first person','rear view','restore','depletion','checkpoint','restart','pause','quick delivery','skip','replay','duel recovery','AI defeat','rematch']
  }else{
    const absent=await scene.evaluate(()=>!window.game&&!window.describe&&!window.loop&&!window.stage&&!window.snap)
    assert.ok(absent)
    await snap('chase')
    for(const i of [1,2,3,0]){
      await click('#paint button:nth-of-type('+(i+1)+')')
      const active=await scene.locator('#paint button[aria-pressed=true]').getAttribute('aria-label')
      assert.ok(active)
      await snap('paint-'+i)
    }
    await mode('quick');await snap('quick')
    await click('#lens');assert.equal(await scene.locator('#lens').getAttribute('aria-pressed'),'true')
    await scene.keyboard.down('w');await screen('driving');await scene.waitForTimeout(1000)
    await snap('cockpit')
    await scene.mouse.click(895,405);await scene.keyboard.down('q')
    await snap('rear')
    await scene.keyboard.up('q');await scene.keyboard.up('w')
    await snap('restored');await key('v');assert.equal(await scene.locator('#lens').getAttribute('aria-pressed'),'false')
    await key('p');await screen('paused');await key('m')
    assert.equal(await scene.locator('#sound').getAttribute('aria-label'),'Unmute')
    await key('m');await key('Escape');await screen('driving')
    await key('r');await key('r');await key('r')
    await click('#hold');await screen('paused');await click('#home')
    await mode('duel');await screen('title')
    for(const [w,h] of [[1920,1080],[1440,900],[1280,720],[1024,768],[885,640],[768,1024],[390,844],[320,568]]){
      await size(w,h);await snap('duel-'+w)
    }
    await size(1366,768);await click('#private');await screen('lobby')
    if(!offline)await scene.waitForFunction(()=>document.querySelector('#invite').value.includes('#room='),null,{timeout:6000})
    for(const [w,h] of [[1366,768],[844,390],[390,844]]){await size(w,h);await snap('lobby-'+w)}
    await click('#back');await size(1440,900)
    await click('#start');await screen('driving')
    await scene.keyboard.down('w');await scene.waitForTimeout(1260);await scene.keyboard.up('w')
    await snap('duel-driving')
    await key('r');await key('p');await screen('paused')
    await snap('duel-paused')
    await click('#home');await mode('chase')
    await click('#paint button:nth-of-type(3)')
    await scene.reload();await scene.waitForSelector('#start',{timeout:30000})
    assert.equal(await scene.locator('#paint button[aria-pressed=true]').getAttribute('aria-label'),'Sulfur yellow')
    await scene.close()
    const touch=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,hasTouch:true,isMobile:true,reducedMotion:'reduce'})
    scene=await touch.newPage();await boot()
    for(const [w,h] of [[844,390],[667,375],[568,320],[390,844],[360,740],[320,568]]){
      await size(w,h);await snap('touch-'+w)
    }
    await mode('duel');await snap('small-duel')
    await scene.locator('#start').tap();await screen('driving')
    const control=await scene.locator('[data-key=KeyW]').boundingBox()
    assert.ok(control)
    const cdp=await scene.context().newCDPSession(scene)
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:control.x+22,y:control.y+18,id:1}]})
    await scene.waitForTimeout(880);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    for(const [w,h] of [[320,568],[390,844],[568,320],[667,375],[844,390]]){
      await size(w,h);await snap('drive-'+w)
    }
    await scene.locator('#hold').tap();await snap('small-pause')
    await scene.locator('#home').tap();await screen('title')
    report.tested=['real entry','keyboard','pointer','cockpit button','rear','V','mute','resume','triple restart','private screen','duel','paint persistence','mobile emulation']
  }
  console.log('Issues',report.issues,'Errors',errors)
  assert.deepEqual([...report.missing,...report.network,...errors],[])
  assert.deepEqual(report.issues,[])
  report.pass=true
}finally{
  writeFileSync(dest+'/ui.json',JSON.stringify(report,null,2)+'\n')
  await browser.close()
}
