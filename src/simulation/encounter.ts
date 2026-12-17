import RAPIER from '@dimforge/rapier3d-compat'
import { Ray, Vector3 } from 'three'
import { Buggy, type Drive } from './buggy'
import { Course, GRAVITY, STEP, GOAL, FINISH, GATE_HALF, GATE_X, line, clamp, isArena, relics, smooth, type Mode } from './course'
import { Arena, type Side } from './arena'

export type Result='running'|'delivered'|'discharged'|'rollover'|'missed'|'outside'|'won'|'lost'
export type Path='approach'|'ridge'|'basin'
export type Cue='emerge'|'charge'|'fork'|'clear'|'jump'|'land'|'bump'|'ready'|'hit'|'stagger'|'impact'|'fire'|'incoming'|'gate'|'end'|'sector'|'steal'|'drop'|'point'|'recover'|'warn'|'protected'
  |'boost'|'perfect_land'|'near_miss'|'combo'
export interface Pulse {source:Vector3;end:Vector3;incoming:boolean;hit:boolean;age:number;duration:number;air:boolean}
export interface Signal {cue:Cue; point?:Vector3; strength?:number; actor?:number}
const focus=new Vector3(),target=new Vector3(),origin=new Vector3()
const jolt=new Vector3()
// Brake fraction, lateral speed (m/s), local angular impulses (N m s)
// and recovery time (s). The second strike throws the tail out and
// rolls the body the other way as the outside wheels bite.
const stagger=[
  {cut:.29,kick:1.04,pitch:495,yaw:1120,roll:600,duration:1.86},
  {cut:.36,kick:2.35,pitch:765,yaw:2120,roll:-1070,duration:2.16},
  {cut:.43,kick:2.85,pitch:945,yaw:2530,roll:1320,duration:2.5}
]
export const COOLDOWN=.71
export const WARN=1.16

// A pass is scored on the way out. A graze, a recovery, or slowing to a
// crawl inside the envelope voids the whole approach, including the exit.
class Pass {
  private inside=false
  private clean=false
  private speed=0
  readonly peak=new Vector3()
  reset(){this.inside=this.clean=false;this.speed=0}
  update(p:Buggy,distance:number,closing:number,contact:boolean){
    if(distance<5.5){
      if(!this.inside){
        this.inside=true;this.clean=closing>=0
        this.peak.copy(p.pos);this.speed=p.speed
      }
      if(contact||p.speed<=12)this.clean=false
      if(closing>=0){this.peak.copy(p.pos);this.speed=p.speed}
    }else if(this.inside){
      const speed=this.clean&&!contact&&p.speed>12?this.speed:0
      this.reset()
      return speed
    }
    return 0
  }
}

// Group major rocks and the dish wreckage by station once, outside the
// 120 Hz loop. Overlapping pieces of the dish count as a single pass.
interface Hazard {x:number;s:number;r:number;top:number}
function hazards(course:Course,mode:Mode){
  const bands=new Map<number,Hazard[]>()
  const add=(o:Hazard)=>{
    const reach=o.r+5.5
    for(let i=Math.floor((o.s-reach)/32);i<=Math.floor((o.s+reach)/32);i++){
      if(!bands.has(i))bands.set(i,[])
      bands.get(i)!.push(o)
    }
  }
  for(const b of course.boulders){
    if(b.spine||b.r<1.5||mode==='quick'&&b.s>488)continue
    add({x:b.x,s:b.s,r:b.r*.83,top:course.h(b.x,b.s)+b.r*b.sizeY})
  }
  if(mode!=='quick')for(const o of relics)add({...o,top:course.h(o.x,o.s)+o.height})
  return bands
}

class Skills {
  combo=0;comboTimer=0;styleScore=0;hitstop=0
  perfectLandings=0;nearMisses=0;cleanLandFlash=0;nearMissFlash=0
  readonly rivalPass=new Pass()
  readonly rockPass=new Pass()
  snapshot(){
    const {combo,comboTimer,styleScore,perfectLandings,nearMisses}=this
    return {combo,comboTimer,styleScore,perfectLandings,nearMisses}
  }
  reset(){
    this.combo=this.comboTimer=this.styleScore=this.hitstop=0
    this.perfectLandings=this.nearMisses=this.cleanLandFlash=this.nearMissFlash=0
    this.rivalPass.reset();this.rockPass.reset()
  }
  tick(){
    this.hitstop=Math.max(0,this.hitstop-STEP)
    this.cleanLandFlash=Math.max(0,this.cleanLandFlash-STEP)
    this.nearMissFlash=Math.max(0,this.nearMissFlash-STEP)
    this.comboTimer=Math.max(0,this.comboTimer-STEP)
    if(this.comboTimer<1e-9)this.combo=this.comboTimer=0
  }
}

interface Checkpoint {
  time:number;charge:number;hits:number;shots:number;airHits:number;longest:number;dodges:number
  boostCharge:number;skills:ReturnType<Skills['snapshot']>
}
const style={hit:100,airHit:450,landing:300,pass:200,dodge:150,steal:350,delivery:500}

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
  private strikeSide=0
  private recoveryTime=0
  private brakeOnContact=0
  private updateRocks:ReturnType<Course['install']>
  readonly arena?:Arena
  readonly goal:number
  sector=0
  // Cumulative splits and individual sector durations, in simulation seconds.
  readonly sectorSplits:number[]=[]
  readonly sectorTimes:number[]=[]
  readonly bestSplits:number[]=[]
  readonly skills=[new Skills(),new Skills()]
  get boostCharge(){return this.player.boostCharge}
  set boostCharge(value:number){this.player.boostCharge=clamp(value)}
  get boosting(){return this.player.boosting}
  get boostSurge(){return this.player.boostSurge}
  get combo(){return this.skills[0].combo}
  get comboTimer(){return this.skills[0].comboTimer}
  get styleScore(){return this.skills[0].styleScore}
  get hitstop(){return this.skills[0].hitstop}
  get perfectLandings(){return this.skills[0].perfectLandings}
  get nearMisses(){return this.skills[0].nearMisses}
  get cleanLandFlash(){return this.skills[0].cleanLandFlash}
  get nearMissFlash(){return this.skills[0].nearMissFlash}
  get rivalHealth(){return .88**(this.hits+.5*this.airborneHits)}
  get rivalDamage(){return 1-this.rivalHealth}
  // A replay and a room guest can derive the same lamp/panel damage
  // stages from the existing hit counters. No additional wire fields.
  get rivalDamageStage(){return this.airborneHits?3:Math.min(this.hits,3)}
  private readonly hazards:ReturnType<typeof hazards>
  private saved?:Checkpoint
  constructor(readonly course:Course,readonly mode:Mode='quick') {
    this.goal=mode==='chase'?FINISH:GOAL
    this.hazards=hazards(course,mode)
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
    this.strikeSide=this.recoveryTime=this.brakeOnContact=0
    this.hidden=this.joined=this.fork=this.gate=this.flew=false
    this.first=true
    this.sector=start;this.saved=saved
    this.sectorSplits.length=this.sectorTimes.length=start
    for(const skills of this.skills)skills.reset()
    if(saved&&start){
      const s=start===1?433:879
      this.player.reset(line(s),s,9,0)
      this.elapsed=saved.time;this.energy=saved.charge;this.hits=saved.hits;this.shots=saved.shots
      this.airborneHits=saved.airHits;this.longest=saved.longest
      this.boostCharge=saved.boostCharge;this.dodges=saved.dodges
      Object.assign(this.skills[0],saved.skills)
      this.fork=true;this.flew=true
    }
    this.arena?.reset()
    this.updateRocks?.(this.player,this.rival)
  }
  private split(){
    const i=this.sector
    this.sectorTimes[i]=this.elapsed-(this.sectorSplits[i-1]??0)
    this.sectorSplits[i]=this.elapsed
    this.bestSplits[i]=Math.min(this.bestSplits[i]??Infinity,this.elapsed)
  }
  private checkpoint(index:number){
    this.split()
    this.sector=index
    this.energy=Math.min(100,this.energy+60)
    this.saved={time:this.elapsed,charge:this.energy,hits:this.hits,shots:this.shots,airHits:this.airborneHits,longest:this.longest,
      boostCharge:this.boostCharge,dodges:this.dodges,skills:this.skills[0].snapshot()}
    this.joined=false;this.first=true;this.stun=this.warning=0
    this.strikeSide=this.recoveryTime=this.brakeOnContact=0
    this.pulses.length=0;this.timer=0;this.hidden=false;this.gate=false
    this.cue('sector',undefined,index)
  }
  cue(cue:Cue,point?:Vector3,strength=1,actor?:number){this.signals.push({cue,point:point?.clone(),strength,actor})}
  award(i:Side,event:keyof typeof style){
    const stats=this.skills[i],p=i?this.rival:this.player
    if(event==='hit'||event==='airHit')p.recharge(event==='hit'?.25:.45)
    if(event==='airHit'||event==='steal')stats.hitstop=.06
    if(event==='dodge'&&!i)this.dodges++
    stats.combo++
    stats.comboTimer=5.5
    stats.styleScore+=style[event]*Math.min(8,stats.combo)
    if(stats.combo>1)this.cue('combo',p.pos,stats.combo,i)
  }
  // Only the chassis colliders participate here. Suspension contacts with
  // the ground are computed separately by the tyre model.
  private touching(p:Buggy){
    let touch=false
    for(let i=0;i<p.body.numColliders()&&!touch;i++){
      const c=p.body.collider(i)
      this.world.contactPairsWith(c,other=>{
        this.world.contactPair(c,other,m=>{if(m.numSolverContacts())touch=true})
      })
    }
    return touch
  }
  trackDrive(i:Side){
    const p=i?this.rival:this.player,r=i?this.player:this.rival,stats=this.skills[i]
    if(p.ignited)this.cue('boost',p.pos,1,i)
    if(p.cleanLanding){
      stats.perfectLandings++;stats.cleanLandFlash=.74
      // The first contact already sounded the landing. Give a delayed
      // axle its own quieter knock at the wheel that caught the ground.
      const last=p.corners.find(c=>c.impact>1)
      if(last&&!p.landing)this.cue('bump',last.center,clamp(last.impact*.21,0,.7),i)
      this.cue('perfect_land',p.pos,p.jumpDistance,i)
      this.award(i,'landing')
    }
    const gap=r.active?p.pos.distanceTo(r.pos):Infinity
    let distance=Infinity,closing=0
    const band=this.hazards.get(Math.floor(p.s/32))
    if(band)for(const o of band){
      const x=o.x-p.x,s=o.s-p.s
      if(Math.abs(x)>o.r+5.5||Math.abs(s)>o.r+5.5)continue
      const d=Math.hypot(Math.max(0,Math.hypot(x,s)-o.r),Math.max(0,p.pos.y-o.top))
      if(d<distance){distance=d;closing=x*p.vel.x-s*p.vel.z}
    }
    const contact=(distance<5.5||gap<5.5)&&this.touching(p)
    const approach=(r.x-p.x)*(p.vel.x-r.vel.x)-(r.s-p.s)*(p.vel.z-r.vel.z)
    const rival=stats.rivalPass.update(p,gap,approach,contact||!r.active)
    const rock=stats.rockPass.update(p,distance,closing,contact)
    if(rival||rock){
      stats.nearMisses++;stats.nearMissFlash=.65
      p.recharge(.20)
      this.cue('near_miss',rival?stats.rivalPass.peak:stats.rockPass.peak,rival||rock,i)
      this.award(i,'pass')
    }
  }
  end(state:Result){
    this.state=state
    if(state==='delivered')this.split()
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
          const r=this.rival,hit=stagger[this.rivalDamageStage-1]
          this.stun=this.recoveryTime=pulse.air?2.6:hit.duration
          // Pitch into the brakes and slew the tail away from the strike.
          // Unloaded tyres cannot arrest rotation as quickly as planted ones.
          const side=this.strikeSide=Math.sign(r.x-pulse.source.x)||1
          // Regenerative braking saturates under full motor power. A
          // boosting rival carries some extra speed through the slide.
          const regen=r.boosting?21.5/Math.max(21.5,r.speed):1
          const cut=hit.cut*(.5+.5*smooth(5,16,r.speed))*regen
          if(r.ground){
            const purchase=1-.78*smooth(.8,2.7,r.vel.y)
            const grip=(.34+.66*r.ground/4)*purchase
            jolt.set(-hit.pitch,side*hit.yaw,side*hit.roll).multiplyScalar(grip).applyQuaternion(r.q)
            r.body.applyTorqueImpulse(jolt,true)
            const room=smooth(4.5,.5,side*(r.x-line(r.s,2)))
            const kick=side*hit.kick*r.ground/4*clamp(1-side*r.drift*.45)*room*purchase
            r.pulseBrake(cut,kick)
          }else this.brakeOnContact=cut
          this.hitMark=.34;this.timer=this.stun+1.12;this.warning=0
          this.cue('stagger',this.rival.pos,pulse.air?2:1)
          this.award(0,pulse.air?'airHit':'hit')
        }
      }else this.cue('impact',pulse.end,pulse.incoming?1.25:.78)
    }
  }
  private advanceAI(){
    const p=this.player,r=this.rival
    const encounter=[78,480,950][this.sector]
    if(p.s>=encounter&&!this.joined) {
      this.joined=true
      const spawn=this.sector?p.s-7:70
      if(!r.active)r.reset(line(spawn,2),spawn,this.sector?23:27,this.sector?Math.atan2(line(spawn+12,2)-line(spawn,2),12):-.17)
      this.timer=.76
      this.cue('emerge')
    }
    if(!r.active)return
    const lead=r.s-p.s
    const long=this.mode==='chase'
    const jump=[218,730,1097][this.sector]
    const crest=long?clamp(1-Math.abs(jump-p.s)/81):0
    // React to the audible burst, leaving the familiar line untouched at
    // normal speeds. Fade the sidestep out before crests and tight gantries.
    const pressure=long&&p.boosting&&this.joined&&!this.stun
      ?smooth(29,8,Math.abs(lead))*smooth(11,17,p.speed)*(1-crest):0
    const spacing=(long?14.4:11.6)+Math.sin(this.elapsed*.9)*3.3+crest*4.75+pressure*2.8
    let goal=clamp(p.speed+(spacing-lead)*.83,0,long?23:24.3)
    if(!this.joined)goal=clamp(p.speed+((this.sector===1?6:1)-lead)*.88,0,21.74)
    // Carry speed off the parallel crest, then tuck in beside the driver
    // before the first charge.
    const ambush=!this.sector&&!this.hits?smooth(127,100,r.s):0
    if(ambush)goal+=(19.2+7.8*smooth(90,71,r.s)-goal)*ambush
    let motor=1,correction=0,brakeBias=0
    if(this.stun>0){
      const level=this.rivalDamageStage-1,age=this.recoveryTime-this.stun
      // First the struck side grabs, then the pilot catches the tail.
      // Unwind against actual slip and the road ahead, never a pose target.
      const grab=1-smooth(.08,.36,age)
      const catchTail=smooth(.12,.43,age)*smooth(1.38,.66,age)
      const recovery=smooth(.85,.08,this.stun)
      const sputter=(1-grab)*(.5+.5*Math.cos(age*(17+level)))**3
      motor=1-Math.min(.96,(.11+.04*level+.57*grab+(.43+.16*level)*sputter)*(1-recovery))
      brakeBias=this.strikeSide*(.23*grab+.13*sputter)
      const lane=r.x-line(r.s,2)
      correction=(clamp(r.drift*.22,-.52,.52)*catchTail
        -this.strikeSide*(.23*grab+.24*smooth(.62,1.08,age))
        -clamp(lane*.14,-.55,.55))*(1-recovery)
      const pace=.71-.045*level+(.37+.045*level)*smooth(3,-3,lead)+.18*recovery-.09*sputter
      goal=Math.min(goal,Math.max(2,p.speed*pace))
    }
    const change=[420,868,1260][this.sector]
    if(long&&this.sector<2){
      if(r.s>change-48)goal=Math.min(goal,Math.max(p.speed*.71,p.speed-(lead+2)*.54))
    }else if(r.s>change-28)goal=Math.min(goal,Math.max(0,(change-7-r.s)*.61))
    const look=clamp(r.speed*.88+5.9,6,25)
    // Enter the saddle squarely. At the outer edge, the landing slope can
    // send a fast buggy into the right leg of the transfer gantry.
    let deflect=long&&r.s>469&&r.s<523?-1.57*Math.sin((r.s-469)*Math.PI/54):-.7*ambush
    if(long&&Math.abs(lead)<7.1&&Math.abs(r.x-p.x)<5.1&&p.s>580&&p.s<671){
      deflect=(r.x>=p.x?1:-1)*clamp(1-Math.abs(lead)/7.1)*5.5
    }
    if(pressure&&r.ground&&r.s<change-58&&(r.s<420||r.s>643)){
      const side=Math.sign(r.x-p.x)||1
      deflect+=side*pressure*(.87+.32*Math.sin(this.elapsed*3.2))
    }
    // At Overdrive speeds the outside line would carry the recovering
    // rival sideways across the ridge. Cut inside the bend and square up
    // before the lip, leaving the low road and a leading rival alone.
    if(long&&!this.sector&&this.hits&&r.s<240){
      const close=smooth(8,-1,lead)*smooth(16.8,20.6,p.speed)*smooth(5,2,Math.abs(p.x-line(p.s)))
      deflect-=close*smooth(115,150,r.s)*smooth(240,211,r.s)*(2.5+2.7*smooth(164,205,r.s))
    }
    const dir=Math.atan2(line(r.s+look,2)+deflect-r.x,look)
    const error=Math.atan2(Math.sin(dir-r.heading),Math.cos(dir-r.heading))
    const turn=this.sector?clamp(error*2.4-r.yaw*.19-r.drift*.025,-.81,.81):clamp(error*2.45-r.yaw*.35,-.56,.56)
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
    // Once the tail is caught, answer a powered overtake through the
    // rival's own capacitor. The straight dish approach allows a later
    // lift than the bend at the ridge. Motor cuts still interrupt a burst.
    const recovering=this.stun<.54||(lead< -1&&this.recoveryTime-this.stun>.75)
    const open=this.sector===0?r.s<jump-19:this.sector===1&&r.s>643&&r.s<jump-5
    const boost=long&&open&&this.hits>0&&p.boosting&&recovering&&lead<5
    const rivalDrive={throttle:1,steer:clamp(turn+correction,-1,1),brake:false,boost}
    r.step(rivalDrive,goal,motor,brakeBias)
  }
  private pursuit(){
    const p=this.player,r=this.rival
    if(!r.active)return
    const clear=!this.course.occluded(p.x,p.pos.y+.76,p.s,r.x,r.pos.y+1.19,r.s)
    if(!clear&&!this.hidden&&this.route==='basin') this.cue('clear')
    this.hidden=!clear
    const gap=r.s-p.s,range=p.pos.distanceTo(r.pos)
    // Line up the crossing first, then charge over the driver in flight.
    const liningUp=this.sector===2&&r.s>1042&&r.s<1097
    if(liningUp||!this.joined||this.stun>0||this.hidden||range>43||gap<-.5||p.s>[410,851,1245][this.sector]) {
      this.warning=0
      this.timer=Math.max(this.timer,.35)
      return
    }
    if(this.warning>0){
      this.warning=Math.max(0,this.warning-STEP)
      if(this.warning===0) {
        const off=Math.hypot(this.prediction.x-p.x,this.prediction.z+p.s)
        const hit=!this.first&&off<1.66
        if(!hit&&!this.first)this.award(0,'dodge')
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
    this.skills[0].tick()
    if(this.arena)this.skills[1].tick()
    this.timer-=STEP;this.stun=Math.max(0,this.stun-STEP)
    this.cooldown=Math.max(0,this.cooldown-STEP);this.flash=Math.max(0,this.flash-STEP)
    this.hitFlash=Math.max(0,this.hitFlash-STEP);this.hitMark=Math.max(0,this.hitMark-STEP)
    this.fireFlash=Math.max(0,this.fireFlash-STEP);this.bumpLock=Math.max(0,this.bumpLock-STEP)
    const p=this.player,r=this.rival
    if(this.arena){this.arena.step(drive,other);return}
    const prevSpeed=p.speed
    p.step(drive);this.advanceAI();this.updateRocks?.(p,r);this.world.step()
    p.sync();if(r.active)r.sync()
    if(this.brakeOnContact&&r.active&&r.ground){
      r.pulseBrake(this.brakeOnContact)
      this.brakeOnContact=0
    }
    this.trackDrive(0)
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
