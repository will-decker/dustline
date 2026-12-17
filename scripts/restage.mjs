// Revisit a finished run from its actual keyboard and pulse log. Skip only
// drawing during the rewind. Validate every sampled position before taking
// new photographs through the ordinary photo controls.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
import {basename} from 'node:path'
import {browserSession} from './browser.mjs'
import {photographs} from './photo-angles.mjs'
const root='proof/expansion'
const [mode='chase',angles=root+'/checks/film/portraits.json',base='http://127.0.0.1:5189/']=process.argv.slice(2)
const read=async file=>JSON.parse(await readFile(file,'utf8'))
const d=await read(root+'/checks/film/film-'+mode+'.json')
const extra=await read(angles),group=basename(angles,'.json')
const {browser,page,errors}=await browserSession(d.width,d.height)
const summary={mode,angles,errors,samples:0,maxPositionError:0}
try{
  await page.goto(base+'?test&mode='+mode)
  await page.waitForFunction(()=>window.stage&&document.querySelector('#boot').hidden,null,{timeout:60000})
  if(d.colour>0)await page.locator('#paint button').nth(d.colour).click()
  await page.evaluate(()=>{
    const f=window.stage.film
    window.drawNormally=f.render
    f.render=(_,camera)=>camera.updateMatrixWorld(true)
  })
  let frame=0
  const step=async(to)=>{
    if(frame>=to)return
    const a=await page.evaluate(({frame,to,step,intro,stride})=>{
      const history=[]
      for(let i=frame;i<to;i++){
        window.loop(step,-1)
        if(i>=intro&&(i-intro)%stride===0){
          const s=window.describe()
          if(s.screen==='driving')history.push([i,s.x,s.s,s.hits])
        }
      }
      return history
    },{frame,to,step:120/d.fps,intro:d.fps*1.5,stride:d.fps/5})
    for(const [i,x,s] of a){
      const record=d.timing[summary.samples++]
      assert.equal(record[0],i)
      const err=Math.hypot(x-record[2],s-record[3])
      summary.maxPositionError=Math.max(summary.maxPositionError,err)
      assert.ok(err<.001,'Unexpected position at frame '+i)
    }
    frame=to
  }
  if(d.style.includes('pilot')){await step(d.fps*1.5);await page.keyboard.press('v')}
  for(const [t,key,value,y] of d.inputs){
    await step(t)
    if(key==='click')await page.mouse.click(value,y)
    else await page.keyboard[value?'down':'up'](key)
  }
  await step(d.frame)
  const s=await page.evaluate(()=>{
    window.stage.film.render=window.drawNormally
    window.paintFrame(0)
    return window.describe()
  })
  for(const field of ['state','elapsed','hits','shots','airHits','charge','points','highlight'])assert.deepEqual(s[field],d.result[field],field)
  assert.equal(summary.samples,d.timing.length)
  console.log('Matched',summary.samples,summary.maxPositionError,s.elapsed,s.highlight)
  await photographs(page,root+'/masters',group,extra)
  await mkdir(root+'/masters/takes/'+group,{recursive:true})
  await writeFile(root+'/masters/takes/'+group+'/rewind.json',JSON.stringify(summary,null,2)+'\n')
  assert.deepEqual(errors,[])
}finally{await browser.close()}
