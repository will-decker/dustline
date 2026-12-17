import {browserSession} from './browser.mjs'
import {mkdir} from 'node:fs/promises'
const [base='http://127.0.0.1:5192/',folder='helmet',lens='all',width='1440',...times]=process.argv.slice(2)
const dest='.cache/expansion/'+folder
await mkdir(dest,{recursive:true})
const {browser,page,errors}=await browserSession(+width,Math.round(+width*9/16))
try{
  await page.goto(base+'?test&mode=chase')
  await page.waitForFunction(()=>window.loop&&document.querySelector('#boot').hidden,null,{timeout:37000})
  await page.keyboard.press('Enter')
  await page.evaluate(()=>{
    const {game:g,stage:st}=window
    const real=st.film.render.bind(st.film),p=g.player
    const pos=p.pos.clone()
    window.options=[72,.29,1.815,.04]
    const head=st.car.root.getObjectByName('HelmetRig')
    st.film.render=(scene,cam,...args)=>{
      const [fov,tilt,height,offset]=window.options
      head.visible=false
      cam.position.copy(pos.set(0,height-.842,-offset).applyQuaternion(p.q)).add(p.pos)
      cam.quaternion.copy(p.q);cam.rotateX(-tilt)
      cam.near=.064;cam.fov=fov
      cam.updateProjectionMatrix()
      real(scene,cam,...args)
    }
    document.querySelectorAll('canvas').forEach(c=>{if(c!==st.renderer.domElement)c.style.visibility='hidden'})
  })
  for(const distance of times.map(Number)){
    const ret=await page.evaluate(d=>{
      const {driver:p,game:g}=window
      let i=0
      while(g.state==='running'&&p.s<d&&i++<900){
        const shot=g.rival.active&&g.stun<=0&&g.cooldown<=0&&!g.hidden&&(g.warning>.06||p.air>.3)
        window.loop(d-p.s>20?32:4,0,shot)
      }
      return [p.s.toFixed(1),p.air.toFixed(1),g.state]
    },distance)
    console.log(ret)
    const comparisons=lens==='all'?[[72,.286,1.815,.04],[78,.338,1.78,.009],[69,.34,1.749,.006]]:[lens.split(',').map(Number)]
    for(const [i,opts] of comparisons.entries()){
      await page.evaluate(opts=>{window.options=opts;window.stage.film.reset();window.loop(0)},opts)
      await page.screenshot({path:dest+'/'+distance+'-'+i+'.png'})
    }
  }
  if(errors.length)throw Error(errors[0])
}finally{await browser.close()}
