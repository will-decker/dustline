import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { ARENA_COOLDOWN } from '../simulation/arena'
import { RADIUS,RIDE } from '../simulation/buggy'
import { WARN,type Encounter } from '../simulation/encounter'
import { clamp, damp, smooth } from '../simulation/course'
import { accent } from '../palette'

const local=new T.Vector3(),angles=new T.Euler(0,0,0,'YXZ')
const panelAngle=.58
const cyan='#92ecff',white='#e8fcff',warning='#ff7547'
// Exact underdamped response for a target held between display samples.
// Rates are damped radians/sec and exponential decay/sec. A long frame
// (or a zero-time resize) cannot inject energy into the driver or the boom.
export class Spring {
  private value=0
  private velocity=0
  constructor(private rate:number,private decay:number){}
  reset(value=0){this.value=value;this.velocity=0}
  step(target:number,dt:number){
    if(dt<=0)return this.value
    const w=this.rate,k=this.decay,x=this.value-target,v=this.velocity
    const e=Math.exp(-k*dt),c=e*Math.cos(w*dt),s=e*Math.sin(w*dt)/w
    this.velocity=v*c-(k*v+(w*w+k*k)*x)*s
    this.value=target+x*c+(v+k*x)*s
    return this.value
  }
}
export function impulse(age:number,rate:number,decay:number){
  return age>0&&age<1.2?Math.exp(-decay*age)*Math.sin(rate*age):0
}

function glass(w:number,h:number,map:T.Texture,brightness:number){
  const mat=new T.MeshBasicMaterial({map})
  mat.color.setScalar(brightness)
  return new T.Mesh(new T.PlaneGeometry(w,h),mat)
}

// The driver looks through the actual roll cage, above a panel built into
// Meridian.blend. Just the display and the two reflective surfaces are live.
export class Cockpit {
  private surface=document.createElement('canvas')
  private ctx=this.surface.getContext('2d')!
  private lcd=new T.CanvasTexture(this.surface)
  private display=glass(.397,.127,this.lcd,1.28)
  private rear=new T.PerspectiveCamera(36,3.5,.21,2700)
  private reflection=new T.WebGLRenderTarget(700,200,{
    type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter
  })
  private bezel=new RoundedBoxGeometry(.219,.119,.024,2,.009)
  private trim=new T.MeshStandardMaterial({color:0x434e54,roughness:.33,metalness:.78})
  private mirrors=[-1,1].map(s=>{
    const m=glass(.196,.095,this.reflection.texture,1.08)
    const frame=new T.Mesh(this.bezel,this.trim)
    frame.position.z=-.013
    m.add(frame)
    const uv=m.geometry.attributes.uv
    for(let i=0;i<4;i++){
      // Overlap the centre of the shared rear view so a pursuing rover
      // doesn't split down the middle. Reverse each pane like real glass.
      uv.setXY(i,(s<0?.995:.554)-uv.getX(i)*.549,.04+uv.getY(i)*.92)
    }
    m.position.set(s*.731,1.5-RIDE,-.751)
    return m
  })
  private helmet:T.Mesh
  private finish:T.Material|T.Material[]
  private hidden=new T.MeshBasicMaterial({colorWrite:false,depthWrite:false})
  private hands:(T.Object3D|undefined)[]
  private wrists=[new Spring(19,13),new Spring(21,14)]
  private brace=new Spring(14,11)
  private heave=new Spring(11,7)
  private surge=new Spring(13,9)
  private headRoll=new Spring(9,7)
  private lastMirror=-1
  private lastDial=-1
  private airborne=false
  private lean=0
  private tilt=0
  private swing=0
  private glance=0
  private glanceTarget=0
  private mirrorYaw=0
  private reach=0
  private lastSpeed=0
  private active=false
  private still=false
  constructor(hero:T.Group,renderer:T.WebGLRenderer,private dustViewport={value:0},private panelLight=new T.Vector4()){
    if(!renderer.extensions.has('EXT_color_buffer_float'))this.reflection.texture.type=T.UnsignedByteType
    this.surface.width=834;this.surface.height=267
    this.ctx.scale(1.5,1.5)
    this.lcd.colorSpace=T.SRGBColorSpace
    this.lcd.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy())
    this.display.position.set(0,1.397-RIDE+.0197*Math.sin(panelAngle),-.697+.0197*Math.cos(panelAngle))
    this.display.rotation.x=-panelAngle
    this.helmet=hero.getObjectByName('HelmetRig') as T.Mesh
    this.hands=['GloveL','GloveR'].map(id=>hero.getObjectByName(id))
    this.finish=this.helmet.material
    this.display.visible=false
    for(const m of this.mirrors)m.visible=false
    hero.add(this.display,...this.mirrors)
  }
  warm(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.PerspectiveCamera){
    this.select(true)
    const target=renderer.getRenderTarget()
    renderer.setRenderTarget(this.reflection)
    renderer.clear()
    renderer.setRenderTarget(target)
    renderer.render(scene,camera)
    this.select(false)
  }
  reset(){
    this.lastMirror=this.lastDial=-1
    this.panelLight.w=0
    this.lean=this.tilt=this.swing=this.glance=this.glanceTarget=this.mirrorYaw=this.reach=this.lastSpeed=0
    this.brace.reset();this.heave.reset();this.surge.reset();this.headRoll.reset()
    for(const spring of this.wrists)spring.reset()
    for(const h of this.hands)h?.rotation.set(0,0,0)
  }
  select(active:boolean,still=false){
    if(active===this.active&&still===this.still)return false
    this.active=active;this.still=still
    // Retain the pilot's shadow even while the eye is inside the helmet.
    this.helmet.material=active?this.hidden:this.finish
    this.display.visible=active||still
    for(const m of this.mirrors)m.visible=active||still
    this.reset()
    return true
  }
  private draw(g:Encounter,pitch:number,roll:number,reduced=false){
    const p=g.player,a=g.arena,c=this.ctx
    const speed=Math.round(Math.hypot(p.vel.x,p.vel.z)*3.6)
    const label=(value:string,x:number,y:number,size:number,tint=cyan,large=false)=>{
      c.fillStyle=tint;c.textAlign='center';c.textBaseline='middle'
      c.font=large?'700 '+size+'px "Barlow Condensed"':'500 '+size+'px "IBM Plex Mono"'
      c.fillText(value,x,y)
    }
    const line=(x1:number,y1:number,x2:number,y2:number,width:number,color:string)=>{
      c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2)
      c.lineWidth=width;c.strokeStyle=color;c.stroke()
    }
    const gauge=(x:number,y:number,w:number,h:number,fraction:number,tint:string,count=10)=>{
      const step=w/count
      for(let i=0;i<count;i++){
        c.fillStyle='#1b414e';c.fillRect(x+i*step,y,step-3,h)
        c.fillStyle=tint;c.fillRect(x+i*step,y,(step-3)*clamp(fraction*count-i),h)
      }
    }
    const local=g.mode!=='private',boost=g.boosting
    const shade=c.createLinearGradient(0,0,48,178)
    shade.addColorStop(0,'#020811');shade.addColorStop(1,'#091e29')
    c.fillStyle=shade;c.fillRect(0,0,556,178)
    for(const x of [169,381])line(x,19,x,159,2,'#285967')
    label((p.speed<-.37?'−':'')+String(speed).padStart(2,'0'),84,local?53:70,local?102:116,white,true)
    label('KM/H',84,local?115:142,22)
    if(local){
      c.save()
      if(boost){c.shadowColor='#47eaff';c.shadowBlur=12}
      label('OVR',33,150,23,boost?white:g.boostCharge>.05?cyan:'#7495a4')
      gauge(61,143,99,14,g.boostCharge,boost?white:cyan,8)
      c.restore()
    }
    this.airborne=p.air>.1
    if(this.airborne){
      // Height above the local driving surface, zeroed at normal ride
      // height. Measure each hub independently as it reaches full droop.
      const height=Math.max(0,p.pos.y-g.course.h(p.x,p.s)-RIDE)
      label('AIRTIME',231,33,23)
      label(p.air.toFixed(2)+'s',329,33,39,white,true)
      label('ALTITUDE',231,83,22)
      label(height.toFixed(1)+'m',329,83,41,white,true)
      line(184,110,366,110,2,'#285967')
      label('FREEWHEEL',275,132,23,white)
      for(const [i,hub] of p.corners.entries()){
        const x=184+i*47,droop=clamp((RADIUS-RIDE-hub.y)/.122)
        c.fillStyle='#1b414e';c.fillRect(x,150,41,11)
        c.fillStyle=hub.touching?warning:cyan
        c.fillRect(x,150,41*droop,11)
      }
    }else{
      // A five-degree pitch ladder rolls with the horizon. The orange
      // datum stays bolted to the panel while the bank index moves.
      c.save()
      c.translate(275,89)
      c.beginPath();c.arc(0,0,65,0,2*Math.PI);c.clip()
      c.rotate(-roll);c.translate(0,clamp(pitch*180,-61,61))
      c.fillStyle='#153848';c.fillRect(-94,-155,188,155)
      line(-87,0,-22,0,3,cyan);line(22,0,87,0,3,cyan)
      for(let j=-7;j<=7;j++){
        if(!j)continue
        const w=j%2?10:21,y=j*Math.PI*5
        line(-w,y,w,y,2,'#80b7c5')
        if(j%2===0)for(const sign of [-1,1])line(w*sign,y,w*sign,y-Math.sign(j)*5,2,'#80b7c5')
      }
      c.restore()
      c.save();c.translate(275,89)
      for(let i=-4;i<=4;i++){
        c.save();c.rotate(i*Math.PI/18)
        line(0,-79,0,i%3?-73:-68,2.4,i?cyan:white);c.restore()
      }
      c.save();c.rotate(-roll)
      line(-5,-57,0,-64,3,white);line(0,-64,5,-57,3,white);c.restore()
      for(const i of [-1,1]){
        line(i*42,0,i*17,0,6,accent)
        line(i*17,0,0,10,6,accent)
      }
      c.restore()
      // Match the hub limits in Buggy.sync (122 mm droop, 215 mm bump).
      // Each column is read from its own rendered hub, including in a replay.
      for(const [i,tire] of p.corners.entries()){
        const x=i%2?353:182,y=i<2?24:99
        const travel=clamp((tire.y-(RADIUS-RIDE)+.122)/.337)
        c.fillStyle='#183e4b';c.fillRect(x,y,15,55)
        c.fillStyle=tire.touching?(travel>.86?warning:cyan):'#658896'
        c.fillRect(x,y+52-travel*52,15,3+travel*52)
        for(let j=1;j<5;j++)line(x,y+11*j,x+15,y+11*j,2,'#04121e')
        line(x-3,y+35,x+18,y+35,2,white)
      }
    }
    const low=g.energy<=20||!!a?.drag[0]
    const value=a?(a.carrier===0?'IN':a.carrier===1?'OUT':'—'):g.energy+'%'
    const incoming=g.warning>0||g.flash>0||g.hitFlash>0
    if(incoming){
      const urgent=g.warning<.37
      const tint=urgent?'#ff4931':'#ffac4e'
      c.save()
      if(!reduced)c.globalAlpha=.79+.21*Math.cos(g.elapsed*(urgent?21:13))
      gauge(395,9,148,8,1-clamp(g.warning/WARN),tint)
      label(g.hitFlash>0?'HIT':g.warning>0?'LOCK':'PULSE',468,34,25,tint)
      c.restore()
    }else label(a?'GATE '+(a.gateIndex?'B':'A'):'CELL',468,31,24)
    label(value,468,83,69,low?warning:white,true)
    const fraction=a?clamp(1-g.cooldown/ARENA_COOLDOWN):g.energy/100
    if(g.combo>1){
      label('×'+Math.min(8,g.combo),422,144,31,cyan)
      gauge(457,138,87,12,a?fraction:g.comboTimer/5.5,a?accent:cyan,7)
    }else gauge(396,136,148,14,fraction,low?warning:accent)
    c.fillStyle='#0309111e'
    for(let j=0;j<178;j+=4)c.fillRect(0,j,556,1)
    this.lcd.needsUpdate=true
  }
  // Attach the soft return to the instrument glass, independent of the
  // moving eye. No point-light draw or mirror-specific light is needed.
  private lightPanel(g:Encounter){
    const p=g.player
    local.copy(this.display.position).applyQuaternion(p.q).add(p.pos)
    this.panelLight.set(local.x,local.y,local.z,this.airborne?1.12:1)
  }
  private reflect(g:Encounter,renderer:T.WebGLRenderer,scene:T.Scene){
    const p=g.player,cam=this.rear
    cam.position.copy(p.pos).add(local.set(0,1.5,.25).applyQuaternion(p.q))
    cam.rotation.set(-.15-angles.x*.54,Math.PI-p.heading+this.mirrorYaw,-angles.z*.57,'YXZ')
    const target=renderer.getRenderTarget(),auto=renderer.shadowMap.autoUpdate
    const height=this.dustViewport.value
    // Reuse the last sun map. Mirrors share a single colour pass, at most
    // 24 per second, with no extra post-processing or new shadow draws.
    try{
      for(const m of this.mirrors)m.visible=false
      // The point shader sizes dust in pixels. Using the main viewport
      // here makes grains several times too large and masks a close pass.
      this.dustViewport.value=this.reflection.height
      renderer.shadowMap.autoUpdate=false
      renderer.setRenderTarget(this.reflection)
      renderer.render(scene,cam)
    }finally{
      renderer.setRenderTarget(target)
      renderer.shadowMap.autoUpdate=auto
      this.dustViewport.value=height
      for(const m of this.mirrors)m.visible=true
    }
  }
  inspect(g:Encounter,renderer:T.WebGLRenderer,scene:T.Scene){
    if(g.elapsed===this.lastDial)return
    angles.setFromQuaternion(g.player.q,'YXZ')
    this.draw(g,angles.x,angles.z)
    this.lightPanel(g)
    this.reflect(g,renderer,scene)
    this.lastDial=g.elapsed
  }
  // Capture the local ridge, the dashboard and the other rover in the
  // gold visor. Only a requested photograph pays for these six views.
  photograph(renderer:T.WebGLRenderer,scene:T.Scene,shoot:()=>HTMLCanvasElement){
    const source=this.finish
    if(!(source instanceof T.MeshStandardMaterial)||!renderer.extensions.has('EXT_color_buffer_float'))return shoot()
    const eye=this.helmet.localToWorld(new T.Vector3(0,.138,-.14))
    const auto=renderer.shadowMap.autoUpdate
    const gen=new T.PMREMGenerator(renderer)
    const coating=source.clone()
    let probe:T.WebGLRenderTarget|undefined
    try{
      this.helmet.visible=false
      renderer.shadowMap.autoUpdate=false
      probe=gen.fromScene(scene,0,.065,3200,{size:256,position:eye})
      this.helmet.visible=true
      coating.onBeforeCompile=source.onBeforeCompile
      coating.customProgramCacheKey=source.customProgramCacheKey
      coating.envMap=probe.texture;coating.envMapIntensity=1
      this.helmet.material=coating
      return shoot()
    }finally{
      this.helmet.visible=true
      this.helmet.material=source
      renderer.shadowMap.autoUpdate=auto
      coating.dispose();probe?.dispose();gen.dispose()
    }
  }
  // Each authored glove contains the lower sleeve and its own steering
  // linkage. Rotate about the elbow, leaving the upper arm attached. These
  // are absolute local angles after Rig.fittings, never additive rotations.
  private grip(g:Encounter,dt:number,throttle:number,rough:number,age:number,force:number,reduced:boolean){
    const p=g.player,t=g.elapsed+g.outro
    const brace=this.brace.step(reduced?0:g.boosting?1:clamp(throttle)*.37,dt)
    for(let i=0;i<2;i++){
      const hand=this.hands[i]
      if(!hand)continue
      const side=i?1:-1
      const steer=this.wrists[i].step(Math.tanh(1.85*p.steer),dt)
      const recoil=force*impulse(age-.04-i*.008,25-i*3,9+i)
      const vibration=rough*(.017*Math.sin(t*(56+3*i)+i)+.009*Math.sin(t*81+side))
      const flex=brace*(i?.082:.065)-recoil*(i?.26:.23)+vibration
      hand.rotation.set(-side*.395*steer+flex,side*(.044*brace+.18*flex)+.15*steer,
        -.065*steer+side*(.065*brace-.085*recoil-.65*vibration))
    }
  }
  frame(g:Encounter,dt:number,cam:T.PerspectiveCamera,renderer:T.WebGLRenderer,scene:T.Scene,reduced:boolean,scale:number,
    age:number,thrust:number,impact:number,force=0,throttle=0){
    const p=g.player,t=g.elapsed+g.outro
    angles.setFromQuaternion(p.q,'YXZ')
    const first=this.lastDial<0
    const speed=clamp(Math.abs(p.speed)/17)
    const neck=reduced?0:1
    const accel=first||dt<=0?0:clamp((p.speed-this.lastSpeed)/(dt*9),-1,1)
    this.lastSpeed=p.speed
    const pitch=angles.x,bank=angles.z
    this.tilt=first?pitch:damp(this.tilt,pitch,10,dt)
    if(first)this.headRoll.reset(bank)
    const rollLag=this.headRoll.step(bank-.032*p.yaw*neck,dt)
    this.swing=damp(this.swing,clamp(.092*p.steer+.013*p.drift,-.131,.131)*neck,5.1,dt)
    this.lean=damp(this.lean,clamp(p.drift*.004+p.yaw*.021,-.03,.03)*neck,5.4,dt)
    // Look around the forward roll hoop when the other pilot pulls alongside.
    // Shift across the seat as the view turns, keeping the instruments in reach.
    // Filter the movement twice so a moment of cover never jerks the camera.
    const other=g.rival
    let look=0,reach=0,mirror=0
    if(!reduced&&other.active&&!g.hidden){
      const dx=other.x-p.x,ds=other.s-p.s
      const distance=Math.hypot(dx,ds)
      const side=dx*Math.cos(p.heading)-ds*Math.sin(p.heading)
      const ahead=dx*Math.sin(p.heading)+ds*Math.cos(p.heading)
      const a=Math.atan2(side,ahead),arc=Math.abs(a)
      look=Math.sign(a)*smooth(.18,.61,arc)*smooth(1.78,1.23,arc)*smooth(2.7,7.2,distance)*smooth(59,25,distance)
      // The shared roof camera turns toward a close pass as it enters
      // the blind spot. Hand off to the side window as the driver turns.
      mirror=.34*Math.sign(a)*smooth(2.95,2.06,arc)*smooth(1.22,1.71,arc)*smooth(31,14,distance)
      // The forward post crosses the sightline near 52 degrees. Lean
      // forward when looking through the windscreen and ease back once
      // the target passes into the side window.
      reach=.076*Math.tanh((.91-arc)/.115)
    }
    this.glanceTarget=damp(this.glanceTarget,look,12,dt)
    this.glance=damp(this.glance,this.glanceTarget,9.1,dt)
    this.mirrorYaw=damp(this.mirrorYaw,mirror,7.5,dt)
    this.reach=damp(this.reach,reach,14,dt)
    const offset=this.glance*neck,turn=Math.abs(offset)
    const rough=neck*speed*p.ground*.25*(.42+.4*clamp(Math.abs(p.compression-1))+.42*p.shock)
    this.grip(g,dt,throttle,rough,age,force*neck,reduced)
    // Neck motion trails contact. Its first rebound peaks about 150 ms
    // after the boom's. Lift off the seat over the lip, then settle in air.
    const landing=force*neck*impulse(age-.073,14,6.2)
    const float=smooth(.015,.22,p.air)*(1-.72*smooth(.32,1.15,p.air))
    const lift=this.heave.step(neck*(.039*float-.019*p.shock),dt)
    const surge=this.surge.step(neck*(Math.min(0,accel)*.063+Math.max(0,accel)*.025+thrust*.048),dt)
    const nod=.11*landing+impact*.015
    const bump=neck*.003*Math.sin(t*2.14)+rough*.0043*Math.sin(t*46)
    cam.position.copy(p.pos).add(local.set(this.lean-(.123+this.reach*.6)*offset,
      1.816-RIDE-bump+.031*turn+lift-.84*nod,-.036-(.061+.52*this.reach)*turn-.67*nod+surge).applyQuaternion(p.q))
    // Gentle horizon compensation with a limit. When climbing a steep
    // bank or rolling, the camera must remain inside the helmet's opening.
    const up=pitch+clamp(this.tilt*.6-pitch,-.076,.076)
    const roll=bank+clamp(rollLag*.59-bank,-.12,.12)
    cam.rotation.set(up-.275-bump*.5-.082*turn+surge*.81-nod-lift*.37,-p.heading-this.swing-.266*offset,roll,'YXZ')
    cam.fov=71+speed*3.7*neck+2.35*turn+6.6*thrust+smooth(1.5,.56,cam.aspect)*22
    // Switch pages on the contact frame even between normal dial updates.
    if(first||this.airborne!==(p.air>.1)||t<this.lastDial||t-this.lastDial>=.046){
      this.draw(g,pitch,bank,reduced);this.lastDial=t
    }
    this.lightPanel(g)
    if(this.lastMirror<0||t<this.lastMirror||t-this.lastMirror>=(scale<1?.09:1/24)){
      this.reflect(g,renderer,scene);this.lastMirror=t
    }
  }
}
