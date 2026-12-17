// Wheel and contact check. Always draw the last two frames at the requested rate.
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {browserSession} from './browser.mjs'
const [base='http://127.0.0.1:5189/',folder='shutter',hz='60']=process.argv.slice(2)
const dir='.cache/expansion/'+folder
mkdirSync(dir,{recursive:true})
const fps=+hz
const {browser,page,errors}=await browserSession(1920,1080)
try {
 await page.goto(base+'?test&mode=quick')
 await page.waitForFunction(()=>window.loop&&document.querySelector('#boot').hidden,null,{timeout:33000})
 await page.keyboard.press('Enter')
 for(const stop of [0,53,208,228,263,312,422,'impact','close','angle']){
   const state=await page.evaluate(({stop,n})=>{
     const g=window.game,p=window.driver,t=window.stage
     const live=()=>window.describe().screen==='driving'
     const tick=steps=>window.loop(steps,0,g.rival.active&&!g.hidden&&g.cooldown<=0&&(g.warning>.05||p.air>.31))
     let i=0
     if(typeof stop==='string'){
        while(window.describe().arrival&&i++<99)tick(6)
        const goal={impact:.5,close:.798,angle:.95}[stop]
        while(window.describe().replay?.progress<goal&&i++<460)tick(n)
     }else{
        while(p.s<stop&&live()&&i++<1100)tick(stop-p.s<10?n:20)
     }
     const hub=t.car.wheels[3].position.clone().setFromMatrixPosition(t.car.wheels[3].matrixWorld).project(t.camera)
     return [window.describe().screen,+(p.speed*3.6).toFixed(1),Math.round((hub.x+1)*innerWidth/2),Math.round((1-hub.y)*innerHeight/2),t.film.target.samples]
   },{stop,n:120/fps})
   console.log(stop,...state)
   await page.screenshot({path:dir+'/'+stop+'.png'})
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
