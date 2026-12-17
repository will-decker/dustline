import {browserSession} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdir,writeFile} from 'node:fs/promises'
const url=process.env.GAME_URL||(process.argv.includes('--production')?'http://127.0.0.1:5189/':'http://127.0.0.1:5188/')
const report={url,desktops:[],fullscreen:false}
await mkdir('.cache',{recursive:true})
const {browser,page,errors}=await browserSession(1440,900)
try{
 await page.goto(url+'?test&mode=quick&noReplay')
 await page.waitForFunction(()=>window.snap&&document.querySelector('#boot').hidden,undefined,{timeout:45000})
 const assertFits=async p=>{
   const outside=await p.evaluate(()=>{
     const selected=['.site','#title h1 img','.panel p','button','#stats','#legend']
     return [...document.querySelectorAll(selected.join(','))].filter(el=>{
       const r=el.getBoundingClientRect()
       return r.width>0&&r.height>0&&(r.x<-1||r.right>innerWidth+1||r.y<-1||r.bottom>innerHeight+1)
     }).map(el=>el.id||el.tagName)
   })
   assert.deepEqual(outside,[])
 }
 for (const [width,height] of [[1512,982],[1920,1080],[1280,720],[1024,768],[800,600],[2256,912],[1366,1024]]){
    await page.setViewportSize({width,height});await page.waitForTimeout(88)
    await page.evaluate(()=>window.snap(-1));await page.waitForTimeout(274)
    await assertFits(page)
    await page.screenshot({path:'.cache/device-'+width+'.jpg',quality:96})
    await page.keyboard.press('Enter');await page.keyboard.press('p')
    await page.waitForTimeout(72);await assertFits(page)
    report.desktops.push([width,height])
 }
 await page.locator('#home').click()
 await page.setViewportSize({width:1920,height:1080})
 if(await page.locator('#fullscreen').isVisible()){
   await page.locator('#fullscreen').click()
   await page.waitForTimeout(456)
   console.log('Fullscreen',await page.evaluate(()=>!!document.fullscreenElement))
   if(await page.evaluate(()=>!!document.fullscreenElement)){
     await page.keyboard.press('f')
     await page.waitForFunction(()=>!document.fullscreenElement)
     report.fullscreen=true
   }
 }
 // Reproduce a gatepost stall in isolation, then drive clear with keyboard
 // controls. Only the starting position is set directly.
 await page.keyboard.down('w')
 const step=frames=>page.evaluate(n=>{
    for(let i=0;i<n;i++)window.loop(10,-1)
    return {...window.describe(),stalled:window.game.blockedFor}
 },frames)
 await page.evaluate(()=>window.driver.reset(-1.9,417.6))
 const stopped=await step(27)
 assert.ok(stopped.stalled>.85)
 const folder=process.argv.includes('--save')?'proof/expansion/checks/quick':'.cache'
 await mkdir(folder,{recursive:true})
 await page.screenshot({path:folder+'/blocked.jpg',quality:96})
 await page.keyboard.up('w')
 await page.keyboard.down('s')
 const reversed=await step(30)
 await page.keyboard.up('s')
 assert.ok(reversed.stalled===0&&stopped.s-reversed.s>7)
 await page.keyboard.down('a');await page.keyboard.down('w')
 const recovered=await step(40)
 await page.keyboard.up('a');await page.keyboard.up('w')
 assert.equal(recovered.state,'delivered')
 report.postRecovery={start:stopped.s,reversed:reversed.s,finish:recovered.state}
 console.log('Gatepost recovery',report.postRecovery)
 await page.keyboard.press('r')
 await page.keyboard.down('w')
 await page.evaluate(()=>window.loop(60,-1))
 const dims=await page.evaluate(()=>{
   const d=[]
   for(let i=0;i<3;i++){
     const st=window.stage
     window.loop(3,-1)
     const s=window.describe();d.push([s.width,s.height])
     for(let i=0;i<92;i++)st.adjust(.044)
   }
   return d
 })
 console.log('Forced overload',dims)
 assert.ok(dims[2][0]<dims[1][0]&&dims[1][0]<dims[0][0])
 report.forcedSlowdown=dims
 await page.screenshot({path:'.cache/scaled.jpg',quality:94})
 await page.close()
 const ctx=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:844,height:390},deviceScaleFactor:2})
 const tab=await ctx.newPage()
 tab.on('pageerror',e=>errors.push(e.message))
 await tab.goto(url+'?test&mode=quick&noReplay')
 await tab.waitForFunction(()=>window.describe&&document.querySelector('#boot').hidden,undefined,{timeout:45000})
 await assertFits(tab)
 await tab.screenshot({path:'.cache/mobile-landscape.jpg',quality:93})
 await tab.locator('#start').tap()
 const drive=tab.locator('[data-key="KeyW"]')
 assert.ok(await drive.isVisible())
 const client=await ctx.newCDPSession(tab)
 const box=await drive.boundingBox()
 const x=box.x+box.width/2,y=box.y+box.height/2
 await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
 await tab.evaluate(()=>{for(let i=0;i<36;i++)window.loop(4,-1)})
 await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 const state=await tab.evaluate(()=>window.describe())
 console.log('Emulated touch',state.s,state.speed,state.width,state.height)
 assert.ok(state.speed>2)
 await tab.screenshot({path:'.cache/mobile-game.jpg',quality:93})
 await tab.locator('#hold').tap()
 await assertFits(tab)
 await tab.locator('#home').tap()
 await tab.setViewportSize({width:390,height:844});await tab.waitForTimeout(500)
 await assertFits(tab)
 await tab.screenshot({path:'.cache/mobile-portrait.jpg',quality:93})
 assert.deepEqual(errors,[])
 report.emulatedTouch={landscape:[844,390],portrait:[390,844],speed:state.speed}
 if(process.argv.includes('--save')){
    await mkdir('proof/expansion/checks/quick',{recursive:true})
    await writeFile('proof/expansion/checks/quick/display.json',JSON.stringify({...report,errors},null,2)+'\n')
 }
}finally{console.log('Errors',errors.length);await browser.close()}
