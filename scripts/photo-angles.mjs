// Compose stills in the public Photo editor after a complete driving capture.
// Only UI buttons, timeline, wheel and drag gestures are used for the pictures.
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
export async function photographs(page,folder,mode,extra){
  const dir=folder+'/takes/'+mode
  await mkdir(dir,{recursive:true})
  await page.locator('#picture').click({timeout:10000})
  const {width:w,height:h}=page.viewportSize()
  const current=page.locator('#frame-select')
  const selected=Number(await current.inputValue())
  const picks=extra??(mode==='chase'?[
    [0,0,0,0],[0,-.05,-.028,0],[0,.085,-.03,1],[6,-.1,.019,0],
    [6,.15,-.02,1],[0,.46,.11,0],[6,.24,-.04,0,true],[44,-.35,0,1,true],
    [-66,-.06,.12,0],[18,.03,.19,1],[-12,-.445,.05,0],[39,.32,.04,1,true]
  ]:mode==='quick'?[
    [0,0,0,0],[7,.13,-.04,1],[41,-.3,.024,1,true],[-8,-.34,.031,0,true],
    [1,.235,.033,1,true],[1,-.16,.021,0],[26,.416,-.02,1,true],[-40,-.07,.078,0]
  ]:[
    [0,0,0,0],[7,-.12,0,-1],[0,.125,.24,-1],[9,.31,.05,1,true],
    [-40,-.24,.15,0],[7,-.4,-.017,-1],[35,0,.04,1,true],[-75,.19,.025,0]
  ])
  const report=[]
  try{
    for(const [offset,x,y,zoom,close] of picks){
      const name=mode+'-'+String(report.length).padStart(2,'0')
      await page.locator('#compose-reset').click()
      if(close)await page.locator('#compose').click()
      const frame=Math.max(0,Math.min(selected+offset,360))
      if(frame!==selected)await current.fill(String(frame))
      const x0=x>0?w*.23:w*.77,y0=h*.46
      if(x||y){
        await page.mouse.move(x0,y0)
        await page.mouse.down()
        await page.mouse.move(x0+w*x,y0+h*y,{steps:3})
        await page.mouse.up()
      }
      for(let j=0;j<Math.abs(zoom);j++)await page.locator(zoom>0?'#closer':'#wider').click()
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
      const job=page.waitForEvent('download',{timeout:32000})
      await page.locator('#save-photo').click()
      const img=await job
      const file=dir+'/'+name+'.png'
      await img.saveAs(file)
      const pic=await readFile(file)
      const dimensions=[pic.readUInt32BE(16),pic.readUInt32BE(20)]
      assert.deepEqual(dimensions,[3840,2160])
      report.push({name,selected,frame,x,y,zoom,close:!!close,dimensions})
      console.log('Saved still',name,frame)
    }
    await page.locator('#photo-close').click()
    await page.locator('body[data-screen=result]').waitFor({timeout:5000})
  }finally{
    await writeFile(dir+'/photos.json',JSON.stringify(report,null,2)+'\n')
  }
}
