import {browserSession} from './browser.mjs'
import {mkdirSync} from 'node:fs'
const url=process.argv[2]?.startsWith('http')?process.argv.splice(2,1)[0]:null
const [dir='scratch',mode='chase',width='1440',route='0',...frames]=process.argv.slice(2)
const dest='.cache/expansion/'+dir
mkdirSync(dest,{recursive:true})
const {browser,page,errors}=await browserSession(Number(width),Math.round(+width*9/16))
try{
  const t=performance.now()
  await page.goto((url||process.env.BASE||'http://127.0.0.1:5188/')+'?test&mode='+mode+'&'+mode)
  await page.waitForFunction(()=>window.describe||!document.querySelector('#retry-load').hidden,{},{timeout:30000})
  console.log('Boot',Math.round(performance.now()-t))
  await page.waitForTimeout(610)
  if(!await page.evaluate(()=>!!window.describe))throw Error('Did not start')
  await page.screenshot({path:dest+'/title.png'})
  if(dir.includes('helmet'))await page.keyboard.press('v')
  await page.keyboard.press("Enter")
  if(mode==='duel')await page.keyboard.down('w')
  for(const d of frames.map(Number)){
    const ret=await page.evaluate(({d,route,mode})=>{
      const {driver:p,game:g,stage:st}=window
      const done=()=>window.describe().screen!=='driving'||g.state!=='running'||(mode==='duel'?g.elapsed>=d:p.s>=d)
      const distance=mode==='duel'?(d-g.elapsed)*16:d-p.s
      let i=0
      while(!done()&&i++<3000){
        const far=(mode==='duel'?(d-g.elapsed)*16:d-p.s)>21
        const shot=g.rival.active&&window.describe().target?.[0]>0&&window.describe().target[0]<innerWidth&&g.stun<=0&&g.cooldown<=0&&!g.hidden&&(g.warning>.06||p.air>.3||g.arena?.carrier===1)
        window.loop(far?22:4,route,shot)
      }
      st.renderer.info.autoReset=false;st.renderer.info.reset();window.loop(0,route);st.renderer.info.autoReset=true
      return [window.describe().screen,g.state,p.s.toFixed(2),p.x.toFixed(2),Math.round(g.energy),g.hits,g.sector,st.renderer.info.render.triangles]
    },{d,mode,route:Number(route)})
    console.log(d,...ret)
    await page.screenshot({path:dest+'/'+d+'.png'})
    if(ret[0]==='replay'){
      await page.evaluate(()=>{for(let i=0;i<81&&window.describe().arrival;i++)window.loop(4)})
      for(let k=0;k<=12;k++){
        await page.evaluate(k=>{for(let i=0;i<(k?6:1);i++)window.loop(k?10:0)},k)
        if(k===0||k===6||k===10)console.log('Lens',await page.evaluate(()=>{const {game,stage}=window;const project=p=>p.pos.clone().project(stage.camera).toArray().slice(0,2).map(v=>+v.toFixed(2));return [window.describe().highlight,+(window.describe().replay?.offset||0).toFixed(2),project(game.player),project(game.rival),Math.round(game.player.pos.distanceTo(game.rival.pos))]}))
        await page.screenshot({path:dest+'/film'+k+'.png'})
      }
      break
    }
    if(ret[1]!=='running')break
  }
  if(errors.length)throw Error(errors[0])
}finally{await browser.close()}
