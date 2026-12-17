// Park underneath or beside cover and turn through a full circle.
import {mkdirSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {browserSession} from './browser.mjs'
const [base='http://127.0.0.1:5189/',folder='clearance']=process.argv.slice(2)
const dir='.cache/expansion/'+folder
mkdirSync(dir,{recursive:true})
const {browser,page,errors}=await browserSession(960,540)
try{
 await page.goto(base+'?test&mode=duel')
 await page.waitForFunction(()=>window.loop&&document.querySelector('#boot').hidden,null,{timeout:35000})
 await page.keyboard.press('Enter')
 for(const [id,x,s] of [['truss',51.4,783.6],['lip',31,767],['eastern',61,778],['spine',.1,815],['station',-37,793],['edge',20,778]])for(let n=0;n<8;n++){
   const info=await page.evaluate(({x,s,n})=>{
     const {stage:t,game:g,driver:d}=window
     d.reset(x,s,0,n*Math.PI/4)
     t.reset(g)
     for(let i=0;i<8;i++)window.paintFrame(.0625)
     const camera=t.camera
     const center=d.pos.clone().project(camera)
     return [camera.position.distanceTo(d.pos),center.x,center.y].map(v=>+v.toFixed(2))
   },{x,s,n})
   if(Math.abs(info[2])>.72||info[0]<3.2)console.log('Close',id,n,info)
   await page.screenshot({path:dir+'/'+id+n+'.png'})
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
