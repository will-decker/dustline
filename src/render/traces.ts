import * as T from 'three'
import { Fragments } from './fragments'
import { clamp, type Course, GRAVITY, STEP, randomSequence, smooth } from '../simulation/course'
import { RADIUS, type Buggy } from '../simulation/buggy'
import type { Encounter, Signal } from '../simulation/encounter'
import { distantShadow, SUN, type SunAtlas } from './sun'

const dir=new T.Vector3(),tmp=new T.Vector3(),end=new T.Vector3()
const axle=new T.Vector3(),back=new T.Vector3(),patch=new T.Vector3()
const TAU=Math.PI*2, CLEATS=38, STRIPS=680

// Track strips and grains are circular buffers. Publish at most two contiguous
// spans per attribute, even after skipping thousands of steps in a replay.
function upload(a:T.BufferAttribute,head:number,written:number){
  const size=a.itemSize,n=Math.min(a.count,written)
  const start=(head+a.count-n)%a.count
  const first=Math.min(a.count-start,n)
  a.addUpdateRange(start*size,first*size)
  if(n>first)a.addUpdateRange(0,(n-first)*size)
  a.needsUpdate=true
}

class Track {
  private points=new T.BufferAttribute(new Float32Array(STRIPS*6*3),3).setUsage(T.DynamicDrawUsage)
  private uv=new T.BufferAttribute(new Float32Array(STRIPS*6*2),2).setUsage(T.DynamicDrawUsage)
  private depth=new T.BufferAttribute(new Float32Array(STRIPS*6),1).setUsage(T.DynamicDrawUsage)
  private geo=new T.BufferGeometry()
  private index=0
  private written=0
  private last=new T.Vector3()
  private side=new T.Vector3()
  private live=false
  private phase=0
  private pressure=0
  private flight=0
  constructor(scene:T.Scene,private course:Course,gravel:T.Texture,atlas:SunAtlas){
    const geo=this.geo
    geo.setAttribute('position',this.points);geo.setAttribute('uv',this.uv);geo.setAttribute('bite',this.depth)
    geo.setDrawRange(0,0)
    const m=new T.ShaderMaterial({
      transparent:true,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1.3,polygonOffsetUnits:-1,
      uniforms:{...atlas.uniform,map:{value:gravel},solar:{value:SUN}},
      vertexShader:`
        ${distantShadow}
        varying vec2 tread,ground;
        attribute float bite;
        varying float load,lit;
        void main(){
          tread=uv;load=bite;ground=position.xz;
          lit=occludedLight(position+vec3(0.,.14,0.));
          gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
        }
      `,
      fragmentShader:`
        uniform sampler2D map;
        uniform vec3 solar;
        varying float load,lit;
        varying vec2 tread,ground;
        void main(){
          float grit=texture2D(map,ground*.42).r-.56;
          float edge=abs(tread.x)+grit*.22;
          float mask=1.-smoothstep(.84,1.,edge);
          float phase=tread.y+edge*.79+grit*.19;
          float aa=min(.5,fwidth(phase));
          float shoe=abs(fract(phase)-.5);
          float groove=1.-smoothstep(.16-.35*aa,.2+.35*aa,shoe);
          float resolve=1.-smoothstep(.18,.74,aa);
          float cut=mix(.4,groove,resolve);
          float channel=1.-smoothstep(.63,.76,edge);
          float bank=smoothstep(.66,.77,edge)*(1.-smoothstep(.8,.99,edge));
          // The two banks face opposite ways. Use the track tangent in world
          // space so the bright lip swaps sides as the driver turns.
          vec2 axis=dFdx(ground)*dFdy(tread.y)-dFdy(ground)*dFdx(tread.y);
          axis*=sign(dFdx(tread.x)*dFdy(tread.y)-dFdy(tread.x)*dFdx(tread.y));
          float facing=dot(normalize(axis+vec2(1e-7)),solar.xz)*sign(tread.x);
          float shine=(bank*(.46+.42*facing)+channel*resolve*.43*
            (1.-smoothstep(.015,.09+aa*.36,abs(fract(phase)-.265))))*lit;
          float relief=channel*(.26+.46*cut+load*.24)+bank*(.35+.3*load);
          vec3 soil=mix(vec3(.0035,.004,.005),vec3(.54,.51,.47),shine*(.9+grit));
          gl_FragColor=vec4(soil,mask*min(.91,relief*(1.+grit*.53)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    })
    m.forceSinglePass=true
    const mesh=new T.Mesh(geo,m)
    mesh.frustumCulled=false;mesh.renderOrder=2;scene.add(mesh)
  }
  clear(){
    this.live=false;this.index=this.written=this.phase=this.pressure=this.flight=0
    this.geo.setDrawRange(0,0)
  }
  private vertex(i:number,center:T.Vector3,u:T.Vector3,ux:number,v:number){
    const x=center.x+u.x*ux,z=center.z+u.z*ux
    this.points.setXYZ(i,x,this.course.h(x,-z)+.008,z)
    this.uv.setXY(i,ux,v)
    this.depth.setX(i,this.pressure)
  }
  tick(car:Buggy,j:number){
    const c=car.corners[j]
    if(!c.touching||!car.active){
      this.flight=car.active?Math.max(this.flight,car.air):0
      this.live=false;this.pressure=0;return
    }
    if(this.flight>.16)this.pressure=clamp(.36+this.flight*.46)
    this.flight=0
    const slip=clamp(c.slip*.19)
    this.pressure=Math.max(this.pressure,slip*.89,clamp((c.load-5)*.044))
    if(j<2&&this.pressure<.135){this.live=false;return}
    const d=c.center.distanceTo(this.last)
    if(this.live&&d<.104)return
    dir.set(Math.cos(c.angle),0,Math.sin(c.angle)).applyQuaternion(car.q)
      .multiplyScalar(.245+.091*this.pressure)
    if(this.live&&d<1.2){
      const old=this.phase
      this.phase+=d*CLEATS/(TAU*RADIUS)
      const k=this.index*6
      this.vertex(k,this.last,this.side,-1,old)
      this.vertex(k+1,this.last,this.side,1,old)
      this.vertex(k+2,c.center,dir,1,this.phase)
      this.vertex(k+3,c.center,dir,1,this.phase)
      this.vertex(k+4,c.center,dir,-1,this.phase)
      this.vertex(k+5,this.last,this.side,-1,old)
      this.pressure*=Math.exp(-d*.49)
      this.index=(this.index+1)%STRIPS
      this.written+=6
    }
    this.side.copy(dir);this.last.copy(c.center);this.live=true
  }
  sync(){
    if(!this.written)return
    for(const a of [this.points,this.uv,this.depth])upload(a,this.index*6,this.written)
    this.geo.drawRange.count=Math.min(STRIPS*6,this.geo.drawRange.count+this.written)
    this.written=0
  }
}

// Each instance is one fan of launch velocities from a loaded tire. Soft
// angular edges let adjacent fans overlap, without stretching a strip of
// geometry between unrelated contacts as the vehicle turns or takes off.
const SHEETS=1024
function stream(){
  return new T.InstancedBufferAttribute(new Float32Array(SHEETS*4),4).setUsage(T.DynamicDrawUsage)
}
class Curtains {
  private geo=new T.InstancedBufferGeometry()
  private source=stream()
  private motion=stream()
  private tangent=stream()
  private outward=stream()
  private buffers=[this.source,this.motion,this.tangent,this.outward]
  private last=new Float32Array(8).fill(-1)
  private head=0
  private written=0
  constructor(scene:T.Scene,atlas:SunAtlas,gravel:T.Texture,time:{value:number}){
    const geo=this.geo,plane=new T.PlaneGeometry(1,1,2,6)
    geo.setIndex(plane.index)
    geo.setAttribute('position',plane.getAttribute('position'))
    geo.setAttribute('uv',plane.getAttribute('uv'))
    geo.setAttribute('origin',this.source);geo.setAttribute('motion',this.motion)
    geo.setAttribute('rolling',this.tangent);geo.setAttribute('outward',this.outward)
    geo.instanceCount=0
    const material=new T.ShaderMaterial({
      transparent:true,depthWrite:false,side:T.DoubleSide,
      uniforms:{...atlas.uniform,map:{value:gravel},time,gravity:{value:GRAVITY},solar:{value:SUN},radius:{value:RADIUS}},
      vertexShader:`
        ${distantShadow}
        uniform float time,gravity,radius;
        uniform vec3 solar;
        attribute vec4 origin,motion,rolling,outward;
        varying vec3 sheet;
        varying vec4 dust;
        void main(){
          float age=time-origin.w;
          float power=abs(rolling.w);
          gl_Position=vec4(2.,2.,2.,1.);
          if(age<0.||age>min(4.,.16+.69*power))return;
          vec3 up=cross(rolling.xyz,outward.xyz)*sign(rolling.w);
          // Negative density marks a sector of an impulsive radial fan.
          bool blast=motion.w<0.;
          float x=2.*uv.x-1.,u=uv.y,angle=blast?.13+outward.w*u:.087+.49*u;
          // Lift and reach vary together across a jet, giving the touchdown
          // a broken, fluted silhouette instead of a spherical shell.
          float speed=blast?power*(.18+.97*u):power;
          float lift=speed*sin(angle);
          float lateral=blast?speed*x*.225:.21+1.22*u+outward.w+.47*x;
          vec3 velocity=motion.xyz+up*lift+rolling.xyz*(speed*cos(angle)+(blast?.22:.79)*x)
            +outward.xyz*lateral;
          vec3 p=origin.xyz+rolling.xyz*(radius*sin(angle)+.16*x)
            +up*(radius*(1.-cos(angle)))+outward.xyz*(.1*u+.114*x);
          p+=velocity*age;
          p.y-=.5*gravity*age*age;
          vec4 v=viewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*v;
          sheet=vec3(x,u,origin.w);
          float direct=occludedLight(p+vec3(0.,.14,0.));
          float rim=pow(max(0.,dot(solar,normalize(p-cameraPosition))),5.);
          float visible=smoothstep(1.66,3.57,-v.z)*(1.-smoothstep(42.,68.,-v.z));
          float flight=.12+2.*lift/gravity;
          visible*=smoothstep(0.,.047,age)*(1.-smoothstep(.31,.98,age/flight));
          float density=visible*abs(motion.w)/(1.+(blast?3.8+24.*age:6.4)*age);
          dust=vec4(vec3(.045,.054,.066)+vec3(1.,.986,.967)*direct*(.46+.65*rim),density);
        }`,
      fragmentShader:`
        uniform sampler2D map;
        varying vec3 sheet;
        varying vec4 dust;
        void main(){
          float u=sheet.y;
          float f=1.-sheet.x*sheet.x;
          float wisps=texture2D(map,vec2(sheet.z*.22+sheet.x*.015,u*.26),1.8).r;
          float edge=smoothstep(.0,.21,u)*(1.-smoothstep(.52,1.,u));
          gl_FragColor=vec4(dust.rgb,edge*f*f*dust.a*(.37+1.05*wisps));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    material.forceSinglePass=true
    const mesh=new T.Mesh(geo,material)
    mesh.renderOrder=4;mesh.frustumCulled=false;scene.add(mesh)
  }
  clear(){
    this.head=this.written=this.geo.instanceCount=0;this.last.fill(-1)
  }
  emit(i:number,t:number,car:Buggy,at:T.Vector3,sign:number,side:number,power:number,slip:number,amount:number){
    if(t-this.last[i]<STEP*3.95)return
    this.last[i]=t
    dir.copy(car.vel).addScaledVector(axle,-car.drift*.36)
    dir.y+=clamp(-car.vel.y,-.62,2.8)*.71
    this.fan(t,at,sign,side,power,slip*1.17,amount)
  }
  landing(t:number,at:T.Vector3,velocity:T.Vector3,force:number,rand:()=>number){
    // A single compression displaces a skirt in all azimuths. Vary the
    // inherited speed by sector so the clods separate from the skirt.
    for(let j=0;j<18;j++){
      const a=TAU*(j+.6*rand())/18,x=Math.sin(a),z=Math.cos(a)
      back.set(x,0,z);axle.set(z,0,-x)
      dir.set(velocity.x,0,velocity.z).multiplyScalar(.54+.32*rand())
      this.fan(t,at,1,1,3.35+(1.58+1.27*rand())*force,.27+.54*rand(),-force*(.43+.3*rand()))
    }
  }
  // dir, back and axle hold this sector's velocity and orthogonal axes.
  private fan(t:number,at:T.Vector3,sign:number,side:number,power:number,spread:number,amount:number){
    const n=this.head
    this.source.setXYZW(n,at.x,at.y,at.z,t)
    this.motion.setXYZW(n,dir.x,dir.y,dir.z,amount)
    this.tangent.setXYZW(n,back.x*sign,back.y*sign,back.z*sign,power*side*sign)
    this.outward.setXYZW(n,axle.x*side,axle.y*side,axle.z*side,spread)
    this.head=(n+1)%SHEETS;this.written++
  }
  sync(){
    if(!this.written)return
    for(const a of this.buffers)upload(a,this.head,this.written)
    this.geo.instanceCount=Math.min(SHEETS,this.geo.instanceCount+this.written)
    this.written=0
  }
}

// life.w encodes fine sheets (<0), rock reflectance (0..1), shoulder glints
// (1.5) and incandescent material (2.5 amber, 3.5 cyan) in a single draw.
const N=49152, HOT=2.5, COLD=3.5
class Regolith {
  origins=new T.BufferAttribute(new Float32Array(N*3),3).setUsage(T.DynamicDrawUsage)
  velocity=new T.BufferAttribute(new Float32Array(N*3),3).setUsage(T.DynamicDrawUsage)
  life=new T.BufferAttribute(new Float32Array(N*4),4).setUsage(T.DynamicDrawUsage)
  time={value:0}
  viewport={value:900}
  travel={value:new T.Vector3()}
  i=0
  rand=randomSequence(345670)
  private geo=new T.BufferGeometry()
  private curtains:Curtains
  private written=0
  private lastSpeed=[0,0]
  private wheels=Array.from({length:8},()=>({patch:new T.Vector3(),grounded:false,flight:0,last:-1}))
  constructor(scene:T.Scene,atlas:SunAtlas,private course:Course,private fragments:Fragments,
              pulse:T.Vector4,burst:T.Vector4,gravel:T.Texture){
    this.curtains=new Curtains(scene,atlas,gravel,this.time)
    const geo=this.geo
    geo.setAttribute('position',this.origins);geo.setAttribute('velocity',this.velocity);geo.setAttribute('life',this.life)
    geo.setDrawRange(0,0)
    const m=new T.ShaderMaterial({
      uniforms:{...atlas.uniform,travel:this.travel,time:this.time,viewport:this.viewport,gravity:{value:GRAVITY},
        solar:{value:SUN},pulse:{value:pulse},burst:{value:burst}},
      transparent:true,depthWrite:false,
      vertexShader:`
        ${distantShadow}
        uniform float time,viewport,gravity;
        uniform vec3 travel,solar;
        uniform vec4 pulse,burst;
        attribute vec3 velocity;
        attribute vec4 life;
        varying vec4 color;
        varying vec3 axis;
        varying float kind;
        void main(){
          float age=time-life.x;
          gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;
          if(age<0.||age>=life.y)return;
          vec3 p=position+velocity*age;
          p.y-=.5*gravity*age*age;
          vec4 v=viewMatrix*vec4(p,1.);
          float depth=-v.z;
          if(depth<1.55||depth>115.)return;
          gl_Position=projectionMatrix*v;
          kind=life.w;
          bool spark=kind>2.,fine=kind<0.;
          float rel=age/life.y;
          float pixels=.5*viewport*projectionMatrix[1][1]/depth;
          float size=life.z*pixels;
          vec3 dv=mat3(viewMatrix)*(velocity-travel-vec3(0.,gravity*age,0.));
          vec2 path=(dv.xy-v.xy*dv.z/v.z)*vec2(1.,-1.);
          float move=length(path)*pixels*(spark?.021:(fine?.037:.011));
          float width=max(spark?1.65:1.,size);
          gl_PointSize=clamp(width+move,1.,spark?55.:(fine?44.:29.));
          axis=vec3(normalize(path+vec2(.0001)),clamp(gl_PointSize/width,1.,spark?15.:7.));
          float visibility=smoothstep(1.55,3.42,depth)*(1.-smoothstep(74.,115.,depth));
          if(spark){
            vec3 tint=kind>3.?vec3(.12,2.6,6.7):vec3(7.1,1.46,.105);
            color=vec4(tint,visibility*(1.-smoothstep(.08,1.,rel))*(.55+.45*min(1.,size)));
          }else{
            float direct=occludedLight(p+vec3(0.,.12,0.));
            float forward=pow(max(0.,dot(normalize(p-cameraPosition),solar)),6.);
            float luma=abs(kind);
            float rim=.33+.82*forward;
            vec3 soil=vec3(.031,.038,.05)+direct*vec3(1.,.981,.95)*
              (fine?(.108+rim*luma):(.022+.65*luma*luma+forward*.38));
            vec3 a=p-pulse.xyz,b=p-burst.xyz;
            soil+=vec3(.15,.42,.75)*pulse.w/(1.+dot(a,a))+vec3(.83,.205,.04)*burst.w/(1.+dot(b,b));
            float density=fine?.065:.84;
            if(kind>1.)soil+=vec3(.64,.48,.26)*(1.-rel);
            color=vec4(soil,visibility*min(1.,size)*density*(1.-smoothstep(.71,1.,rel)));
          }
        }`,
      fragmentShader:`
        varying vec4 color;
        varying vec3 axis;
        varying float kind;
        void main(){
          vec2 q=gl_PointCoord*2.-1.;
          vec2 p=vec2(dot(q,axis.xy),dot(q,vec2(-axis.y,axis.x))*axis.z);
          float r2=dot(p,p);
          if(r2>1.)discard;
          float f=1.-r2;
          vec3 rgb=color.rgb;
          if(kind<0.)f=f*f*(.85+.15*p.x);
          else if(kind>2.){
            float head=smoothstep(-.83,.61,p.x);
            f*=.28+.96*head;
            rgb+=vec3(3.6,3.65,3.7)*head*smoothstep(.44,.87,f);
          }else{
            f=1.-smoothstep(.33,.99,r2);
            rgb*=.78+.32*p.y;
          }
          gl_FragColor=vec4(rgb,min(1.,color.a*f));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    const mesh=new T.Points(geo,m)
    mesh.frustumCulled=false;mesh.renderOrder=5;scene.add(mesh)
  }
  clear(){
    this.i=this.written=this.time.value=0;this.geo.setDrawRange(0,0)
    this.curtains.clear();this.lastSpeed.fill(0);this.rand=randomSequence(345670)
    for(const w of this.wheels){w.grounded=false;w.flight=0;w.last=-1}
  }
  put(at:T.Vector3,v:T.Vector3,d:number,kind:number,duration:number){
    const i=this.i
    this.origins.setXYZ(i,at.x,at.y,at.z)
    this.velocity.setXYZ(i,v.x,v.y,v.z)
    this.life.setXYZW(i,this.time.value,duration,d,kind)
    this.i=(i+1)%N;this.written++
  }
  sync(){
    this.curtains.sync()
    if(!this.written)return
    for(const a of [this.origins,this.velocity,this.life])upload(a,this.i,this.written)
    this.geo.drawRange.count=Math.min(N,this.geo.drawRange.count+this.written)
    this.written=0
  }
  trail(car:Buggy,factor:number,actor=0){
    const rand=this.rand,speed=Math.abs(car.speed)
    const drive=clamp((speed-this.lastSpeed[actor])/(STEP*6))
    this.lastSpeed[actor]=car.active?speed:0
    const fast=smooth(2,17,speed)
    for(let j=0;j<4;j++){
      const i=actor*4+j,c=car.corners[j],w=this.wheels[i]
      if(!car.active){w.grounded=false;w.flight=0;continue}
      if(!c.touching){
        if(w.grounded&&speed>7&&this.time.value-w.last>.16){
          this.shower(w.patch,.083,0,car.vel)
          w.last=this.time.value
        }
        w.grounded=false;w.flight+=STEP
        continue
      }
      w.patch.copy(c.center);w.patch.y=this.course.h(w.patch.x,-w.patch.z)+.035
      if(w.flight>.13)this.compress(car,actor,j,clamp(w.flight*.38+car.landing*.28,.23,1.6))
      w.grounded=true;w.flight=0
      if(c.load<.02||speed<.45&&c.slip<.65)continue
      const rear=j>=2,side=Math.sign(c.x),slip=clamp(c.slip*.19)
      const ca=Math.cos(c.angle),sa=Math.sin(c.angle)
      axle.set(ca,0,sa).applyQuaternion(car.q)
      back.set(-sa,0,ca).applyQuaternion(car.q)
      const rolling=(car.speed-car.yaw*c.x)*ca+(car.drift-car.yaw*c.z)*sa
      const sign=rolling<0?-1:1
      const lug=.5+.5*Math.cos(c.rotation*CLEATS)
      const load=.72+.28*clamp(c.load/GRAVITY)+.42*clamp((c.load-3)*.09)
      const intensity=clamp(speed/9+.62*slip)
      const count=Math.floor((4+fast*15+drive*6+slip*11)*intensity*factor*
        (rear?1.3:.5)*load*(.8+.39*lug)+rand())
      const power=(1.08+fast*2.61+drive*1.19+slip*1.44)*(rear?1:.76)*(.97+.06*lug)
      this.curtains.emit(i,this.time.value,car,w.patch,sign,side,power,slip,
        (rear?.41:.17)*intensity*load*(.63+.37*fast+.33*drive+.48*slip))
      // Eject tangentially from the trailing quadrant of the steered wheel.
      // Grains share the lug's release angle and inherit chassis translation.
      // From release onward there is only gravity, including during a turn.
      for(let k=0;k<count;k++){
        const fine=rand()<.68
        const fan=rand(),angle=.176+.364*fan+(fine?.024:.093)*rand()
        const sin=Math.sin(angle),cos=Math.cos(angle)
        const shoulder=(rand()-.42)*.336
        const speedOut=power*(fine?.95+rand()*.105:.71+rand()*.77)
        const lift=speedOut*sin
        const spray=side*(.35+fan*1.01+shoulder*1.64+rand()*(fine?.28:1.25)+slip*1.24)
        tmp.copy(w.patch).addScaledVector(axle,side*shoulder)
          .addScaledVector(back,sign*(RADIUS*sin+rand()*.081))
          .addScaledVector(car.up,RADIUS*(1-cos))
        dir.copy(car.vel).addScaledVector(back,sign*speedOut*cos)
          .addScaledVector(axle,spray-(car.drift-car.yaw*c.z)*.36).addScaledVector(car.up,lift)
        // Suspension heave must not fire a sheet into the ground on landing.
        dir.y+=clamp(-car.vel.y,-.62,2.8)*.71
        const time=clamp(2*lift/GRAVITY+.14,.24,3.64)
        if(fine)this.put(tmp,dir,.047+rand()*.066,-(.23+.76*fan),time)
        else{
          const glint=shoulder>.116&&(fast>.84||slip>.57)&&rand()<.13
          this.put(tmp,dir,.006+rand()**2*.029,glint?1.5:rand(),glint?.19+rand()*.2:time)
        }
      }
      if(rand()<factor*intensity*(fast*.012+slip*.132)*(rear?1:.51)){
        dir.copy(car.vel).addScaledVector(back,sign*power*(.79+rand()*.72))
          .addScaledVector(axle,side*(.48+rand()*2.4)).addScaledVector(car.up,.79+rand()*1.42)
        this.fragments.kick(w.patch,this.time.value,dir)
      }
    }
  }
  compress(car:Buggy,actor:number,j:number,force:number){
    const c=car.corners[j],w=this.wheels[actor*4+j]
    if(!c.touching||!car.active||this.time.value-w.last<.12)return
    w.last=this.time.value
    patch.copy(c.center);patch.y=this.course.h(patch.x,-patch.z)+.043
    if(force>.48)this.curtains.landing(this.time.value,patch,car.vel,force,this.rand)
    this.shower(patch,.13+force*.31,0,car.vel)
    this.fragments.spray(patch,this.time.value,.032+.16*force,car.vel)
  }
  bounce(p:T.Vector3,v:T.Vector3,size:number){
    const rand=this.rand
    for(let i=0;i<5+size*70;i++){
      dir.set(rand()-.5,.16+.42*rand(),rand()-.5).addScaledVector(v,.23)
      this.put(p,dir,.046+rand()*.059,-rand(),.24+.35*rand())
    }
  }
  // Correlated jets form a fluted ejecta curtain. Stray hot droplets and
  // the underlying radial skirt share the same point buffer and clock.
  eject(point:T.Vector3){
    const rand=this.rand
    for(let j=0;j<19;j++){
      const azimuth=(j+rand())*TAU/19,elevation=.52+rand()*.95
      const power=3.1+rand()*5.4
      for(let i=0;i<87;i++){
        const s=power*(.17+.83*rand()),a=elevation+(rand()-.5)*.16,b=azimuth+(rand()-.5)*.17
        const horizontal=s*Math.cos(a)
        dir.set(horizontal*Math.cos(b),s*Math.sin(a),horizontal*Math.sin(b))
        const fine=rand()<.44
        this.put(point,dir,fine?.057+rand()*.097:.009+rand()*.039,fine?-rand():rand(),.96+rand()*1.6)
      }
    }
  }
  shower(point:T.Vector3,scale:number,spark=0,velocity?:T.Vector3){
    const rand=this.rand
    for(let i=0;i<(spark?246:1090)*scale;i++){
      const a=rand()*TAU,r=rand()**1.85
      const s=spark?1.72+r*12.7:(1.15+r*3.25)*(velocity?1+.77*scale:1)
      const lift=spark?(rand()-(velocity?.34:.03))*s:.37+rand()*(2.45-r)*(.51+Math.min(1,scale))
      dir.set(Math.sin(a)*s,lift,Math.cos(a)*s)
      if(velocity){
        const carry=spark?.63+rand()*.38:.23+rand()*.55
        dir.x+=velocity.x*carry;dir.z+=velocity.z*carry
        if(spark)dir.y+=velocity.y*carry
      }
      const fine=!spark&&rand()<.56
      const d=spark?.013+rand()*.036:fine?.061+rand()*.098:.009+rand()*.035
      this.put(point,dir,d,spark||(fine?-rand():rand()),spark?.12+rand()*.54:Math.min(2.8,2*lift/GRAVITY+.1))
    }
  }
  ions(game:Encounter){
    const rand=this.rand
    for(const p of game.pulses){
      if(!p.age)continue
      const count=Math.ceil(4*p.source.distanceTo(p.end)*STEP/p.duration)
      for(let i=0;i<count;i++){
        tmp.lerpVectors(p.source,p.end,clamp((p.age-rand()*STEP)/p.duration))
        dir.set((rand()-.5)*3.7,(rand()-.34)*3.7,(rand()-.5)*3.7)
        this.put(tmp,dir,.011+.024*rand(),p.incoming?HOT:COLD,.052+rand()*.18)
      }
    }
  }
}

function flare(scene:T.Scene,texture:T.Texture,color:number){
  const s=new T.Sprite(new T.SpriteMaterial({color,map:texture,transparent:true,
    blending:T.AdditiveBlending,toneMapped:false,depthWrite:false}))
  s.renderOrder=7;s.visible=false;scene.add(s);return s
}

// Screen-facing ribbons avoid tube end caps and preserve a narrow core at
// range. Both strands advance in world metres as the leading edge travels.
class Streak {
  core:T.Mesh;halo:T.Mesh;flash:T.Sprite
  private tint={value:new T.Color()}
  private phase={value:0}
  constructor(scene:T.Scene,texture:T.Texture,private cool:boolean){
    const plane=new T.PlaneGeometry()
    const ribbon=(core:boolean)=>{
      const m=new T.ShaderMaterial({
        transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,toneMapped:false,
        uniforms:{tint:this.tint,phase:this.phase,inner:{value:core}},
        vertexShader:`
          varying vec2 strand;
          varying float meters;
          void main(){
            vec3 d=modelViewMatrix[1].xyz;
            vec3 p=modelViewMatrix[3].xyz+position.y*d;
            vec2 along=d.xy*(-p.z)+p.xy*d.z;
            vec2 normal2=normalize(vec2(-along.y,along.x)+vec2(.00001));
            p.xy+=normal2*position.x*length(modelMatrix[0].xyz)*max(1.,-p.z*.042);
            gl_Position=projectionMatrix*vec4(p,1.);
            strand=vec2(uv.x*2.-1.,uv.y);
            meters=length(d)*(uv.y-1.);
          }`,
        fragmentShader:`
          uniform vec3 tint;
          uniform float phase;
          uniform bool inner;
          varying vec2 strand;
          varying float meters;
          void main(){
            float x=strand.x;
            float edge=smoothstep(0.,.19,strand.y)*(1.-smoothstep(.973,1.,strand.y));
            float wave=meters*4.45+phase+.31*sin(meters*2.+phase*.4);
            float envelope=edge*(.29+.71*strand.y);
            vec3 energy;
            if(inner){
              float w=1.-smoothstep(.14,.94,abs(x));
              energy=(vec3(3.15)+tint)*w*(.89+.11*sin(wave*3.));
            }else{
              float offset=sin(wave)*(.38+.076*sin(7.*meters+phase))*(1.-smoothstep(-.69,0.,meters));
              vec2 widths=abs(vec2(x-offset,x+offset));
              vec2 coils=1.-smoothstep(vec2(.009),vec2(.092),widths);
              float braid=dot(coils,vec2(.5)+vec2(.29,-.29)*cos(wave));
              energy=tint*(braid*1.06+exp(-x*x*6.)*.19+exp(-x*x*42.)*.54);
            }
            gl_FragColor=vec4(energy,envelope);
            #include <colorspace_fragment>
          }`
      })
      m.forceSinglePass=true
      const mesh=new T.Mesh(plane,m)
      mesh.renderOrder=6;mesh.frustumCulled=false;scene.add(mesh)
      return mesh
    }
    this.core=ribbon(true);this.halo=ribbon(false)
    this.flash=flare(scene,texture,0xffffff)
    this.show(false)
  }
  show(on:boolean){this.core.visible=this.halo.visible=this.flash.visible=on}
  plot(from:T.Vector3,to:T.Vector3,f:number,cool=this.cool){
    this.show(true)
    const tip=end.lerpVectors(from,to,clamp(f))
    const length=Math.max(.01,from.distanceTo(tip)),size=Math.min(length,10.4)
    this.phase.value=length*2.65
    if(cool)this.tint.value.setRGB(.028,1.19,3.23)
    else this.tint.value.setRGB(3.25,.53,.067)
    this.flash.material.color.copy(this.tint.value)
    this.flash.position.copy(tip);this.flash.scale.setScalar(1.52)
    dir.copy(to).sub(from).normalize()
    this.core.position.copy(tip).addScaledVector(dir,-.5*size)
    this.core.quaternion.setFromUnitVectors(tmp.set(0,1,0),dir)
    this.halo.position.copy(this.core.position)
    this.halo.quaternion.copy(this.core.quaternion)
    this.core.scale.set(.083,size,.083)
    this.halo.scale.set(.69,size,.69)
  }
}

// Conform a small patch to the actual height field once, at contact. The
// fast annular wave dies away first, leaving a fractured, cooling burn lip.
class Scorch {
  private surface:T.Mesh<T.PlaneGeometry,T.ShaderMaterial>
  private birth={value:-20}
  private power={value:1}
  constructor(scene:T.Scene,private course:Course,map:T.Texture,time:{value:number}){
    const geo=new T.PlaneGeometry(8,8,24,24).rotateX(-Math.PI/2)
    const positions=geo.getAttribute('position') as T.BufferAttribute
    positions.setUsage(T.DynamicDrawUsage)
    const material=new T.ShaderMaterial({
      uniforms:{map:{value:map},time,birth:this.birth,power:this.power},
      transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1.5,polygonOffsetUnits:-2,
      vertexShader:`
        varying vec2 local;
        void main(){
          local=position.xz;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        varying vec2 local;
        uniform sampler2D map;
        uniform float time,birth,power;
        void main(){
          float t=max(0.,time-birth);
          float radius=length(local);
          float grit=texture2D(map,local*.29).r;
          float lumps=texture2D(map,local*.067).r;
          float r=radius/power+(lumps-.55)*.29+(grit-.55)*.14;
          float edge=1.-smoothstep(.008,.112,abs(r-.72));
          float charred=1.-smoothstep(.62,1.19,r);
          float wave=1.-pow(1.-min(1.,t*1.61),2.);
          float front=abs(radius-(.15+3.54*wave));
          float ring=(1.-smoothstep(.015,.18,front))*(1.-wave);
          float heat=exp(-1.52*t)*edge*(.63+1.61*grit);
          float alpha=max(charred*(.72+.21*grit)*(1.-smoothstep(7.,11.,t)),ring);
          vec3 rgb=vec3(.006,.005,.005)+heat*vec3(5.8,1.03,.12)+ring*vec3(4.3,2.57,1.13);
          gl_FragColor=vec4(rgb,alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    const mesh=this.surface=new T.Mesh(geo,material)
    mesh.renderOrder=3;mesh.frustumCulled=false
    geo.setDrawRange(0,0)
    scene.add(mesh)
  }
  clear(){this.birth.value=-20;this.surface.visible=false}
  update(t:number){this.surface.visible=t-this.birth.value<11}
  mark(p:T.Vector3,t:number,strength:number){
    this.birth.value=t;this.power.value=.79+.27*strength
    const geo=this.surface.geometry,a=geo.attributes.position
    this.surface.position.set(p.x,0,p.z)
    for(let i=0;i<a.count;i++)a.setY(i,this.course.h(p.x+a.getX(i),-p.z-a.getZ(i))+.023)
    a.needsUpdate=true;geo.setDrawRange(0,Infinity);this.surface.visible=true
  }
}

// The cage is rigid, but the endpoints on the wheels follow each suspension
// hub. Derive the branching pattern from simulation time for repeatable seeks.
class Discharge {
  private points=new T.BufferAttribute(new Float32Array(6*11*6),3).setUsage(T.DynamicDrawUsage)
  private arcs:T.LineSegments<T.BufferGeometry,T.LineBasicMaterial>
  private from=new T.Vector3()
  private to=new T.Vector3()
  constructor(scene:T.Scene,cool:boolean){
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',this.points);geo.setDrawRange(0,0)
    const m=new T.LineBasicMaterial({transparent:true,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false})
    if(cool)m.color.setRGB(1.1,4.1,8.2)
    else m.color.setRGB(7.5,2.4,.46)
    this.arcs=new T.LineSegments(geo,m)
    this.arcs.renderOrder=6;this.arcs.frustumCulled=false;scene.add(this.arcs)
  }
  clear(){this.arcs.visible=false}
  update(car:Buggy,t:number,remaining:number){
    const arcs=this.arcs
    if(!car.active||remaining<=0){this.clear();return}
    arcs.visible=true;arcs.position.copy(car.pos);arcs.quaternion.copy(car.q)
    const frame=Math.floor(t*24),rand=randomSequence((frame+1)*126133)
    arcs.material.opacity=smooth(0,.14,remaining)*(.56+.41*rand())
    let n=0
    for(let i=0;i<6;i++){
      if(i<4&&i!==frame%4&&rand()<.37)continue
      const c=car.corners[i%4],sign=Math.sign(c.x)
      if(i<4){
        this.from.set(sign*.56,.97+rand()*.32,c.z*.43)
        this.to.set(c.x+sign*.17,c.y+rand()*.4,c.z+.32)
      }else{
        this.from.set(sign*.72,.49,1.44)
        this.to.set(i===4?.51:-.51,1.23,.47)
      }
      tmp.copy(this.from)
      for(let j=1;j<=11;j++){
        this.points.setXYZ(n++,tmp.x,tmp.y,tmp.z)
        const u=j/11,envelope=Math.sin(Math.PI*u)
        tmp.lerpVectors(this.from,this.to,u)
        tmp.x+=((rand()-.5)*.29+(i<4?sign*.31:0))*envelope
        tmp.y+=((rand()-.5)*.31+.21)*envelope
        tmp.z+=((rand()-.5)*.28+.18)*envelope
        this.points.setXYZ(n++,tmp.x,tmp.y,tmp.z)
      }
    }
    arcs.geometry.setDrawRange(0,n);this.points.needsUpdate=true
  }
}

export class Effects {
  dust:Regolith
  fragments:Fragments
  trails:Track[]
  streaks:Streak[]
  hot:T.Sprite;cold:T.Sprite;light:T.Sprite
  pulse=new T.Vector4(0,0,0,0);burst=new T.Vector4(0,0,0,0)
  private burns:Scorch[]
  private burnIndex=0
  private arcs:Discharge[]
  private muzzle:T.Sprite[]
  constructor(scene:T.Scene,atlas:SunAtlas,private course:Course,gravel:T.Texture,glow:T.Texture,kit:T.Group){
    this.fragments=new Fragments(scene,kit,course,(p,v,size)=>this.dust.bounce(p,v,size))
    this.dust=new Regolith(scene,atlas,course,this.fragments,this.pulse,this.burst,gravel)
    this.trails=Array.from({length:8},()=>new Track(scene,course,gravel,atlas))
    this.streaks=Array.from({length:6},(_,i)=>new Streak(scene,glow,i%2===0))
    this.burns=Array.from({length:6},()=>new Scorch(scene,course,gravel,this.dust.time))
    this.arcs=[new Discharge(scene,false),new Discharge(scene,true)]
    this.muzzle=[flare(scene,glow,0x84f6ff),flare(scene,glow,0xff7a32)]
    this.hot=flare(scene,glow,0xff4710);this.cold=flare(scene,glow,0x65d8ff);this.light=flare(scene,glow,0xff2e06)
  }
  clear(){
    for(const t of this.trails)t.clear()
    for(const s of this.streaks)s.show(false)
    for(const b of this.burns)b.clear()
    for(const a of this.arcs)a.clear()
    for(const s of this.muzzle)s.visible=false
    this.dust.clear();this.fragments.clear()
    this.burnIndex=this.burst.w=this.pulse.w=0
    this.hot.visible=this.cold.visible=this.light.visible=false
  }
  tick(game:Encounter,advanceLight=false){
    if(advanceLight){
      const decay=Math.exp(-12*STEP)
      this.burst.w*=decay;this.pulse.w*=decay
    }
    this.dust.time.value=game.elapsed+game.outro
    this.fragments.tick(this.dust.time.value,false)
    this.dust.trail(game.player,1);this.dust.trail(game.rival,1,1)
    this.dust.ions(game)
    if(game.stun>0&&game.rival.active&&game.outro===0){
      const r=game.rival,rand=this.dust.rand
      const c=r.corners[Math.floor(rand()*4)]
      tmp.set(c.x,.29+rand()*.58,c.z).applyQuaternion(r.q).add(r.pos)
      for(let j=0;j<4;j++){
        dir.set(rand()*5-2.5,rand()*3.6-.84,rand()*4.6-1.3).addScaledVector(r.vel,.68)
        this.dust.put(tmp,dir,.014+rand()*.029,COLD,.12+rand()*.4)
      }
    }
    for(let j=0;j<4;j++){
      this.trails[j].tick(game.player,j);this.trails[j+4].tick(game.rival,j)
    }
  }
  event(e:Signal,g:Encounter){
    if(!e.point)return
    const p=e.point,strength=e.strength??1,t=g.elapsed+g.outro
    this.dust.time.value=t
    if(e.cue==='impact'){
      const floor=this.course.h(p.x,-p.z)
      if(p.y<floor+.52){
        patch.set(p.x,floor+.055,p.z)
        this.fragments.spray(patch,t,.88*strength)
        this.dust.eject(patch);this.dust.shower(patch,strength)
        this.burns[this.burnIndex++%this.burns.length].mark(patch,t,strength)
      }else patch.copy(p)
      this.dust.shower(patch,1.18,HOT)
      this.burst.set(patch.x,patch.y+.26,patch.z,7.8)
    }else if(e.cue==='hit'||e.cue==='stagger'){
      const hit=e.cue==='hit',actor=hit?g.player:g.rival
      tmp.copy(p);tmp.y+=.49
      this.dust.shower(tmp,1.34+.32*strength,hit?HOT:COLD,actor.vel)
      this.dust.shower(tmp,.31,hit?COLD:HOT,actor.vel)
      const v=hit?this.burst:this.pulse
      v.set(tmp.x,tmp.y,tmp.z,8.1)
    }else if(e.cue==='land'||e.cue==='bump'){
      const actor=e.actor===1?1:0
      for(let j=0;j<4;j++)this.dust.compress(actor?g.rival:g.player,actor,j,strength)
    }else if(e.cue==='fire'||e.cue==='incoming'){
      const fire=e.cue==='fire',v=fire?this.pulse:this.burst
      v.set(p.x,p.y,p.z,3.25)
      this.dust.shower(p,.115,fire?COLD:HOT,fire?g.player.vel:g.rival.vel)
    }
  }
  update(g:Encounter,dt:number,height:number){
    const t=this.dust.time.value
    this.dust.travel.value.copy(g.player.vel)
    this.dust.viewport.value=height
    this.dust.sync();this.fragments.sync()
    for(const track of this.trails)track.sync()
    for(const b of this.burns)b.update(t)
    this.arcs[0].update(g.player,t,g.arena?.drag[0]??g.hitFlash*.61)
    this.arcs[1].update(g.rival,t,g.outro?0:g.stun)
    let i=0
    for(const p of g.pulses){
      if(i===this.streaks.length)break
      this.streaks[i++].plot(p.source,p.end,p.age/p.duration,!p.incoming)
    }
    for(;i<this.streaks.length;i++)this.streaks[i].show(false)
    for(let j=0;j<2;j++){
      const s=this.muzzle[j],actor=j?g.rival:g.player
      const intensity=clamp((j?g.flash:g.fireFlash)*7.5)
      s.visible=actor.active&&intensity>0
      if(!s.visible)continue
      if(g.arena)s.position.set(-.41,1.09,.22)
      else if(j)s.position.set(0,1.23,0)
      else s.position.set(-.44,1.18,.44)
      s.position.applyQuaternion(actor.q).add(actor.pos)
      s.material.opacity=intensity*2.47
      s.scale.set(1.63+5.1*intensity,.19+.24*intensity,1)
    }
    this.light.visible=g.rival.active&&g.warning>0
    if(this.light.visible){
      this.light.position.copy(g.rival.pos);this.light.position.y+=1.313
      this.light.material.opacity=.86+.22*Math.sin(g.elapsed*57)
      this.light.scale.setScalar(.86+2.65*(1-g.warning))
    }
    const flash=(s:T.Sprite,v:T.Vector4)=>{
      v.w*=Math.exp(-12*dt);s.visible=v.w>.029
      if(!s.visible)return
      s.position.set(v.x,v.y,v.z);s.material.opacity=Math.min(1.4,v.w);s.scale.setScalar(Math.sqrt(v.w)*2.2)
    }
    flash(this.hot,this.burst);flash(this.cold,this.pulse)
  }
}
