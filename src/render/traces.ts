import * as T from 'three'
import { Fragments } from './fragments'
import { clamp, Course, GRAVITY, STEP, randomSequence } from '../simulation/course'
import type { Buggy } from '../simulation/buggy'
import type { Encounter, Signal } from '../simulation/encounter'
import { distantShadow, type SunAtlas } from './sun'

const dir=new T.Vector3(),tmp=new T.Vector3(),end=new T.Vector3()
const STRIPS=680
class Track {
  private points=new T.BufferAttribute(new Float32Array(STRIPS*6*3),3).setUsage(T.DynamicDrawUsage)
  private uv=new T.BufferAttribute(new Float32Array(STRIPS*6*2),2).setUsage(T.DynamicDrawUsage)
  private index=0
  private last=new T.Vector3()
  private side=new T.Vector3()
  private live=false
  private phase=0
  private pressure=0
  private flight=0
  private depth=new T.BufferAttribute(new Float32Array(STRIPS*6),1).setUsage(T.DynamicDrawUsage)
  constructor(scene:T.Scene,private course:Course,gravel:T.Texture){
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',this.points);geo.setAttribute('uv',this.uv);geo.setAttribute('bite',this.depth)
    const m=new T.ShaderMaterial({
      transparent:true,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1.3,polygonOffsetUnits:-1,
      uniforms:{map:{value:gravel}},
      vertexShader:`
        varying vec2 tread;
        varying vec2 ground;
        attribute float bite;
        varying float load;
        void main(){tread=uv;load=bite;ground=position.xz;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}
      `,
      fragmentShader:`
        uniform sampler2D map;
        varying float load;
        varying vec2 tread;
        varying vec2 ground;
        void main(){
          float grit=texture2D(map,ground*.36).r;
          float edge=abs(tread.x);
          float mask=1.-smoothstep(.59,.995,edge+(grit-.58)*.66);
          float shoe=.5+.5*cos((tread.y+edge*.82)*6.2832);
          float ridge=mix(smoothstep(.43,.86,shoe),.42,smoothstep(.17,.67,fwidth(tread.y)));
          float relief=(mix(.126,.53,ridge)+load*.29)*(.61+.77*grit)*mask;
          float rim=smoothstep(.73,.95,edge)*load*grit;
          gl_FragColor=vec4(mix(vec3(.006,.0065,.007),vec3(.178,.163,.148),rim),min(.89,relief));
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
    this.live=false;this.index=0;this.phase=this.pressure=this.flight=0
    this.points.clearUpdateRanges();this.points.addUpdateRange(0,this.points.array.length)
    this.points.array.fill(0);this.points.needsUpdate=true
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
    if(this.flight>.24)this.pressure=clamp(.3+this.flight*.43)
    this.flight=0
    // Front wheels only cut a second print on touchdown or in a long skid.
    const slip=clamp(c.slip*.15)
    this.pressure=Math.max(this.pressure,slip*.72)
    if(j<2&&this.pressure<.135){this.live=false;return}
    const d=c.center.distanceTo(this.last)
    if(this.live&&d<.104)return
    dir.set(Math.cos(c.angle),0,Math.sin(c.angle)).applyQuaternion(car.q)
      .multiplyScalar(.224+.105*this.pressure)
    if(this.live&&d<1.2){
      const old=this.phase
      this.phase+=d/.0893
      const k=this.index*6
      this.vertex(k,this.last,this.side,-1,old)
      this.vertex(k+1,this.last,this.side,1,old)
      this.vertex(k+2,c.center,dir,1,this.phase)
      this.vertex(k+3,c.center,dir,1,this.phase)
      this.vertex(k+4,c.center,dir,-1,this.phase)
      this.vertex(k+5,this.last,this.side,-1,old)
      this.pressure*=Math.exp(-d*.76)
      this.index=(this.index+1)%STRIPS
      for(const a of [this.uv,this.points,this.depth]){
        a.addUpdateRange(k*a.itemSize,6*a.itemSize)
        a.needsUpdate=true
      }
    }
    this.side.copy(dir);this.last.copy(c.center);this.live=true
  }
}
const N=17000
class Regolith {
  origins=new T.BufferAttribute(new Float32Array(N*3),3).setUsage(T.DynamicDrawUsage)
  velocity=new T.BufferAttribute(new Float32Array(N*3),3).setUsage(T.DynamicDrawUsage)
  life=new T.BufferAttribute(new Float32Array(N*4),4).setUsage(T.DynamicDrawUsage)
  time={value:0}
  viewport={value:900}
  travel={value:new T.Vector3()}
  i=0
  rand=randomSequence(345670)
  constructor(scene:T.Scene,atlas:SunAtlas){
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',this.origins);geo.setAttribute('velocity',this.velocity);geo.setAttribute('life',this.life)
    const m=new T.ShaderMaterial({
      uniforms:{...atlas.uniform,travel:this.travel,time:this.time,viewport:this.viewport,gravity:{value:GRAVITY}},
      transparent:true,depthWrite:false,
      vertexShader:`
        ${distantShadow}
        uniform float time,viewport,gravity;
        uniform vec3 travel;
        attribute vec3 velocity;
        attribute vec4 life;
        varying vec3 outColor;
        varying float opacity;
        varying vec3 axis;
        void main(){
          float age=time-life.x;
          vec3 p=position+velocity*age;
          p.y-=.5*gravity*age*age;
          vec4 v=viewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*v;
          bool spark=life.w>2.;
          float rel=age/max(.01,life.y);
          float size=life.z*viewport*projectionMatrix[1][1]/max(-2.*v.z,.001);
          vec3 dv=mat3(viewMatrix)*(velocity-travel-vec3(0.,gravity*age,0.));
          vec2 path=(dv.xy-v.xy*dv.z/v.z)*vec2(1.,-1.);
          float move=length(path)*viewport*projectionMatrix[1][1]*.004/max(-v.z,.25);
          gl_PointSize=clamp(size+move,1.,spark?28.:25.);
          axis=vec3(normalize(path+vec2(.0001)),clamp(gl_PointSize/max(size,1.2),1.,5.));
          
          opacity=min(1.,size)*smoothstep(2.36,3.71,-v.z)*(1.-smoothstep(.64,1.,rel));
          if(spark){
            outColor=life.w>3.?vec3(.6,1.9,3.9):vec3(4.,1.24,.24);
            opacity*=1.-rel;
          }else{
            float direct=.12+.88*occludedLight(p+vec3(0.,.13,0.));
            outColor=mix(vec3(.047,.049,.054),vec3(.49,.465,.442),life.w)*direct;
            opacity*=life.z>.048?.218:.9;
          }
          if(age<0.||age>life.y||life.y==0.)gl_Position=vec4(2.,2.,2.,1.);
        }`,
      fragmentShader:`
        varying vec3 outColor;
        varying float opacity;
        varying vec3 axis;
        void main(){
          vec2 coord=gl_PointCoord*2.-1.;
          coord=vec2(dot(coord,axis.xy),dot(coord,vec2(-axis.y,axis.x))*axis.z);
          float f=max(.0,1.-dot(coord,coord));
          gl_FragColor=vec4(outColor,opacity*f);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    const mesh=new T.Points(geo,m)
    mesh.frustumCulled=false;mesh.renderOrder=5;scene.add(mesh)
  }
  clear(){
    this.i=0;this.time.value=0
    this.life.array.fill(0);this.life.needsUpdate=true;this.rand=randomSequence(345670)
  }
  put(at:T.Vector3,v:T.Vector3,d:number,kind:number,duration:number){
    const i=this.i
    this.origins.setXYZ(i,at.x,at.y,at.z)
    this.velocity.setXYZ(i,v.x,v.y,v.z)
    this.life.setXYZW(i,this.time.value,duration,d,kind)
    this.i=(i+1)%N
  }
  trail(car:Buggy,factor:number){
    const rand=this.rand, speed=Math.abs(car.speed)
    if(speed<1.1||!car.active)return
    for(let j=0;j<4;j++){
      const c=car.corners[j]
      if(!c.touching||c.load<.02)continue
      const side=Math.sign(c.x)
      const slip=clamp(c.slip*.19)
      const quantity=(.34+speed*.409+slip*5.1)*factor*(j>1?1.71:.4)*(.75+.42*Math.cos(c.rotation*12)**2)
      const count=Math.floor(quantity+rand())
      for(let k=0;k<count;k++){
        const scale=rand()**1.44
        tmp.set((rand()-.35)*side*.4,-.458+scale*.177,.237+scale*.291).applyQuaternion(car.q).add(c.center)
        dir.set(side*(rand()-.11)*(2.28+slip*2.64)-car.drift*.39,
          .34+scale*(1.86+slip*.89)+rand()*.31,
          -car.speed*(.15+.56*scale)+rand()*2.5).applyQuaternion(car.q)
        const diameter=rand()<.66?.005+rand()*.023:.05+rand()*.071
        this.put(tmp,dir,diameter,rand()**1.08,clamp(dir.y*1.26+.12,.25,2.86))
      }
    }
  }
  // A fast impact cuts several narrow jets from the soil. Ejecta follow
  // separate ballistic paths. No wind or persistent smoke in vacuum.
  eject(point:T.Vector3){
    const rand=this.rand
    for(let j=0;j<16;j++){
      const theta=.6+rand()*1.85
      const yaw=(rand()-.5)*2.7
      const power=3.86+rand()*5.41
      for(let i=0;i<119;i++){
        const s=power*(.27+.7*rand())*(1+(rand()-.5)*.22)
        const a=theta+(rand()-.5)*.22,b=yaw+(rand()-.5)*.22
        dir.set(-s*Math.cos(a)*Math.cos(b)-.94,s*Math.sin(a),s*Math.cos(a)*Math.sin(b))
        const chip=rand()<.72
        this.put(point,dir,chip?.009+rand()*.037:.053+rand()*.083,
          j%3===0?rand()*.18:.03+rand()*.89,.769+rand()*1.21)
      }
    }
  }
  shower(point:T.Vector3,scale:number,spark=0,velocity?:T.Vector3){
    const rand=this.rand
    for(let i=0;i<(spark?205:1300)*scale;i++){
      const a=rand()*Math.PI*2,r=rand()**2
      const s=spark?2+r*9:2.38*r+1.79
      dir.set(Math.sin(a)*s,(spark?rand()-.37:1.62-r-rand()*.6)*s,Math.cos(a)*s)
      if(velocity)dir.addScaledVector(velocity,.37+rand()*.4)
      const d=spark?.015+rand()*.054:.013+rand()*.107
      this.put(point,dir,d,spark||rand(),spark?.13+rand()*.42:.72+rand()*1.27)
    }
  }
  sync(){
    this.origins.needsUpdate=this.velocity.needsUpdate=this.life.needsUpdate=true
  }
}
class Streak {
  core:T.Mesh;halo:T.Mesh;flash:T.Sprite
  constructor(scene:T.Scene,texture:T.Texture,cool:boolean){
    const color=cool?0x72daff:0xff511c
    const m=new T.MeshBasicMaterial({color:cool?0xd4ffff:0xffca91,transparent:true,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false})
    const tube=new T.CylinderGeometry(1,1,1,7,1,true)
    this.core=new T.Mesh(tube,m)
    this.halo=new T.Mesh(tube,new T.MeshBasicMaterial({color,transparent:true,opacity:.29,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false}))
    this.flash=new T.Sprite(new T.SpriteMaterial({color,map:texture,transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false}))
    this.core.renderOrder=this.halo.renderOrder=this.flash.renderOrder=6
    scene.add(this.core,this.halo,this.flash)
    this.show(false)
  }
  show(on:boolean){this.core.visible=this.halo.visible=this.flash.visible=on}
  plot(from:T.Vector3,to:T.Vector3,f:number){
    this.show(true)
    const tip=end.lerpVectors(from,to,f)
    this.flash.position.copy(tip);this.flash.scale.setScalar(1.04)
    const length=Math.max(.1,from.distanceTo(tip))
    const size=Math.min(length,3.65)
    dir.copy(to).sub(from).normalize()
    this.core.position.copy(tip).addScaledVector(dir,-.5*size)
    this.core.quaternion.setFromUnitVectors(tmp.set(0,1,0),dir)
    this.halo.position.copy(this.core.position)
    this.halo.quaternion.copy(this.core.quaternion)
    this.core.scale.set(.021,size,.021)
    this.halo.scale.set(.073,size,.073)
  }
}
export class Effects {
  dust:Regolith
  fragments:Fragments
  trails:Track[]
  streaks:Streak[]
  hot:T.Sprite;cold:T.Sprite;light:T.Sprite
  pulse=new T.Vector4(0,0,0,0);burst=new T.Vector4(0,0,0,0)
  constructor(scene:T.Scene,atlas:SunAtlas,course:Course,gravel:T.Texture,glow:T.Texture,kit:T.Group){
    this.dust=new Regolith(scene,atlas)
    this.fragments=new Fragments(scene,kit,course)
    this.trails=Array.from({length:8},()=>new Track(scene,course,gravel))
    this.streaks=[new Streak(scene,glow,true),new Streak(scene,glow,false)]
    const flare=(color:number)=>{
      const s=new T.Sprite(new T.SpriteMaterial({color,map:glow,transparent:true,blending:T.AdditiveBlending,toneMapped:false,depthWrite:false}))
      s.renderOrder=7;s.visible=false;scene.add(s);return s
    }
    this.hot=flare(0xff4710);this.cold=flare(0x65d8ff);this.light=flare(0xff2e06)
  }
  clear(){
    for(const t of this.trails)t.clear()
    for(const s of this.streaks)s.show(false)
    this.dust.clear();this.fragments.clear()
    this.burst.w=this.pulse.w=0
    this.hot.visible=this.cold.visible=this.light.visible=false
  }
  tick(game:Encounter,advanceLight=false){
    if(advanceLight){
      const decay=Math.exp(-12*STEP)
      this.burst.w*=decay;this.pulse.w*=decay
    }
    this.dust.time.value=game.elapsed+game.outro
    this.fragments.tick(this.dust.time.value)
    this.dust.trail(game.player,1);this.dust.trail(game.rival,1)
    if(game.stun>0&&game.rival.active&&game.outro===0){
      const r=game.rival
      tmp.set(.34,.62,1.66).applyQuaternion(r.q).add(r.pos)
      const v=this.dust.rand
      if(v()<.77)for(let j=0;j<5;j++){
        dir.set(v()*4.-2.,v()*2.6-.92,v()*3.2).addScaledVector(r.vel,.63)
        this.dust.put(tmp,dir,.015+v()*.036,3.5,.12+v()*.43)
      }
    }
    for(let j=0;j<4;j++){
      this.trails[j].tick(game.player,j);this.trails[j+4].tick(game.rival,j)
    }
  }
  event(e:Signal,g:Encounter){
    if(!e.point)return
    const p=e.point
    if(e.cue==='impact'){
      if((e.strength??0)>1){
        this.fragments.spray(p,g.elapsed,1.1)
        this.dust.eject(p)
      }else if(p.y<g.course.h(p.x,-p.z)+.5)this.fragments.spray(p,g.elapsed,.48)
      this.dust.shower(p,e.strength??1)
      this.dust.shower(p,.82,2.5)
      this.burst.set(p.x,p.y+.22,p.z,4.)
    }else if(e.cue==='hit'||e.cue==='stagger'){
      tmp.copy(p);tmp.y+=.43
      const hit=e.cue==='hit'
      this.dust.shower(tmp,1.6,hit?2.5:3.5,hit?g.player.vel:g.rival.vel)
      const v=hit?this.burst:this.pulse
      v.set(tmp.x,tmp.y,tmp.z,7.5)
    }else if((e.cue==='land'||e.cue==='bump')&&(e.strength??0)>.37){
      const actor=e.actor===1?g.rival:g.player
      for(const c of actor.corners){
        tmp.copy(c.center);tmp.y-=.38
        this.dust.shower(tmp,.43,0,actor.vel)
        this.fragments.spray(tmp,g.elapsed,.184,actor.vel)
      }
    }else if(e.cue==='fire'||e.cue==='incoming'){
      const v=e.cue==='fire'?this.pulse:this.burst
      v.set(p.x,p.y,p.z,2.3)
    }
  }
  update(g:Encounter,dt:number,height:number){
    this.dust.travel.value.copy(g.player.vel)
    this.dust.viewport.value=height
    this.dust.sync()
    for(const s of this.streaks)s.show(false)
    for(const p of g.pulses)this.streaks[p.incoming?1:0].plot(p.source,p.end,p.age/p.duration)
    this.light.visible=g.rival.active&&g.warning>0
    if(this.light.visible){
      this.light.position.copy(g.rival.pos);this.light.position.y+=1.313
      this.light.material.opacity=.86+.22*Math.sin(g.elapsed*57)
      this.light.scale.setScalar(.86+2.65*(1-g.warning))
    }
    const flare=(s:T.Sprite,v:T.Vector4)=>{
      v.w*=Math.exp(-12*dt);s.visible=v.w>.029
      if(!s.visible)return
      s.position.set(v.x,v.y,v.z);s.material.opacity=Math.min(1,v.w);s.scale.setScalar(Math.sqrt(v.w)*2.2)
    }
    flare(this.hot,this.burst);flare(this.cold,this.pulse)
  }
}
