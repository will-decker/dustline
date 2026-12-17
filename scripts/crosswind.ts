// Steep sideways approaches that the chase never needs but the duel permits.
import {loadCourse} from './harness'
import {Encounter} from '../src/simulation/encounter'
import {neutral} from '../src/simulation/arena'
const c=loadCourse(),g=new Encounter(c,'private'),p=g.player,r=g.rival
const results=[]
for(const dir of [-1,1])for(const speed of [10,13,16.67])for(const a of [-.245,0,.245])for(const b of [791,796,800,804,808,812,816,820,824,829,834]){
  g.reset();r.reset(-81,713)
  const theta=Math.PI*.5*dir+a
  p.reset(3-24*dir,b-24*Math.cos(theta),speed,theta)
  let flight=0,high=0,vy=0,stop=0,rolled=false
  for(let i=0;i<2040;i++){
    g.step(i<282?{throttle:p.speed<speed?1:0,steer:0,brake:false}:neutral,neutral)
    high=Math.max(high,p.pos.y-c.h(p.x,p.s))
    vy=Math.max(vy,p.vel.y)
    flight=Math.max(flight,p.air);rolled ||=p.rolled>.05
    stop=p.ground&&Math.hypot(p.vel.x,p.vel.z)<.4?stop+1:0
    if((i>363&&p.ground&&p.x*dir>17)||stop>64||g.arena!.recovery[0]>0)break
  }
  results.push({dir,speed,a,b,flight:+flight.toFixed(2),high:+high.toFixed(2),vy:+vy.toFixed(2),rolled})
}
g.dispose()
results.sort((a,b)=>b.flight-a.flight)
console.log(JSON.stringify({attempts:results.length,overSix:results.filter(v=>v.flight>6).length,overNine:results.filter(v=>v.flight>9).length,rolled:results.filter(v=>v.rolled).length,
 longest:results[0],median:results[results.length/2],highest:Math.max(...results.map(v=>v.high)),results},null,1))
