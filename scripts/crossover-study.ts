// Probe the final approach with a range of pulse timings. First record
// through the two checkpoints so all measured starts are normal retries.
import {loadCourse} from './harness'
import {Encounter} from '../src/simulation/encounter'
import {pursue} from '../src/simulation/buggy'
import {line,STEP} from '../src/simulation/course'
import {Ray} from 'three'
const c=loadCourse(),g=new Encounter(c,'chase')
const p=g.player,r=g.rival
const view=new Ray()
const aim=()=>{
  view.origin.copy(p.pos);view.origin.y+=1.23
  view.direction.subVectors(r.pos,view.origin);view.direction.y+=.51;view.direction.normalize()
  if(g.aimingAtRival(view))g.fire(view)
}
const detail=Number(process.argv[2]),all=process.argv.includes('--all')
while(g.sector!==2&&g.state==='running'&&g.elapsed<100){
  g.step(pursue(p,0))
  if(g.rival.active&&g.stun<.01&&(g.warning>.04||p.air>.17))aim()
  g.signals.length=0
}
if(g.sector!==2)throw Error('could not reach final checkpoint')
const report=[]
for(const route of [0,1])for(const speed of all?[12,14.5,16.7]:[16.7])for(const when of [0,1,2,1010,1030,1050,1070,1090,1110]){
  if(Number.isFinite(detail)&&detail!==when)continue
  g.reset(true)
  let last=0,slow=0,maxSlow=0,shot=false,rise=0,xAt=0,yAt=0,landAt=0,landX=0,lead=0,air=0,closest=100,apex=-100,warp=0,v=0,dir=0
  let crossed=false,drops=0
  const trace=[]
  for(let k=0;g.state==='running'&&k<5500;k++){
    const active=r.active,prior=r.s
    g.step(pursue(p,route,speed))
    if(!r.active)continue
    if(active&&Math.abs(r.s-prior)>2)warp++
    if(p.s>1010&&p.s<1220){
      closest=Math.min(closest,p.pos.distanceTo(r.pos))
      slow=r.speed<1.874?slow+STEP:0
      maxSlow=Math.max(slow,maxSlow)
      if(!r.up.y||r.up.y<.33)drops++
    }
    if(g.stun<.01&&g.cooldown<=0&&((when===1&&(g.warning>.08||p.air>.5))||(when===2&&p.air>.67)||(when>2&&p.s>=when&&!shot))){
      const old=g.shots
      aim()
      if(g.shots>old)shot=true
    }
    if(r.s>1088&&r.s<1110&&r.air>0&&!v){
      v=r.speed;dir=Math.atan2(r.vel.x,-r.vel.z)
    }
    if(r.s>=1094&&r.s<1230){
      if(r.air>.1)apex=Math.max(apex,r.pos.y)
      if(r.air>air)air=r.air
      if(!crossed&&r.x<=line(r.s)){
        crossed=true;xAt=r.s;yAt=r.pos.y-c.h(line(r.s),r.s)
        lead=r.s-p.s;rise=r.pos.y-p.pos.y
      }
      if(!landAt&&r.s>1112&&r.landing>0&&r.lastFlight>.75){landAt=r.s;landX=r.x}
    }
    if(Number.isFinite(detail)&&!route&&r.s>1020&&r.s>last+5.75){
      const a=[p.s,p.x,p.pos.y,r.s,r.x,r.pos.y,r.speed,r.heading,Math.atan2(r.vel.x,-r.vel.z),r.air,r.up.y,g.stun,line(r.s,2)]
      trace.push(a.map(v=>+v.toFixed(2)).join(' '));last=r.s
    }
    g.signals.length=0
  }
  if(trace.length)console.log('pS X Y   rS X Y speed angle dir air up stun course\n'+trace.join('\n'))
  const row=[route,speed,when,v,dir,xAt,yAt,lead,rise,landAt,landX,air,closest,maxSlow,warp,drops>0?'roll':'-',g.state,g.energy]
  report.push(row.map(v=>typeof v==='number'?+v.toFixed(2):v).join('  '))
}
console.log('line speed shot v dir cross height lead dy land x air near slow warp roll state cell')
console.log(report.join('\n'))
g.dispose()
