// Collision review, true camera projection in test mode. Overlays are confined
// to this inspection page and never used in presentation footage.
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {browserSession} from './browser.mjs'
const [base='http://127.0.0.1:5189/',folder='site']=process.argv.slice(2)
const dir='.cache/expansion/'+folder
mkdirSync(dir,{recursive:true})
const {browser,page,errors}=await browserSession(1400,900)
try{
 await page.goto(base+'?test&mode=duel')
 await page.waitForFunction(()=>window.loop&&document.querySelector('#boot').hidden,null,{timeout:35000})
 await page.keyboard.press('Enter')
 for(const [id,x,s,vx,vy,vs,look] of [
   ['over',51.4,783.5,42,57,786,784],
   ['side',51.4,783.4,75,10.9,783.4,783.4],
   ['rear',51.4,783.4,57.4,12.6,809,783.4],
   ['gate',-6,809,-6,64,780,778],
   ['whole',-46,731,0,204,758,757.9],
 ]){
    await page.evaluate(({x,s,vx,vy,vs,look})=>{
      const {stage:t,game:g,driver:d}=window
      d.reset(x,s,0,-2.51)
      t.reset(g)
      window.loop(1)
      const cam=t.camera
      cam.position.set(vx,vy,-vs)
      cam.up.set(0,1,0)
      if(vy>50)cam.up.set(0,0,-1)
      cam.lookAt(vy>50?vx:x,vy>50?0:d.pos.y+1,-look)
      cam.fov=vy>100?61:52;cam.updateProjectionMatrix()
      t.film.reset()
      t.film.render(t.scene,cam,g,0,false,0)
      const hud=document.querySelector('#hud'),ctx=hud.getContext('2d')
      ctx.resetTransform();ctx.clearRect(0,0,innerWidth,innerHeight)
      ctx.lineWidth=1.6;ctx.strokeStyle='#feb83c';ctx.font='bold 13px monospace'
      ctx.fillStyle='#ffffff';ctx.textAlign='center'
      if(vy<50)return
      for(const {x:px,s:ps,r,height} of g.arena.obstacles){
        if(Math.hypot(px-vx,ps-vs)>vy*1.2)continue
        const h=g.course.h(px,ps),pt=d.pos.clone()
        ctx.beginPath()
        for(let i=0;i<=36;i++){
          const a=i*Math.PI/18,ax=px+Math.cos(a)*r,az=ps+Math.sin(a)*r
          pt.set(ax,h+.17,-az).project(cam)
          ctx.lineTo((1+pt.x)*innerWidth/2,(1-pt.y)*innerHeight/2)
        }
        ctx.stroke()
        pt.set(px,h+.17,-ps).project(cam)
        if(r>2)ctx.fillText(Math.round(px)+','+Math.round(ps),(1+pt.x)*innerWidth/2,(1-pt.y)*innerHeight/2)
      }
    },{x,s,vx,vy,vs,look})
    await page.screenshot({path:dir+'/'+id+'.png'})
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
