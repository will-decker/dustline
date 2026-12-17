import {browserSession} from './browser.mjs'
import {mkdirSync} from 'node:fs'
const [dir='portraits',base='http://127.0.0.1:5191/',width='1392']=process.argv.slice(2)
const dest='.cache/expansion/'+dir
mkdirSync(dest,{recursive:true})
const {browser,page,errors}=await browserSession(+width,Math.round(width*9/16))
try{
  await page.goto(base+'?test&mode=duel')
  await page.waitForFunction(()=>window.describe&&document.querySelector('#boot').hidden,{},{timeout:32000})
  const choices=Array.from({length:15},(_,i)=>{
    const d=i%3,n=Math.floor(i/3)
    const pos=[[-12,672,.147],[-8,669,.084],[-18,671,.149],[-15,664,.078],[-13,681,.159]][n]
    return [...pos,[2.58,2.44,2.72][d],[6.43,6.62,6.85][d],[1.57,1.72,1.73][d],[.58,.71,.33][d],[.64,.7,.64][d],[43,41,39][d],pos[0]+10*pos[2]-[3,3.38,3.41][d],pos[1]+[11,9.77,10.83][d]]
  })
  for(const [i,a] of choices.entries()){
    await page.evaluate(a=>{const {game:g,stage:s}=window;s.showcase(g,...a);window.paintFrame(.033)},a)
    await page.screenshot({path:dest+'/'+i+'.jpg',quality:93})
  }
  if(errors.length)throw Error(errors[0])
}finally{await browser.close()}
