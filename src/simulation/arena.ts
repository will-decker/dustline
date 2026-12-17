import { Ray, Vector3 } from 'three'
import { clamp, CRATER, GATES, receivers, type Solid, GRAVITY, RIM, STEP, smooth } from './course'
import { MASS,type Buggy,type Drive } from './buggy'
import type { Encounter } from './encounter'

export const TARGET=3
export const ARENA_COOLDOWN=1.08
export const PICKUP=3.9
export const SHOOT_RANGE=77
export const GOAL_RADIUS=8.2
export type Side=0|1
export type Carrier=Side|-1
export const opponent=(i:Side):Side=>i===0?1:0
export const neutral:Drive={throttle:0,brake:false,steer:0}
const ground=new Vector3(),source=new Vector3(),to=new Vector3(),ray=new Ray()
const wrap=(angle:number)=>Math.atan2(Math.sin(angle),Math.cos(angle))
const sides:Side[]=[0,1]
const dampTimer=(t:number)=>Math.max(0,t-STEP)

// Both drivers use these rules. In a private room only the server runs them.
// Indices in the view are local first, so both drivers sit behind their own rover.
export class Arena {
  readonly cars:[Buggy,Buggy]
  readonly obstacles:Solid[]
  readonly cell=new Vector3()
  readonly motion=new Vector3()
  readonly points=[0,0]
  readonly recovery=[0,0]
  readonly shield=[0,0]
  readonly drag=[0,0]
  readonly cooldown=[0,0]
  readonly shots=[0,0]
  readonly hits=[0,0]
  readonly airborne=[0,0]
  readonly longest=[0,0]
  readonly blocked=[0,0]
  readonly wait=[0,0]
  readonly bumps=[0,0]
  readonly bot:Navigator
  lastPoint:Carrier=-1
  carrier:Carrier=-1
  gateIndex=0
  respawning=0
  dropAge=0
  loose=0
  aimTime=0
  private predicted=new Vector3()
  private aiClock=0
  private fireCount=0
  private claims=0
  private anchors=[{x:0,s:0,drive:0},{x:0,s:0,drive:0}]
  get gate(){return GATES[this.gateIndex]}
  constructor(readonly g:Encounter){
    this.cars=[g.player,g.rival]
    this.obstacles=[...g.course.obstacles,...receivers]
    this.bot=new Navigator(this,1)
  }
  reset(){
    for(const a of [this.points,this.recovery,this.shield,this.drag,this.cooldown,this.shots,this.hits,this.longest,
      this.blocked,this.wait,this.bumps,this.airborne])a.fill(0)
    this.carrier=this.lastPoint=-1
    this.claims=0
    for(const a of this.anchors)a.drive=0
    this.gateIndex=this.respawning=this.dropAge=this.loose=this.aimTime=this.fireCount=0
    this.center()
    this.bot.reset()
    this.aiClock=4
    for(const i of sides){
      const x=i===0?-83:83,s=CRATER-43
      this.cars[i].reset(x,s,0,Math.atan2(-x,CRATER-s))
    }
  }
  private center(){
    this.cell.set(0,this.g.course.h(0,CRATER)+.53,-CRATER)
    this.motion.set(0,0,0)
    this.loose=0
  }
  // A recovery costs the driver their cargo and puts them back on the bank.
  recover(i:Side,forced=false){
    if(this.recovery[i]>0&&!forced)return
    const p=this.cars[i]
    if(this.carrier===i)this.release(i)
    const a=Math.atan2(p.x,p.s-CRATER)
    let x=0,s=0
    for(let j=0;j<12;j++){
      x=82*Math.sin(a+j*.35);s=CRATER+78*Math.cos(a+j*.35)
      const other=this.cars[opponent(i)]
      if(Math.hypot(x-other.x,s-other.s)>9&&!this.g.course.obstacles.some(o=>Math.hypot(x-o.x,s-o.s)<o.r+5))break
    }
    const charge=p.boostCharge
    p.reset(x,s,2,Math.atan2(-x,CRATER-s))
    p.boostCharge=charge
    for(const stats of this.g.skills)stats.rivalPass.reset()
    this.g.skills[i].rockPass.reset()
    this.anchors[i].drive=0
    this.shield[i]=1.2;this.recovery[i]=5;this.drag[i]=this.blocked[i]=0
    this.g.cue('recover',p.pos,i)
    if(i===1)this.bot.reset()
  }
  aim(view:Ray,i:Side,observed?:Vector3){
    const j=opponent(i),target=this.cars[j],p=this.cars[i]
    if(this.shield[j]>.001||this.g.hidden||p.pos.distanceToSquared(target.pos)>SHOOT_RANGE**2)return false
    to.copy(observed??target.pos);to.y+=.51
    const range=view.origin.distanceTo(to)
    const radius=(p.air>.08?2.26:1.49)+Math.min(.7,range*.014)
    return view.distanceSqToPoint(to)<radius**2
  }
  fire(i:Side,view:Ray,observed?:Vector3){
    const g=this.g
    if(this.cooldown[i]>0||g.state!=='running')return
    const p=this.cars[i],r=this.cars[opponent(i)],hit=this.aim(view,i)||!!observed&&this.aim(view,i,observed)
    source.set(-.41,1.09,.22).applyQuaternion(p.q).add(p.pos)
    let duration=clamp(source.distanceTo(r.pos)/145,.061,.45)
    if(hit){
      to.copy(r.pos).addScaledVector(r.vel,duration)
      to.y+=.48
    }else{
      let d=Math.max(5.7,view.origin.distanceTo(p.pos)-1)
      for(;d<100;d+=.74){
        view.at(d,to)
        if(to.y<=g.course.h(to.x,-to.z)+.037)break
      }
      duration=clamp(to.distanceTo(source)/148,.075,.62)
    }
    g.pulses.push({hit,source:source.clone(),end:to.clone(),air:p.air>.08,incoming:i===1,age:0,duration})
    this.shots[i]++
    this.cooldown[i]=ARENA_COOLDOWN
    if(i===0){g.shots++;g.fireFlash=.134;g.cooldown=this.cooldown[0]}
    else g.flash=.146
    g.cue(i?'incoming':'fire',source)
  }
  private pulseStep(){
    const g=this.g
    for(let k=g.pulses.length-1;k>=0;k--){
      const pulse=g.pulses[k]
      pulse.age+=STEP
      if(pulse.age<pulse.duration)continue
      g.pulses.splice(k,1)
      const i=pulse.incoming?1:0,j=opponent(i),p=this.cars[j]
      if(!pulse.hit||this.shield[j]>0){g.cue('impact',pulse.end,.8);continue}
      this.hits[i]++
      if(pulse.air)this.airborne[i]++
      // Both drivers get the same brake bite, with no steering impulse.
      // A flying target keeps its arc and takes motor drag on touchdown.
      if(p.ground)p.pulseBrake(.29)
      this.drag[j]=pulse.air?1.26:.94
      this.shield[j]=2.21
      if(i===0){
        g.hits=this.hits[0];g.airborneHits=this.airborne[0];g.hitMark=.34
        g.cue('stagger',p.pos,pulse.air?2:1)
      }else{
        g.hitFlash=.39;g.cue('hit',p.pos,pulse.air?2:1)
      }
      g.award(i,pulse.air?'airHit':'hit')
      if(this.carrier===j){
        g.skills[i].hitstop=.06
        this.release(j)
      }
    }
  }
  private release(i:Side){
    const p=this.cars[i],other=this.cars[opponent(i)]
    this.carrier=-1;this.dropAge=0;this.loose=0
    this.wait[i]=1.8
    this.cell.copy(p.pos);this.cell.y+=.74
    this.motion.subVectors(other.pos,p.pos);this.motion.y=0
    const range=this.motion.length()
    this.motion.normalize()
    if(range<9.6){
      // On top of one another, fling the cell into open ground. A quick
      // lateral break gives both drivers a chance to turn and pursue it.
      const x=this.motion.x,z=this.motion.z
      const room=(sign:number)=>{
        let cost=0
        for(const t of [5,10,15]){
          const u=p.x-z*sign*t,w=p.pos.z+x*sign*t
          cost+=Math.hypot(u,w+CRATER)*.016
          for(const o of this.obstacles){
            if(Math.abs(u-o.x)>o.r+6||Math.abs(w+o.s)>o.r+6)continue
            cost+=Math.max(0,o.r+6-Math.hypot(u-o.x,w+o.s))**2
          }
        }
        return cost
      }
      const kick=room(1)<=room(-1)?6.2:-6.2
      this.motion.set(x*1.1-z*kick,0,z*1.1+x*kick)
      this.wait[opponent(i)]=Math.max(this.wait[opponent(i)],.64)
    }else this.motion.multiplyScalar(3.5)
    this.motion.addScaledVector(p.vel,.21);this.motion.y=1.18
    this.g.cue('drop',this.cell,i)
  }
  private cargo(){
    const {g,cell:c,motion:v}=this
    if(this.respawning>0){
      this.respawning=dampTimer(this.respawning)
      if(!this.respawning)this.center()
      return
    }
    const carrier=this.carrier
    if(carrier!==-1){
      const p=this.cars[carrier],gate=this.gate
      c.set(0,.77,1.39).applyQuaternion(p.q).add(p.pos)
      if(Math.hypot(p.x-gate.x,p.s-gate.s)<GOAL_RADIUS&&p.up.y>.35){
        this.claims=0;this.points[carrier]++;this.lastPoint=carrier;this.gateIndex=1-this.gateIndex
        g.cue('point',p.pos,carrier)
        g.award(carrier,'delivery')
        this.respawning=2.25;this.carrier=-1;this.center()
        // Extended pickup protection expires before the next cell spawns.
        for(const i of sides)this.shield[i]=Math.min(this.shield[i],this.respawning)
        if(this.points[carrier]>=TARGET)g.end(carrier===0?'won':'lost')
      }
      return
    }
    this.dropAge+=STEP;this.loose+=STEP
    const h=(x:number,z:number)=>g.course.h(x,-z)+.48
    if(v.lengthSq()>.0001||c.y>h(c.x,c.z)+.004){
      c.addScaledVector(v,STEP)
      v.y-=GRAVITY*STEP
      const floor=h(c.x,c.z)
      if(c.y<=floor){
        c.y=floor
        if(Math.abs(v.y)>.52){v.y=-v.y*.32;v.x*=.59;v.z*=.59}
        else v.set(0,0,0)
      }
    }
    if(Math.hypot(c.x,c.z+CRATER)>98||this.loose>20){this.center()}
    for(const o of this.obstacles){
      const dx=c.x-o.x,dz=c.z+o.s,dist=Math.hypot(dx,dz)
      if(dist<o.r+2&&c.y<g.course.h(o.x,o.s)+o.height+1){
        const angle=Math.atan2(dz,dx)
        c.x=o.x+Math.cos(angle)*(o.r+2.1)
        c.z=-o.s+Math.sin(angle)*(o.r+2.1)
        c.y=Math.max(h(c.x,c.z),c.y);v.x*=-.5;v.z*=-.5
      }
    }
    let take:Carrier=-1,best=PICKUP**2
    for(const i of sides){
      const p=this.cars[i],d=(p.x-c.x)**2+(p.s+c.z)**2
      if(this.wait[i]||p.up.y<.36||Math.abs(p.pos.y-c.y)>4.15)continue
      if(d<best||(d===best&&i===this.gateIndex)){take=i;best=d}
    }
    if(take!==-1){
      // Keep the first three pickups quick. After six consecutive
      // claims without a score, two accurate drivers need enough time
      // to clear a scrum. Either side gets the same window. A goal
      // resets the counter, so this never carries into the next point.
      const n=++this.claims
      const protection=1.62+.21*clamp(n-3,0,3)+.5*clamp(n-6,0,7)
      this.shield[take]=Math.max(this.shield[take],protection)
      this.carrier=take;v.set(0,0,0);g.cue('steal',c,take)
      g.award(take,'steal')
    }
  }
  private fireBot(){
    const g=this.g,p=g.player,r=g.rival
    this.aiClock=dampTimer(this.aiClock)
    const distance=p.pos.distanceTo(r.pos)
    const front=Math.cos(Math.atan2(p.x-r.x,p.s-r.s)-r.heading)
    if(g.hidden||distance>56||this.drag[1]>0||this.shield[0]>.75||front<-.16){
      g.warning=0;this.aiClock=Math.max(this.aiClock,.27);return
    }
    if(this.aiClock>0||this.cooldown[1]>0)return
    if(!g.warning){
      this.aimTime=g.warning=.9
      this.predicted.copy(p.pos).addScaledVector(p.vel,g.warning)
      g.cue('charge')
    }else{
      g.warning=dampTimer(g.warning)
      if(!g.warning){
        ray.origin.copy(r.pos);ray.origin.y+=1.19
        ground.copy(this.predicted);ground.y=p.pos.y+.42
        const err=Math.sin(++this.fireCount*2.37+.63)
        ground.x+=err*2.01;ground.z+=1.25*Math.sin(this.fireCount*1.58)
        ray.direction.subVectors(ground,ray.origin).normalize()
        this.fire(1,ray)
        if(!g.pulses.at(-1)?.hit&&Math.hypot(this.predicted.x-p.x,this.predicted.z+p.s)>1.66)g.award(0,'dodge')
        this.aiClock=2.61+Math.sin(this.fireCount)*.42
      }
    }
  }
  // The rovers use rounded collision shells. Where two shells touch, a
  // vertical corner impact can turn all the closing speed into a launch.
  // Absorb that excess at contact and let a pair of stacked frames slip
  // apart. The impulse stops the moment the frames no longer touch.
  private settleContact(){
    const [a,b]=this.cars
    if(a.pos.distanceToSquared(b.pos)>25)return
    let touch=false
    for(let i=0;i<2&&!touch;i++)for(let j=0;j<2&&!touch;j++){
      this.g.world.contactPair(a.body.collider(i),b.body.collider(j),m=>{
        if(m.numSolverContacts())touch=true
      })
    }
    if(!touch)return
    for(const p of this.cars){
      const vy=p.body.linvel().y
      const excess=vy-Math.max(3.31,p.vel.y)
      if(excess>0)p.body.applyImpulse({x:0,y:-excess*MASS*.957,z:0},true)
    }
    if(Math.abs(a.pos.y-b.pos.y)<1.04)return
    let dx=a.x-b.x,dz=b.s-a.s
    const len=Math.hypot(dx,dz)
    if(len>2.9)return
    if(len<.06){dx=Math.cos(a.heading);dz=Math.sin(a.heading)}
    else {dx/=len;dz/=len}
    const rate=dx*(a.vel.x-b.vel.x)+dz*(a.vel.z-b.vel.z)
    const j=MASS*clamp((4.45-rate)*.43,0,STEP*8.3)
    if(j>0){
      a.body.applyImpulse({x:dx*j,y:0,z:dz*j},true)
      b.body.applyImpulse({x:-dx*j,y:0,z:-dz*j},true)
    }
  }
  step(local:Drive,other?:Drive){
    const g=this.g
    const cmd=other??(g.mode==='duel'?this.bot.drive():neutral)
    for(const i of sides){
      for(const a of [this.shield,this.cooldown,this.recovery,this.wait,this.bumps])a[i]=dampTimer(a[i])
      // Motor resistance only acts through the tyres. A hit in flight
      // still costs speed on touchdown, with a protected recovery window.
      if(this.drag[i]){
        if(this.cars[i].ground)this.drag[i]=dampTimer(this.drag[i])
        this.shield[i]=Math.max(this.shield[i],this.drag[i]+.75)
      }
      const bot=i===1&&g.mode==='duel'&&!other
      const maxSpeed=bot?14.95:16.7
      const motor=1-.62*smooth(.01,.55,this.drag[i])
      const speed=(maxSpeed-(this.carrier===i?1.32:0))*motor
      this.cars[i].step(i===0?local:cmd,speed,motor)
    }
    g.world.step()
    this.settleContact()
    for(const i of sides){
      const p=this.cars[i],last=p.speed,drive=i===0?local:cmd
      p.sync()
      this.longest[i]=Math.max(this.longest[i],p.air)
      this.blocked[i]=drive.throttle>.3&&!drive.brake&&p.ground>0&&Math.hypot(p.vel.x,p.vel.z)<.865?this.blocked[i]+STEP:0
      // Reversing and immediately re-catching a truss should not trap a
      // driver for the rest of a round. Count active attempts near cover,
      // leaving a parked, intentionally stationary rover alone.
      const a=this.anchors[i]
      if((p.x-a.x)**2+(p.s-a.s)**2>10.24){a.x=p.x;a.s=p.s;a.drive=0}
      if(!drive.brake&&Math.abs(drive.throttle)>.3&&p.ground)a.drive+=STEP
      else a.drive=Math.max(0,a.drive-STEP*.29)
      const trapped=a.drive>4.1&&this.obstacles.some(o=>(p.x-o.x)**2+(p.s-o.s)**2<(o.r+4.7)**2)
      if(trapped)this.blocked[i]=3.76
      if(p.landing>.1||(last-p.speed>4.2&&!this.bumps[i])){
        g.cue(p.landing>.1?'land':'bump',p.pos,p.landing>.1?clamp(p.landing*.46,.15,1.7):1.23,i)
        this.bumps[i]=.84
      }
      if(p.air>0&&p.air<=STEP)g.cue('jump',p.pos,1,i)
      if(p.rolled>.49||p.pos.y< -9||Math.hypot(p.x,p.s-CRATER)>RIM||this.blocked[i]>3.75)this.recover(i,true)
    }
    for(const i of sides)g.trackDrive(i)
    g.blockedFor=this.blocked[0];g.longest=this.longest[0]
    g.hidden=g.course.occluded(g.player.x,g.player.pos.y+1.13,g.player.s,g.rival.x,g.rival.pos.y+1.13,g.rival.s,this.obstacles)
    this.pulseStep()
    this.cargo()
    g.stun=this.drag[1];g.cooldown=this.cooldown[0]
    if(g.mode==='duel'&&!other&&g.state==='running')this.fireBot()
  }
}

// Navigation works in world space. Steer toward the carrier's predicted
// position, or toward a tangent that clears the nearest piece of wreckage.
export class Navigator {
  private side=0
  private avoid=-1
  private reverse=0
  private escapeTurn=0
  private pressedAt=-1
  constructor(readonly a:Arena,readonly i:Side){}
  reset(){this.side=0;this.avoid=-1;this.reverse=this.escapeTurn=0;this.pressedAt=-1}
  preview():Drive{
    const {side,avoid,reverse,pressedAt,escapeTurn}=this
    const result=this.drive()
    this.side=side;this.avoid=avoid;this.reverse=reverse;this.pressedAt=pressedAt;this.escapeTurn=escapeTurn
    return result
  }
  drive():Drive{
    const {a,i}=this,p=a.cars[i],other=a.cars[opponent(i)]
    let x=a.cell.x,s=-a.cell.z
    if(a.carrier===i){x=a.gate.x;s=a.gate.s}
    else if(a.carrier!==-1){
      const lead=clamp(p.pos.distanceTo(other.pos)*.043,.17,1.6)
      x=other.x+other.vel.x*lead;s=other.s-other.vel.z*lead
    }else if(a.respawning){x=0;s=CRATER}
    else {x+=a.motion.x*.54;s-=a.motion.z*.54}
    // Use an exit at the side of the reflector. Aiming between the
    // support legs strands a turning vehicle inside the truss.
    if(p.x>35&&p.x<79&&p.s>766&&p.s<805&&s<771&&x<55){
      if(p.s>799&&p.x<47){x=21;s=811}
      else if(p.x<60&&p.s>777&&p.s<798){x=70;s=784}
      else {x=71;s=759}
    }
    const now=a.g.elapsed
    if(this.reverse>now)return {throttle:-1,steer:this.escapeTurn,brake:false}
    // A locked bumper can slide backwards and never look stalled. Give
    // ground and turn the tail out, then drive a fresh line to the cell.
    const u=other.x-p.x,v=other.s-p.s
    const facing=u*Math.sin(p.heading)+v*Math.cos(p.heading)
    if(facing>1.6&&u*u+v*v<18.5&&p.ground>1&&Math.abs(p.speed)<2.9){
      if(this.pressedAt<0)this.pressedAt=now
    }else this.pressedAt=-1
    const pressed=this.pressedAt>=0&&now-this.pressedAt>.55
    if(pressed||a.blocked[i]>.54){
      this.pressedAt=-1
      this.reverse=now+(pressed?1.32:.79)
      this.escapeTurn=pressed?(u*Math.cos(p.heading)-v*Math.sin(p.heading)>0?-.82:.82):0
      return {throttle:-1,steer:this.escapeTurn,brake:false}
    }
    let dx=x-p.x,ds=s-p.s
    const distance=Math.hypot(dx,ds)+.001
    let next=-1,best=1e3,turn=0,avoidDist=0
    const obs=a.obstacles
    for(let k=0;k<obs.length;k++){
      const o=obs[k],u=o.x-p.x,v=o.s-p.s
      const ahead=(u*dx+v*ds)/distance,side=(u*ds-v*dx)/distance
      const margin=o.r+(this.avoid===k?6.1:4.6)
      if(ahead<.1||ahead>Math.min(distance-1,43)||ahead>best||Math.abs(side)>margin)continue
      const dir=this.avoid===k?this.side:side>0?-1:1
      next=k;best=ahead;turn=dir;avoidDist=margin+1.8
    }
    this.avoid=next;this.side=turn
    if(next>=0){
      const o=obs[next]
      const nx=ds/distance,ny=-dx/distance
      dx=o.x+nx*turn*avoidDist-p.x
      ds=o.s+ny*turn*avoidDist-p.s
    }
    const error=wrap(Math.atan2(dx,ds)-p.heading)
    const off=Math.abs(error)
    const steer=clamp(2.8*error-.32*p.yaw-.049*p.drift,-1,1)
    const top=off>1.17?1.9:off>.63?6.7:off>.36?11.7:16.7
    const slow=distance<19&&off>.22?8.8:top
    const limit=Math.min(top,slow)
    return {throttle:p.speed<limit&&off<1.57?1:0,steer,brake:p.speed>limit+1.5||off>=1.57}
  }
}
