import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync} from 'node:fs'
import {browserSession} from './browser.mjs'
const [base='http://127.0.0.1:5192/',dest='.cache/expansion/friends',width='1280',latency='0',style='solo']=process.argv.slice(2)
mkdirSync(dest,{recursive:true})
const w=+width,h=Math.round(w*9/16)
const {page:host,browser,gpu,errors}=await browserSession(w,h)
const other=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:1})
// Delay only the two local WebSocket endpoints and preserve packet order.
const compete=style==='compete'
const delay=+latency
if(delay>0)for(const ctx of [host.context(),other])await ctx.addInitScript(ms=>{
  const socket=window.WebSocket
  window.WebSocket=class Delayed extends socket{
    set onmessage(f){
      let seq=0,due=0
      super.onmessage=e=>{
        const at=performance.now()
        due=Math.max(due+1,at+ms+6*Math.sin(.779*seq++))
        setTimeout(()=>f.call(this,e),Math.max(0,due-at))
      }
    }
    get onmessage(){return super.onmessage}
    send(packet){
      setTimeout(()=>{if(this.readyState===socket.OPEN)super.send(packet)},ms)
    }
  }
},delay)
const friend=await other.newPage()
friend.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
friend.on('pageerror',e=>errors.push(e.message))
const shot=(page,file)=>page.screenshot({path:dest+'/'+file+'.jpg',quality:92})
const ready=(p)=>p.waitForFunction(()=>document.querySelector('#boot').hidden,null,{timeout:35000})
const state=(p)=>p.evaluate(()=>({...window.describe(),cooldown:window.game.cooldown,shield:window.game.arena?.shield[1],drive:window.navigatorPilot?.drive(),recovery:window.game.arena?.recovery[0]}))
const screen=(p,s,timeout=10000)=>p.waitForFunction(s=>document.body.dataset.screen===s,s,{timeout})
const check=(p)=>p.evaluate(()=>[window.game.player.x,window.game.rival.x,window.game.arena.points,window.game.elapsed])
const log={gpu,style,simulatedOneWayDelayMs:delay,steps:[],errors}
const note=(...x)=>{console.log(...x);log.steps.push(x)}
try{
  await host.goto(base+'?audit')
  await ready(host)
  await host.locator('[data-mode=duel]').click()
  await host.locator('#private').click()
  await host.locator('#invite').waitFor({timeout:10000})
  const value=await host.locator('#invite').inputValue()
  const link=new URL(value)
  assert.equal(link.origin,new URL(base).origin)
  assert.match(link.hash,/^#room=[a-zA-Z0-9_-]{24}$/)
  await shot(host,'lobby')
  // The second browser context has no shared local storage, cookies or tabs.
  link.search='?audit'
  await friend.goto(link.href);await ready(friend)
  await screen(friend,'lobby')
  assert.equal(await friend.locator('#room-action').innerText().then(x=>x.toLowerCase()),'join duel')
  await shot(friend,'invitation')
  await friend.locator('#room-action').click()
  await Promise.all([screen(host,'driving'),screen(friend,'driving')])
  note('Joined from invite',await check(host),await check(friend))
  await Promise.all([shot(host,'host-start'),shot(friend,'guest-start')])
  const holds=[new Set(),new Set()]
  async function drive(p,keys,key,value){
    if(keys.has(key)===!!value)return
    if(value){keys.add(key);await p.keyboard.down(key)}
    else {keys.delete(key);await p.keyboard.up(key)}
  }
  const steer=async(p,s,i)=>{
    const a=s.drive,k=holds[i]
    if(!a)return
    await drive(p,k,'w',a.throttle>0)
    await drive(p,k,'s',a.throttle<0)
    await drive(p,k,'a',a.steer<-.195)
    await drive(p,k,'d',a.steer>.195)
    await drive(p,k,'Space',a.brake)
  }
  const aim=async(p,s)=>{
    if(!s.target||s.shield>0)return false
    const [x,y]=s.target
    if(x>0&&x<w&&y>0&&y<h){await p.mouse.click(x,y);return true}
    return false
  }
  await Promise.all([drive(host,holds[0],'w',true),drive(friend,holds[1],'w',true)])
  let lastGuestShot=-10,lastCarrier=-2,exchanges=0,prior=[0,0]
  let guestStopped=false,recorded=false,tried=0,last=-1,lastShot=-10,prev=0,events=0,guestHits=0,peakPing=0
  const start=performance.now()
  while(performance.now()-start<(compete?360000:130000)){
    const s=await state(host)
    peakPing=Math.max(peakPing,s.latency)
    if(s.screen!=='driving')break
    if(compete){
      const t=await state(friend)
      if(t.screen!=='driving')break
      await Promise.all([steer(host,s,0),steer(friend,t,1)])
      if(t.elapsed>lastGuestShot+1.28&&t.cooldown<=0&&await aim(friend,t)){lastGuestShot=t.elapsed;tried++}
      if(s.elapsed>lastShot+1.2&&s.cooldown<=0&&await aim(host,s)){lastShot=s.elapsed;events++}
      if(s.carrier!==lastCarrier&&s.elapsed>0){
        if(lastCarrier!==-2){exchanges++}
        lastCarrier=s.carrier
        note('Cell',s.elapsed.toFixed(2),lastCarrier)
        if(exchanges===3||exchanges===6){
          await Promise.all([shot(host,'host-point-'+exchanges),shot(friend,'guest-point-'+exchanges)])
        }
      }
      if(s.elapsed>last+8||s.points.join()!==prior.join()){
         note('Play',s.elapsed.toFixed(2),s.points,s.carrier,s.hits,t.points,t.carrier,t.hits,s.latency,t.latency)
         last=s.elapsed;prior=s.points
      }
      await host.waitForTimeout(65)
      continue
    }
    if(s.elapsed<8.8){
      const other=await state(friend)
      if(s.elapsed>=4.8&&!tried)tried=Number(await aim(friend,other))
      if(other.hits>guestHits){guestHits=other.hits;note('Guest pulse hit',other.elapsed,other.hits)}
      if(s.elapsed>=5.4&&!guestStopped){await drive(friend,holds[1],'w',false);guestStopped=true}
      if(s.elapsed>=5.9&&!recorded){
        recorded=true
        await Promise.all([shot(host,'host-action'),shot(friend,'guest-action')])
      }
    }else if(guestStopped){
      await friend.keyboard.press('r')
      guestStopped=false
    }
    await steer(host,s,0)
    if(s.elapsed>lastShot+1.16&&s.elapsed>4.65&&s.elapsed<9&&await aim(host,s)){lastShot=s.elapsed;events++}
    if(s.elapsed>last+8||s.points[0]!==prev){
      const other=await state(friend)
      note('Play',s.elapsed.toFixed(2),s.points,s.carrier,s.hits,other.points,other.carrier,other.hits,s.latency,other.latency)
      last=s.elapsed;prev=s.points[0]
    }
    await host.waitForTimeout(56)
  }
  for(const [i,p] of [host,friend].entries())for(const key of holds[i])await p.keyboard.up(key)
  await Promise.all([screen(host,'result',15000),screen(friend,'result',15000)])
  // Both clients can reach 'result' before the 630 ms score fade has ended.
  const receipts=await Promise.all([host,friend].map(async p=>{
    await p.waitForFunction(()=>Number(getComputedStyle(document.querySelector('#interrupt')).opacity)>.999)
    return p.locator('#stats').innerText()
  }))
  await Promise.all([shot(host,'host-score'),shot(friend,'guest-score')])
  const a=await state(host),b=await state(friend)
  assert.ok(receipts[0].includes(a.points.join(' – ')))
  assert.ok(receipts[1].includes(b.points.join(' – ')))
  note('Displayed receipts',...receipts)
  note('Results',a.state,a.points,a.elapsed,a.hits,b.state,b.points,b.elapsed,b.hits)
  note('Peak reported ping',peakPing)
  if(delay)assert.ok(peakPing>=delay*1.6)
  if(compete){
    assert.deepEqual([a.state,b.state].sort(),['lost','won'])
    assert.ok(exchanges>=3)
    assert.ok(a.hits>0&&b.hits>0)
  }else{
    assert.equal(a.state,'won');assert.equal(b.state,'lost')
  }
  assert.deepEqual(a.points,b.points.slice().reverse());assert.equal(a.elapsed,b.elapsed)
  assert.ok(events&&tried&&a.shots&&b.shots)
  assert.ok(a.hits+b.hits>0)
  await host.locator('#again').click()
  await friend.waitForFunction(()=>document.querySelector('#advice').innerText.includes('rematch'))
  await friend.locator('#again').click()
  await Promise.all([screen(host,'driving'),screen(friend,'driving')])
  const q=await check(host),r=await check(friend)
  note('Rematch',q,r)
  assert.equal(q[0],83);assert.equal(r[0],-83);assert.deepEqual(q[2],[0,0])
  await friend.close()
  await screen(host,'lobby')
  assert.match(await host.locator('#room-title').textContent(),/left/)
  note('Returned to invite after disconnect',true)
  await host.locator('#back').click()
  await screen(host,'title')
  assert.deepEqual(errors,[])
  log.passed=true
}finally{
 writeFileSync(dest+'/two-browsers.json',JSON.stringify(log,null,2)+'\n')
 await browser.close()
}
