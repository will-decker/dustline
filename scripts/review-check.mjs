import {browserSession} from './browser.mjs'
import {pathToFileURL} from 'node:url'
import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'

const dir='proof/expansion/checks/review'
mkdirSync(dir,{recursive:true})
const {browser,context,page,errors,gpu}=await browserSession(1504,970)
const remote=[],report={gpu,errors,remote,films:[],stills:[],sizes:[]}
page.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url())})
const shot=async(label,full=false)=>page.screenshot({fullPage:full,quality:90,path:dir+'/'+label+'.jpg'})
const movie=page.locator('#movie')
const waitForMovie=async()=>page.waitForFunction(()=>document.querySelector('video').readyState>=1,null,{timeout:13000})
const measure=async(w,h)=>{
  await page.setViewportSize({width:w,height:h})
  await page.evaluate(()=>document.fonts.ready)
  const data=await page.evaluate(()=>{
    const targets=[...document.querySelectorAll('button,a,.intro,h1,h2,.brand,.cinema')]
    const overflow=targets.filter(e=>{
      const r=e.getBoundingClientRect()
      return r.left<-.5||r.right>innerWidth+.5
    }).map(e=>e.textContent.trim())
    return {w:innerWidth,h:innerHeight,scroll:document.documentElement.scrollWidth,overflow}
  })
  report.sizes.push(data)
  assert.equal(data.scroll,w)
  assert.equal(data.overflow.length,0)
}
try{
  await context.setOffline(true)
  await page.goto(pathToFileURL('proof/expansion/index.html').href)
  await waitForMovie()
  await measure(1504,970)
  await page.evaluate(()=>Promise.all([...document.querySelectorAll('#cuts img')].map(i=>i.decode())))
  await shot('desktop')
  for(let i=0;i<5;i++){
    const chosen=page.locator('.clip').nth(i)
    // The first card is already selected. Clicking it starts playback.
    if(i)await chosen.click()
    await waitForMovie()
    assert.equal(await chosen.getAttribute('aria-pressed'),'true')
    await page.locator('#start').click()
    await page.waitForFunction(()=>{const v=document.querySelector('video');return v.currentTime>.14&&v.videoWidth===1920})
    await movie.evaluate(v=>v.pause())
    const data=await movie.evaluate(v=>[v.currentSrc.split('/').at(-1),v.duration,v.videoWidth,v.videoHeight])
    const chapters=page.locator('#chapters button')
    const n=await chapters.count()
    assert.ok(n>=2)
    await chapters.nth(n-1).click()
    await page.waitForFunction(()=>{const v=document.querySelector('video');return !v.paused&&v.currentTime>1&&!v.seeking})
    const stamp=await movie.evaluate(v=>{v.pause();return v.currentTime})
    assert.ok(stamp<data[1])
    report.films.push({data,n,stamp})
    console.log('Decoded',data[0],data[1].toFixed(2))
  }
  const cmp=page.locator('#reveal')
  await cmp.scrollIntoViewIfNeeded()
  const split=page.locator('#split')
  await split.focus()
  await page.keyboard.press('Home')
  assert.equal(await split.inputValue(),'0')
  await page.keyboard.press('End')
  assert.equal(await split.inputValue(),'100')
  for(let i=0;i<5;i++){
    const item=page.locator('#stations button').nth(i)
    await item.click()
    const key=[0,112,228,263,315][i]
    await page.waitForFunction(k=>['before','after'].every(id=>{
      const img=document.getElementById(id)
      return img.naturalWidth===1920&&img.src.endsWith('-'+k+'.png')
    }),key)
    const b=await split.boundingBox()
    const y=b.y+b.height*.45
    await page.mouse.move(b.x+b.width*.38,y)
    await page.mouse.down()
    await page.mouse.move(b.x+b.width*.62,y,{steps:6})
    await page.mouse.up()
    const value=Number(await split.inputValue())
    assert.ok(Math.abs(62-value)<1)
    if(i===2)await cmp.screenshot({path:dir+'/compare.jpg',quality:90})
    for(const j of [1,2,3,0]){
      const zoom=page.locator('#detail button').nth(j)
      if(i===0&&j===2){assert.ok(await zoom.isDisabled());continue}
      await zoom.click()
      assert.equal(await zoom.getAttribute('aria-pressed'),'true')
      const boxes=await cmp.evaluate(el=>{
        const root=el.getBoundingClientRect()
        return [...el.querySelectorAll('img')].map(img=>{
          const r=img.getBoundingClientRect()
          return [r.x,r.y,r.width/root.width,r.height/root.height,
            r.x<=root.x+.1&&r.y<=root.y+.1&&r.right>=root.right-.1&&r.bottom>=root.bottom-.1]
        })
      })
      assert.deepEqual(boxes[0],boxes[1])
      assert.ok(boxes[0][4])
      for(const k of [2,3])assert.ok(Math.abs(boxes[0][k]-[1,2,2.5,2][j])<.003)
      if(i===1&&j===2)await cmp.screenshot({path:dir+'/rival.jpg',quality:95})
    }
  }
  const photos=page.locator('#photos a')
  assert.equal(await photos.count(),3)
  for(let i=0;i<3;i++){
    const a=photos.nth(i)
    await a.scrollIntoViewIfNeeded()
    const pic=await a.evaluate(async link=>{
      const img=new Image();img.src=link.href
      await img.decode()
      return [img.naturalWidth,img.naturalHeight]
    })
    report.stills.push(pic);assert.deepEqual(pic,[3840,2160])
  }
  for(const n of [1,2,3,0]){
    const b=page.locator('#swatches button').nth(n)
    await b.click()
    await page.waitForFunction(n=>{
      const img=document.getElementById('bodywork')
      return img.naturalWidth===1920&&img.src.endsWith('paint-'+n+'.jpg')
    },n)
    assert.equal(await b.getAttribute('aria-pressed'),'true')
    assert.equal(await page.locator('#paint-name').innerText().then(t=>t.toLowerCase()),(await b.getAttribute('aria-label')).toLowerCase())
  }
  await page.locator('#cuts button').first().click()
  await page.evaluate(()=>window.scrollTo(0,0))
  await shot('full',true)
  for(const [w,h] of [[1280,800],[1080,820],[1024,768],[768,1024],[667,375],[390,844],[320,568]]){
    await measure(w,h)
    if(w===390||w===1024||w===320)await shot('preview-'+w)
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(remote,[])
  report.passed=true
  console.log('Review interface passed')
}finally{
  writeFileSync(dir+'/review.json',JSON.stringify(report,null,2)+'\n')
  await browser.close()
}
