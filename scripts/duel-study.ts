import {loadCourse} from './harness'
import {Encounter} from '../src/simulation/encounter'
import {Navigator,neutral} from '../src/simulation/arena'
import {Ray,Vector3} from 'three'
import {STEP} from '../src/simulation/course'
const c=loadCourse(),g=new Encounter(c,'duel'),a=g.arena!,p=g.player,r=g.rival
const detail=process.argv.includes('--detail')
const describe=()=>[g.elapsed,p.x,p.s,p.speed,p.heading,p.air,r.x,r.s,r.speed,r.heading,r.air,a.carrier,a.cell.x,-a.cell.z,p.air,p.pos.y,p.pos.y-g.course.h(p.x,p.s),p.up.y,p.vel.y,r.air,r.up.y].map(n=>n.toFixed(1)).join(' ')
for(const play of ['idle','pilot','pulse']){
  if(process.argv.includes('--only')&&!process.argv.includes(play))continue
  g.reset()
  const ai=new Navigator(a,0),t=performance.now(),events:string[]=[]
  let last=0,recovers=0
  for(let i=0;g.elapsed<240&&g.state==='running';i++){
    const d=play==='idle'?neutral:ai.drive()
    g.step(d)
    if(play==='pulse'&&g.cooldown<=0){
      const origin=p.pos.clone();origin.y+=.87
      const dir=new Vector3().subVectors(r.pos,origin);dir.y+=.55
      const v=new Ray(origin,dir.normalize())
      if(Math.cos(p.heading-Math.atan2(dir.x,-dir.z))>0&&g.aimingAtRival(v))g.fire(v)
    }
    if(detail&&(g.elapsed>last+1||g.signals.length&&g.signals[0].cue!=='jump')){
      console.log(describe(),g.signals.map(q=>q.cue+'/'+q.strength?.toFixed(1)).join(' '))
      last=g.elapsed
    }
    for(const q of g.signals)if(['recover','point','drop','steal','stagger','hit'].includes(q.cue)){
      events.push([g.elapsed.toFixed(1),q.cue,q.strength].join(' '));if(q.cue==='recover')recovers++
    }
    g.signals.length=0
  }
  console.log(JSON.stringify({play,t:g.elapsed.toFixed(2),outcome:g.state,points:a.points,hits:a.hits,recovers,air:a.longest,
    runMs:Math.round(performance.now()-t),events},null,1))
}
g.dispose()
