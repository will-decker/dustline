// A matched, four-way paint comparison using the shipping title camera.
// The standalone file runs offline. A cursor selects each real paint button.
import {strict as assert} from 'node:assert'
import {writeFileSync,mkdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {browserSession} from './browser.mjs'
const out='proof/expansion'
mkdirSync(out+'/frames',{recursive:true})
const {browser,context,page,errors,gpu}=await browserSession(1920,1080)
const remote=[],paints=[]
const game=pathToFileURL('DUSTLINE.html').href+'?test&mode=chase'
page.on('request',r=>{if(/^http/.test(r.url()))remote.push(r.url())})
try{
  await context.setOffline(true)
  await page.goto(game)
  await page.waitForFunction(()=>window.stage&&document.querySelector('#boot').hidden,null,{timeout:42000})
  const tags=page.locator('#paint button')
  assert.equal(await tags.count(),4)
  await page.evaluate(()=>{for(let j=0;j<40;j++)window.loop(2,-1)})
  const frames=[]
  for(const key of [0,1,2,3,0]){
    const swatch=tags.nth(key)
    await swatch.click()
    const {image,pose,color}=await page.evaluate(()=>{
      window.paintFrame(0)
      const s=window.stage,c=s.camera
      return {image:document.querySelector('#view').toDataURL('image/jpeg',.972),pose:[s.now,c.fov,...c.position.toArray(),...c.quaternion.toArray()],color:getComputedStyle(document.documentElement).getPropertyValue('--orange')}
    })
    assert.equal(await swatch.getAttribute('aria-pressed'),'true')
    if(frames.length)assert.deepEqual(pose,frames[0])
    frames.push(pose)
    const label=await swatch.getAttribute('title')
    const file='frames/paint-'+key+'.jpg'
    if(paints.length<4){
      paints.push({label,color,file,pose})
      writeFileSync(out+'/'+file,Buffer.from(image.split(',')[1],'base64'))
    }
    console.log(key,label,color)
  }
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[])
  writeFileSync(out+'/checks/paint.json',JSON.stringify({gpu,paints,errors,remote},null,2)+'\n')
  writeFileSync(out+'/paint.js','window.paints='+JSON.stringify(paints.map(({label,color,file})=>({label,color,file})))+'\n')
}finally{await browser.close()}
