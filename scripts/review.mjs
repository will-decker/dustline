// Exercise the saved video files, bookmarks, route switching and still links.
import {strict as assert} from 'node:assert'
import {pathToFileURL} from 'node:url'
import {browserSession} from './browser.mjs'
const {page,browser,errors}=await browserSession(1512,982)
try{
  await page.goto(pathToFileURL('proof/index.html').href)
  const checkVideo=async name=>{
    await page.waitForFunction(file=>{
      const v=document.querySelector('video')
      return v.currentSrc.endsWith(file)&&v.readyState>=2&&!v.seeking
    },name+'.mp4',{timeout:15000})
    const state=await page.locator('video').evaluate(v=>[v.videoWidth,v.videoHeight,v.duration,v.currentTime])
    console.log(name,state)
    assert.equal(state[0],1920)
    assert.equal(state[1],1080)
    assert.ok(state[2]>30)
    return state[3]
  }
  const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth))
  await fits()
  await checkVideo('ridge')
  await page.screenshot({path:'.cache/review.jpg',quality:94})
  await page.getByRole('button',{name:/Air hit/}).click()
  await page.waitForFunction(()=>document.querySelector('video').currentTime>=16.55)
  await page.locator('video').evaluate(v=>v.pause())
  const t=await checkVideo('ridge')
  await page.locator('#basin').click()
  assert.ok(Math.abs(await checkVideo('basin')-t)<.15,'Switching lines should keep the same instant')
  await page.getByRole('button',{name:/Cover/}).click()
  await page.waitForFunction(()=>{const v=document.querySelector('video');return v.currentTime<15&&v.currentTime>13.1})
  await page.locator('video').evaluate(v=>v.pause())
  await page.setViewportSize({width:390,height:844})
  await fits()
  await page.screenshot({path:'.cache/review-mobile.jpg',quality:92})
  await page.locator('#ridge').click()
  await checkVideo('ridge')
  assert.ok((await page.locator('#still').getAttribute('href')).endsWith('airborne.png'))
  await page.setViewportSize({width:1512,height:982})
  await page.locator('header a').click()
  await page.locator('#boot').waitFor({state:'hidden',timeout:45000})
  assert.ok(page.url().endsWith('/DUSTLINE.html'))
  assert.ok(await page.locator('#start').isVisible())
  console.log('The play link opens the standalone game.')
  assert.deepEqual(errors,[])
}finally{await browser.close()}
