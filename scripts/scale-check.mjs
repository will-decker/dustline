// Exercise both adaptive resolutions in an actual browser with fixed poses.
// The injected slow intervals test the quality switch only. They are not fps data.
import {strict as assert} from 'node:assert'
import {mkdir,writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {browserSession} from './browser.mjs'

const out=process.argv[2]||'.cache/expansion/scales'
await mkdir(out,{recursive:true})
const {browser,errors,gpu}=await browserSession()
const context=await browser.newContext({viewport:{width:1440,height:810},deviceScaleFactor:2,reducedMotion:'reduce'})
const page=await context.newPage()
const result={gpu,version:browser.version(),simulatedTiming:true,remote:[],errors,views:[]}
page.on('pageerror',e=>errors.push(e.message))
page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
page.on('request',r=>{if(/^https?:/.test(r.url()))result.remote.push(r.url())})
const shot=name=>page.screenshot({path:out+'/'+name+'.jpg',quality:94,scale:'css'})
try{
  await context.setOffline(true)
  await page.goto(pathToFileURL('DUSTLINE.html').href+'?test&mode=quick')
  await page.waitForFunction(()=>window.snap&&document.querySelector('#boot').hidden,null,{timeout:55000})
  for(const [i,interval] of [0,.0333,.047].entries()){
    const r=await page.evaluate(dt=>{
      const s=window.stage
      if(dt)for(let j=0;j<92;j++)s.adjust(dt)
      const q=window.snap(228,0)
      const {width,height}=window.describe()
      return {dpr:devicePixelRatio,q,width,height,level:s.budget.scale,reduced:s.film.reduced,samples:s.film.target.samples,
        viewport:[innerWidth,innerHeight],shadow:s.sun.shadow.mapSize.toArray(),contact:s.film.contact.value}
    },interval)
    result.views.push(r)
    assert.ok(r.reduced)
    assert.equal(r.dpr,2)
    assert.deepEqual(r.q,result.views[0].q)
    assert.equal(r.level,[1,.83,.68][i])
    assert.ok(Math.abs(r.width-1920*r.level)<1.001&&Math.abs(r.height-1080*r.level)<1.001)
    if(i===2){assert.equal(r.samples,0);assert.deepEqual(r.shadow,[1536,768])}
    await shot('level-'+i)
    console.log(r.level,r.width,r.height,r.samples,r.shadow,r.q)
  }
  await page.keyboard.press('v')
  await page.evaluate(()=>window.loop(3,0))
  await shot('low-cockpit')
  assert.equal(await page.evaluate(()=>window.describe().seat),true)
  await page.setViewportSize({width:1132,height:806})
  await page.evaluate(()=>window.loop(6,0))
  await shot('resized')
  result.finish=await page.evaluate(()=>{
    let replay=false,final=window.describe()
    for(let i=0;i<180&&final.screen==='driving';i++){
      window.loop(16,0)
      final=window.describe();replay||=final.screen==='replay'
    }
    return {screen:final.screen,state:final.state,seat:final.seat,replay,width:final.width,height:final.height}
  })
  await shot('result')
  assert.equal(result.finish.screen,'result')
  assert.equal(result.finish.state,'delivered')
  assert.equal(result.finish.replay,false)
  assert.deepEqual([...result.remote,...errors],[])
  result.pass=true
}finally{
  await writeFile(out+'/scale.json',JSON.stringify(result,null,2)+'\n')
  await browser.close()
}
