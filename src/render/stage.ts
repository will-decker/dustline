import * as T from 'three'
import { Film } from './film'
import { Cockpit, impulse, Spring } from './cockpit'
import { FrameBudget } from './budget'
import { SUN, SunAtlas } from './sun'
import { buildTerrain, type Landscape } from './terrain'
import { Rig,hardware } from './models'
import { SetDressing,softGlow } from './set'
import { Effects } from './traces'
import type { Encounter } from '../simulation/encounter'
import { RIDE } from '../simulation/buggy'
import { bearing,CUT,type Angle } from '../director'
import { clamp, damp, mix, receivers,relics, smooth } from '../simulation/course'
const arenaCover=receivers.concat(relics)
const ahead=new T.Vector3(),side=new T.Vector3(),target=new T.Vector3()
const boom=new T.Vector3(),focus=new T.Vector3()
const worldUp=new T.Vector3(0,1,0)
export class Stage {
  budget=new FrameBudget()
  scene=new T.Scene()
  camera=new T.PerspectiveCamera(48,16/9,.109,3400)
  renderer:T.WebGLRenderer
  ground
  terrain
  rear=false
  seated=false
  cockpit:Cockpit
  portrait?:{theta:number,distance:number,slide:number,height:number,aim:number,fov:number}
  loose=new T.Group()
  myCell:T.Object3D
  theirCell:T.Object3D
  atlas:SunAtlas
  set:SetDressing
  car:Rig
  enemy:Rig
  effects:Effects
  sun=new T.DirectionalLight(0xfff4e6,6.65)
  flightSide=1.22;flightLift=-.42;flightTarget=-.48
  heading=0; armHeight=0; camPitch=0; airPull=0; pan=0
  throttle=0
  private crossing=0
  private pull=0
  private sweep=0
  private tuck=0
  private impact=0;private trackSide=0;private alongside=0
  private impactAge=0
  private contactAt=-1;private contactForce=0
  private rush=0;private thrust=0;private passPull=0;private passSide=0
  private faultSide=0
  private recovery=0;private recoveryPan=0;private recoveryPull=0
  private hardShock=false
  private lastSpeed=0
  private sway=new Spring(8.6,6.7)
  private bank=new Spring(9.2,6.6)
  private surge=new Spring(12,8)
  private crest=new Spring(11.5,8.5)
  private heave=new Spring(4.7,4.6)
  private descent=new Spring(5.3,5.3)
  private titleOffset=new T.Vector3()
  private titleAim=new T.Vector3()
  private titleHeading=0
  private launchBearing=0;private launchRange=0
  private filmView!:Encounter
  private launch=0; private startFov=44
  drive={value:1}
  cell={value:100}
  now=0
  film:Film
  constructor(canvas:HTMLCanvasElement,readonly maps:Landscape,hero:T.Group,kit:T.Group,interceptor:T.Group,deep:T.Group) {
    const renderer=this.renderer=new T.WebGLRenderer({canvas,alpha:false,antialias:true,powerPreference:'high-performance'})
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap
    renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.04
    renderer.setClearColor(0x020407)
    this.resize()
    this.atlas=new SunAtlas(renderer)
    this.terrain=buildTerrain(this.scene,maps,this.atlas)
    this.ground=this.terrain.uniforms
    const sun=this.sun
    sun.castShadow=true
    const ortho=sun.shadow.camera
    ortho.left=-24;ortho.right=24;ortho.top=9;ortho.bottom=-9
    ortho.near=7;ortho.far=144;ortho.updateProjectionMatrix()
    sun.shadow.mapSize.set(3072,1536)
    sun.shadow.bias=-.000051;sun.shadow.normalBias=.019;sun.shadow.radius=1.2
    this.scene.add(sun,sun.target,new T.HemisphereLight(0xb7d5ff,0xffebdd,.525))
    this.light(0,0,0)
    this.set=new SetDressing(this.scene,maps,kit,softGlow(),this.atlas,deep)
    this.atlas.bake(renderer,this.scene)
    this.terrain.lod(0,0)
    this.set.step(0,0)
    // Reflections come from the same terrain and sky as the visible route.
    const gen=new T.PMREMGenerator(renderer)
    this.scene.environment=gen.fromScene(this.scene,.0,.1,3000,{position:new T.Vector3(0,2.1,0),size:128}).texture
    gen.dispose()
    this.scene.environmentIntensity=.88
    const paint=hardware(maps.powder,false,this.cell,undefined,undefined,this.atlas)
    this.car=new Rig(hero,paint)
    this.myCell=hero.getObjectByName('Cargo')!
    const rival=hero.clone()
    for(const part of ['Body','HelmetRig','AerialRig','GloveL','GloveR']){const node=rival.getObjectByName(part);if(node)rival.remove(node)}
    rival.add(interceptor.getObjectByName('Body')!)
    this.enemy=new Rig(rival,hardware(maps.powder,true,undefined,undefined,this.drive,this.atlas))
    this.theirCell=rival.getObjectByName('Cargo')!
    this.theirCell.position.y+=.07
    const cargo=this.myCell.clone()
    cargo.position.set(0,-1.345,-1.277)
    this.loose.add(cargo);this.loose.visible=false;this.scene.add(this.loose)
    this.scene.add(hero,rival)
    this.effects=new Effects(this.scene,this.atlas,maps.course,maps.gravel,softGlow(),kit)
    this.cockpit=new Cockpit(hero,renderer,this.effects.dust.viewport,this.car.lights)
    for(const group of [hero,rival])group.traverse(o=>{o.userData.mobile=true})
    this.ground.pulse.value=this.effects.pulse
    this.ground.burst.value=this.effects.burst
    this.film=new Film(renderer,[...this.car.wheels,...this.enemy.wheels])
    this.prepareEffects()
  }
  private cockpitWarmed=false
  // Force the rival, additive pulses, and instanced debris through the actual
  // material and shadow passes while the loading screen is up. This avoids
  // first-use driver compilation during the initial encounter. No game ticks,
  // particles or random sequence are consumed here.
  private prepareEffects(){
    const {renderer,effects,camera,enemy}=this
    const previous=renderer.getRenderTarget()
    const debris=effects.fragments.mesh
    const start=new T.Vector3(0,1.5,-2),finish=new T.Vector3(3,1,-10)
    camera.position.set(0,2.7,7)
    camera.lookAt(0,1,-8)
    enemy.root.position.copy(finish)
    enemy.root.visible=true
    debris.count=1;debris.visible=true
    debris.setMatrixAt(0,new T.Matrix4().makeTranslation(0,1,-5))
    for(const beam of effects.streaks)beam.plot(start,finish,.6)
    effects.hot.visible=effects.cold.visible=effects.light.visible=true
    if(this.film.enabled)renderer.setRenderTarget(this.film.target)
    renderer.render(this.scene,camera)
    renderer.setRenderTarget(previous)
    enemy.root.visible=false
    effects.clear()
  }
  warmDeferred(){
    if(this.cockpitWarmed)return
    this.cockpitWarmed=true
    const previous=this.renderer.getRenderTarget()
    if(this.film.enabled)this.renderer.setRenderTarget(this.film.target)
    this.cockpit.warm(this.renderer,this.scene,this.camera)
    this.renderer.setRenderTarget(previous)
    // The Latin font subset lacks the route arrows. Resolve their system
    // fallback during idle title time so the first fork doesn't stall the chase.
    const labels=document.createElement('canvas').getContext('2d')
    if(labels){
      labels.font='500 15px "IBM Plex Mono",monospace'
      labels.measureText('← →')
    }
  }
  resize(){
    const w=innerWidth,h=innerHeight
    this.renderer.setPixelRatio(this.budget.scale*Math.min(devicePixelRatio,Math.sqrt(2073600/(w*h)),2))
    this.renderer.setSize(w,h,false)
    this.film?.resize()
    this.camera.aspect=w/h;this.camera.updateProjectionMatrix()
  }
  adjust(dt:number){
    if(!this.budget.observe(dt))return
    this.film.contact.value=0
    if(this.budget.scale<.8){
      this.film.target.samples=0
      this.sun.shadow.mapSize.set(1536,768)
      this.sun.shadow.map?.dispose()
      this.sun.shadow.map=null
    }
    this.resize()
  }
  light(x:number,y:number,z:number) {
    // Lock the shadow frustum to the sun's texel lattice.
    const basis=side.crossVectors(SUN,worldUp).normalize()
    const vertical=ahead.crossVectors(basis,SUN)
    const center=this.sun.target.position.set(x+7*Math.sin(this.heading),y,z-7*Math.cos(this.heading))
    const dx=center.dot(basis),dy=center.dot(vertical)
    center.addScaledVector(basis,Math.round(dx*64)/64-dx)
    center.addScaledVector(vertical,Math.round(dy*85.333)/85.333-dy)
    this.sun.position.copy(center).addScaledVector(SUN,76)
  }
  reset(game:Encounter) {
    this.now=this.heading=this.camPitch=this.airPull=this.pan=this.impact=this.launch=0
    this.portrait=undefined
    this.trackSide=this.alongside=this.crossing=this.pull=this.sweep=this.tuck=0
    this.recovery=this.recoveryPan=this.recoveryPull=0
    if(!game.hits)this.faultSide=0
    this.impactAge=this.contactForce=this.rush=this.thrust=this.passPull=this.passSide=this.throttle=0
    this.contactAt=-1;this.hardShock=false;this.lastSpeed=game.player.speed
    this.sway.reset();this.bank.reset();this.surge.reset();this.crest.reset()
    this.heave.reset();this.descent.reset()
    // The tactical HUD owns damage direction. Give the grade the live
    // encounter without the red wash, leaving hitFlash intact for the HUD,
    // recorded samples, and the opposite driver's view.
    this.filmView=Object.create(game,{hitFlash:{value:0}})
    this.rear=false
    this.heading=game.player.heading
    this.armHeight=game.player.pos.y
    this.car.reset();this.set.reset();this.effects.clear();this.film.reset();this.cockpit.reset()
  }
  // Light the parked rover in the same terrain and settle its actual
  // suspension. This shot is also used behind the private invite screen.
  showcase(g:Encounter,x:number,s:number,yaw:number,relative:number,range:number,slide:number,h:number,aim:number,fov:number,rivalX=0,rivalS=0){
    this.portrait={theta:yaw,distance:range,slide,height:h,aim,fov}
    g.player.reset(x,s,0,yaw+relative)
    if(rivalS)g.rival.reset(rivalX,rivalS,0,yaw-2.91)
    else g.rival.hide()
    const stay={throttle:0,steer:0,brake:true}
    for(let i=0;i<86;i++){
      g.player.step(stay)
      if(g.rival.active)g.rival.step(stay)
      g.world.step()
      g.player.sync()
      if(g.rival.active)g.rival.sync()
    }
    this.car.reset();this.enemy.reset();this.film.reset();this.now=0
  }
  launchFromTitle(game:Encounter){
    // Carry the title composition across the cut in rover space. Both
    // the focus and the boom travel with the accelerating start-line car.
    const offset=this.titleOffset
    this.launchRange=Math.hypot(offset.x,offset.z)
    this.launchBearing=Math.atan2(offset.x,offset.z)+this.titleHeading
    this.camera.getWorldDirection(this.titleAim).multiplyScalar(this.launchRange)
      .add(offset).applyAxisAngle(worldUp,this.titleHeading-game.player.heading)
    this.startFov=this.camera.fov
    this.launch=this.film.reduced?0:1
  }
  bump(amount:number){
    if(!this.film.reduced&&amount>this.impact){this.impact=amount;this.impactAge=0}
  }
  touchdown(game:Encounter,strength:number){
    // The landing flag lasts one 120 Hz step. Latch the impulse there so
    // the same spring is sampled even when a display skips first contact.
    if(this.film.reduced)return
    this.contactAt=game.elapsed
    this.contactForce=clamp(strength,.14,1.4)*smooth(.16,.65,game.player.lastFlight)
    this.bump(strength*.28)
  }
  private frontShot=false
  private lensAim=new T.Vector3()
  private replayCamera(g:Encounter,angle:Angle,dt:number){
    const {progress:u,heading,offset:centre,still}=angle
    const focus=still?.follow?0:angle.focus
    const sign=Math.sign(centre)||1
    const cam=this.camera,p=g.player,r=g.rival
    const front=!still&&u>CUT
    const cut=!!still||u===0||front!==this.frontShot
    this.frontShot=front
    if(cut)this.film.reset()
    const theta=heading-bearing(front?angle.forward:centre,still?.5:u,front)+(still?.yaw??0)
    // Hold the lens on both rovers while the pulse travels, then cut to a
    // low, forward tracking position for the last arc and wheel contact.
    const separation=p.pos.distanceTo(r.pos)
    const dx=r.x-p.x,dz=r.pos.z-p.pos.z
    const across=Math.abs(dx*Math.cos(theta)+dz*Math.sin(theta))
    const ahead=dx*Math.sin(theta)-dz*Math.cos(theta)
    const show=r.active?focus*(1-smooth(52,91,separation)):0
    const weight=front?.26*show*(1-smooth(4,11,separation)):
      show*clamp(.475-.137*ahead/(7+across),.199,.701)
    target.copy(p.pos).lerp(r.pos,weight)
    target.y=mix(p.pos.y,r.pos.y,weight)+(front?.49:.62)
    if(!cut)this.lensAim.lerp(target,1-Math.exp(-16*dt))
    else this.lensAim.copy(target)
    // At an overhead hit the two tracks can nearly coincide on the map.
    // Frame the vertical gap in the shared replay and its wide photo too.
    const span=Math.hypot(.506*across,.81*(r.pos.y-p.pos.y))
    const spread=front?weight*separation:show*(span+Math.abs(ahead)*.265)
    const distance=still?(still.follow?8.49:10.01+spread*1.28):
      front?mix(10.21,8.29,smooth(CUT,1,u))+1.34*spread:10.46+spread*1.28-.98*u
    const aim=this.lensAim
    cam.position.set(aim.x-Math.sin(theta)*distance,0,aim.z+Math.cos(theta)*distance)
    const ground=this.maps.course.h(cam.position.x,-cam.position.z)
    const lift=still?.57+distance*still.lift+.17*spread:front?.06+.37*Math.sin(5*u):1.38+.86*Math.cos(6.25*u)+.172*spread
    cam.position.y=Math.max(ground+.59,aim.y+lift)
    // Line of sight over a rise, including the high lip of a jump.
    for(let i=1;i<=13;i++){
      const f=i/13
      const x=mix(p.x,cam.position.x,f),s=mix(p.s,-cam.position.z,f)
      const top=this.maps.course.h(x,s)+.53
      cam.position.y=Math.max(cam.position.y,p.pos.y+.33+(top-p.pos.y-.33)/f)
    }
    const bx=cam.position.x-p.x,bz=cam.position.z+p.s
    for(const group of [this.maps.course.boulders,relics,g.arena?receivers:[]]){
      for(const o of group){
        const x=o.x-p.x,z=p.s-o.s
        if(Math.abs(x)>distance+spread+5||Math.abs(z)>distance+spread+5)continue
        const f=clamp((x*bx+z*bz)/(bx*bx+bz*bz),.16,1)
        const d=(x-bx*f)**2+(z-bz*f)**2
        if(d>=(o.r+.81)**2)continue
        const cover=('height' in o?o.height:o.r*o.sizeY)*Math.sqrt(1-d/(o.r+.81)**2)
        const top=this.maps.course.h(o.x,o.s)+cover+.64
        cam.position.y=Math.max(cam.position.y,p.pos.y+.49+(top-p.pos.y-.49)/f)
      }
    }
    cam.fov=(front?31.6:33.4+Math.min(8,spread*1.1))+smooth(1.47,.7,cam.aspect)*22
    if(still)cam.fov=clamp(cam.fov*still.zoom,16,82)
    cam.lookAt(aim)
    if(!still&&!this.film.reduced)cam.rotateZ((front?-.007:.012)*sign)
  }
  photograph(game:Encounter){
    return this.cockpit.photograph(this.renderer,this.scene,()=>
      this.film.photograph(this.scene,this.camera,game,this.now))
  }
  frame(game:Encounter,dt:number,hero=false,replay?:Angle,seat=false){
    this.seated=seat&&!hero&&!replay&&!this.rear
    if(this.cockpit.select(this.seated,!!replay?.still))this.film.reset()
    const car=game.player,r=game.rival
    const a=game.arena
    this.myCell.visible=!a||a.carrier===0
    this.theirCell.visible=a?.carrier===1
    this.loose.visible=!!a&&a.carrier===-1&&!a.respawning
    if(this.loose.visible&&a){
      this.loose.position.copy(a.cell)
      this.loose.rotation.y=game.elapsed*.52
      this.loose.rotation.z=.67*Math.sin(5*a.dropAge)*Math.min(1,a.motion.length()*.46)
    }
    this.terrain.lod(car.x,car.s)
    this.enemy.pose(r)
    if(r.active){
      this.ground.hubB.value.copy(r.pos)
      // Latch the first struck side in the rival's frame. Keep it across
      // passes, checkpoint retries and arbitrary seeks through this run.
      if(!this.faultSide&&(game.hits||game.stun>0)){
        side.set(1,0,0).applyQuaternion(r.q)
        this.faultSide=target.subVectors(car.pos,r.pos).dot(side)<0?-1:1
      }
      this.enemy.damage(game,this.faultSide,this.film.reduced)
    }
    else this.ground.hubB.value.set(0,200,0)
    this.effects.update(game,dt,this.renderer.domElement.height)
    this.now+=dt
    this.set.step(car.s,this.now,game,dt)
    this.cell.value=game.energy
    this.drive.value=game.stun>0?(this.film.reduced?.15:.021+.32*Math.pow(.5+.5*Math.cos(game.elapsed*16),5)):1
    this.car.pose(car)
    // A scrub can jump backwards or span seconds in one event. Pose
    // the driver from this moment independently of the prior frame.
    if(replay?.still){
      this.car.reset()
      this.car.fittings(game,1,game.elapsed,false)
    }else this.car.fittings(game,dt,this.now,hero)
    this.ground.hubA.value.copy(car.pos)
    this.ground.vehicle.value.set(0,0,Math.sin(car.heading),Math.cos(car.heading))
    this.ground.other.value.set(Math.sin(r.heading),Math.cos(r.heading))
    this.light(car.x,car.pos.y,-car.s)
    const cam=this.camera
    const motion=this.film.reduced?0:1
    // A sharp step can bottom the suspension without an airborne event.
    // Never count the rising loads from the other three tyres as new hits.
    const time=game.elapsed+game.outro
    if(motion&&!hero&&!replay&&car.shock>.67&&!this.hardShock&&time-this.contactAt>.48){
      this.contactAt=time;this.contactForce=car.shock*.7
    }
    this.hardShock=car.shock>.52
    const sinceContact=time-this.contactAt
    const dip=motion*this.contactForce*impulse(sinceContact,21,8.2)
    const shudder=motion*this.contactForce*impulse(sinceContact,77,13)
    if(replay){
      if(replay.still)this.cockpit.inspect(game,this.renderer,this.scene)
      this.replayCamera(game,replay,dt)
    }else if(hero){
      const phase=motion*.197*this.now
      const orbit=Math.sin(phase)
      const dolly=Math.cos(phase*.71)
      const narrow=smooth(1.56,.71,cam.aspect)
      const aspectShift=1+.21*narrow+.052*smooth(1.89,1.51,cam.aspect)
      if(this.portrait){
        const v=this.portrait
        const yaw=v.theta+.061*orbit
        ahead.set(Math.sin(yaw),0,-Math.cos(yaw));side.set(Math.cos(yaw),0,Math.sin(yaw))
        const range=(v.distance+.24*dolly)*(1+.22*narrow)
        cam.position.copy(car.pos).addScaledVector(ahead,-range).addScaledVector(side,-(v.slide+.067*dolly)*(1-narrow))
        cam.position.y+=v.height+.102*dolly
        cam.position.y=Math.max(cam.position.y,this.maps.course.h(cam.position.x,-cam.position.z)+.48)
        target.copy(cam.position).addScaledVector(ahead,range)
        target.y=car.pos.y+v.aim+.041*dolly+1.14*narrow
        cam.lookAt(target)
        cam.fov=v.fov+narrow*24+3.15*smooth(1.95,1.49,cam.aspect)
      }else{
        cam.position.set((2.79+.39*orbit-.43*narrow)*aspectShift,1.398+.112*dolly,5.77*aspectShift-.25*orbit+.16*dolly)
        cam.lookAt(-1.5*(1-narrow),1.393+.86*narrow+.06*dolly,.79*(1-narrow))
        cam.fov=43.1+narrow*24+2.81*smooth(1.95,1.49,cam.aspect)
      }
      this.titleOffset.copy(cam.position).sub(car.pos);this.titleHeading=car.heading
      this.launch=0
      this.heading=0;this.camPitch=0;this.armHeight=car.pos.y
    }else{
      const vel=Math.hypot(car.vel.x,car.vel.z)
      const dir=car.speed>1?Math.atan2(car.vel.x,-car.vel.z):car.heading
      const angle=car.heading+clamp(Math.sin(dir-car.heading),-.42,.42)*.41
      this.heading+=Math.atan2(Math.sin(angle-this.heading),Math.cos(angle-this.heading))*(1-Math.exp(-(a?8:5)*dt))
      ahead.set(Math.sin(this.heading),0,-Math.cos(this.heading))
      side.set(Math.cos(this.heading),0,Math.sin(this.heading))
      if(this.rear){ahead.negate();side.negate()}
      const speed=smooth(1,18,vel)
      this.rush=damp(this.rush,motion*smooth(45,81,vel*3.6),6.3,dt)
      // A clean landing briefly pulses the drive, but only actual Overdrive
      // should open the lens all the way. Keep braking and thrust continuous.
      const power=game.boosting?1:.19*smooth(0,.8,game.boostSurge)
      this.thrust=damp(this.thrust,motion*power,power>this.thrust?17:5.1,dt)
      const accel=dt>0?clamp((car.speed-this.lastSpeed)/(9*dt),-1,1):0
      this.lastSpeed=car.speed
      const surge=this.surge.step(motion*(.39*accel+.36*this.thrust),dt)
      const steer=motion*speed*(this.rear?-1:1)
      const sway=this.sway.step(steer*clamp(-.53*car.steer-.64*car.yaw-.14*car.drift,-.84,.84),dt)
      const bank=this.bank.step(steer*clamp(-.052*car.yaw-.016*car.steer+.004*car.drift,-.055,.055),dt)
      // The wheel poses follow their contact patches immediately. Only
      // trail a rising chassis once the last tyre has left the ground.
      const pressure=smooth(1.06,2.7,car.compression)
      const climb=smooth(.42,1.8,car.vel.y)
      const preload=(pressure*(.07+.14*climb)+.09*climb*clamp(car.ground/2)+.105*car.shock)*speed
      const release=climb*smooth(0,.21,car.air)*(1-smooth(.49,1.18,car.air))
      const load=this.crest.step(motion*(preload+.54*release+clamp(.09*car.vel.y,-.1,.2)),dt)
      const altitude=car.pos.y-this.maps.course.h(car.x,car.s)-RIDE
      const elevation=smooth(.14,2,altitude)
      const lift=elevation*smooth(.024,.37,car.air)
      this.airPull=damp(this.airPull,lift,lift>this.airPull?4.6:3.4,dt)
      const lateral=(r.x-car.x)*side.x+(car.s-r.s)*side.z
      const lead=(r.x-car.x)*ahead.x+(car.s-r.s)*ahead.z
      const across=Math.abs(lateral)
      const follow=r.active&&!game.hidden&&!this.rear
      const closing=(r.vel.x-car.vel.x)*ahead.x+(r.vel.z-car.vel.z)*ahead.z
      const overtaking=smooth(-1,2,-closing)
      const hang=clamp(this.airPull+smooth(.025,.42,car.air))
      const margin=a?0:overtaking
      // A car charging up from behind earns room as its nose reaches
      // the edge of the shot. A receding car still eases out of frame.
      const approaching=motion*smooth(.6,5,closing)*(1-smooth(-1,4,lead))
      const entry=mix(-9-margin,-5.3,approaching)
      const framing=follow?smooth(entry,-2.5-margin,lead)*(1-smooth(17,32,across))*(a?.48:1):0
      const joint=framing*(1-smooth(8,24,lead))*smooth(2.7,7,across)
      this.alongside=damp(this.alongside,joint,joint>this.alongside?5.5+4.3*approaching:3.7,dt)
      this.trackSide=damp(this.trackSide,follow?clamp(lateral*.15,-1,1):0,4.1,dt)
      // Let the interceptor fall out of shot on a pass. The trailing car
      // used to add almost seven metres of retreat on top of the jump.
      const trail=game.sector===2?0:joint*clamp(1.7-lead,0,4.8)*(.25+.14*overtaking)*(1-.66*hang)
      this.passPull=damp(this.passPull,trail,trail>this.passPull?7.5:2.8,dt)
      // On the wide dish approach, truck the entire composition sideways
      // before the jump instead of continuing to shrink the player rover.
      const wide=joint*smooth(7.6,11,across)*smooth(8,1.6,lead)
      this.passSide=damp(this.passSide,wide,wide>this.passSide?6:3.6,dt)
      // Let the higher line cross the frame. On the low route the two
      // paths are sometimes too far apart to make a shared composition.
      const overpass=r.active&&!a&&!this.rear&&game.sector===2?
        smooth(1061,1101,r.s)*smooth(1048,1090,car.s)*(1-smooth(1150,1193,r.s))*
        (1-smooth(1147,1190,car.s))*(1-smooth(19,30,Math.abs(lead)))*(1-smooth(23,36,across)):0
      this.crossing=damp(this.crossing,overpass,6.7,dt)
      const high=clamp(r.pos.y-car.pos.y,0,5.8)
      // Follow a late crossing from the right shoulder. The rival can
      // pass overhead and exit left without dragging the camera backwards.
      const arc=!a&&!this.rear&&r.active&&game.sector===2?
        smooth(1075,1121,car.s)*(1-smooth(1161,1190,car.s))*smooth(.4,-9,lead)*(1-smooth(22,34,-lead)):0
      this.sweep=damp(this.sweep,arc,5.6,dt)
      this.pull=damp(this.pull,overpass*(.72+clamp(-lead*.47,0,2.05)+high*.16),6,dt)
      const ambush=follow&&!a?motion*this.alongside*(1-smooth(1.5,8,lead))*smooth(1,6,across):0
      // A brief rear-quarter view separates the front and rear tyres.
      // Yield to a shared shot or the overhead pass, and to the terrain
      // clearance check below. A small hop has almost no airPull.
      const flight=a||this.rear?0:motion*this.airPull*(1-.8*this.alongside)*(1-this.crossing)
      const reveal=flight*smooth(.09,.57,car.air)*(1-smooth(.74,1.72,car.air))*smooth(-.45,1.32,car.vel.y)
      // Let the chassis climb ahead of the boom. As vertical speed turns
      // over, the eye catches up and looks down past the suspended tyres.
      // Use actual clearance so a short hop doesn't get a landing crane.
      const lag=this.heave.step(flight*clamp(.79+.46*car.vel.y,0,1.14),dt)
      const landing=this.descent.step(flight*smooth(.57,-1.6,car.vel.y)*smooth(.09,1.63,altitude),dt)
      // Give side-by-side drivers a little breathing room at the lip.
      // As the suspension extends, spend that room on the hanging wheels.
      const chase=(a?8.68+speed*.32:7.11-speed*.39)-this.rush*.95+surge+.5*smooth(.76,.46,cam.aspect)+
        this.airPull*.74+this.alongside*.94+this.passPull+this.passSide*(.64-.46*this.airPull)+this.pull
      // A struck car can lose several metres before the normal pass pan
      // responds. Predict its depth one reaction time ahead, then spend
      // extra boom length only when its rear axle would pass the lens.
      const recover=follow&&game.stun>0?motion*smooth(38,25,Math.hypot(lateral,lead))*
        smooth(10,1,lead)*smooth(-15,-9,lead)*smooth(1.6,4.8,across)*(a?.38:1):0
      this.recovery=damp(this.recovery,recover,recover>this.recovery?11:3.6,dt)
      const predicted=lead+clamp(closing*.19,-1.58,0)
      const edge=smooth(.57,1.59,across/Math.max(1,chase+predicted))
      const room=this.recovery*edge*(1-hang)*(1-this.crossing)
      const pull=room*clamp(3.85+.13*across-predicted-chase,0,7.05)
      this.recoveryPull=damp(this.recoveryPull,pull,pull>this.recoveryPull?11:4.7,dt)
      this.recoveryPan=damp(this.recoveryPan,room*clamp(lateral/4,-1,1),10,dt)
      // A wide pass has already moved the driver towards the outer third.
      // Reserve the full swing for a rival sliding behind the rear axle.
      const balance=(.56+.44*smooth(2,7,-predicted))*(1-.42*this.passSide)
      const bias=this.rear?0:this.recoveryPan*balance
      const distance=chase+(this.rear?0:this.recoveryPull)
      const h=this.maps.course.h(car.x+ahead.x*12,car.s-ahead.z*12)-this.maps.course.h(car.x,car.s)
      this.camPitch=damp(this.camPitch,clamp(h/12,-.12,.09),2.5,dt)
      this.armHeight=damp(this.armHeight,car.pos.y,10.2-4.4*motion*release,dt)
      this.armHeight=clamp(this.armHeight,car.pos.y-.32-.14*motion*release,car.pos.y+.23)
      cam.position.copy(car.pos).addScaledVector(ahead,-distance)
      const stance=a?3.12-.37*this.rush:1.89-.14*speed-.41*this.rush
      cam.position.y=this.armHeight+stance-this.camPitch*3+this.flightLift*this.airPull
      cam.position.y-=load+1.58*reveal+lag-1.08*landing+.47*dip+.027*shudder+.072*this.thrust
      cam.position.y+=this.crossing*(.49+.116*high)-this.sweep*.33
      cam.position.y=Math.max(cam.position.y,this.maps.course.h(cam.position.x,-cam.position.z)+.74)
      target.copy(car.pos).addScaledVector(ahead,7.1)
      target.y=this.armHeight+(a?-.33:.18)+this.camPitch*6+this.airPull*this.flightTarget
      // Aim high for the overhead pass only. When the rival leads on
      // the other route, looking that far up cuts off the rear tyres.
      const overhead=this.crossing*(1-.66*smooth(2,12,lead))
      target.y+=overhead*(.35+high*.442)+1.23*reveal-1.08*lag-1.27*landing-load*.32-.21*dip
      const pursuit=framing*(1-smooth(23,51,lead))*(1-this.crossing*.35)
      const pan=pursuit*clamp(lateral*(.22+.084*this.alongside+.04*this.airPull),-3.34,3.34)
      this.pan=damp(this.pan,pan+.38*ambush*this.trackSide,5.2+4.5*approaching,dt)
      // Preserve a shared landscape composition as the rival drops back.
      // On portrait displays leave the smaller pan and favour the driver.
      const shared=motion*mix(this.alongside,1,Math.abs(this.recoveryPan))*smooth(.8,1.25,cam.aspect)
      const lateralRoom=mix(clamp(cam.aspect/1.76,.28,1),1,shared)
      const framePan=this.pan*lateralRoom
      const quarter=2.04*reveal*this.trackSide*lateralRoom
      target.addScaledVector(side,clamp(-car.drift*.15,-.68,.68)+framePan-.78*quarter)
      cam.position.addScaledVector(side,sway-.17*framePan+quarter+lateralRoom*
        this.trackSide*(this.airPull*(this.flightSide+.67*motion)+this.alongside*1.72-.23*ambush))
      const slide=this.trackSide*this.passSide*(1-this.crossing)
      const shoulder=motion*smooth(.6,-2.7,lead)*(1-hang)
      cam.position.addScaledVector(side,slide*(1.45+.65*shoulder)*lateralRoom)
      target.addScaledVector(side,slide*(1.51+1.27*shoulder)*lateralRoom)
      cam.position.addScaledVector(side,3.7*this.sweep*lateralRoom)
      target.addScaledVector(side,-1.8*this.sweep*lateralRoom)
      cam.position.addScaledVector(side,2.43*bias*lateralRoom)
      target.addScaledVector(side,(3.81+.19*distance)*bias*lateralRoom)
      // Give the jump priority over a departing rival at Dish Crater.
      // Limit the full diagonal, including lateral swing and vertical lag.
      if(game.sector===1&&!a){
        boom.copy(cam.position).sub(car.pos)
        if(boom.lengthSq()>10.48**2)cam.position.copy(car.pos).add(boom.setLength(10.48))
      }
      // Lift the boom if the line from the roof to the camera grazes the berm.
      for(let i=1;i<=8;i++){
        const q=i/8
        const required=this.maps.course.h(car.x+(cam.position.x-car.x)*q,car.s-(cam.position.z+car.s)*q)+.59
        cam.position.y=Math.max(cam.position.y,car.pos.y+.63+(required-car.pos.y-.63)/q)
      }
      this.impactAge+=dt
      this.impact*=Math.exp(-9.2*dt)
      cam.position.y-=this.impact*.124*Math.cos(40*this.impactAge)
      // Keep the camera clear of boulders when recovering off the survey line.
      const bx=cam.position.x-car.x,bz=cam.position.z+car.s
      for(const rock of this.maps.course.boulders){
        const ax=rock.x-car.x,az=car.s-rock.s
        if(Math.abs(ax)>16||Math.abs(az)>16)continue
        const f=clamp((ax*bx+az*bz)/(bx*bx+bz*bz),.25,1)
        const d2=(ax-bx*f)**2+(az-bz*f)**2
        const radius=rock.r*1.09+.4
        if(d2>=radius*radius)continue
        const reach=this.maps.course.h(rock.x,rock.s)+Math.sqrt(radius*radius-d2)*rock.sizeY+.23
        const lift=car.pos.y+.76+(reach-car.pos.y-.76)/f
        cam.position.y=Math.max(cam.position.y,Math.min(car.pos.y+7.2,lift))
      }
      // Solve one boom length against all the obstacles from the same
      // origin. Several overlapping pieces of a wreck must not shorten
      // the boom multiple times or push the rover off the bottom edge.
      let squeeze=0
      if(Math.abs(car.s-758)<120){
        const span=bx*bx+bz*bz
        for(const o of (a?arenaCover:relics)){
          const fraction=clamp(((o.x-car.x)*bx-(o.s-car.s)*bz)/span)
          const gap=(car.x+bx*fraction-o.x)**2+(car.s-bz*fraction-o.s)**2
          const radius=o.r+1.61
          if(gap>radius*radius||this.maps.course.h(o.x,o.s)+o.height<cam.position.y-1)continue
          const first=fraction-Math.sqrt(Math.max(0,radius*radius-gap)/span)
          squeeze=Math.max(squeeze,(1-smooth(.34,1.08,first))*(1-smooth(o.r+.5,radius,Math.sqrt(gap))))
        }
      }
      this.tuck=damp(this.tuck,squeeze,squeeze>this.tuck?15:6,dt)
      if(this.tuck>.001){
        cam.position.x=car.x+bx*(1-.322*this.tuck)
        cam.position.z=-car.s+bz*(1-.322*this.tuck)
        cam.position.y+=.43*this.tuck
        target.lerp(side.set(car.x,car.pos.y+.55,-car.s).addScaledVector(ahead,2.3),this.tuck)
      }
      const arrival=smooth(.18,2.63,game.outro)
      if(arrival>0&&!this.film.reduced){
        const arc=.746*arrival
        const radius=7.35+smooth(1.63,.91,cam.aspect)*1.85
        const x=car.pos.x+Math.sin(arc)*radius
        const z=car.pos.z+Math.cos(arc)*radius
        cam.position.lerp(side.set(x,Math.max(car.pos.y+1.31,this.maps.course.h(x,-z)+.92),z),arrival)
        target.lerp(ahead.set(car.pos.x-.953,car.pos.y+.673,car.pos.z+1.51),arrival)
      }
      const lens=(a?54:48)+this.tuck*6.5+this.alongside*3.8+this.passSide*2.45-arrival*6+ambush*2.8+this.airPull*.94+this.crossing*4.31
      const widen=this.rear?0:Math.abs(this.recoveryPan)*(3.4+1.65*this.passSide)+shared*clamp(1.76/cam.aspect-1,0,.4)*43
      cam.fov=lens+speed*3.45+this.rush*8.05+this.thrust*6.55+widen+smooth(1.28,.59,cam.aspect)*20
      if(this.rear)this.launch=0
      if(this.launch>0){
        // Dive to the outside rear hub, swing around it, then crane up
        // into the live boom. Interpolate polar coordinates so the arc
        // never takes a shortcut through the wheel or the cargo rack.
        this.launch=Math.max(0,this.launch-dt/2.24)
        const u=1-this.launch,dive=smooth(0,.29,u),swing=smooth(.33,.99,u),rise=smooth(.52,1,u)
        const narrow=smooth(1.42,.68,cam.aspect)
        boom.copy(cam.position).sub(car.pos)
        const bearing=mix(mix(this.launchBearing,.804,dive),Math.atan2(boom.dot(side),-boom.dot(ahead)),swing)
        const range=mix(mix(this.launchRange,5.11*Math.max(1,.86/cam.aspect),dive),Math.hypot(boom.x,boom.z),rise)
        cam.position.copy(car.pos).addScaledVector(side,range*Math.sin(bearing)).addScaledVector(ahead,-range*Math.cos(bearing))
        cam.position.y=Math.max(this.maps.course.h(cam.position.x,-cam.position.z)+.51,
          car.pos.y+mix(mix(this.titleOffset.y,-.247,dive),boom.y,rise))
        focus.copy(this.titleAim).lerp(boom.set(0,.329+.14*narrow,0),smooth(0,.4,u)).add(car.pos)
        target.lerp(focus,1-rise)
        cam.fov=mix(mix(this.startFov,48+23*narrow,dive),cam.fov,rise)
      }
      cam.lookAt(target)
      if(!this.film.reduced){
        cam.rotateZ(bank-.009*ambush*this.trackSide+.009*shudder+this.impact*.011*Math.sin(52*this.impactAge))
        cam.rotateX(.024*surge-.026*dip-.008*shudder-this.impact*.016*Math.cos(31*this.impactAge)+
          speed*car.ground*.00027*Math.sin(38*this.now))
      }
    }
    if(this.seated){
      this.launch=0
      this.cockpit.frame(game,dt,cam,this.renderer,this.scene,this.film.reduced,this.budget.scale,
        sinceContact,this.thrust,this.impact,this.contactForce,this.throttle)
      this.heading=car.heading
    }
    const guarded=!this.seated&&!hero&&!replay&&Math.abs(car.s-758)<114
    this.set.boom.value.set(car.x,car.pos.y+.62,-car.s,guarded?1:0)
    cam.updateProjectionMatrix()
    this.film.render(this.scene,cam,this.filmView,dt,hero,this.now)
  }
}
