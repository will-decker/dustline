import {loadCourse} from './harness'
import {Encounter} from '../src/simulation/encounter'
import {pursue} from '../src/simulation/buggy'
import {STEP,line} from '../src/simulation/course'
import {Ray,Vector3} from 'three'
const c=loadCourse(),g=new Encounter(c,'chase')
const p=g.player
const detail=process.argv.includes('--detail')
for (const route of [0,1])for(const shots of [true,false]){
  g.reset()
  let last=0,maxErr=0,rivalMax=0,steer=0,stall=0
  const jumps:string[]=[],report=()=>{
    const r=g.rival
    return [g.elapsed,p.s,p.x,line(p.s,route),p.speed,p.heading,p.drift,g.energy,r.active?r.s-p.s:0,r.x,g.warning].map(v=>Math.round(v*10)/10)
  }
  const changes=[]
  for(let i=0;g.elapsed<110&&g.state==='running';i++){
    const cmd=pursue(p,route)
    const tap=Number(process.env.TAP||0)
    if(tap){
      if(!(i%tap))steer=Math.abs(cmd.steer)>.16?Math.sign(cmd.steer):0
      cmd.steer=steer;cmd.digital=true
    }
    g.step(cmd)
    if(detail&&p.s>last+18){last=p.s;console.log(report().join(' '))}
    if(p.landing>0&&p.lastFlight>.36)jumps.push(Math.round(p.s)+'/'+Math.round(p.jumpDistance)+'m/'+p.lastFlight.toFixed(2)+'s')
    if(shots&&g.rival.active&&g.stun<.01&&(g.warning>.05||p.air>.15)){
      const ray=new Ray(p.pos.clone(),new Vector3().subVectors(g.rival.pos,p.pos).normalize())
      if(g.aimingAtRival(ray))g.fire(ray)
    }
    if(g.rival.active)rivalMax=Math.max(Math.abs(g.rival.x-line(g.rival.s,2)),rivalMax)
    maxErr=Math.max(Math.abs(p.x-line(p.s,route)),maxErr)
    for(const e of g.signals)if(['hit','stagger','sector'].includes(e.cue))changes.push(e.cue[0]+Math.round(p.s))
    g.signals.length=0
    stall=p.speed<.7?stall+STEP:0
    if(stall>2.3)break
  }
  console.log({route,shots,status:g.state,final:report(),maxErr,rivalMax,jumps,changes:changes.join(' ')})
}
g.dispose()
