// Continuous in-engine footage. Each captured frame advances the same 120 Hz
// game with physical keyboard and mouse events. Audio uses the matching event
// log and OfflineAudioContext to work independently of browser readback time.
import {strict as check} from 'node:assert'
import {once} from 'node:events'
import {spawn,spawnSync} from 'node:child_process'
import {copyFile,mkdir,writeFile} from 'node:fs/promises'
import {browserSession} from './browser.mjs'
import {photographs} from './photo-angles.mjs'
const [base='http://127.0.0.1:5189/',folder='.cache/expansion/movie',mode='chase',size='1280',hz='30',line='0',style='sport',colour='0',period='12']=process.argv.slice(2)
const duel=mode==='duel',route=+line,width=+size,height=Math.round(width*9/16)
const fps=+hz,step=120/fps,full=width>=1920
check.ok(Number.isInteger(step))
const prefix=folder+'/'+mode+(route?'-basin':'')
await mkdir(folder,{recursive:true})
await mkdir(folder+'/checks',{recursive:true})
const titleOnly=process.argv.includes('--title')
const scratch='.cache/expansion/tmp-'+mode+'-'+width+'-'+style+(titleOnly?'-title':'')
const dry=style.startsWith('dry'),fast=dry&&style.includes('fast'),timing=[],events=[],inputs=[],pictures={}
const {browser,page,errors,gpu}=await browserSession(width,height)
const client=await page.context().newCDPSession(page)
const movie=dry?null:spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0','-an',
 '-vf','scale=out_color_matrix=bt709:in_range=full:out_range=tv,format=yuv420p','-c:v','libx264','-threads','5','-preset',full?'medium':'veryfast','-crf',full?'16':'18',
 '-color_range','tv','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709',scratch+'.mp4'],{stdio:['pipe','ignore','inherit']})
const finished=movie&&once(movie,'close')
let frame=0,ending=-1, cadence=+period
const shot=async id=>{
  if(movie){
    const {data}=await client.send('Page.captureScreenshot',{format:'jpeg',quality:full?97:93,fromSurface:true,optimizeForSpeed:true})
    if(!movie.stdin.write(Buffer.from(data,'base64')))await once(movie.stdin,'drain')
  }
  if(id&&!fast){
    pictures[id]=frame
    await page.screenshot({path:prefix+'-'+id+'.png'})
  }
  frame++
}
const warm=performance.now()
try{
 await page.goto(base+'?test&mode='+mode)
 await page.waitForFunction(()=>window.loop&&document.querySelector('#boot').hidden,null,{timeout:42000})
 await page.evaluate(()=>document.fonts.ready)
 if(+colour>0){
   await page.locator('#paint button').nth(+colour).click()
   // Let the real palette transition complete before using simulation time.
   // The title screen's simulation clock stays at zero.
   await page.evaluate(async()=>{
     const next=new Promise(resolve=>requestAnimationFrame(resolve))
     await next
     await Promise.allSettled(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished))
   })
 }
 const bundle=await page.locator('script[type=module]').getAttribute('src')
 const intro=fast||!dry?Math.round(fps*1.5):0
 if(fast){
   // Optional dry input rehearsal. No pictures or movie are produced.
   await page.evaluate(()=>{window.stage.film.render=(_,camera)=>camera.updateMatrixWorld(true)})
 }
 const tick=async(readPlan=false)=>page.evaluate(({n,r,plan})=>{
    // -1 reads the driver's actual keyboard. A nonnegative value would
    // select the deterministic path follower used by the camera comparison.
    window.loop(n,-1)
    const v=window.describe(r),g=window.game,s=window.stage
    if(plan&&window.navigatorPilot)v.plan=window.navigatorPilot.drive()
    if(g.arena){v.protected=g.arena.shield[1];v.slowed=g.arena.drag[0];v.dropped=g.arena.dropAge}
    v.cooldown=g.cooldown;v.outro=g.outro;v.hit=g.hitMark
    const cam=s.camera.position
    v.eye=cam.y-g.course.h(cam.x,-cam.z)
    v.isResult=!!document.querySelector('body[data-screen=result]')
    if(v.isResult)window.resultTime=(window.resultTime||0)+n/120
    if(g.rival.active){
      const b=g.rival.pos.clone().sub(g.player.pos)
      v.range=b.length()
      v.bearing=Math.cos(Math.atan2(b.x,-b.z)-g.player.heading)
    }
    const stamp=v.isResult?window.resultTime:v.replay?.progress||g.elapsed
    for(const anim of document.getAnimations()){
      anim.pause();anim.currentTime=stamp*1000
    }
    return v
 },{n:step,r:route,plan:readPlan})
 for(let i=0;i<intro;i++){await tick();await shot(i===Math.round(fps*.67)?'title':undefined)}
 if(titleOnly){
   check.ok(movie&&intro>0,'The title pass requires a movie capture')
   movie.stdin.end()
   check.equal((await finished)[0],0)
   const paint=await page.locator('#start').evaluate(el=>{
     const s=getComputedStyle(el)
     return {button:s.backgroundColor,accent:s.getPropertyValue('--orange').trim()}
   })
   const rgb=paint.accent.slice(1).match(/../g).map(n=>parseInt(n,16))
   check.equal(paint.button,'rgb('+rgb.join(', ')+')')
   check.deepEqual(errors,[])
   await copyFile(scratch+'.mp4',prefix+'.mp4')
   const report={bundle,mode,style,colour,width,height,fps,frame,pictures,paint,errors}
   await writeFile(folder+'/checks/intro-'+mode+'.json',JSON.stringify(report,null,2)+'\n')
   console.log('Title',frame,paint)
 }else await drive()
 async function drive(){
 const held=new Set()
 const key=async(k,on)=>{
   if(held.has(k)===!!on)return
   if(on){held.add(k);await page.keyboard.down(k)}else{held.delete(k);await page.keyboard.up(k)}
   inputs.push([frame,k,!!on])
 }
 if(style.includes('pilot'))await page.keyboard.press('v')
 await key('w',true)
 let next=step,shootAt=-6,aimX=.5*width,aimY=.445*height,was='title',energy=100,last=0,air=0,nPoint='',oldTake=-1
 let result,lowest=1e3,arrival=-1,acquireUntil=0
 const span=duel?240:mode==='quick'?48:111
 for(let j=0;j<span*fps;j++){
    const plan=(j+1)*step>=next
    const s=await tick(plan)
    if(plan)next+=cadence
    let label
    const pick=(ok,id)=>{if(ok&&!(id in pictures)&&!label)label=id}
    if(s.screen!==was||s.hits!==last||nPoint!==s.points?.join()||s.charge!==energy||s.carrier!==oldTake){
       events.push([frame,s.screen,+s.elapsed.toFixed(3),+s.s.toFixed(1),s.hits,s.charge,s.carrier,s.points])
       last=s.hits;was=s.screen;energy=s.charge;nPoint=s.points?.join();oldTake=s.carrier
    }
    if(j%(fps*5)===0)console.log(mode,(j+1)/fps|0,s.screen,s.s.toFixed(0),s.charge,s.hits,s.points??'',Math.round((performance.now()-warm)/1000)+'s')
    if(s.screen==='result'&&ending===-1){
      ending=frame;result=s;console.log('Finish',s.state,s.elapsed,s.charge,s.hits,s.shots,s.airHits,s.points,s.highlight)
    }
    if(s.screen==='driving'){
      lowest=Math.min(lowest,s.eye)
      if(j%Math.max(1,Math.round(fps/5))===0)timing.push([frame,s.elapsed,s.x,s.s,s.heading,s.speed,s.air,s.range,s.carrier,s.eye].map(x=>x==null?null:+x.toFixed(3)))
      if(duel){
        pick(s.elapsed>.72,'approach')
        pick(s.air>1.2&&s.range<45,'crossing')
        pick(s.hit>.14,'hit')
        pick(s.carrier===0&&s.elapsed>8.48,'carry')
        pick(s.carrier===1&&s.range<26&&s.target,'pursuit')
        pick(s.points[0]>0&&s.carrier===0&&s.s<719&&s.s>685,'return')
        pick(s.carrier===0&&s.s>802&&s.s<829&&s.gate===0,'gate')
        pick(s.slowed>.4,'disrupted')
        pick(s.points[0]===1&&s.points[1]===0,'score')
        pick(s.points[0]===2&&s.points[1]>=1,'contested')
      }else{
        pick(s.s>93,'approach');pick(s.s>144,'fork');pick(s.air>1.06,'airborne')
        pick(s.air>.34&&s.hit>.17,'hit');pick(air>.92&&s.ground>0,'contact')
        pick(s.s>399,'relay')
        if(mode==='chase'){
          pick(s.s>519&&s.air>.3,'saddle');pick(s.s>575,'gantry')
          pick(s.s>680,'dish');pick(s.s>735&&s.air>.24,'crater')
          pick(s.s>741&&s.s<776&&s.hit>.13,'exchange')
          pick(s.s>991,'ridge');pick(s.s>1114&&s.air>.68,'last-jump')
          pick(s.s>1128,'overpass');pick(s.s>1238,'approach-06')
          pick(s.stun>.1,'incoming')
        }
      }
      air=s.air
    }else if(s.screen==='replay'){
      if(arrival<0)arrival=frame
      if(s.arrival)pick(s.outro>.83,'delivery')
      if(s.replay){
        pick(s.replay.progress>.49,'impact')
        pick(s.replay.progress>.811,'camera')
      }
    }else if(ending>=0)pick(frame-ending>=fps*1.8,'result')
    await shot(label)
    if(ending>=0&&frame-ending>fps*2.66)break
    if(s.screen!=='driving'){
      for(const k of [...held])await key(k,false)
      continue
    }
    if(plan){
      const drive=s.plan,steer=drive?.steer??s.pilot
      if(drive){
        await key('w',drive.throttle>0);await key('s',drive.throttle<0);await key('Space',drive.brake)
      }
      const turn=s.ground?steer:0
      await key('a',turn<-.187);await key('d',turn>.187)
    }
    if(!route){
      const rear=duel&&s.bearing<-.88&&s.range<32&&s.carrier!==-1&&s.visible&&!s.protected&&s.cooldown<=.26&&s.elapsed>9
      if(rear&&!held.has('q'))acquireUntil=s.elapsed+.54
      const checkRear=s.elapsed<acquireUntil
      await key('q',checkRear)
      const target=s.target,inView=target&&target[0]>3&&target[0]<width-3&&target[1]>30&&target[1]<height-20
      const ready=duel?s.range<56&&(s.carrier===1||s.carrier===0||s.slowed>.1||s.air>.63||s.range<24):
        s.s>123&&(s.air>.68||s.warning>.08||s.s>1234)&&
         (!style.includes('runner')||s.air>.68||s.s>264&&s.s<340||s.s>462&&s.s<587||s.s>760&&s.s<830||s.s>1190)
      const track=inView&&s.rear===checkRear&&s.stun<.15&&
          (duel||s.s>115&&(s.s<204||s.air>.055||s.warning>0||s.s>277))
      const [tx,ty]=track?target:[width*.5,height*.407]
      const ease=1-Math.exp(-(track?14:4)/fps)
      aimX+=(tx-aimX)*ease;aimY+=(ty-aimY)*ease
      if(Math.abs(s.reticle[0]-aimX)+Math.abs(s.reticle[1]-aimY)>.49)await page.mouse.move(aimX,aimY)
      if(track&&ready&&s.elapsed>shootAt+.7&&!s.protected&&s.cooldown<=.006&&s.stun<=.01&&Math.hypot(aimX-tx,aimY-ty)<height*.088){
        await page.mouse.click(aimX,aimY);shootAt=s.elapsed;inputs.push([frame,'click',Math.round(aimX),Math.round(aimY)])
      }
    }
 }
 // Write a recoverable input log before the offline sound mix.
 const report={bundle,gpu,mode,style,steering:'digital',cadence,colour,width,height,route,fps,frame,seconds:frame/fps,lowest,inputs,events,timing,ending,arrival,pictures,result,errors}
 await writeFile(folder+'/checks/film-'+mode+'.json',JSON.stringify(report,null,2)+'\n')
 if(movie){
   movie.stdin.end()
   check.equal((await finished)[0],0)
   const seconds=(frame-intro)/fps
   const data=await page.evaluate(d=>window.mixAudio(d),seconds)
   const signal=Buffer.concat([Buffer.alloc(Math.round(intro*48000/fps)*4),Buffer.from(data,'base64')])
   await writeFile(scratch+'.pcm',signal)
   const mux=spawnSync('ffmpeg',['-loglevel','error','-y','-i',scratch+'.mp4','-f','s16le','-ar','48000','-ac','2','-i',scratch+'.pcm','-c:v','copy','-c:a','aac','-b:a','192k','-movflags','+faststart',prefix+'.mp4'],{stdio:'inherit'})
   check.equal(mux.status,0)
 }
 report.errors=errors
 await writeFile(folder+'/checks/film-'+mode+'.json',JSON.stringify(report,null,2)+'\n')
 console.log('Frames',frame,frame/fps,'seconds',errors)
 check.ok(result);check.equal(result.width,width);check.equal(result.height,height)
 if(!duel)check.equal(result.state,'delivered')
 if(!route&&!duel)check.ok(result.airHits>0)
 if(route)check.equal(result.shots,0)
 if(movie&&full&&process.argv.includes('--photos'))await photographs(page,folder,mode)
 check.deepEqual(errors,[])
 }
}finally{
 if(movie&&!movie.stdin.writableEnded)movie.stdin.end()
 await browser.close()
}
