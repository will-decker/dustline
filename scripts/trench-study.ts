// Same ridge and approach at each speed. Wait for first contact to begin
// the turn. The high exit remains available by holding the original line.
import {loadCourse} from './harness'
import {Encounter} from '../src/simulation/encounter'
import {pursue} from '../src/simulation/buggy'
import {STEP,line} from '../src/simulation/course'
import {Ray} from 'three'
const c=loadCourse(),g=new Encounter(c,'chase'),p=g.player
const out=[]
for(const choice of ['trench','ridge'])for(const target of [10,11,12,12.5,13,14,15,16,16.7]){
  g.reset()
  const drive=new Ray()
  let leave=0,land=0,hidden=0,hits=0,x795=0,maxRise=-100,first=0,air=0,measured=0,motion=0,turn=0
  const trace=[]
  while(g.state==='running'&&p.s<868&&g.elapsed<92){
    const approach=p.s>685&&p.s<743
    const d=pursue(p,land>0&&choice==='trench'?1:0,approach?target:16.7)
    if(approach&&p.speed>target+.38){d.throttle=0;d.brake=true}
    g.step(d)
    if(p.s<664&&g.rival.active&&g.stun<.01&&(g.warning>.05||p.air>.15)){
      drive.origin.copy(p.pos);drive.direction.subVectors(g.rival.pos,p.pos).normalize()
      if(g.aimingAtRival(drive))g.fire(drive)
    }
    if(p.s>715&&!land&&p.air>STEP){
      if(!leave){leave=p.floatStart;measured=p.speed*3.6;first=p.pos.y}
      maxRise=Math.max(maxRise,p.pos.y-first)
    }
    if(leave&&!land&&p.landing>.05){land=p.s;air=p.lastFlight}
    if(p.s>741&&p.s<827&&g.hidden)hidden+=STEP
    if(p.s>795&&!x795)x795=p.x
    if(p.s>685&&p.s>turn+4){
      trace.push([p.s,p.x,p.speed,g.rival.x,g.rival.s,g.hidden?1:0,p.air,p.heading,line(p.s,1)].map(n=>+n.toFixed(2)))
      turn=p.s
    }
    if(p.s>700&&g.signals.some(e=>e.cue==='hit'))hits++
    g.signals.length=0
    motion=p.speed<.4?motion+STEP:0
    if(motion>2.2)break
  }
  if(process.argv[2]&&+process.argv[2]===target&&choice==='trench')console.log(trace.map(r=>r.join(' ')).join('\n'))
  const row=[choice,target,measured,leave,land,air,maxRise,x795,hidden,hits,p.s]
  out.push(row.map(n=>typeof n==='number'?+n.toFixed(2):n))
}
g.dispose()
console.log('exit  speed  km/h  lift  land  air  rise  x795  cover  hits  end')
for(const r of out)console.log(r.join('  '))
