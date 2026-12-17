// Inspect three sun positions by parking a rover on the live crater floor.
import {browserSession} from './browser.mjs'
import {mkdirSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const [base='http://127.0.0.1:5189/',out='.cache/expansion/optics-sun']=process.argv.slice(2)
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await browserSession(1600,900)
try{
 await page.goto(base+'?test&mode=duel')
 await page.waitForFunction(()=>window.loop&&document.querySelector('#boot').hidden,null,{timeout:36000})
 await page.keyboard.press('Enter')
 for(const [name,x,s,heading,elev] of [
    ['glare',-19,754,1.89,-.068],
    ['silhouette',12,797,1.61,-.035],
    ['blocked',11,785,1.99,-.038],
    ['offscreen',-25,749,3.11,-.049],
    ['rim',-71,747,1.28,-.066],
 ]){
    const uv=await page.evaluate(({s,x,heading,elev})=>{
      const {stage:t,game:g,driver:d}=window
      d.reset(x,s,0,heading)
      g.rival.hide()
      t.reset(g)
      window.loop(2)
      const cam=t.camera
      const dx=Math.sin(heading),dz=-Math.cos(heading)
      cam.position.copy(d.pos);cam.position.y+=2.36
      cam.position.x-=dx*8.7;cam.position.z-=dz*8.7
      cam.lookAt(cam.position.x+dx,cam.position.y+elev,cam.position.z+dz)
      cam.fov=48;cam.updateProjectionMatrix()
      t.film.reset()
      t.film.render(t.scene,cam,g,0,false,0)
      return t.film.sunlight?.value.toArray()
    },{s,x,heading,elev})
    console.log(name,uv?.map(v=>+v.toFixed(2)))
    await page.screenshot({path:out+'/'+name+'.png'})
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
