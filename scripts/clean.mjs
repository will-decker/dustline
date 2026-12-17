// Customer-facing URL, normal clock, no simulation state or test APIs.
// This is a timed drive, so do not run it while the GPU is busy exporting clips.
import {strict as assert} from 'node:assert'
import {setTimeout as wait} from 'node:timers/promises'
import {mkdir,writeFile} from 'node:fs/promises'
import {browserSession} from './browser.mjs'
import {pathToFileURL} from 'node:url'

const single=process.argv.includes('--offline')
const url=process.env.GAME_URL||(single?pathToFileURL('DUSTLINE.html').href:'http://127.0.0.1:5189/')
const out=process.argv.includes('--save')?'proof/expansion/checks/quick':'.cache'
const early=process.argv.includes('--early')
const steering=[
  [8300,'a',500], [12900,'d',500], [16410,'d',510],
  [20990,'a',510], [22300,'a',early?323:430], [25400,'d',390],
]
const logs=[],failed=[],remote=[],sightings=[]
const name=single?'offline':'clean'
const {browser,page,errors}=await browserSession(1512,982)
const when=async (t)=>wait(Math.max(0,t-performance.now()))
// Inspect only the cyan chevron a player can see over the finish. A large miss
// warrants a short correction. We can disable the correction to test blind taps.
async function marker(){
  return page.locator('#hud').evaluate(canvas=>{
    const {width:w,height:h}=canvas
    const copy=document.createElement('canvas')
    copy.width=w;copy.height=Math.floor(h*.54)
    const ctx=copy.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(canvas,0,-Math.floor(h*.135))
    const pixels=ctx.getImageData(0,0,w,copy.height).data
    let sum=0,n=0
    for(let i=0;i<pixels.length;i+=4){
      if(pixels[i+3]>235&&pixels[i]>126&&pixels[i]<149&&pixels[i+1]>233&&pixels[i+2]>250){
        sum+=(i/4)%w
        n++
      }
    }
    return n>=10?Number(((sum/n-w*.5)/h).toFixed(3)):null
  })
}
try{
  await mkdir(out,{recursive:true})
  page.on('response',res=>{if(res.status()>=400)failed.push(res.url())})
  page.on('request',req=>{
    const address=new URL(req.url())
    if(address.protocol.startsWith('http')&&address.origin!==new URL(url).origin)remote.push(req.url())
    if(single&&address.protocol==='file:'&&req.url()!==url)remote.push(req.url())
  })
  page.on('requestfailed',r=>failed.push([r.url(),r.failure()]))
  const audio=[]
  const cdp=await page.context().newCDPSession(page)
  cdp.on('WebAudio.contextCreated',({context})=>audio.push(context.contextState))
  cdp.on('WebAudio.contextChanged',({context})=>audio.push(context.contextState))
  await cdp.send('WebAudio.enable')
  if(single)await page.context().setOffline(true)
  await page.goto(url)
  await page.locator('#boot').waitFor({state:'hidden',timeout:45000})
  assert.ok(await page.locator('#start').isVisible())
  assert.equal(await page.evaluate(()=>!!(window.describe||window.snap||window.loop||window.game)),false)
  const bundle=await page.locator('script[type=module]').getAttribute('src')
  await page.locator('[data-mode="quick"]').click()
  const t=performance.now()
  await page.keyboard.down('w')
  await page.locator('body[data-screen=driving]').waitFor({timeout:1200})
  await wait(700)
  // Subsequent sound synthesis needs no per-node debugging events.
  await cdp.send('WebAudio.disable')
  async function tap(k,length){
    const start=performance.now()
    await page.keyboard.down(k)
    await when(start+length)
    await page.keyboard.up(k)
    logs.push([Math.round(start-t),k,Math.round(performance.now()-start)])
  }
  for(const [at,k,length] of steering){
    await when(t+at)
    await tap(k,length)
    if(at===22300||at===25400){
      await wait(450)
      const dx=await marker()
      sightings.push([Math.round(performance.now()-t),dx])
      if(dx!==null&&!process.argv.includes('--blind')){
        // The chase camera pans slightly towards the interceptor on the right.
        const error=dx+.075
        // Use the gate as soon as it appears. A small correction with
        // three seconds left is useful even if the beacon is nearly centred.
        const threshold=early&&at===22300 ? .048 : .1
        if(Math.abs(error)>threshold)await tap(error<0?'a':'d',Math.min(340,78+Math.abs(error)*(early?990:714)))
      }
    }
  }
  await page.locator('body[data-screen=result]').waitFor({timeout:11000})
  await page.keyboard.up('w')
  await wait(2890)
  const result=await page.locator('#state-title').innerText()
  const advice=await page.locator('#advice').innerText()
  const stats=await page.locator('#stats').innerText()
  const record={url,bundle,viewport:page.viewportSize(),logs,sightings,result,advice,stats,audio,remote,failed,errors}
  console.log(JSON.stringify(record))
  await writeFile(out+'/'+name+'.json',JSON.stringify(record,null,2)+'\n')
  await page.screenshot({path:out+'/'+name+'.jpg',quality:96})
  assert.match(advice,/without firing/i)
  assert.ok(audio.includes('running'))
  assert.deepEqual([...errors,...remote,...failed],[])
}catch(error){
  console.error(logs,await page.locator('body').getAttribute('data-screen'),failed,remote,errors)
  await page.screenshot({path:'.cache/drive-interrupted.jpg',quality:94})
  throw error
}finally{await browser.close()}
