// Capture a continuous encounter with real keyboard and pointer events at a
// locked simulation clock. Render the same Web Audio events in OfflineAudioContext
// to avoid dropping audio or video frames during high-quality browser readback.
import {strict as assert} from 'node:assert'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdir,writeFile} from 'node:fs/promises'
import {browserSession} from './browser.mjs'
const full=process.argv[2]==='full'
const route=process.argv[3]==='basin'?1:0
const fps=full?60:30,width=full?1920:1280,height=full?1080:720
const out=full||process.argv.includes('--save')?'proof/expansion/quick':'.cache'
const prefix=route?'basin':'ridge'
const index='.cache/movie-'+prefix
const intro=1.4
const prod=process.argv.includes('--production')
const url=process.env.GAME_URL||(prod?'http://127.0.0.1:5189/':'http://127.0.0.1:5188/')
await mkdir(out,{recursive:true})
await mkdir('.cache',{recursive:true})
const {browser,page,errors}=await browserSession(width,height)
const encoder=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0','-an','-vf','scale=out_color_matrix=bt709:in_range=full:out_range=tv,format=yuv420p','-c:v','libx264','-threads','5','-preset',full?'medium':'veryfast','-crf',full?'16':'18','-color_range','tv','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709',index+'.mp4'],{stdio:['pipe','ignore','inherit']})
const ended=once(encoder,'close')
const driveLog=[],stills={}
let count=0
const take=async (name=null)=>{
 const jpeg=await page.screenshot({type:'jpeg',quality:full?97:92})
 if(!encoder.stdin.write(jpeg))await once(encoder.stdin,'drain')
 if(name){
   stills[name]=count
   await page.screenshot({path:out+'/'+name+'.png'})
 }
 count++
}
try{
 await page.goto(url+'?test&mode=quick&noReplay')
 await page.waitForFunction(()=>window.snap&&document.querySelector('#boot').hidden,undefined,{timeout:48000})
 await page.evaluate(()=>document.fonts.ready)
 const bundle=await page.locator('script[type=module]').getAttribute('src')
 const tick=async(n=120/fps)=>page.evaluate(([n,r])=>{
    window.loop(n,-1)
    const state=window.describe(r)
    // Keep CSS transition timing on the same clock as the simulation during readback.
    const age=state.screen==='result'?window.game.outro:state.elapsed
    for (const anim of document.getAnimations()){
      anim.pause()
      anim.currentTime=age*1000
    }
    return state
 },[n,route])
 for(let i=0;i<Math.round(intro*fps);i++){
    await tick()
    await take(i===Math.round(fps*.7)&&!route?'title':null)
 }
 await page.keyboard.down('w')
 let steer='',fired=0
 let next=0,resultFrame=-1,air=false,landed=false
 let mx=width*.5,my=height*.445
 const shots=[135,227,350]
 const cadence=.1
 let s=await tick()
 for(let frame=0;frame<fps*42;frame++){
   let shot=null
   if(s.screen==='result'&&resultFrame<0){
     resultFrame=frame
     console.log('Finish',s.state,s.route,s.elapsed,s.charge,s.shots,s.hits,s.airHits,s.flight,s.travel)
   }
   if(frame%Math.round(fps*3)===0)console.log('Frame',frame,s.s.toFixed(1),s.charge,s.hits,s.screen)
   if(resultFrame>=0&&frame-resultFrame>=fps*3.1)break
   if(!route){
     if(!('approach' in stills)&&s.s>100)shot='approach'
     if(!('impact' in stills)&&s.s>118)shot='impact'
     if(!('fork' in stills)&&s.s>139)shot='fork'
     if(!('pulse' in stills)&&s.s>227.8)shot='pulse'
     if(s.air>1.05&&!air){air=true;shot='airborne'}
     if(air&&s.ground>0&&!landed){landed=true;shot='touchdown'}
     if(!('landing' in stills)&&landed&&s.s>262)shot='landing'
     if(!('relay' in stills)&&s.s>395)shot='relay'
     if(resultFrame>=0&&frame-resultFrame===Math.round(fps*3))shot='delivery'
   }else if(!('cover' in stills)&&s.s>209)shot='cover'
   await take(shot)
   if(resultFrame<0){
    if(s.elapsed+.00001>=next){
      next+=cadence
      const turn=s.ground===0?'':s.pilot<-.215?'a':s.pilot>.215?'d':''
      if(turn!==steer){
        if(steer)await page.keyboard.up(steer)
        if(turn)await page.keyboard.down(turn)
        steer=turn;driveLog.push([s.elapsed,'steer',turn])
      }
    }
    if(!route){
      let tx=width*.5,ty=height*.402
      const acquire=s.target&&s.target[0]>0&&s.target[0]<width&&s.target[1]>0&&s.target[1]<height&&s.s>shots[fired]-22&&s.stun<=.1
      if(acquire)[tx,ty]=s.target
      const a=1-Math.exp(-(acquire?11:4)/fps)
      mx+=(tx-mx)*a;my+=(ty-my)*a
      if(Math.abs(s.reticle[0]-mx)+Math.abs(s.reticle[1]-my)>.25)await page.mouse.move(mx,my)
      if(acquire&&s.s>=shots[fired]){
        await page.mouse.click(mx,my)
        driveLog.push([s.elapsed,'click',mx,my]);fired++
      }
    }
   }
   s=await tick()
 }
 await page.keyboard.up('w')
 const seconds=count/fps
 const data=await page.evaluate(d=>window.mixAudio(d),seconds-intro)
 const audio=Buffer.concat([Buffer.alloc(Math.round(48000*intro)*4),Buffer.from(data,'base64')])
 await writeFile(index+'.s16le',audio)
 encoder.stdin.end()
 assert.equal((await ended)[0],0)
 const mux=spawnSync('ffmpeg',['-loglevel','error','-y','-i',index+'.mp4','-f','s16le','-ar','48000','-ac','2','-i',index+'.s16le','-c:v','copy','-c:a','aac','-b:a','192k','-movflags','+faststart',out+'/'+prefix+'.mp4'],{stdio:'inherit'})
 assert.equal(mux.status,0)
 const record=JSON.stringify({bundle,fps,width,height,count,seconds,driveLog,stills,result:s,errors},null,2)
 await writeFile(index+'.json',record)
 console.log({count,seconds,stills,output:out+'/'+prefix+'.mp4'})
 assert.equal(s.state,'delivered')
 assert.equal(s.route,prefix)
 assert.equal(s.width,width);assert.equal(s.height,height)
 if(!route)assert.ok(s.airHits>=1)
 else assert.equal(s.shots,0)
 assert.equal(errors.length,0)
 if(out.endsWith('/quick')){
    await mkdir('proof/expansion/checks/quick',{recursive:true})
    await writeFile('proof/expansion/checks/quick/capture-'+prefix+'.json',record)
 }
}finally{
 if(!encoder.stdin.writableEnded)encoder.stdin.end()
 console.log('Console errors',errors.length);await browser.close()
}
