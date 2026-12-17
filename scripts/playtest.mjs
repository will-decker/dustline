// Real-time acceptance pass. Only DOM events control the rover. The automated
// driver observes steering error and projected target locations via ?audit.
// All physics, sound, window handling and rendering run on the regular clock.
import { strict as check } from 'node:assert'
import { writeFile,mkdir } from 'node:fs/promises'
import {browserSession} from './browser.mjs'

const prod=process.argv.includes('--production')
const url=process.env.GAME_URL||(prod?'http://127.0.0.1:5189/':'http://127.0.0.1:5188/')
const out=process.env.EVIDENCE||(process.argv.includes('--save')?'proof/expansion/checks/quick':'.cache')
const args=process.argv.slice(2).filter(x=>!x.startsWith('--'))
const tests=args.length?args:['menus','ridge','basin','loss','repeat']
const w=+(process.env.WIDTH||1920),h=+(process.env.HEIGHT||1080)
const {browser,page,errors,gpu}=await browserSession(w,h)
await mkdir(out,{recursive:true})
const report={date:new Date().toISOString(),url,browser:browser.version(),gpu:gpu[1],width:w,height:h,passes:[],errors}
const state=(route=0)=>page.evaluate(r=>window.describe(r),route)
const shot=name=>page.screenshot({path:out+'/'+name+'.jpg',quality:96})
async function restored(){
  const s=await state()
  for(const [k,v] of Object.entries({charge:100,screen:'driving',hits:0,shots:0,active:false,pulses:0,started:false,elapsed:0,ground:4,stun:0,air:0,warning:0,trail:0}))check.equal(s[k],v,'restart '+k)
}
function stats(values){
  const t=values.slice().sort((a,b)=>a-b)
  const fixed=x=>Math.round(100*x)/100
  return {frames:t.length,medianMs:fixed(t[t.length>>1]),p95Ms:fixed(t[Math.ceil(t.length*.95)-1]),p99Ms:fixed(t[Math.ceil(t.length*.99)-1]),maxMs:fixed(t.at(-1)),fps:fixed(1000*t.length/t.reduce((a,b)=>a+b,0)),above25ms:t.filter(x=>x>25).length}
}
async function run(name){
  const route=name==='basin'?1:0,shoot=['ridge','repeat','slow','steer'].includes(name)
  const stress=name==='loss'
  const period=+(process.env.PERIOD||115)
  const aims=[131,226,354]
  if((await state()).screen==='title')await page.locator('#start').click()
  else await page.keyboard.press('r')
  await restored()
  await page.waitForTimeout(200)
  await page.evaluate(()=>{
    const a=window.driveLog={frames:[],wall:[],inputs:[],events:[],maxSlip:0,maxDev:0,covered:false,landed:false,camClearance:1000}
    let prev=0,old=0,incoming=false,prevAir=0,prevHits=0,prevCharge=100
    const draw=now=>{
      const g=window.game,p=g.player,t=performance.now(),st=window.stage
      if(g.elapsed>0){
        if(prev){a.frames.push(now-prev);a.wall.push(t-old)}
        prev=now;old=t
        const cam=st.camera.position
        a.camClearance=Math.min(a.camClearance,cam.y-g.course.h(cam.x,-cam.z))
        const pulse=g.pulses.some(p=>p.incoming)
        if(pulse&&!incoming)a.events.push(['incoming',g.elapsed,p.s])
        incoming=pulse
        if(g.hidden&&g.route==='basin')a.covered=true
        if(prevAir>.3&&p.air===0){a.landed=true;a.events.push(['touchdown',g.elapsed,p.s])}
        if(prevAir===0&&p.air>0)a.events.push(['wheels up',g.elapsed,p.s])
        if(g.hits>prevHits)a.events.push(['hit',g.elapsed,p.s])
        if(g.energy<prevCharge)a.events.push(['damage',g.elapsed,p.s])
        prevHits=g.hits;prevAir=p.air;prevCharge=g.energy
        a.maxSlip=Math.max(a.maxSlip,Math.abs(p.drift))
      }
      if(g.state==='running')requestAnimationFrame(draw)
    }
    requestAnimationFrame(draw)
  })
  let direction='',fired=0,adjusts=0,maxDev=0
  const started=Date.now(),inputs=[]
  await page.keyboard.down('w')
  while(Date.now()-started<54000){
    const s=await state(route)
    if(s.state!=='running')break
    check.equal(s.screen,'driving')
    const z=s.pilot
    const key=stress||s.ground===0?'':z<-.215?'a':z>.215?'d':''
    if(key!==direction){
      if(direction)await page.keyboard.up(direction)
      if(key)await page.keyboard.down(key)
      inputs.push([s.elapsed,'steer',key]);direction=key;adjusts++
    }
    maxDev=Math.max(maxDev,Math.abs(s.line-s.x))
    if(shoot&&fired<aims.length&&s.s>aims[fired]-11&&s.target&&s.stun<.1){
      const [x,y]=s.target
      if(x>0&&x<w&&y>0&&y<h){
        await page.mouse.move(x,y)
        if(s.s>=aims[fired]){
          await page.mouse.click(x,y)
          inputs.push([s.elapsed,'pulse',x,y]);fired++
        }
      }
    }
    await page.waitForTimeout(stress?165:period)
  }
  if(direction)await page.keyboard.up(direction)
  await page.keyboard.up('w')
  const s=await state()
  const {frames,wall,...log}=await page.evaluate(()=>window.driveLog)
  Object.assign(log,{maxDev,inputs})
  const pass={name,screen:s.screen,route:s.route,state:s.state,elapsed:s.elapsed,charge:s.charge,shots:s.shots,hits:s.hits,airHits:s.airHits,
    longestAir:s.lastFlight,jumpMeters:s.travel,covered:log.covered,landed:log.landed,camClearance:log.camClearance,adjusts,
    incoming:log.events.filter(e=>e[0]==='incoming').length,maxDrift:log.maxSlip,maxError:maxDev,width:s.width,height:s.height,raf:stats(frames),wall:stats(wall)}
  report.passes.push(pass)
  console.log(JSON.stringify(pass))
  await writeFile(out+'/log-'+name+'.json',JSON.stringify({...log,frames,wall}))
  await page.waitForTimeout(s.state==='delivered'?3120:760)
  await shot('finish-'+name)
  check.equal(s.screen,'result')
  check.equal(s.state,stress?'discharged':'delivered')
  if(route){check.equal(s.shots,0);check.equal(s.route,'basin');check.equal(log.covered,true)}
  if(shoot){check.ok(log.landed);check.ok(s.airHits>0);check.ok(pass.incoming>0);check.ok(s.hits>=1)}
  check.ok(log.camClearance>.44)
}
try{
 await page.goto(url+'?audit&mode=quick&noReplay')
 await page.waitForFunction(()=>window.describe&&document.querySelector('#boot').hidden,undefined,{timeout:50000})
 report.bundle=await page.locator('script[type=module]').getAttribute('src')
 for(const test of tests) {
   if(test==='menus'){
     check.equal((await state()).screen,'title')
     await shot('main-menu')
     await page.locator('#sound').click()
     check.equal(await page.locator('#sound').getAttribute('aria-label'),'Unmute')
     await page.keyboard.press('m')
     check.equal(await page.locator('#sound').getAttribute('aria-label'),'Mute')
     await page.locator('#start').click()
     await page.keyboard.down('w');await page.waitForTimeout(1732);await page.keyboard.up('w')
     await page.locator('#hold').click()
     const paused=await state()
     check.equal(paused.screen,'paused')
     await page.waitForTimeout(480)
     check.equal((await state()).elapsed,paused.elapsed)
     await shot('hold')
     await page.locator('#again').click()
     await page.waitForTimeout(315)
     check.ok((await state()).elapsed>paused.elapsed)
     await page.keyboard.press('p');await page.locator('#home').click()
     check.equal((await state()).screen,'title')
     for(let i=0;i<3;i++){
       await page.keyboard.down('w');await page.waitForTimeout(486)
       await page.keyboard.up('w')
       await page.mouse.click(w*.68,h*.53)
       await page.waitForTimeout(58)
       check.ok((await state()).shots>0)
       await page.keyboard.press('r');await restored()
     }
     await page.keyboard.down('w');await page.keyboard.down('d')
     await page.waitForTimeout(680)
     await page.keyboard.press('r')
     await page.waitForTimeout(250)
     const fresh=await state()
     check.ok(fresh.started&&fresh.s>0&&fresh.elapsed<.64&&fresh.steer===0&&fresh.charge===100)
     await page.keyboard.up('d');await page.keyboard.up('w')
     await page.keyboard.press('p');await page.locator('#home').click()
     report.controls={mute:true,pause:true,menu:true,restarts:3,restartWithThrottle:true}
     console.log('Menus, sound, pause, 3 hot restarts and an additional held-throttle restart passed.')
   } else await run(test)
 }
 check.equal(errors.length,0)
} finally {
 await writeFile(out+'/report.json',JSON.stringify(report,null,2)+'\n')
 console.log('Console errors',errors.length)
 await browser.close()
}
