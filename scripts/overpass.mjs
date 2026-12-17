import {browserSession} from './browser.mjs'
import {mkdir,writeFile} from 'node:fs/promises'
const [base='http://127.0.0.1:5192/',folder='pass',width='1280',...test]=process.argv.slice(2)
const {browser,page,errors}=await browserSession(+width,Math.round(+width*9/16))
const dir='.cache/expansion/'+folder
await mkdir(dir,{recursive:true})
try{
  await page.goto(base+'?test&mode=chase')
  await page.waitForFunction(()=>window.loop&&document.querySelector('#boot').hidden,null,{timeout:47000})
  for(const scenario of test){
    const low=scenario.startsWith('l')
    const policy=Number(scenario.replace(/^l/,''))
    await page.keyboard.press('r')
    const logs=[]
    let next=1085
    await page.evaluate(()=>{window.once=false})
    for(let i=0;i<88;i++){
      const data=await page.evaluate(({policy,route,end})=>{
        const {game:g,stage:st,loop,describe}=window,p=g.player,r=g.rival
        const rows=[]
        while(g.state==='running'&&p.s<end&&g.elapsed<100){
          const info=describe(route),t=info.target
          const ready=g.stun<.01&&g.cooldown<=0&&!g.hidden&&t&&t[0]>0&&t[0]<innerWidth&&t[1]>0&&t[1]<innerHeight
          const fire=p.s<923||policy===1?g.warning>.06||p.air>.6:policy===2?p.air>.53:policy>10&&!window.once&&p.s>=policy
          if(fire&&ready&&p.s>923)window.once=true
          loop(p.s<900?36:p.s<1055?12:4,route,!!fire&&!!ready)
          if(p.s<1052)continue
          const cam=st.camera
          const project=o=>{const v=o.pos.clone();v.y+=.53;return v.project(cam).toArray()}
          const [x,y]=project(p),[a,b,z]=project(r)
          const row=[g.elapsed,p.s,r.s,r.x,p.x,r.air,p.air,r.pos.y-p.pos.y,cam.position.distanceTo(r.pos),
            cam.position.distanceTo(p.pos),cam.fov,x,y,a,b,z,g.shots,st.crossing]
          rows.push(row.map(v=>+v.toFixed(3)))
        }
        return {rows,state:g.state,s:p.s}
      },{policy,route:low?1:0,end:next})
      logs.push(...data.rows)
      if(next>=1210||data.state!=='running')break
      await page.screenshot({path:dir+'/'+scenario+'-'+next+'.png'})
      next+=10
    }
    const encounter=logs.filter(r=>r[1]>1080&&r[1]<1172&&r[2]>1080&&r[2]<1172)
    const framed=encounter.filter(r=>Math.abs(r[13])<.91&&Math.abs(r[14])<.79&&r[15]<1)
    const crossings=encounter.filter(r=>Math.abs(r[3]-7)<2.25)
    const best=crossings[Math.floor(crossings.length*.5)]
    console.log(scenario,'framed',framed.length+'/'+encounter.length,'nearest',Math.min(...logs.map(r=>r[8])),'crossing',best?.slice(1,6),best?.slice(11,15))
    await writeFile(dir+'/'+scenario+'.json',JSON.stringify(logs))
  }
  if(errors.length)throw Error(errors[0])
}finally{await browser.close()}
