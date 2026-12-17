// Input recordings with an imperfect steer rate, different lines and different
// pulse timing. No camera or game-state edits. Check the rival for stalls.
import {loadCourse} from './harness'
import {Encounter} from '../src/simulation/encounter'
import {pursue} from '../src/simulation/buggy'
import {STEP,line,randomSequence} from '../src/simulation/course'
import {Ray,Vector3} from 'three'
import {writeFileSync} from 'node:fs'
const c=loadCourse(),g=new Encounter(c,'chase'),p=g.player,r=g.rival
const all=[]
const details=Number(process.argv[2])
for(let seed=0;seed<Number(process.argv[3]??16);seed++){
  const route=seed%2,tap=seed<4?0:10+Math.round((seed-4)/4),rand=randomSequence(seed+113)
  if(Number.isFinite(details)&&seed!==details)continue
  const pulses=(seed>>1)%2===0
  g.reset()
  let next=0,steer=0,lead=0,slow=0,worst=0,stalls=0,warps=0,err=0,lastLog=0,drift=0
  const jumps:number[]=[],marks:string[]=[],cuts:number[]=[],near:number[]=[],times:number[]=[]
  for(let i=0;i<11950&&g.state==='running';i++){
    const drive=pursue(p,route)
    if(tap){
      if(i>=next){next=i+tap+Math.round((rand()-.48)*3);steer=Math.abs(drive.steer)>.176?Math.sign(drive.steer):0}
      drive.digital=true;drive.steer=steer
    }
    const xr=r.x,sr=r.s,prior=r.active,m=p.speed,rp=r.speed
    g.step(drive)
    const ds=r.s-p.s,d=(r.x-p.x)**2+ds*ds
    if(r.active){
      if(prior&&(Math.abs(r.s-sr)>3||Math.abs(r.x-xr)>3)) {warps++;marks.push('rejoin '+Math.round(p.s))}
      if(m-p.speed>2.4||rp-r.speed>3.1)marks.push('collision '+Math.round(p.s)+'/'+Math.round(r.s)+'/'+Math.round(r.x))
      slow=r.speed<1.874?slow+STEP:0
      if(slow>=.93&&slow<.93+STEP){stalls++;marks.push('stall '+Math.round(p.s)+'/'+Math.round(r.s)+'/'+Math.round(r.x))}
      if((ds>0)!==(lead>0))cuts.push(Math.round(p.s))
      if(d<5.4**2&&p.s-(near.at(-1)??0)>38)near.push(Math.round(p.s))
      worst=Math.max(slow,worst);lead=ds
      drift=Math.max(drift,Math.abs(r.x-line(r.s,2)))
      if(pulses&&!g.hidden&&g.stun<.01&&g.cooldown<.01&&ds> -2&&Math.abs(r.x-p.x)<(ds+9)*1.15&&(g.warning>.08||p.air>.44)){
        const at=p.pos.clone();at.y+=1.4
        const axis=new Vector3().subVectors(r.pos,at);axis.y+=.48
        g.fire(new Ray(at,axis.normalize()))
      }
    }
    if(p.landing>.1&&p.lastFlight>.62)jumps.push(Math.round(p.s))
    err=Math.max(err,Math.abs(p.x-line(p.s,route)))
    if(details===seed&&p.s>=lastLog+4){
      lastLog=p.s
      console.log([p.s,p.x,p.air,p.speed,r.s,r.x,r.air,r.speed,r.heading,r.drift,line(r.s,2),r.up.y,r.pos.y,g.stun].map(v=>v.toFixed(1)).join(' '))
    }
    for(const e of g.signals)if(e.cue==='stagger')times.push(Math.round(p.s))
    g.signals.length=0
  }
  all.push({seed,route,tap,pulses,finish:g.state,final:Math.floor(p.s),time:g.elapsed,charge:g.energy,err,hits:g.hits,jumps,marks,cuts,near,stalls,warps,drift,worst,times})
  console.log(seed,route,pulses?'hit':'off',g.state,Math.floor(p.s),g.energy,'error',err.toFixed(1),'slow',worst.toFixed(2),'events',marks.join(' '))
}
if(!Number.isFinite(details))writeFileSync('.cache/expansion/grip-'+(process.argv[2]||'first')+'.json',JSON.stringify(all,null,2)+'\n')
g.dispose()
