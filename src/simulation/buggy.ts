import RAPIER from '@dimforge/rapier3d-compat'
import { Quaternion, Vector3 } from 'three'
import { clamp, damp, GRAVITY, STEP, Course, smooth, line, separation } from './course'

export const RADIUS=.54, AXLE=1.38, TRACK=1.065, RIDE=.842
export const MASS=680
const DROOP=.175, SQUASH=.275, HUB=RADIUS-RIDE
const offset=new Vector3(),point=new Vector3(),spin=new Vector3(),lateral=new Vector3(),forward=new Vector3()
// Short-wavelength relief on top of the course mesh. Both axles cross the
// same angled washboards and broken ruts, at different times on each track.
function relief(x:number,z:number){
  const rut=Math.sin(.43*z-.72*x)
  const grain=.82+.68*Math.cos(.17*z-.34*x)
  return grain*(.028*Math.sin(1.13*z+1.7*x+rut)+.021*Math.sin(2.09*z-1.04*x+1.3*rut)
    +.014*Math.sin(3.39*z+.74*x)*(.65+.35*Math.sin(.39*z+2.6*x)))
}
export interface Drive { throttle:number; steer:number; brake:boolean; digital?:boolean; boost?:boolean }
export class Corner {
  center = new Vector3()
  y=HUB; angle=0; rotation=0; slip=0; load=0; touching=true
  flight=0; impact=0; stroke=0; lock=0
  hop=0; hopRate=0; extension=0; extensionRate=0; rolling=0
  constructor(readonly x:number, readonly z:number) {}
  // The wheel and tyre follow short ridges faster than the sprung mass.
  // Blend out near the travel stops so a ripple cannot create a launch.
  follow(x:number,z:number,delta:number,pace:number){
    if(!this.touching){
      // The unloaded arm carries on past the last preloaded contact. The
      // softer top-out spring rings down from each tyre's own release.
      const rate=this.z<0?9.8:8.9
      this.extensionRate+=((.068-this.extension)*rate*rate-3.2*this.extensionRate)*STEP
      this.extension+=this.extensionRate*STEP
      this.hop=this.hopRate=0
      return 0
    }
    this.extension=this.extensionRate=0
    const room=smooth(-.15,-.055,delta)*smooth(.21,.08,delta)
    const target=relief(x,z)*pace*room
    this.hopRate+=((target-this.hop)*1090-29*this.hopRate)*STEP
    this.hop+=this.hopRate*STEP
    return room*clamp(this.hop*27+this.hopRate*.56,-1.45,1.85)
  }
}
const COG={x:0,y:0,z:0},NO_ROT={x:0,y:0,z:0,w:1}
export class Buggy {
  readonly corners=[new Corner(-TRACK,-AXLE),new Corner(TRACK,-AXLE),new Corner(-TRACK,AXLE),new Corner(TRACK,AXLE)]
  readonly pos=new Vector3()
  readonly q=new Quaternion()
  readonly vel=new Vector3()
  readonly up=new Vector3()
  readonly body:RAPIER.RigidBody
  speed=0; drift=0; heading=0; yaw=0; steer=0; ground=4; air=0; lastFlight=0
  compression=0; shock=0; rolled=0; landing=0; travel=0; longest=0; floatStart=0; jumpDistance=0
  boostCharge=.5; boosting=false; boostSurge=0
  ignited=false; cleanLanding=false
  private touchdown=0
  private depleted=false
  active=true
  private takeoffX=0
  // The crater has grip everywhere. The run still loses speed in loose shoulders.
  get x(){return this.pos.x}
  get s(){return -this.pos.z}
  constructor(world:RAPIER.World,readonly course:Course,readonly arena=false) {
    const spec=RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setAdditionalMassProperties(
      MASS,COG,{x:MASS*1.27,y:MASS*1.64,z:MASS*.82},NO_ROT)
    this.body=world.createRigidBody(spec)
    for(const [w,h,d,off] of [[1.08,.275,1.57,-.01],[.57,.35,.83,.58]]) {
      // Round bumper corners let two crossing rovers glance off one
      // another. Keep the same chassis dimensions and underbody height.
      const inset=arena?.18:0
      world.createCollider(RAPIER.ColliderDesc.roundCuboid(w-inset,h-inset,d-inset,.084+inset).setDensity(0)
        .setTranslation(0,off,0).setFriction(arena?.105:.25).setRestitution(arena?.13:.07),this.body)
    }
  }
  reset(x=0,s=0,velocity=0,heading=0) {
    this.active=true
    this.body.setEnabled(true)
    this.body.recomputeMassPropertiesFromColliders()
    this.body.setTranslation({x,y:this.course.h(x,s)+RIDE,z:-s},true)
    this.body.setRotation({x:0,y:-Math.sin(.5*heading),z:0,w:Math.cos(.5*heading)},true)
    this.body.setLinvel({x:velocity*Math.sin(heading),y:0,z:-velocity*Math.cos(heading)},true)
    this.body.setAngvel(COG,true)
    this.body.resetForces(true); this.body.resetTorques(true)
    this.ground=4
    this.boostCharge=.5;this.boostSurge=this.touchdown=0
    this.boosting=this.ignited=this.cleanLanding=this.depleted=false
    this.yaw=this.steer=this.compression=this.shock=this.air=this.lastFlight=this.rolled=0
    this.takeoffX=x
    this.travel=this.longest=this.floatStart=this.jumpDistance=this.landing=0
    for(const c of this.corners){
      c.load=GRAVITY;c.angle=c.rotation=c.slip=c.flight=c.impact=c.stroke=c.lock=0
      c.hop=c.hopRate=0
      c.extension=c.extensionRate=0;c.rolling=velocity
      c.y=HUB;c.touching=true
    }
    this.sync(0)
  }
  hide(){this.active=false;this.body.setEnabled(false)}
  recharge(amount:number){this.boostCharge=clamp(this.boostCharge+amount)}
  // Brake along the current direction of travel. An off-centre strike can
  // also kick the tail sideways, but never injects vertical velocity.
  pulseBrake(cut:number,sideways=0){
    const {heading,vel}=this
    this.body.applyImpulse({x:MASS*(sideways*Math.cos(heading)-vel.x*cut),y:0,
      z:MASS*(sideways*Math.sin(heading)-vel.z*cut)},true)
    for(const c of this.corners)if(c.touching)c.stroke=.9
    // Hits resolve after world.step(). Make the impulse visible to the
    // camera, recorder and next tyre solve without advancing wheel travel.
    this.sync(0)
  }
  sync(dt=STEP) {
    this.vel.copy(this.body.linvel()); this.pos.copy(this.body.translation());this.q.copy(this.body.rotation())
    this.up.set(0,1,0).applyQuaternion(this.q)
    forward.set(0,0,-1).applyQuaternion(this.q)
    this.heading=Math.atan2(forward.x,-forward.z)
    this.speed=this.vel.x*Math.sin(this.heading)-this.vel.z*Math.cos(this.heading)
    this.drift=this.vel.x*Math.cos(this.heading)+this.vel.z*Math.sin(this.heading)
    this.yaw=-this.body.angvel().y
    this.rolled=this.up.y<.22?this.rolled+dt:0
    this.travel+=Math.abs(this.speed)*dt
    // Update the rendered hubs at the end of the step. There is no separate
    // decorative suspension cycle. Compression determines their position.
    for(const c of this.corners){
      c.center.set(c.x,HUB,c.z).applyQuaternion(this.q).add(this.pos)
      const error=this.course.h(c.center.x,-c.center.z)+RADIUS-c.center.y
      c.y=HUB+clamp(error/Math.max(.4,this.up.y)+c.hop,-DROOP-c.extension,SQUASH)
      c.center.addScaledVector(this.up,c.y-HUB)
      if(c.touching){
        const wheelSpeed=(this.speed-this.yaw*c.x)*Math.cos(c.angle)+(this.drift-this.yaw*c.z)*Math.sin(c.angle)
        c.rolling=wheelSpeed*(1-c.lock)
      }else c.rolling*=Math.exp(-(c.z<0?.108:.165)*dt)
      c.rotation-=c.rolling*dt/RADIUS
    }
  }
  step(drive:Drive, maxSpeed=16.7, motor=1, brakeBias=0) {
    const {body,course,vel,heading,speed,drift}=this
    const w=body.angvel(),dt=STEP, v=Math.abs(speed)
    const massStep=MASS*dt
    const {steer,brake}=drive
    this.steer=damp(this.steer,steer, Math.abs(steer)<.05?10:7.2,dt)
    const lock=.49/(1+v*.20)
    // A digital key has no half-lock. Let a quick tap make a small correction
    // before full lock builds. Sustained turns retain the same maximum radius.
    const progressive=drive.digital ? .65+.35*smooth(.69,.997,Math.abs(this.steer)) : 1
    const angle=lock*this.steer*progressive
    let contacts=0,load=0,tyreLoad=0,maxPress=0,impact=0,rattle=0
    const pace=smooth(1.5,9,v)
    // Impulses at the four contact patches produce pitch, roll and airtime.
    // Low-speed damping follows the compressed spring, with a progressive stop.
    for(const c of this.corners) {
      offset.set(c.x,HUB,c.z).applyQuaternion(this.q)
      point.copy(this.pos).add(offset)
      const gy=course.h(point.x,-point.z), delta=gy+RADIUS-point.y
      const vy=vel.y+w.z*offset.x-w.x*offset.z
      const dy=.09
      const slopeX=(course.h(point.x+dy,-point.z)-course.h(point.x-dy,-point.z))/(2*dy)
      const slopeZ=(course.h(point.x,-point.z-dy)-course.h(point.x,-point.z+dy))/(2*dy)
      const rel=vy-slopeX*(vel.x+w.y*offset.z)-slopeZ*(vel.z-w.y*offset.x)
      c.touching=delta>=-DROOP*Math.max(.4,this.up.y)&&this.up.y>.18
      c.angle=c.touching?(c.z<0?angle:-.06*angle):damp(c.angle,0,3,dt)
      // Measure the closing speed relative to the road, independently at
      // each hub. A rear tyre can still be in flight as the nose loads up.
      c.impact=c.touching&&c.flight>.18&&rel<-.35?-rel:0
      c.flight=c.touching?0:c.flight+dt
      c.stroke=Math.max(c.stroke-dt*1.85,smooth(.35,1.6,c.impact))
      impact=Math.max(impact,c.impact)
      const response=c.follow(point.x,point.z,delta,pace)
      if(c.touching) {
        // A hard strike opens the compression valve. Spend the available
        // travel against the bump stop, then check the return stroke.
        const hard=smooth(0,.46,c.stroke)
        // Slower return on the driven axle spreads the rebound out after
        // the front pair has already started to unpack.
        const damping=rel<0?7.6-6*hard:9.2+(c.z<0?20:24)*hard
        const f=GRAVITY+delta*(delta<0?13.3:69)+Math.max(0,delta-.137-.063*hard)*260-rel*damping
        // The extended spring keeps a little preload until full droop.
        const preload=.65*smooth(.01,.05,-delta)
        const support=clamp(f,preload,49)*smooth(-DROOP,-.032,delta)
        // Only the damped portion reaches the chassis. Keep the normal
        // and the drive grip on the underlying road, even in a rut.
        c.load=support+clamp(response,-support,support)
        const j=support*massStep*.25
        const normal=(support+.17*(c.load-support))*massStep*.25
        body.applyImpulseAtPoint({x:-slopeX*j,y:normal,z:-slopeZ*j},point,true)
        load+=support*.25
        tyreLoad+=c.load*.25
        rattle=Math.max(rattle,Math.abs(c.hopRate))
        maxPress=Math.max(maxPress,c.load)
        contacts++
      } else c.load=0
      // Regenerative drag slips the driven rear wheels first. Both the
      // wheel animation and regolith jets follow the same loss of rotation.
      c.lock=c.touching?clamp((1-motor)*(c.z>0?.87:.31)*(1+brakeBias*Math.sign(c.x))):0
      const scrub=Math.abs(c.hopRate)*.19*(1-clamp(c.load*.22))
      c.slip=c.touching?Math.abs(drift-this.yaw*c.z-speed*c.angle)+v*(brake?.5:c.lock)+scrub:0
    }
    this.ground=contacts
    this.shock=Math.max(this.shock*Math.exp(-12*dt),clamp((maxPress-9)*.038),clamp(impact*.35),Math.min(.16,rattle*.11))
    this.compression=damp(this.compression,tyreLoad/GRAVITY,16,dt)
    this.landing=0
    if(!contacts) {
      if(!this.air){this.floatStart=this.s;this.takeoffX=this.x}
      this.air+=dt
      this.longest=Math.max(this.longest,this.air)
    } else if(this.air>0) {
      if(this.air>.18){
        this.lastFlight=this.air; this.landing=Math.max(.12,-vel.y)
        this.jumpDistance=this.arena?Math.hypot(this.s-this.floatStart,this.x-this.takeoffX):this.s-this.floatStart
      }
      this.air=0
    }
    // Touchdown starts at the first tyre. On the uneven landing ramps the
    // other three can take up to a fifth of a second to settle.
    if(!contacts||this.up.y<=.92)this.touchdown=0
    else if(this.landing&&this.lastFlight>.65)this.touchdown=.2
    this.cleanLanding=this.touchdown>0&&contacts===4
    this.touchdown=this.cleanLanding?0:Math.max(0,this.touchdown-dt)
    if(this.cleanLanding)this.recharge(.30)
    if(this.air>.25&&this.up.y>.92)this.recharge(.1*dt)
    if(contacts&&this.up.y>.92&&Math.abs(drift)>2.2)this.recharge(.085*dt)

    // Gate the motor on *this step's* contact patches. No stale ground flag
    // can spend charge or give the rover thrust over the lip of a jump.
    // A held button shouldn't chatter on every fraction of a percent earned
    // in a slide. A fresh press can always spend anything above the cutoff.
    if(!drive.boost||this.boostCharge>=.10)this.depleted=false
    const boost=!!drive.boost&&!this.depleted&&contacts>0&&this.boostCharge>.05&&!brake&&drive.throttle>=0&&speed>=-.2
    this.ignited=boost&&!this.boosting
    this.boosting=boost
    this.boostSurge=this.cleanLanding||this.ignited?1:Math.max(0,this.boostSurge-dt/.48)
    const throttle=boost?1:drive.throttle
    if(boost){
      this.recharge(-.15*dt)
      this.depleted=this.boostCharge<=.05
      maxSpeed+=5.8*motor
    }
    const grip=(contacts/4)*clamp(.72+load*.18,.72,1.12)
    forward.set(Math.sin(heading),0,-Math.cos(heading))
    lateral.set(Math.cos(heading),0,Math.sin(heading))
    // Assisted tires allow useful acceleration at lunar gravity. A fixed
    // lateral limit lets the rear move out in a fast turn. No grip in flight.
    let push=throttle>0 ? (speed<-.2?8.5:clamp((maxSpeed-speed)*1.85,-7,5.9)) :
      throttle<0 ? (speed>0?-9:Math.max(-3.5,(-5-speed)*3)) : -clamp(speed*4,-1.55,1.55)
    if(throttle>0&&speed>=0&&push>0)push*=motor
    if(boost&&push>0){
      push*=1.35
      // Cash the landing kick through the tyres only on a powered landing.
      // Respect both the carrier's speed limit and any temporary motor drag.
      if(this.cleanLanding)push+=clamp(maxSpeed-speed,0,1.15*motor)/(dt*grip)
    }
    if(brake) push=-clamp(speed*5,-11,11)
    const rough=this.arena?0:smooth(4.7,12.5,separation(this.x,this.s))
    push-=rough*clamp(speed*.57,-3,8.3)
    // At walking speed the front and rear motors can counter-rotate. At
    // speed, lock eases out and sustained cornering deliberately leaves slip.
    const turnLimit=boost?.75:.59
    const turnRate=this.arena?
      this.steer*progressive*(speed<-.48?-1:1)*(brake?1.48:1.73-.99*smooth(1,17,v)) :
      clamp(speed*Math.tan(angle)/(AXLE*1.88),-turnLimit,turnLimit)
    const sideLimit=this.arena?(brake?4.6:11.9):brake?2.4:this.s>429?8.85-rough*1.3:6.2-rough*1.3
    // Extra lateral grip grows with speed to keep the bend beyond the dish
    // driveable at full power. The arena already has its own high-grip tyres.
    const traction=boost?1.24+(this.arena?0:.56*smooth(16.7,22.3,v)):1
    const bite=clamp(-drift*(brake?1.5:4.8),-sideLimit,sideLimit)*traction
    const impulse=forward.multiplyScalar(push).addScaledVector(lateral,bite).multiplyScalar(massStep*grip)
    if(contacts) {
      // Let the sprung mass lean over the driven patches. Limit leverage
      // during a large landing kick or a high-grip turn in lunar gravity.
      const lever=.087+.066*(boost?this.boostSurge:0)
      const level=smooth(.21,.045,Math.abs(this.up.dot(lateral)))
      point.copy(this.pos);point.y-=.12+lever*level*6/Math.max(6,Math.abs(push),1.4*Math.abs(bite))
      body.applyImpulseAtPoint(impulse,point,true)
    }
    // Let the suspension unload into pitch at the lip. The free body then
    // follows the ballistic slope with a lag, without applying any thrust.
    spin.set(-w.x*(contacts?2.4:1.84),
             (this.yaw-turnRate)*grip*10*1.64 - w.y*(contacts?0:4.5),
             -w.z*(contacts?1.8:1.56))
    if(!contacts&&this.up.y>.48){
      const slope=clamp(vel.y/Math.max(v,8),-.128,.128)*smooth(3,13,speed)
      let release=0
      if(this.air===dt){
        // Compare axle release times in wheelbases and read the actual
        // face of the ramp behind us, clear of the drop beyond the lip.
        const [fl,fr,rl,rr]=this.corners
        const lead=clamp((fl.flight+fr.flight-rl.flight-rr.flight)*speed/(4*AXLE))
        const x=2*AXLE*Math.sin(heading),s=2*AXLE*Math.cos(heading)
        const grade=(course.h(this.x-x,this.s-s)-course.h(this.x-2*x,this.s-2*s))/(2*AXLE)
        const lift=lead*smooth(.026,.094,grade)*clamp(vel.y,0,2.5)
        release=(smooth(.4,1.8,vel.y)*.42+.13*lift)/dt
      }
      spin.x-=this.up.z*2.72; spin.z+=this.up.x*1.7
      spin.addScaledVector(lateral,release+slope*3.5)
    }
    body.applyTorqueImpulse(spin.multiplyScalar(massStep),true)
  }
}

// A pursuit controller runs on the same suspension and terrain as the player.
export function pursue(car:Buggy,route:number,targetSpeed=16.7,offsetX=0):Drive{
  const d=clamp(5+car.speed*.65,5,18), x=line(car.s+d,route)+offsetX
  const desired=Math.atan2(x-car.x,d),err=Math.atan2(Math.sin(desired-car.heading),Math.cos(desired-car.heading))
  // Give the Overdrive pilot room to brake before a tight bend. Sample
  // curvature a second ahead, before a rise can take steering away.
  let brake=false
  if(targetSpeed>16.7&&car.speed>(car.boosting?20:16.7)){
    const s=car.s+targetSpeed*1.1
    const curve=Math.abs(line(s+10,route)-2*line(s,route)+line(s-10,route))/100
    brake=curve*targetSpeed**2>15
  }
  return {throttle:car.speed<=targetSpeed+.35?1:0,steer:clamp(err*3.5-car.drift*.06,-1,1),brake}
}
