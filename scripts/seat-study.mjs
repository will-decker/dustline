// Compare eye positions on the same recorded Quick Run using the dimensions
// of the front roll hoop in art/rover.py. Changes last for one test view.
// The score is a visibility proxy for the other pilot, not a collision check.
import {strict as assert} from 'node:assert'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {browserSession} from './browser.mjs'
const [url='http://127.0.0.1:5189/',dir='.cache/expansion/seat',log='proof/expansion/checks/film/film-quick.json',values='0,-0.12,0.11',samples='828,1006,1090,1189']=process.argv.slice(2)
const run=JSON.parse(await readFile(log,'utf8'))
const {browser,page,gpu,errors}=await browserSession(1280,720)
const retarget=process.argv.includes('--retarget')
const report={gpu,errors,retarget,views:[]},stride=120/run.fps
const list=values.split(',').map(s=>s.includes(':')?s.split(':').map(Number):Number(s))
await mkdir(dir,{recursive:true})
try{
 await page.goto(url+'?test&mode=quick')
 await page.waitForFunction(()=>window.loop&&document.querySelector('#boot').hidden,null,{timeout:70000})
 await page.evaluate(shifts=>{
   window.setup={rows:[],views:shifts}
   const f=window.stage.film,c=window.stage.cockpit
   const draw=f.render,reflect=c.reflect
   f.render=(_,cam)=>cam.updateMatrixWorld(true)
   c.reflect=()=>{}
   const s=window.stage
   const p=window.game.player,r=window.game.rival
   const v=(x=0,y=0,z=0)=>p.pos.clone().set(x,y,z)
   const off=(view)=>typeof view==='number'?v(0,0,view):v(view[0],view[5]||0,view[1])
   const hits=(eye,to)=>{
     const d=to.clone().sub(eye).normalize()
     for(const side of [-1,1]){
       const b=v(side*.488,2.014-.842,-.554),t=v(side*.609,1.384-.842,-.89).sub(b)
       const origin=b.sub(eye),dot=t.dot(d)
       const k=Math.min(1,Math.max(0,(origin.dot(d)*dot-origin.dot(t))/(t.lengthSq()-dot*dot)))
       origin.addScaledVector(t,k)
       const dist=origin.addScaledVector(d,-origin.dot(d)).length()
       if(dist<.044)return true
       if(d.z<0){
         const mirror=eye.clone().addScaledVector(d,(-.775-eye.z)/d.z)
         if(Math.abs(mirror.x-side*.72)<.078&&Math.abs(mirror.y-.648)<.04)return true
       }
     }
     return false
   }
   window.measure=frame=>{
     if(p.s<113||p.s>350||!r.active||window.game.hidden)return
     const inv=p.q.clone().invert(),cam=s.camera
     const seat=cam.position.clone().sub(p.pos).applyQuaternion(inv)
     const target=r.pos.clone().add(v(0,.48,0)).sub(p.pos).applyQuaternion(inv)
     if(target.z>-.5)return
     const half=target.clone().cross(v(0,1,0)).normalize()
     const area=[]
     for(let i=-2;i<=2;i++)for(let j=-1;j<=1;j++)area.push(target.clone().addScaledVector(half,.46*i).addScaledVector(v(0,1,0),.41*j))
     const result=shifts.map(test=>{
       const eye=seat.clone().add(off(test))
       const visible=target.clone().applyQuaternion(p.q).add(p.pos)
        .sub(off(test).applyQuaternion(p.q)).project(cam)
       const inFrame=visible.z<1&&Math.abs(visible.x)<1&&Math.abs(visible.y)<1
       return {inFrame,overlap:hits(eye,target),lost:area.filter(a=>hits(eye,a)).length}
     })
     window.setup.rows.push([frame,+p.s.toFixed(3),!!p.air,result,+(c.glance||0).toFixed(5),window.game.hits])
   }
   window.view=test=>{
     const before=f.render
     c.reflect=reflect;c.lastMirror=-1
     f.render=function(scene,cam,...rest){
       cam.position.add(off(test).applyQuaternion(p.q))
       if(typeof test!=='number'){
         cam.rotation.y-=test[2]||0
         cam.rotation.x-=test[3]||0
         cam.fov+=test[4]||0
         cam.updateProjectionMatrix()
       }
       cam.updateMatrixWorld(true)
       draw.call(this,scene,cam,...rest)
     }
     window.paintFrame(0)
     const data=document.querySelector('#view').toDataURL('image/jpeg',.956)
     f.render=before;c.reflect=()=>{}
     window.paintFrame(0)
     return data.split(',')[1]
   }
 },list)
 let i=0
 const ticks=async end=>{
   if(end<=i)return
   await page.evaluate(({i,end,stride})=>{
     for(;i<end;i++){window.loop(stride,-1);if(i%3===0)window.measure(i)}
   },{i,end,stride})
   i=end
 }
 const plan=run.inputs.map(([t,...row])=>[t,'key',...row])
 for(const shot of samples.split(',').map(Number))plan.push([shot+1,'view',shot])
 plan.push([run.fps*1.5,'seat'])
 plan.sort((a,b)=>a[0]-b[0])
 for(const [at,type,key,value,y] of plan){
   if(at>1460)break
   await ticks(at)
   if(type==='seat')await page.keyboard.press('v')
   else if(type==='key'){
     if(key==='click'){
       const target=retarget?await page.evaluate(()=>window.describe().target):null
       if(target&&target[0]>0&&target[0]<1280&&target[1]>0&&target[1]<720)
         await page.mouse.click(...target)
       else await page.mouse.click(value*2/3,y*2/3)
     }
     else await page.keyboard[value?'down':'up'](key)
   }else{
     for(const [idx,test]of list.entries()){
       const data=await page.evaluate(v=>window.view(v),test)
       await writeFile(dir+'/'+key+'-'+idx+'.jpg',Buffer.from(data,'base64'))
     }
   }
 }
 await ticks(1460)
 const {rows}=await page.evaluate(()=>window.setup)
 report.result=await page.evaluate(()=>window.describe())
 for(const [i,z]of list.entries()){
   const stat=s=>{
      const a=s.map(r=>r[3][i]).filter(x=>x.inFrame)
      return [a.length,a.filter(q=>q.overlap).length,+((a.reduce((s,c)=>s+c.lost,0)/Math.max(a.length,1))/15).toFixed(3)]
   }
   const r={z,flight:stat(rows.filter(r=>r[2])),total:stat(rows)}
   report.views.push(r)
   console.log(r)
 }
 report.rows=rows
 console.log('Hits',report.result.hits,'charge',report.result.charge)
 assert.deepEqual(errors,[])
}finally{
 await writeFile(dir+'/views.json',JSON.stringify(report)+'\n')
 await browser.close()
}
