import {browserSession} from './browser.mjs'
import {writeFileSync,mkdirSync} from 'node:fs'
const [base='http://127.0.0.1:5191/',dest='.cache/expansion/live',mode='chase',passes='1',route='0',width='1920',period='96',capture='off',lens='chase',approach='full']=process.argv.slice(2)
mkdirSync(dest,{recursive:true})
const {browser,context,page,errors,gpu}=await browserSession(+width,Math.round(width*9/16))
const logs=[]
const info=x=>writeFileSync(dest+'/'+x.name+'.json',JSON.stringify(x,null,2)+'\n')
const stats=a=>{
  const sorted=a.slice().sort((x,y)=>x-y)
  const pct=p=>+sorted[Math.floor((sorted.length-1)*p)]?.toFixed(2)
  return {count:a.length,fps:+(a.length*1000/a.reduce((x,y)=>x+y,0)).toFixed(2),median:pct(.5),p95:pct(.95),p99:pct(.99),max:pct(1),over25:a.filter(n=>n>25).length,over50:a.filter(n=>n>50).length}
}
try{
 const warm=performance.now()
 await page.goto(base+'?audit&mode='+mode)
 await page.waitForFunction(()=>window.describe&&document.querySelector('#boot').hidden,null,{timeout:35000})
 const startup=performance.now()-warm
 console.log('Boot',Math.round(startup))
 await page.screenshot({path:dest+'/title.png'})
 if(lens==='pilot')await page.keyboard.press('v')
 for(let pass=1;pass<=+passes;pass++){
   if(pass===1)await page.locator('#start').click()
   else await page.keyboard.press('r')
   await page.waitForFunction(()=>window.describe().screen==='driving')
   const name=mode+'-'+pass
   await page.evaluate(()=>{
     const log=window.live={wall:[],frames:[],tracking:[],events:[],pixels:[],heights:[],slow:[],shaders:[]}
     window.longFrames?.disconnect()
     if(PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')){
       const observer=window.longFrames=new PerformanceObserver(e=>{
         for(const f of e.getEntries())log.slow.push([window.game.elapsed,Math.round(f.duration),Math.round(f.blockingDuration),
           f.scripts.map(s=>[s.invoker,s.sourceFunctionName,Math.round(s.duration),Math.round(s.pauseDuration)])])
       })
       observer.observe({type:'long-animation-frame'})
     }
     const st=window.stage,p=window.driver,g=window.game
     let old=0,prev=0,next=0,energy=100,last=false,air=0,fired=0,hit=0
     const render=now=>{
       const wall=performance.now()
       if(g.elapsed>0){
         if(document.body.dataset.screen!=='driving')return
         if(old){log.wall.push(wall-old);log.frames.push(now-prev)}
         old=wall;prev=now
         const cam=st.camera.position
         log.heights.push(cam.y-g.course.h(cam.x,-cam.z))
         const width=st.renderer.domElement.width,height=st.renderer.domElement.height
         if(log.pixels.at(-1)?.width!==width)log.pixels.push({t:g.elapsed,width,height})
         const shaders=st.renderer.info.programs?.length
         if(shaders!==log.shaders.at(-1)?.[1])log.shaders.push([g.elapsed,shaders])
         if(g.elapsed>=next){
           next+=.25
           const r=g.rival
           log.tracking.push([g.elapsed,p.x,p.s,p.speed,p.drift,p.air,g.energy,r.x,r.s,g.hidden?1:0,g.hits,g.shots].map(v=>Number(v.toFixed(3))))
         }
         if(air>.2&&!p.air)log.events.push(['land',g.elapsed,p.s,p.jumpDistance])
         if(g.hits>hit)log.events.push(['hit',g.elapsed,p.s])
         if(energy!==g.energy)log.events.push(['charge',g.elapsed,g.energy])
         if(g.pulses.some(e=>e.incoming)&&!last)log.events.push(['incoming',g.elapsed,p.s])
         last=g.pulses.some(e=>e.incoming)
         energy=g.energy;hit=g.hits;air=p.air;fired=g.shots
       }
       requestAnimationFrame(render)
     }
     requestAnimationFrame(render)
   })
   const started=performance.now(),inputs=[]
   await page.keyboard.down('w')
   let steer='',accelerate=true,brake=false,shots=0,elapsed=-1,timeShot=-99,stored
   while(performance.now()-started<(mode==='duel'?240000:165000)){
     const s=await page.evaluate(({route,short})=>{
       // Approach on the crest, lift and brake, then drive for the
       // trench as soon as there is contact. All inputs are keys.
       const at=window.game.player.s
       const d=window.describe(short&&at>616&&at<741?0:route)
       if(d.mode==='duel'&&window.navigatorPilot)d.plan=window.navigatorPilot.drive()
       d.shield=window.game.arena?.shield[1];d.cooldown=window.game.cooldown
       return d
     },{route:Number(route),short:approach==='short'})
     if(approach==='short'&&s.mode==='chase'){
       const control=s.s>685&&s.s<742
       s.plan={steer:s.pilot,throttle:control&&s.speed>12.35?0:1,brake:control&&s.speed>12.38}
     }
     if(s.screen!=='driving'){stored=s;break}
     const z=s.plan?.steer??s.pilot,key=s.ground===0?'':z<-.184?'a':z>.184?'d':''
     if(s.plan){
       const acc=s.plan.throttle>0
       if(acc!==accelerate){await page.keyboard[acc?'down':'up']('w');accelerate=acc}
       if(brake!==s.plan.brake){brake=s.plan.brake;await page.keyboard[brake?'down':'up']('Space')}
     }
     if(steer!==key){
       if(steer)await page.keyboard.up(steer)
       if(key)await page.keyboard.down(key)
       steer=key;inputs.push([s.elapsed,'steer',steer])
     }
     if(+route!==1&&s.target&&!s.shield&&s.stun<.05&&s.cooldown<.01&&(s.warning>.08||s.air>.53||s.carrier===1||s.mode==='duel')&&s.elapsed>timeShot+.69){
       const [x,y]=s.target
       if(x>0&&x<width&&y>0&&y<width*9/16){
         await page.mouse.click(x,y)
         shots++;timeShot=s.elapsed;inputs.push([s.elapsed,'pulse',x,y])
       }
     }
     if(Math.floor(s.elapsed/10)>elapsed){
       elapsed=Math.floor(s.elapsed/10);console.log(name,elapsed*10,s.s.toFixed(1),s.charge,s.hits,s.points,s.width)
     }
     await page.waitForTimeout(+period)
   }
   for(const k of ['w','a','d','s','Space'])await page.keyboard.up(k)
   const details=await page.evaluate(()=>{window.longFrames?.disconnect();return window.live})
   const live={name,inputs,...details}
   const report={name,lens,approach,wall:stats(details.wall),raf:stats(details.frames),pixels:details.pixels,clearance:Math.min(...details.heights),inputShots:shots,elapsed:stored?.elapsed,screen:stored?.screen}
   await page.waitForFunction(()=>document.body.dataset.screen==='result',null,{timeout:12000})
   await page.waitForTimeout(800)
   const f=await page.evaluate(()=>window.describe())
   Object.assign(report,{state:f.state,elapsed:f.elapsed,highlight:f.highlight,charge:f.charge,hits:f.hits,points:f.points,airHits:f.airHits})
   console.log(report);logs.push(report)
   info({name:'report',gpu,version:browser.version(),logs,startup,errors})
   info(live)
   await page.screenshot({path:dest+'/'+name+'.jpg',quality:91})
   if(capture==='save'&&pass===+passes&&f.highlight){
     const saving=page.waitForEvent('download',{timeout:21000})
     await page.locator('#save').click()
     const d=await saving
     await d.saveAs(dest+'/'+name+'-'+d.suggestedFilename())
     console.log('Saved',d.suggestedFilename())
   }
 }
 if(errors.length)throw Error(errors[0])
}finally{await browser.close()}
