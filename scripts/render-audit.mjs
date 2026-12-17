import { browserSession } from './browser.mjs'
const {browser,page,errors}=await browserSession()
try {
 await page.goto('http://127.0.0.1:5188/?test&mode=quick&noReplay')
 await page.waitForFunction(()=>!!window.stage,{},{timeout:30000})
 for(const part of process.argv.slice(2).length?process.argv.slice(2):['default','noMSAA','noFilm','noShadow','low','noCars']){
   console.log(part,await page.evaluate(async (part)=>{
     const st=window.stage
     const render=st.renderer
     const g=render.getContext()
     if(part==='noMSAA') {st.film.target.samples=0;st.film.target.dispose()}
     if(part==='noShadow') render.shadowMap.enabled=false
     if(part==='noCars')st.scene.remove(st.car.root,st.enemy.root)
     if(part==='noFilm')st.film.enabled=false
     if(part==='low'){render.setSize(1280,720,false);st.film.resize()}
     window.snap(114)
     const px=new Uint8Array(4)
     const sync=()=>g.readPixels(909,485,1,1,g.RGBA,g.UNSIGNED_BYTE,px)
     render.info.autoReset=false
     window.loop(2,0);sync()
     let wall=[],raf=[],t=0,oldNow=0,fences=[],ages=[],calls=0,tri=0
     const n=182
     const start=performance.now()
     for(let i=0;i<n;i++){
        const now=await new Promise(requestAnimationFrame)
        const actual=performance.now()
        if(i>20){wall.push(actual-t);raf.push(now-oldNow)}
        t=actual;oldNow=now
        render.info.reset();window.loop(2,0)
        calls=Math.max(calls,render.info.render.calls);tri=Math.max(tri,render.info.render.triangles)
        fences.push([g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE,0),i])
        while(fences.length&&g.clientWaitSync(fences[0][0],0,0)!==g.TIMEOUT_EXPIRED){
          const [f,at]=fences.shift()
          if(i>20)ages.push(i-at)
          g.deleteSync(f)
        }
     }
     sync()
     const throughput=((performance.now()-start)/n).toFixed(2)
     let syncRuns=[]
     for(let i=0;i<24;i++) {
       const start=performance.now()
       window.loop(2,0);sync()
       syncRuns.push(performance.now()-start)
     }
     const fmt=t=> {
       t.sort((a,b)=>a-b)
       return [t[Math.floor(t.length*.5)],t[Math.floor(t.length*.95)],Math.max(...t),t.reduce((a,b)=>a+b,0)/t.length].map(x=>+x?.toFixed(2))
     }
     return {width:g.drawingBufferWidth, height:g.drawingBufferHeight,raf:fmt(raf),wall:fmt(wall),gpuQueue:fmt(ages),gpuSync:fmt(syncRuns),throughput,tri,calls,px:[...px]}
   },part))
 }
}finally {console.log('Errors:',errors.length);await browser.close()}
