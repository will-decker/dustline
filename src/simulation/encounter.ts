import RAPIER from '@dimforge/rapier3d-compat'
import { Ray, Vector3 } from 'three'
import { Buggy, type Drive } from './buggy'
import { Course, GRAVITY, STEP, GOAL, FINISH, GATE_HALF, GATE_X, line, clamp, isArena, type Mode } from './course'
import { Arena } from './arena'

export type Result='running'|'delivered'|'discharged'|'rollover'|'missed'|'outside'|'won'|'lost'
export type Path='approach'|'ridge'|'basin'
export type Cue='emerge'|'charge'|'fork'|'clear'|'jump'|'land'|'bump'|'ready'|'hit'|'stagger'|'impact'|'fire'|'incoming'|'gate'|'end'|'sector'|'steal'|'drop'|'point'|'recover'|'warn'|'protected'
export interface Pulse {source:Vector3;end:Vector3;incoming:boolean;hit:boolean;age:number;duration:number;air:boolean}
export interface Signal {cue:Cue; point?:Vector3; strength?:number; actor?:number}
const focus=new Vector3(),target=new Vector3(),origin=new Vector3()
export const COOLDOWN=.71
export const WARN=1.16

// Positions, timers and the event queue are independent of the camera, audio
// and scene. The only renderer input used by the simulation is an aim ray.
export class Encounter {
  readonly world=new RAPIER.World({x:0,y:-GRAVITY,z:0})
  readonly player:Buggy
  readonly rival:Buggy
  readonly signals:Signal[]=[]
  readonly pulses:Pulse[]=[]
  state:Result='running'
  route:Path='approach'
  elapsed=0;outro=0;energy=100; shots=0;hits=0; dodges=0; longest=0; airborneHits=0
  blockedFor=0
  timer=0;warning=0;cooldown=0;stun=0;hitFlash=0;hitMark=0;flash=0;fireFlash=0
  hidden=false
  private prediction=new Vector3()
  private first=true
  private joined=false
  private fork=false
  private gate=false
  private flew=false
  private bumpLock=0
  private updateRocks:ReturnType<Course['install']>
  readonly arena?:Arena
  readonly goal:number
  sector=0
  private saved?:{time:number; charge:number;hits:number;shots:number;airHits:number;longest:number}
  constructor(readonly course:Course,readonly mode:Mode='quick') {
    this.goal=mode==='chase'?FINISH:GOAL
    this.world.timestep=STEP;this.updateRocks=course.install(this.world,mode)
    this.player=new Buggy(this.world,course,isArena(mode)); this.rival=new Buggy(this.world,course,isArena(mode))
    if(isArena(mode))this.arena=new Arena(this)
    this.reset()
  }
  reset(resumeSector=false){
    const start=resumeSector?this.sector:0, saved=resumeSector?this.saved:undefined
    this.player.reset()
    this.rival.reset();this.rival.hide()
    this.state='running';this.route='approach'
    this.pulses.length=this.signals.length=0
    this.elapsed=this.outro=this.hits=this.shots=this.dodges=this.longest=this.airborneHits=0
    this.blockedFor=0
    this.energy=100
    this.warning=this.timer=this.stun=this.cooldown=this.hitFlash=this.hitMark=this.flash=this.fireFlash=this.bumpLock=0
    this.hidden=this.joined=this.fork=this.gate=this.flew=false
    this.first=true
    this.sector=start;this.saved=saved
    if(saved&&start){
      const s=start===1?433:879
      this.player.reset(line(s),s,9,0)
      this.elapsed=saved.time;this.energy=saved.charge;this.hits=saved.hits;this.shots=saved.shots
      this.airborneHits=saved.airHits;this.longest=saved.longest
      this.fork=true;this.flew=true
    }
    this.arena?.reset()
    this.updateRocks?.(this.player,this.rival)
  }
  private checkpoint(index:number){
    this.sector=index
    this.energy=Math.min(100,this.energy+60)
    this.saved={time:this.elapsed,charge:this.energy,hits:this.hits,shots:this.shots,airHits:this.airborneHits,longest:this.longest}
    this.joined=false;this.first=true;this.stun=this.warning=0
    this.pulses.length=0;this.timer=0;this.hidden=false;this.gate=false
    this.cue('sector',undefined,index)
  }
  cue(cue:Cue,point?:Vector3,strength=1,actor?:number){this.signals.push({cue,point:point?.clone(),strength,actor})}
  end(state:Result){
    this.state=state
    this.cue('end')
    this.warning=0
    this.pulses.length=0
  }
  aimingAtRival(ray:Ray) {
    const r=this.rival
    if(this.arena)return this.arena.aim(ray,0)
    if(!r.active||this.hidden||this.stun>.48)return false
    focus.copy(r.pos);focus.y+=.43
    const range=ray.origin.distanceTo(focus)
    const tolerance=(this.player.air>.08?1.94:1.27)+Math.min(.46,range*.012)
    return range<70&&ray.distanceSqToPoint(focus)<tolerance*tolerance
  }
  fire(ray:Ray){
    if(this.arena){this.arena.fire(0,ray);return}
    if(this.cooldown>0||this.state!=='running')return
    this.cooldown=COOLDOWN;this.shots++;this.fireFlash=.13
    const p=this.player,r=this.rival,onTarget=this.aimingAtRival(ray),air=p.air>.08
    origin.set(-.44,1.18,.44).applyQuaternion(p.q).add(p.pos)
    if(onTarget){
      target.copy(r.pos).addScaledVector(r.vel, .065);target.y+=.55
    }else{
      let d=6.5
      for(;d<127;d+=.45){
        ray.at(d,target)
        if(target.y<=this.course.h(target.x,-target.z))break
      }
    }
    this.cue('fire',origin)
    this.pulses.push({source:origin.clone(),end:target.clone(),incoming:false,hit:onTarget,duration:clamp(target.distanceTo(origin)/138,.068,.44),age:0,air})
  }
  private damage(){
    this.energy=Math.max(0,this.energy-20)
    this.hitFlash=.49
    this.cue('hit',this.player.pos)
    if(this.energy===0)this.end('discharged')
  }
  private resolvePulses(){
    for(let i=this.pulses.length-1;i>=0;i--){
      const pulse=this.pulses[i]
      pulse.age+=STEP
      if(pulse.age<pulse.duration)continue
      this.pulses.splice(i,1)
      if(pulse.hit) {
        if(pulse.incoming){
          this.damage()
          if(this.state!=='running')return
        }else{
          this.hits++
          if(pulse.air)this.airborneHits++
          this.stun=pulse.air?2.64:1.62
          // A brief torque impulse disturbs the sprung body, then the same
          // tire and suspension model pulls the interceptor back into line.
          this.rival.body.applyTorqueImpulse({x:138,y:-32,z:174},true)
          this.hitMark=.34;this.timer=this.stun+1.29;this.warning=0
          this.cue('stagger',this.rival.pos,pulse.air?2:1)
        }
      }else this.cue('impact',pulse.end,pulse.incoming?1.25:.78)
    }
  }
  private advanceAI(){
    const p=this.player,r=this.rival
    const encounter=[78,480,950][this.sector]
    if(p.s>=encounter&&!this.joined) {
      this.joined=true
      const spawn=this.sector?p.s-7:71
      if(!r.active)r.reset(line(spawn,2),spawn,23,this.sector?Math.atan2(line(spawn+12,2)-line(spawn,2),12):-.14)
      this.timer=.76
      this.cue('emerge')
    }
    if(!r.active)return
    const lead=r.s-p.s
    const long=this.mode==='chase'
    const jump=[218,730,1097][this.sector]
    const crest=long?clamp(1-Math.abs(jump-p.s)/81):0
    const spacing=(long?14.4:11.6)+Math.sin(this.elapsed*.9)*3.3+crest*4.75
    let goal=clamp(p.speed+(spacing-lead)*.83,0,long?23:24.3)
    if(!this.joined)goal=clamp(p.speed+((this.sector===1?6:1)-lead)*.88,0,21.74)
    if(this.stun>0)goal=Math.min(goal,Math.max(2,p.speed*(long?.59:.32)))
    const change=[420,868,1260][this.sector]
    if(long&&this.sector<2){
      if(r.s>change-48)goal=Math.min(goal,Math.max(p.speed*.71,p.speed-(lead+2)*.54))
    }else if(r.s>change-28)goal=Math.min(goal,Math.max(0,(change-7-r.s)*.61))
    const look=clamp(r.speed*.88+5.9,6,25)
    // Enter the saddle squarely. At the outer edge, the landing slope can
    // send a fast buggy into the right leg of the transfer gantry.
    let deflect=long&&r.s>469&&r.s<523?-1.57*Math.sin((r.s-469)*Math.PI/54):0
    if(long&&Math.abs(lead)<7.1&&Math.abs(r.x-p.x)<5.1&&p.s>580&&p.s<671){
      deflect=(r.x>=p.x?1:-1)*clamp(1-Math.abs(lead)/7.1)*5.5
    }
    const dir=Math.atan2(line(r.s+look,2)+deflect-r.x,look)
    const error=Math.atan2(Math.sin(dir-r.heading),Math.cos(dir-r.heading))
    const turn=this.sector?clamp(error*2.4-r.yaw*.19-r.drift*.025,-.81,.81):clamp(error*2.45-r.yaw*.35,-.38,.38)
    if(this.sector){
      goal=Math.min(goal,Math.abs(error)>.32?15:22.2)
      if(r.s>485&&r.s<556)goal=Math.min(goal,17.84)
      if(r.s>576&&r.s<643)goal=Math.min(goal,19.83)
      // A pursuer that is behind and far from the camera can rejoin over a bank.
      if(lead< -54&&p.s<change-60){
        const start=p.s-29
        r.reset(line(start,2),start,19,Math.atan2(line(start+11,2)-line(start,2),11))
        this.timer=1.34
        return
      }
    }
    const rivalDrive={throttle:1,steer:turn,brake:false}
    r.step(rivalDrive,goal)
  }
  private pursuit(){
    const p=this.player,r=this.rival
    if(!r.active)return
    const clear=!this.course.occluded(p.x,p.pos.y+.76,p.s,r.x,r.pos.y+1.19,r.s)
    if(!clear&&!this.hidden&&this.route==='basin') this.cue('clear')
    this.hidden=!clear
    const gap=r.s-p.s,range=p.pos.distanceTo(r.pos)
    if(!this.joined||this.stun>0||this.hidden||range>43||gap<-.5||p.s>[410,851,1245][this.sector]) {
      this.warning=0
      this.timer=Math.max(this.timer,.35)
      return
    }
    if(this.warning>0){
      this.warning=Math.max(0,this.warning-STEP)
      if(this.warning===0) {
        const off=Math.hypot(this.prediction.x-p.x,this.prediction.z+p.s)
        const hit=!this.first&&off<1.66
        if(!hit&&!this.first)this.dodges++
        origin.copy(r.pos);origin.y+=1.23
        const duration=clamp(range/97,.09,.36)
        if(hit){target.copy(p.pos).addScaledVector(p.vel,duration);target.y+=.48}
        else {
          // A miss strikes regolith where the rival expected us to be. The
          // opening pulse is always a visible warning, ahead of the driver's line.
          target.copy(this.prediction).addScaledVector(p.vel,.28)
          if(this.first){target.copy(p.pos);target.x-=3.07;target.z-=12.8}
          target.y=this.course.h(target.x,-target.z)+.035
        }
        this.pulses.push({incoming:true,source:origin.clone(),end:target.clone(),hit,duration,age:0,air:false})
        this.cue('incoming',origin)
        this.flash=.16
        this.first=false
        this.timer=this.mode==='quick'?1.48:this.sector===0?2.84:this.sector===1?2.46:2.04
      }
    } else if(this.timer<=0) {
      this.warning=this.first?.49:WARN
      this.prediction.copy(p.pos).addScaledVector(p.vel,this.warning)
      this.cue('charge')
    }
  }
  step(drive:Drive,other?:Drive){
    if(this.state!=='running')return
    this.elapsed+=STEP
    this.timer-=STEP;this.stun=Math.max(0,this.stun-STEP)
    this.cooldown=Math.max(0,this.cooldown-STEP);this.flash=Math.max(0,this.flash-STEP)
    this.hitFlash=Math.max(0,this.hitFlash-STEP);this.hitMark=Math.max(0,this.hitMark-STEP)
    this.fireFlash=Math.max(0,this.fireFlash-STEP);this.bumpLock=Math.max(0,this.bumpLock-STEP)
    const p=this.player,r=this.rival
    if(this.arena){this.arena.step(drive,other);return}
    const prevSpeed=p.speed
    p.step(drive);this.advanceAI();this.updateRocks?.(p,r);this.world.step()
    p.sync();if(r.active)r.sync()
    // A stalled rover can still reverse. Leave room for a standing start,
    // a deliberate stop and a rollover before offering the recovery controls.
    this.blockedFor=drive.throttle>0&&!drive.brake&&p.ground>0&&p.s>3&&Math.hypot(p.vel.x,p.vel.z)<.8
      ?this.blockedFor+STEP:0
    this.longest=Math.max(this.longest,p.air)
    if(p.s>109&&!this.fork){this.fork=true;this.cue('fork')}
    if(p.s>163&&p.s<244)this.route=Math.abs(p.x-line(p.s,0))<Math.abs(p.x-line(p.s,1))?'ridge':'basin'
    if((this.sector===0&&!this.flew&&p.air>.13&&p.s>192&&p.s<254)||(this.sector>0&&p.air>.13&&p.air<=.13+STEP)){this.flew=true;this.cue('jump',p.pos)}
    if(this.mode==='chase'){
      if(this.sector===0&&p.s>=GOAL){
        if(Math.abs(p.x-GATE_X)>GATE_HALF){this.end('missed');return}
        this.checkpoint(1)
      }else if(this.sector===1&&p.s>=868)this.checkpoint(2)
      if((p.s>744&&p.s<823)||(p.s>1040&&p.s<1150))this.route=Math.abs(p.x-line(p.s))<Math.abs(p.x-line(p.s,1))?'ridge':'basin'
    }
    if(p.s>[334,794,1174][this.sector]&&!this.gate){this.gate=true;this.cue('gate')}
    if(p.landing>.1)this.cue('land',p.pos,clamp(p.landing*.46,.15,1.7))
    if(prevSpeed-p.speed>4&&this.bumpLock===0){
      this.cue('bump',p.pos,1.43);this.bumpLock=.96
    }
    this.resolvePulses()
    if(this.state!=='running')return
    this.pursuit()
    if(p.rolled>.43)this.end('rollover')
    else if(p.s>this.goal){
      this.end(Math.abs(p.x-GATE_X)<GATE_HALF&&p.up.y>.32?'delivered':'missed')
    } else if(Math.abs(p.x)>(p.s>630&&p.s<889?116:56)||p.s< -34||p.pos.y< -30)this.end('outside')
  }
  // Once the run is scored, coast to a stop on the apron without accepting
  // more commands or changing the result, charge, airtime or elapsed time.
  settle(){
    if(this.state!=='delivered'||this.outro>=3.2)return
    this.outro+=STEP
    const stop={throttle:0,steer:0,brake:true}
    this.player.step(stop)
    if(this.rival.active)this.rival.step(stop)
    this.world.step()
    this.player.sync()
    if(this.rival.active)this.rival.sync()
    this.hitFlash=Math.max(0,this.hitFlash-STEP)
  }
  dispose(){this.world.free()}
}
