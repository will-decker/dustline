import { Quaternion, Vector3 } from 'three'
import { type Carrier, opponent, type Side } from './arena'
import type { Buggy } from './buggy'
import { clamp, mix } from './course'
import type { Cue, Encounter, Path, Result, Signal } from './encounter'

// Replays and guests in a room consume the same visual samples. Rigid bodies
// are never driven from a remote pose. The authoritative world stays local
// to the solo game or the room host, respectively.
type EventRow = [Cue, number|undefined, number|undefined, number[]|undefined]
export interface Sample {
  t:number
  state:Result
  route:Path
  actor:number[][]
  status:number[]
  pulses:number[][]
  events:EventRow[]
  arena?:{cell:number[],gate:number,carrier:Carrier,last:Carrier,clock:number,stats:number[][]}
}
const q=new Quaternion(),v=new Vector3()
const attributes=['speed','drift','yaw','steer','air','lastFlight','compression','shock','rolled','landing','travel','longest','jumpDistance'] as const
function pose(p:Buggy){
  const out=[p.x,p.pos.y,p.pos.z,p.q.x,p.q.y,p.q.z,p.q.w,p.vel.x,p.vel.y,p.vel.z,+p.active,p.ground]
  for(const key of attributes)out.push(p[key])
  for(const c of p.corners)out.push(c.y,c.rotation,c.angle,c.slip,c.load,+c.touching)
  return out
}
function applyPose(p:Buggy,a:number[],b:number[],u:number){
  const jump=(b[0]-a[0])**2+(b[1]-a[1])**2+(b[2]-a[2])**2>7**2||a[10]!==b[10]
  if(jump)u=0
  p.pos.fromArray(a).lerp(v.fromArray(b),u)
  p.q.fromArray(a,3).normalize().slerp(q.fromArray(b,3).normalize(),u)
  p.vel.fromArray(a,7).lerp(v.fromArray(b,7),u)
  p.up.set(0,1,0).applyQuaternion(p.q)
  v.set(0,0,-1).applyQuaternion(p.q)
  p.heading=Math.atan2(v.x,-v.z)
  p.active=!!a[10];p.ground=a[11]
  let k=12
  const next=()=>{const i=k++;return mix(a[i],b[i],u)}
  for(const key of attributes)p[key]=next()
  for(const c of p.corners){
    c.y=next();c.rotation=next();c.angle=next();c.slip=next();c.load=next()
    c.touching=!!a[k++]
    c.center.set(c.x,c.y,c.z).applyQuaternion(p.q).add(p.pos)
  }
}
const flip:Partial<Record<Cue,Cue>>={fire:'incoming',incoming:'fire',hit:'stagger',stagger:'hit'}
function eventRow(s:Signal,other:boolean):EventRow {
  const side=s.cue==='point'||s.cue==='steal'||s.cue==='drop'||s.cue==='recover'
  return [other?flip[s.cue]??s.cue:s.cue,
    other&&side&&s.strength!==undefined?1-s.strength:s.strength,
    other&&s.actor!==undefined?1-s.actor:s.actor,s.point?.toArray()]
}
export function unpackEvents(frame:Sample):Signal[]{
  return frame.events.map(([cue,strength,actor,p])=>({cue,strength:strength??undefined,actor:actor??undefined,point:p?new Vector3().fromArray(p):undefined}))
}
const stats=['points','recovery','shield','drag','cooldown','shots','hits','airborne','longest','blocked','wait'] as const
function swap(value:Carrier,j:Side):Carrier{return j===0||value<0?value:opponent(value as Side)}
export function sample(g:Encounter,j:Side=0,events:Signal[]=g.signals):Sample {
  const a=g.arena,k=opponent(j),other=j===1
  const state=other?(g.state==='won'?'lost':g.state==='lost'?'won':g.state):g.state
  return {
    t:g.elapsed,state,route:g.route,
    actor:other?[pose(g.rival),pose(g.player)]:[pose(g.player),pose(g.rival)],
    status:[g.energy,a?a.shots[j]:g.shots,a?a.hits[j]:g.hits,a?a.airborne[j]:g.airborneHits,
      a?a.longest[j]:g.longest,a?a.blocked[j]:g.blockedFor,g.warning,a?a.cooldown[j]:g.cooldown,
      a?a.drag[k]:g.stun,other?g.hitMark:g.hitFlash,other?g.hitFlash:g.hitMark,other?g.fireFlash:g.flash,
      other?g.flash:g.fireFlash,+g.hidden,g.sector,g.outro,g.timer,g.dodges],
    pulses:g.pulses.map(p=>[...p.source.toArray(),...p.end.toArray(),+(other?!p.incoming:p.incoming),+p.hit,p.age,p.duration,+p.air]),
    events:events.map(e=>eventRow(e,other)),
    arena:a?{cell:[...a.cell.toArray(),...a.motion.toArray(),a.dropAge],gate:a.gateIndex,
        carrier:swap(a.carrier,j),last:swap(a.lastPoint,j),clock:a.respawning,
        stats:stats.map(key=>[a[key][j],a[key][k]])}:undefined
  }
}
export function present(g:Encounter,lo:Sample,hi=lo,time=lo.t){
  if(time>=hi.t&&hi!==lo)lo=hi
  const u=hi.t===lo.t?0:clamp((time-lo.t)/(hi.t-lo.t))
  g.elapsed=mix(lo.t,hi.t,u)
  g.state=lo.state;g.route=lo.route
  applyPose(g.player,lo.actor[0],hi.actor[0],u)
  applyPose(g.rival,lo.actor[1],hi.actor[1],u)
  const a=lo.status,b=hi.status
  const value=(k:number)=>mix(a[k],b[k],u)
  g.energy=a[0];g.shots=a[1];g.hits=a[2];g.airborneHits=a[3];g.longest=a[4]
  g.blockedFor=a[5];g.warning=value(6);g.cooldown=value(7);g.stun=value(8)
  g.hitFlash=value(9);g.hitMark=value(10);g.flash=value(11);g.fireFlash=value(12)
  g.hidden=!!a[13];g.sector=a[14];g.outro=value(15);g.timer=a[16];g.dodges=a[17]
  g.pulses.length=0
  for(const row of lo.pulses){
    const age=row[8]+(g.elapsed-lo.t)
    if(age>row[9])continue
    g.pulses.push({source:new Vector3().fromArray(row),end:new Vector3().fromArray(row,3),
      incoming:!!row[6],hit:!!row[7],age,duration:row[9],air:!!row[10]})
  }
  const m=g.arena,left=lo.arena,right=hi.arena
  if(m&&left&&right){
    m.gateIndex=left.gate;m.carrier=left.carrier;m.lastPoint=left.last
    m.respawning=left.clock===0?0:mix(left.clock,right.clock,u)
    m.dropAge=left.cell[6]
    m.cell.fromArray(left.cell);m.motion.fromArray(left.cell,3)
    if(left.carrier===right.carrier&&left.clock===0&&right.clock===0){
      m.cell.lerp(v.fromArray(right.cell),u)
    }
    stats.forEach((key,i)=>{
      const continuous=key==='drag'||key==='cooldown'||key==='shield'||key==='recovery'
      for(const side of [0,1]){
        const x=left.stats[i][side],y=right.stats[i][side]
        m[key][side]=continuous&&y<x?mix(x,y,u):x
      }
    })
  }
}
