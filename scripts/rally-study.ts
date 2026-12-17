// Two simulated drivers play a private game with identical vehicle limits.
// Test multiple digital steering rates and firing intervals. Neither driver
// reads the future. "expert" can also turn and fire while looking back.
// The optional experiment overrides pickup protection for both sides.
// Without an experiment this script leaves the production simulation intact.
import {Ray,Vector3} from 'three'
import {loadCourse} from './harness'
import {Encounter} from '../src/simulation/encounter'
import {Navigator,neutral} from '../src/simulation/arena'
import {STEP} from '../src/simulation/course'
const map=loadCourse(),g=new Encounter(map,'private'),a=g.arena!
const count=Number(process.argv[2]||24),experiment=process.argv[3]??'current'
const hard=process.argv[4]==='expert'
const rows=[]
const ids=[0,1] as const
const ray=new Ray(),v=new Vector3()
for(let seed=0;seed<count;seed++){
  const expert=hard||seed%2===1
  const cadence=[8+seed%10,9+(seed*7)%10]
  const interval=[13+(seed*4)%19,13+(seed*8)%17]
  const threshold=[.13+seed%6*.031,.14+(seed*11)%7*.029]
  if(hard){interval[0]=7+seed%4;interval[1]=7+(seed*11)%5}
  const drive=[{...neutral,digital:true},{...neutral,digital:true}]
  const pilots=ids.map(i=>new Navigator(a,i))
  g.reset()
  let last=0,drops=0,maxContest=0,maxTime=0,claims=0,scrum=0,peak=0
  const events=[]
  for(let k=0;g.elapsed<(hard?360:260)&&g.state==='running';k++){
    g.step(drive[0],drive[1])
    const [p,r]=a.cars
    if(g.elapsed>4&&p.pos.distanceToSquared(r.pos)<10**2&&Math.max(Math.hypot(p.vel.x,p.vel.z),Math.hypot(r.vel.x,r.vel.z))<3.1){
      scrum+=STEP
      peak=Math.max(peak,scrum)
    }else scrum=0
    for(const e of g.signals){
      if(e.cue==='steal'){
        claims++
        const side=a.carrier
        if(side!==-1&&experiment!=='current'&&claims>5){
          // All variants leave the first five pickups identical.
          const extra=experiment==='modest'?.29:.51
          const base=1.62+.21*Math.min(4,claims-3)
          const window=experiment==='even'?2.04+.38*Math.min(6,claims-5)
            :experiment==='successive'?2.25+.50*Math.min(7,Math.max(0,claims-6))
            :experiment==='late'?base+.34*Math.min(6,Math.max(0,claims-7))
            :experiment==='boost'?base+.29*Math.min(4,Math.max(0,claims-7))+.54*Math.min(4,Math.max(0,claims-11))
            :experiment==='original'?base:base+extra*Math.min(4,Math.max(0,claims-7))
          a.shield[side]=window
        }
        maxContest=Math.max(maxContest,claims)
      }
      if(e.cue==='drop')drops++
      if(e.cue==='point'){
        events.push([+g.elapsed.toFixed(2),claims,a.lastPoint])
        maxTime=Math.max(maxTime,g.elapsed-last)
        last=g.elapsed;claims=0
      }
    }
    g.signals.length=0
    for(const i of ids){
      const car=a.cars[i],other=a.cars[1-i]
      const q=drive[i]
      if(k<1||k%cadence[i]===cadence[i]-1){
        const {steer,throttle,brake}=pilots[i].drive()
        q.throttle=throttle;q.brake=brake
        q.steer=car.ground&&Math.abs(steer)>threshold[i]?Math.sign(steer):0
      }
      if(k%interval[i]||a.cooldown[i]||a.shield[1-i]||g.hidden)continue
      const dist=other.pos.distanceTo(car.pos)
      const facing=Math.cos(Math.atan2(other.x-car.x,other.s-car.s)-car.heading)
      if(hard?dist>77||facing<.64&&dist>=8:dist>58||!(facing>.68||expert&&facing<-.79))continue
      ray.origin.copy(car.pos);ray.origin.y+=1.3
      v.copy(other.pos)
      v.y+=.51
      v.x+=Math.sin(g.elapsed*(i+1)+seed)*(hard?0:expert?.75:2.8)
      ray.lookAt(v)
      a.fire(i,ray)
    }
  }
  const row={seed,expert,events,drops,score:a.points.join('-'),result:g.state,time:+g.elapsed.toFixed(2),maxContest,
    peakScrum:+peak.toFixed(2),maxTime:+Math.max(maxTime,g.elapsed-last).toFixed(2)}
  rows.push(row);console.log(JSON.stringify(row))
}
const q=(fn:(r:typeof rows[number])=>number,p:number)=>rows.map(fn).sort((a,b)=>a-b)[Math.ceil(rows.length*p)-1]
console.log({experiment,hard,count,finished:rows.filter(r=>r.result!=='running').length,wins:rows.filter(r=>r.result==='won').length,
  maxScrum:q(r=>r.peakScrum,1),median:q(r=>r.time,.5),p95:q(r=>r.time,.95),over60:rows.filter(r=>r.maxTime>60).length,
  worstPoint:q(r=>r.maxTime,1),mostClaims:q(r=>r.maxContest,1)})
g.dispose()
