// Run the same variable-cadence driver through both approaches. Counts a
// scrum only while both rovers are together AND barely moving after launch.
import {Ray,Vector3} from 'three'
import {loadCourse} from './harness'
import {Encounter} from '../src/simulation/encounter'
import {Navigator,neutral} from '../src/simulation/arena'
import {STEP} from '../src/simulation/course'
const course=loadCourse(),g=new Encounter(course,'duel'),a=g.arena!,p=g.player,r=g.rival
const n=Number(process.argv[2]||24),rows=[]
for(let run=0;run<n;run++){
  if(process.argv[3]&&run!==+process.argv[3])continue
  const cadence=8+(run%12),swap=Math.floor(run/12)%2,frequent=run%3!==0
  const varied=!!process.env.VARIED
  const threshold=varied?[.11,.245,.34,.07,.369][run%5]:.187
  const reaction=varied?[33,18,27,16,13,29,40][run%7]:8
  g.reset()
  if(swap){
    const [x,s,h]=[p.x,p.s,p.heading]
    p.reset(r.x,r.s,0,r.heading)
    r.reset(x,s,0,h)
    a.gateIndex=1
  }
  const nav=new Navigator(a,0)
  let drive={...neutral,digital:true},maxScrum=0,scrum=0,drops=0,recoveries=0,contests=0
  let lastGoal=0,longestGoal=0,rally=0,maxRally=0
  const view=new Ray(),v=new Vector3()
  const anchors=a.cars.map(()=>({x:0,s:0,at:0}))
  let longestHold=0,longestAir=0
  let worst:number[]=[],launch:number[]=[],high=0
  const starts=a.cars.map(()=>[] as number[])
  for(let i=0;g.elapsed<220&&g.state==='running';i++){
    g.step(drive)
    if(i===0||i%cadence===cadence-1){
      const {throttle,brake,steer}=nav.drive()
      drive={throttle,brake,steer:p.ground&&Math.abs(steer)>threshold?Math.sign(steer):0,digital:true}
    }
    for(let j=0;j<2;j++){
      const car=a.cars[j],z=anchors[j]
      if(car.air>0&&car.air<=STEP)starts[j]=[j,g.elapsed,car.x,car.s,car.speed,car.vel.y,car.heading].map(v=>+v.toFixed(2))
      if(car.air>longestAir){longestAir=car.air;launch=starts[j]}
      high=Math.max(high,car.pos.y-course.h(car.x,car.s))
      if(g.elapsed<2||(z.x-car.x)**2+(z.s-car.s)**2>3**2){
        z.x=car.x;z.s=car.s;z.at=g.elapsed
      }else if(g.elapsed-z.at>longestHold){
        longestHold=g.elapsed-z.at
        worst=[j,+g.elapsed.toFixed(1),+car.x.toFixed(1),+car.s.toFixed(1)]
      }
    }
    v.subVectors(r.pos,p.pos)
    const dist=v.length()
    if(g.elapsed>4&&dist<10&&Math.max(Math.hypot(p.vel.x,p.vel.z),Math.hypot(r.vel.x,r.vel.z))<3.1){
      scrum+=STEP
      maxScrum=Math.max(maxScrum,scrum)
    }else scrum=0
    for(const e of g.signals){
      if(e.cue==='drop')drops++
      if(e.cue==='recover'){
        recoveries++
        if(process.argv[3])console.log('Recovery',g.elapsed.toFixed(1),e.strength)
      }
      if(e.cue==='point'){
        longestGoal=Math.max(longestGoal,g.elapsed-lastGoal);lastGoal=g.elapsed
        rally=0
      }
      if(e.cue==='steal'){
        contests++;rally++;maxRally=Math.max(maxRally,rally)
      }
    }
    if(process.argv[3]&&i%120===0){
      const trace=[g.elapsed,p.x,p.s,p.speed,p.heading,drive.steer,drive.throttle,r.x,r.s,r.speed,r.heading,a.cell.x,-a.cell.z,a.carrier,a.gateIndex,scrum]
      console.log(trace.map(x=>x.toFixed(1)).join(' '))
    }
    g.signals.length=0
    if(i%reaction||dist>56||g.cooldown>0||a.shield[1])continue
    const f=Math.cos(Math.atan2(v.x,-v.z)-p.heading)
    if((f>.2||f<-.88&&frequent&&dist<32)&&(a.carrier===1||frequent&&(a.carrier===0||p.air>.63||dist<24))){
      view.origin.copy(p.pos);view.origin.y+=.87;v.y-=.36
      view.direction.copy(v).normalize()
      if(g.aimingAtRival(view))g.fire(view)
    }
  }
  const row={cadence,swap,threshold,reaction,t:+g.elapsed.toFixed(2),outcome:g.state,points:a.points.join('–'),hits:a.hits.join('–'),scrum:+maxScrum.toFixed(2),drops,contests,recoveries,maxRally,longestHold:+longestHold.toFixed(2),worst,launch,high:+high.toFixed(2),longestAir:+longestAir.toFixed(2),longestGoal:+Math.max(longestGoal,g.elapsed-lastGoal).toFixed(2)}
  rows.push(row);console.log(JSON.stringify(row))
}
g.dispose()
const count=(f:(r:typeof rows[number])=>boolean)=>rows.filter(f).length
console.log({n,unfinished:count(r=>r.outcome==='running'),wins:count(r=>r.outcome==='won'),meanDuration:rows.reduce((s,r)=>s+r.t,0)/rows.length,
  over60:count(r=>r.longestGoal>=60),highTurnovers:count(r=>r.maxRally>=9),longest:Math.max(...rows.map(r=>r.longestGoal)),longestRally:Math.max(...rows.map(r=>r.maxRally)),
  over7:count(r=>r.longestHold>7),longestHold:Math.max(...rows.map(r=>r.longestHold)),longestAir:Math.max(...rows.map(r=>r.longestAir)),over7air:count(r=>r.longestAir>7),
  maxScrum:Math.max(...rows.map(r=>r.scrum)),over4s:count(r=>r.scrum>4),recoveries:rows.reduce((s,r)=>s+r.recoveries,0)})
