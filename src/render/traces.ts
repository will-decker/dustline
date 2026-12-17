import * as T from 'three'
import { Fragments, pilotClearance } from './fragments'
import { clamp, type Course, GRAVITY, STEP, mix, randomSequence, smooth } from '../simulation/course'
import { RADIUS, RIDE, type Buggy } from '../simulation/buggy'
import type { Encounter, Signal } from '../simulation/encounter'
import { distantShadow, SUN, type SunAtlas } from './sun'
import { surveyMap, surveySampling } from './terrain'

// The geology atlas includes the fixed set, but deliberately excludes both
// vehicles. Read the renderer's current PCF texture as well. One hardware
// comparison per grain is enough at the local shadow camera's texel density.
const sunlight=`
  ${distantShadow}
  #if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF) && NUM_DIR_LIGHT_SHADOWS > 0
    uniform highp sampler2DShadow directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
    uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
  #endif
  float sunAt(vec3 world){
    float key=occludedLight(world+vec3(0.,.091,0.));
    #if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF) && NUM_DIR_LIGHT_SHADOWS > 0
      vec3 q=(directionalShadowMatrix[0]*vec4(world+vec3(0.,.016,0.),1.)).xyz;
      if(all(greaterThan(q,vec3(0.)))&&all(lessThan(q,vec3(1.))))
        key=min(key,texture(directionalShadowMap[0],q-vec3(0.,0.,.000051)));
    #endif
    return smoothstep(.12,.91,key);
  }`

function surfaceUniforms(atlas:SunAtlas,course:Course){
  return {...T.UniformsUtils.clone(T.UniformsLib.lights),...atlas.uniform,
    solar:{value:SUN},survey:{value:surveyMap(course)}}
}

// The same ground bounce and reflected running lights reach both powder
// and grit. Fall off from the rear axles, including in a gantry's umbra.
const reflectedLight=`
  uniform vec3 rearA,rearB;
  uniform vec4 pulse;
  vec3 bounceAt(vec3 p){
    vec3 a=p-rearA,b=p-rearB;
    float nearAxle=1./(1.+.13*min(dot(a,a),dot(b,b)));
    return vec3(.85,.935,1.)*(.036+.118*nearAxle);
  }
  vec3 dischargeAt(vec3 p){
    vec3 d=p-pulse.xyz;
    return vec3(.075,.39,.91)*pulse.w/(1.+2.*dot(d,d));
  }`

const dir=new T.Vector3(),tmp=new T.Vector3(),end=new T.Vector3()
const axle=new T.Vector3(),back=new T.Vector3(),patch=new T.Vector3()
const worldUp=new T.Vector3(0,1,0)
const slope=new T.Vector3(),carry=new T.Vector3(),wheelAxis=new T.Vector3(),rollingAxis=new T.Vector3()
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

// Cross sections run from untouched ground over each displaced shoulder to
// the tyre bed. Keep the original terrain under the bed, so no holes open in
// the collision mesh. Only the positive part of the profile moves vertices.
const section=[-1.1,-.94,-.78,-.56,0,.56,.78,.94,1.1]
const ROW=section.length, VERTICES=2*ROW, INDICES=(ROW-1)*6
const stripIndices=new T.BufferAttribute(new Uint16Array(STRIPS*INDICES),1)
for(let i=0;i<STRIPS;i++)for(let j=0;j<ROW-1;j++){
  const a=i*VERTICES+j,b=a+ROW
  stripIndices.set([a,b,a+1,b,b+1,a+1],i*INDICES+j*6)
}

// Sample both shoulders independently, in metres. The front and rear tyres
// encounter the same pocket of loose soil, even after reversing over it.
function grain(x:number,z:number){
  let h=Math.imul(x,0x1f1f1f1f)^Math.imul(z,0x54a76547)
  h=Math.imul(h^(h>>>16),0x7feb352d)
  return (h^(h>>>15))/2147483648
}
function pocket(x:number,z:number){
  const i=Math.floor(x),j=Math.floor(z),a=smooth(0,1,x-i),b=smooth(0,1,z-j)
  return mix(mix(grain(i,j),grain(i+1,j),a),mix(grain(i,j+1),grain(i+1,j+1),a),b)
}
function lateralSlip(car:Buggy,j:number){
  const c=car.corners[j]
  return car.drift-car.yaw*c.z-car.speed*c.angle
}

// Match the suspension solver's 9 cm height samples. Build a tangent frame
// at the contact patch so a banked wheel throws dust along its own slope.
function wheelFrame(car:Buggy,j:number){
  const c=car.corners[j],{x,z}=c.center,course=car.course
  slope.set(course.h(x-.09,-z)-course.h(x+.09,-z),.18,course.h(x,-z+.09)-course.h(x,-z-.09)).normalize()
  wheelAxis.set(Math.cos(c.angle),0,Math.sin(c.angle)).applyQuaternion(car.q).projectOnPlane(slope).normalize()
  rollingAxis.crossVectors(wheelAxis,slope)
  carry.copy(car.vel).projectOnPlane(slope)
}

class Track {
  private points=new T.BufferAttribute(new Float32Array(STRIPS*VERTICES*3),3).setUsage(T.DynamicDrawUsage)
  private uv=new T.BufferAttribute(new Float32Array(STRIPS*VERTICES*2),2).setUsage(T.DynamicDrawUsage)
  private profile=new T.BufferAttribute(new Float32Array(STRIPS*VERTICES*4),4).setUsage(T.DynamicDrawUsage)
  private geo=new T.BufferGeometry()
  private index=0
  private written=0
  private last=new T.Vector3()
  private side=new T.Vector3()
  private imprint=new T.Vector3()
  private live=false
  private phase=0
  private pressure=0
  private flight=0
  constructor(scene:T.Scene,private course:Course,gravel:T.Texture,atlas:SunAtlas,pulse:T.Vector4){
    const geo=this.geo
    geo.setIndex(stripIndices)
    geo.setAttribute('position',this.points);geo.setAttribute('uv',this.uv);geo.setAttribute('profile',this.profile)
    geo.setDrawRange(0,0)
    const m=new T.ShaderMaterial({
      transparent:true,depthWrite:false,depthTest:true,side:T.DoubleSide,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,lights:true,
      uniforms:{...surfaceUniforms(atlas,course),map:{value:gravel},pulse:{value:pulse}},
      vertexShader:`
        ${surveySampling}
        uniform sampler2D map;
        attribute vec4 profile;
        varying vec3 ground,contact;
        varying vec2 tread;
        varying float lip,soil,breakup,slump;
        void main(){
          ground=position;tread=uv;contact=profile.xyz;
          vec2 xs=vec2(ground.x,-ground.z);
          float stone=textureLod(survey,surveyUV(xs),0.).b;
          float bed=textureLod(map,xs*.032,3.).r;
          breakup=clamp((textureLod(map,xs*.017,3.6).r-.598)*4.8,-1.,1.);
          soil=(1.-smoothstep(.04,.68,stone))*smoothstep(.31,.55,bed);
          slump=smoothstep(.24,.78,profile.w-.31*breakup+.73*(.6-bed));
          float push=1.+.62*profile.z*uv.x;
          lip=min(.074,soil*push*(.004+.032*profile.x+.018*profile.y)*(1.-.78*slump)
            *clamp(1.+4.9*(bed-.6)+.43*breakup,.12,1.62));
          vec3 p=ground;
          p.y+=lip*(1.-smoothstep(.02,.24+.08*slump,abs(abs(uv.x)-.78)));
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        }
      `,
      fragmentShader:`
        ${sunlight}
        uniform sampler2D map;
        uniform vec3 solar;
        uniform vec4 pulse;
        varying vec3 ground,contact;
        varying vec2 tread;
        varying float lip,soil,breakup,slump;
        void main(){
          vec2 xs=vec2(ground.x,-ground.z);
          float coarse=texture2D(map,xs*.044,1.2).r;
          float grit=texture2D(map,xs*.236).r-.61;
          // Sample the same pebble field as the terrain. A hard inclusion
          // splits a chevron and the displaced bank slumps back into the rut.
          vec2 f=xs+.122*sin(xs.yx*.48)+.135*sin(xs*.24+.23*xs.yx);
          float blend=.5+.35*sin(xs.x*.53+xs.y*.16)+.15*sin(xs.y*.46);
          float pebbles=mix(texture2D(map,f/13.3).r,texture2D(map,f/8.9+.22).r,blend);
          float skip=1.-smoothstep(.26,.52,pebbles);
          float crumbled=soil*smoothstep(.24,.54,coarse)*(.93+.07*breakup)*(1.-.94*skip);
          float load=contact.x,skid=contact.y;
          float edge=abs(tread.x)+.35*(coarse-.61)+.18*grit+.091*breakup+.063*slump;
          float mask=1.-smoothstep(.84,1.075,edge);
          float bed=1.-smoothstep(.49-.086*slump,.767,edge);
          float ridge=(edge-.78)/(.112+.038*skid+.026*breakup+.067*slump);
          float bank=exp(-ridge*ridge);
          // 38 herringbone shoes on a .54 m wheel, swept 0.36 radians.
          // Filter the cleats before taking their gradient. Under shear the
          // impression broadens into a scrape on the loaded shoulder.
          float phase=tread.y+abs(tread.x)*1.09+tread.x*contact.z*.57;
          float aa=fwidth(phase);
          float resolve=(1.-smoothstep(.18,.72,aa))*(1.-.89*skid)*(1.-.77*slump);
          float wave=6.283185*(phase+grit*(.093+.14*skid)+.082*breakup+.11*(coarse-.6));
          float tooth=.48*clamp(1.36*cos(wave)+.38*(pebbles-.6),-1.,1.);
          float cut=.52+tooth*resolve;
          float trench=(.004+.022*load+.011*skid)*crumbled*(1.-.54*slump);
          float lug=(.004+.014*load)*crumbled*bed*clamp(.99+1.67*(pebbles-.6),.24,1.26);
          float base=bank*lip-bed*trench-lug*.52+grit*(.00083+.0036*bank);
          float relief=base-lug*tooth*resolve;
          // Transform the height differential into the local tangent plane
          // in metres. The same normal works uphill, in reverse and in turns.
          vec3 dx=dFdx(ground),dy=dFdy(ground);
          vec3 n=normalize(cross(dx,dy));
          if(n.y<0.)n=-n;
          vec3 tx=cross(dy,n),ty=cross(n,dx);
          float det=dot(dx,tx);
          // Apply the pixel footprint after differentiation. Taking a
          // derivative of fwidth itself would be undefined on some GPUs.
          float sx=dFdx(base)-resolve*dFdx(lug*tooth);
          float sy=dFdy(base)-resolve*dFdy(lug*tooth);
          vec3 gradient=(tx*sx+ty*sy)*sign(det)/max(1e-9,abs(det));
          vec3 bermNormal=normalize(n-gradient);
          float incidence=max(0.,dot(bermNormal,solar));
          float lit=sunAt(ground+vec3(0.,max(0.,relief),0.));
          // A raised up-sun bank also casts a short shadow into the trough.
          vec3 axis=(tx*dFdx(tread.x)+ty*dFdy(tread.x))*sign(det);
          float crossSun=dot(solar,normalize(axis+vec3(1e-10)));
          float run=max(0.,.78-sign(crossSun)*tread.x)*(.266+.054*skid);
          float shade=smoothstep(-.005,.008,(lip-relief)*abs(crossSun)-run*max(.04,dot(n,solar)));
          float occlusion=(1.-.77*shade*bed)*(1.-bed*(.07+.18*load+.25*cut));
          float detail=clamp(.98+1.54*grit+1.05*(coarse-.61),.27,1.43);
          // The sky side of a raised lip remains lighter than the compacted
          // trough even with the direct sun blocked. Retain the cleat relief.
          float fill=(1.-lit)*(.41+bank*(1.22+.86*load)+.74*incidence);
          vec3 bounce=vec3(.008,.010,.013)*(1.+fill)*(1.-bed*(.24+.37*cut));
          vec3 key=vec3(.79,.765,.71)*incidence*lit*occlusion;
          vec3 source=pulse.xyz-ground;
          float range2=dot(source,source);
          float facing=max(0.,dot(bermNormal,source)*inversesqrt(.001+range2));
          key+=vec3(.19,.63,1.)*pulse.w*(.25+facing)*(1.-.46*bed*cut)/(1.+range2);
          float alpha=mask*crumbled*clamp(.2+.86*load+.23*bank+.14*skid-.13*slump,.0,.96);
          gl_FragColor=vec4((bounce+key)*detail,alpha);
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
  private row(i:number,center:T.Vector3,side:T.Vector3,phase:number,profile:T.Vector3){
    let spread=0,collapse=0,sign=0
    for(const u of section){
      if(u&&sign!==Math.sign(u)){
        sign=Math.sign(u)
        const a=center.x+.78*sign*side.x,b=center.z+.78*sign*side.z
        const soft=pocket(a*2.43,b*2.43),clot=pocket(a*8.1+11,b*8.1-13)
        collapse=soft*.81-clot*.43
        spread=sign*(.137*soft+.113*clot)+profile.z*.083
      }
      const offset=u+spread*smooth(.12,.91,Math.abs(u))
      const x=center.x+side.x*offset,z=center.z+side.z*offset
      this.points.setXYZ(i,x,this.course.h(x,-z)+.005,z)
      this.uv.setXY(i,u,phase)
      this.profile.setXYZW(i++,profile.x,profile.y,profile.z,u===0?0:collapse)
    }
  }
  tick(car:Buggy,j:number){
    const c=car.corners[j]
    if(!c.touching||!car.active){
      this.flight=car.active?this.flight+STEP:0
      this.live=false;this.pressure=0;return
    }
    const d=c.center.distanceTo(this.last)
    const lateral=lateralSlip(car,j),braking=Math.max(0,c.slip-Math.abs(lateral))
    const skid=clamp(.19*Math.abs(lateral)+.145*braking+.62*Math.abs(c.angle))
    const shear=clamp(lateral*.28+c.angle,-1,1)
    if(this.flight>0)this.pressure=clamp(.245*c.impact+this.flight*.22+Math.max(0,-car.vel.y)*.08)
    this.flight=0
    this.pressure=Math.max(this.pressure,clamp((c.load-GRAVITY)*.066),.82*skid)
    if(this.live&&d<.092)return
    const cruise=smooth(9,22,Math.abs(car.speed))*(1.-skid)
    const bite=clamp((j<2?.22:.39)*clamp(c.load/GRAVITY)*(1.-.24*cruise)+this.pressure*.81)
    const width=.252+.056*skid+.047*bite
    dir.set(Math.cos(c.angle),0,Math.sin(c.angle)).applyQuaternion(car.q).multiplyScalar(width)
    tmp.set(bite,skid,shear)
    const phase=-c.rotation*CLEATS/TAU
    if(this.live&&d<1.2){
      const k=this.index*VERTICES
      this.row(k,this.last,this.side,this.phase,this.imprint)
      this.row(k+ROW,c.center,dir,phase,tmp)
      this.pressure*=Math.exp(-d*.79)
      this.index=(this.index+1)%STRIPS;this.written+=VERTICES
    }
    this.phase=phase;this.imprint.copy(tmp)
    this.side.copy(dir);this.last.copy(c.center);this.live=true
  }
  sync(){
    if(!this.written)return
    for(const a of [this.points,this.uv,this.profile])upload(a,this.index*VERTICES,this.written)
    this.geo.drawRange.count=Math.min(STRIPS*INDICES,this.geo.drawRange.count+this.written/VERTICES*INDICES)
    this.written=0
  }
}

// Each instance samples a narrow range of launch angles. Both its edges
// and the individual grains below follow the same gravity-only flight.
const SHEETS=768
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
  constructor(scene:T.Scene,atlas:SunAtlas,course:Course,gravel:T.Texture,time:{value:number},
              rear:T.Vector3[],pulse:T.Vector4,helmetFrame:{value:T.Matrix4}){
    const geo=this.geo,plane=new T.PlaneGeometry(1,1,3,7)
    geo.setIndex(plane.index)
    geo.setAttribute('position',plane.getAttribute('position'))
    geo.setAttribute('uv',plane.getAttribute('uv'))
    geo.setAttribute('origin',this.source);geo.setAttribute('motion',this.motion)
    geo.setAttribute('rolling',this.tangent);geo.setAttribute('outward',this.outward)
    geo.instanceCount=0
    const material=new T.ShaderMaterial({
      transparent:true,depthWrite:false,depthTest:true,side:T.DoubleSide,lights:true,
      uniforms:{...surfaceUniforms(atlas,course),map:{value:gravel},time,gravity:{value:GRAVITY},radius:{value:RADIUS},
        rearA:{value:rear[0]},rearB:{value:rear[1]},pulse:{value:pulse},helmetFrame},
      vertexShader:`
        ${sunlight}
        ${reflectedLight}
        ${pilotClearance}
        ${surveySampling}
        uniform float time,gravity,radius;
        uniform vec3 solar;
        attribute vec4 origin,motion,rolling,outward;
        varying vec3 sheet;
        varying vec4 dust;
        void main(){
          float age=time-origin.w;
          float power=abs(rolling.w);
          gl_Position=vec4(2.,2.,2.,1.);
          if(age<0.||age>min(4.,.16+.7*power))return;
          vec3 up=cross(rolling.xyz,outward.xyz)*sign(rolling.w);
          bool blast=motion.w<0.;
          float rake=clamp(outward.w-.24,-.65,1.42);
          float x=2.*uv.x-1.,u=uv.y,angle=blast?.095+outward.w*u:.091+(.518+.163*rake)*u;
          float speed=blast?power*(.24+.82*u):power*(.85+.21*u);
          float lift=speed*sin(angle);
          float lateral=blast?speed*x*.21:.235+1.19*u+outward.w+(.57+.21*rake)*x;
          vec3 velocity=motion.xyz+up*lift+rolling.xyz*(speed*cos(angle)+(blast?.18:.72)*x)
            +outward.xyz*lateral;
          vec3 p=origin.xyz+outward.xyz*(.076*u+.156*x);
          if(!blast)p+=rolling.xyz*(radius*sin(angle)+.106*x)+up*radius*(1.-cos(angle));
          p+=velocity*age;
          p.y-=.5*gravity*age*age;
          vec4 v=viewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*v;
          sheet=vec3(x,u,origin.w+dot(origin.xz,vec2(.318,.073)));
          float direct=sunAt(p);
          float rim=pow(max(0.,dot(solar,normalize(p-cameraPosition))),5.);
          float visible=smoothstep(1.83,3.48,-v.z)*(1.-smoothstep(42.,68.,-v.z));
          visible*=clearPilot(v.xyz,viewMatrix);
          float clearance=p.y-bedrock(surveyUV(vec2(p.x,-p.z)));
          float flight=.09+2.*lift/gravity;
          visible*=smoothstep(-.015,.046,clearance)*smoothstep(0.,.025,age)*(1.-smoothstep(.59,1.,age/flight));
          float density=visible*abs(motion.w)/(1.+(blast?3.3+16.*age:3.74+2.*age)*age);
          vec3 soil=mix(bounceAt(p),vec3(.393,.381,.364)*(.94+.6*rim),direct)*(.68+.46*u);
          dust=vec4(soil+dischargeAt(p)*.43,density);
        }`,
      fragmentShader:`
        uniform sampler2D map;
        varying vec3 sheet;
        varying vec4 dust;
        void main(){
          float u=sheet.y;
          float f=1.-sheet.x*sheet.x;
          // Break up the sheet in launch coordinates, so every filament
          // keeps its own trajectory without drifting or boiling in place.
          float grains=texture2D(map,vec2(sheet.z*.41+sheet.x*.063,u*.143),.9).r;
          float strands=texture2D(map,vec2(sheet.x*.018+sheet.z*.074,u*.109+sheet.z*.024),1.).r;
          float edge=smoothstep(.0,.11,u)*(1.-smoothstep(.55,1.,u));
          float gaps=smoothstep(.52,.69,.42*grains+.58*strands);
          gl_FragColor=vec4(dust.rgb,edge*f*f*dust.a*(.19+1.47*gaps));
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
  emit(i:number,t:number,at:T.Vector3,sign:number,side:number,power:number,slip:number,lateral:number,amount:number){
    if(t-this.last[i]<STEP*2.95)return
    this.last[i]=t
    dir.copy(carry).multiplyScalar(i%4>=2?.97:.87).addScaledVector(axle,-lateral*.34)
    this.fan(t,at,sign,side,power,slip*.76,amount)
  }
  // dir, back and axle hold this sector's velocity and orthogonal axes.
  fan(t:number,at:T.Vector3,sign:number,side:number,power:number,spread:number,amount:number){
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

// life.w is signed reflectance. Fine grains and chips share one draw, but
// only hot material in the separate spark pass is allowed to emit light.
const N=49152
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
  private boost=[0,0]
  private rear=[new T.Vector3(),new T.Vector3()]
  private wheels=Array.from({length:8},()=>({patch:new T.Vector3(),grounded:false,flight:0,hub:0,last:-1,rake:0}))
  constructor(scene:T.Scene,atlas:SunAtlas,private course:Course,private fragments:Fragments,
              pulse:T.Vector4,burst:T.Vector4,gravel:T.Texture){
    this.curtains=new Curtains(scene,atlas,course,gravel,this.time,this.rear,pulse,fragments.helmetFrame)
    const geo=this.geo
    geo.setAttribute('position',this.origins);geo.setAttribute('velocity',this.velocity);geo.setAttribute('life',this.life)
    geo.setDrawRange(0,0)
    const m=new T.ShaderMaterial({
      uniforms:{...surfaceUniforms(atlas,course),travel:this.travel,time:this.time,viewport:this.viewport,helmetFrame:fragments.helmetFrame,
        gravity:{value:GRAVITY},pulse:{value:pulse},burst:{value:burst},rearA:{value:this.rear[0]},rearB:{value:this.rear[1]}},
      transparent:true,depthTest:true,depthWrite:false,lights:true,
      vertexShader:`
        ${sunlight}
        ${reflectedLight}
        ${pilotClearance}
        ${surveySampling}
        uniform float time,viewport,gravity;
        uniform vec3 travel,solar;
        uniform vec4 burst;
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
          if(depth<1.55||depth>115.||p.y<bedrock(surveyUV(vec2(p.x,-p.z)))-.026)return;
          gl_Position=projectionMatrix*v;
          kind=life.w;
          bool fine=kind<0.;
          float rel=age/life.y;
          float pixels=.5*viewport*projectionMatrix[1][1]/depth;
          float size=life.z*pixels;
          vec3 dv=mat3(viewMatrix)*(velocity-travel-vec3(0.,gravity*age,0.));
          vec2 path=(dv.xy-v.xy*dv.z/v.z)*vec2(1.,-1.);
          float move=length(path)*pixels*(fine?.012:.0038);
          // A near-lens grain sweeps out a narrow exposure. Limit its
          // angular width independently of the distance it travels.
          float resolution=clamp(viewport/900.,.86,1.64);
          float width=clamp(size,1.,(fine?9.4:3.74)*resolution);
          gl_PointSize=min(width+move,(fine?16.:7.6)*resolution);
          axis=vec3(normalize(path+vec2(.0001)),gl_PointSize/width);
          float visibility=smoothstep(1.83,4.42,depth)*(1.-smoothstep(74.,115.,depth));
          visibility*=clearPilot(v.xyz,viewMatrix);
          float direct=sunAt(p);
          float forward=pow(max(0.,dot(normalize(p-cameraPosition),solar)),6.);
          float albedo=abs(kind);
          // Integrate the fines as a soft veil. Basalt grains have a dark
          // core even when a sunny face crosses a black cast shadow.
          float luma=fine?.13+.098*albedo+.068*forward:.026+.092*albedo*albedo;
          vec3 soil=mix(bounceAt(p)*(fine?.87:.127),vec3(1.,.977,.948)*luma,direct);
          vec3 b=p-burst.xyz;
          soil+=(fine?.32:.09)*(dischargeAt(p)+vec3(.57,.19,.04)*burst.w/(1.+4.*dot(b,b)));
          float density=(fine?(kind< -1.?.16:.089):.89)*min(1.,size)*inversesqrt(axis.z);
          color=vec4(soil,visibility*density*(1.-smoothstep(.79,1.,rel)));
        }`,
      fragmentShader:`
        varying vec4 color;
        varying vec3 axis;
        varying float kind;
        void main(){
          vec2 q=gl_PointCoord*2.-1.;
          vec2 p=vec2(dot(q,axis.xy),dot(q,vec2(-axis.y,axis.x))*axis.z);
          float r=max(abs(p.x)*.83+abs(p.y)*.52,abs(p.y-.17*p.x));
          if(r>1.)discard;
          float coverage=kind<0.?pow(max(0.,1.-dot(p,p)),2.):1.-smoothstep(.57,1.,r);
          float facet=kind<0.?1.:.56+.73*smoothstep(.11,.36,-p.y-.36*p.x);
          gl_FragColor=vec4(color.rgb*facet,color.a*coverage);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    const mesh=new T.Points(geo,m)
    mesh.frustumCulled=false;mesh.renderOrder=5;scene.add(mesh)
  }
  clear(){
    this.i=this.written=this.time.value=0;this.geo.setDrawRange(0,0)
    this.curtains.clear();this.lastSpeed.fill(0);this.boost.fill(0);this.rand=randomSequence(345670)
    for(const w of this.wheels){w.grounded=false;w.flight=w.rake=0;w.last=-1}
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
  trail(car:Buggy,factor:number,actor=0,damagedSide=0){
    const rand=this.rand,speed=Math.abs(car.speed)
    // Ramp both commanded torque and its acceleration term on the physics
    // clock. Otherwise ignition would still step up the launch velocity.
    const pedal=this.boost[actor]=car.active?clamp(this.boost[actor]+STEP*(car.boosting?1/.45:-1/.23)):0
    const thrust=smooth(0,1,pedal)
    const drive=clamp((speed-this.lastSpeed[actor])/(STEP*6))*(car.boosting?thrust:1)
    this.lastSpeed[actor]=car.active?speed:0
    if(car.active)this.rear[actor].lerpVectors(car.corners[2].center,car.corners[3].center,.5)
    else this.rear[actor].set(0,200,0)
    const fast=smooth(2,17,speed)
    for(let j=0;j<4;j++){
      const i=actor*4+j,c=car.corners[j],w=this.wheels[i]
      if(!car.active){w.grounded=false;w.flight=0;continue}
      if(!c.touching){
        w.grounded=false;w.flight+=STEP;w.hub=c.y
        continue
      }
      w.patch.copy(c.center);w.patch.y=this.course.h(w.patch.x,-w.patch.z)+.022
      // Land is a chassis cue, fired at the first contact only. Latch each
      // corner independently, even when several physics ticks share a frame.
      if(!w.grounded&&w.flight>0){
        // Live impact is the corner's closing speed relative to the road.
        // Recorded poses carry hub travel and load instead of this impulse.
        const compression=clamp((c.y-w.hub)/STEP,0,6)
        const impact=c.impact||compression
        const force=clamp(.046+.249*impact+.056*compression+.026*c.load+.14*clamp(w.flight),.05,1.82)
        this.compress(car,actor,j,force)
      }
      w.grounded=true;w.flight=0;w.hub=c.y
      if(c.load<.02||speed<.45&&c.slip<.65)continue
      wheelFrame(car,j)
      const rear=j>=2,side=Math.sign(c.x),lateral=lateralSlip(car,j)
      const snag=rear&&side===damagedSide?(.5+.5*Math.cos(this.time.value*21))**2:0
      const slip=clamp(c.slip*.19+.68*snag),boost=rear?thrust:0
      const ca=Math.cos(c.angle),sa=Math.sin(c.angle)
      axle.copy(wheelAxis);back.copy(rollingAxis)
      const rolling=(car.speed-car.yaw*c.x)*ca+(car.drift-car.yaw*c.z)*sa
      const sign=rolling<0?-1:1
      const lug=.5+.5*Math.cos(c.rotation*CLEATS)
      // A second, lower sheet follows the rise in wheel load as the spring
      // compresses. Bias the loaded shoulder without mirroring the other jet.
      const crush=smooth(2.3,14,c.load)*(1-smooth(.065,.24+.059*w.rake,this.time.value-w.last))
      const curl=crush*w.rake
      const soil=pocket(w.patch.x*1.41,w.patch.z*1.41)
      const sideLoad=clamp(.115*side*lateral-.93*axle.y*side+.135*soil+.44*curl,-.42,.48)
      const load=(.58+.42*clamp(c.load/GRAVITY)+.41*clamp((c.load-3)*.09)+.33*crush)*(1+sideLoad)
      const intensity=clamp(speed/9+.62*slip)
      const count=Math.floor((4+fast*15+drive*4+slip*9+boost*7)*intensity*factor*
        (rear?1.3:.5)*load*(.72+.53*lug)+rand())
      const power=(1.08+fast*2.76+drive*.61+slip*1.06+boost*1.24+snag*.68+.82*crush)
        *(rear?1:.76)*(.92+.16*lug+.4*sideLoad)
      this.curtains.emit(i,this.time.value,w.patch,sign,side,power,slip+.41*snag+sideLoad+.49*crush+.69*curl,lateral,
        (rear?.363:.138)*intensity*load*(.71+.29*fast+.16*drive+.32*slip+.16*boost+.42*snag))
      // Grains peel off the trailing quadrant, with just a fraction of
      // chassis velocity. After leaving the cleat only gravity acts on them.
      for(let k=0;k<count;k++){
        const fine=rand()<.69
        const fan=rand(),angle=(fine?.113+.478*fan:.23+.55*fan)+.037*lug+.029*rand()+.21*curl*fan
        const sin=Math.sin(angle),cos=Math.cos(angle)
        const shoulder=(rand()-.45)*.324
        const speedOut=power*(fine?.84+rand()*.22:.73+rand()*.44)
        const lift=speedOut*sin
        const spray=side*(.27+fan*1.23+shoulder*1.32+rand()*(fine?.4:1.02)+slip*1.13+sideLoad+.67*crush)
        tmp.copy(w.patch).addScaledVector(axle,side*shoulder)
          .addScaledVector(back,sign*(RADIUS*sin+rand()*.051))
          .addScaledVector(slope,RADIUS*(1-cos))
        // Powder stays close to the contact fan. Coarser clods separate
        // above and outside it with less inherited forward momentum.
        const inherit=(rear?.88:.81)+.065*fan+.091*rand()-(fine?0:.12)
        dir.copy(carry).multiplyScalar(inherit).addScaledVector(back,sign*speedOut*cos)
          .addScaledVector(axle,spray-lateral*.29).addScaledVector(slope,lift)
        const time=clamp(2*lift/GRAVITY+.11,.18,3.7)
        if(fine)this.put(tmp,dir,.033+rand()*.031,-(.24+.76*fan),time)
        else this.put(tmp,dir,.007+rand()**2*.019,rand(),time)
      }
      if(rand()<factor*intensity*load*(fast*.024+slip*.108+boost*.068+snag*.081+.136*crush)*(rear?1:.47)){
        tmp.copy(w.patch).addScaledVector(axle,side*(.159+rand()*.068)).addScaledVector(back,sign*.18)
        tmp.y=this.course.h(tmp.x,-tmp.z)+.028
        dir.copy(carry).multiplyScalar(.81).addScaledVector(back,sign*power*(.64+rand()*.53))
          .addScaledVector(axle,side*(.53+rand()*1.89+slip*.93+sideLoad)-.31*lateral)
          .addScaledVector(slope,.54+rand()*1.53+.59*crush)
        this.fragments.kick(tmp,this.time.value,dir,Math.max(slip,boost,crush))
      }
    }
  }
  compress(car:Buggy,actor:number,j:number,force:number){
    const c=car.corners[j],w=this.wheels[actor*4+j],t=this.time.value,rand=this.rand
    if(!c.touching||!car.active||t-w.last<.075)return
    w.last=t
    wheelFrame(car,j)
    patch.copy(c.center);patch.y=this.course.h(patch.x,-patch.z)+.024
    const side=Math.sign(c.x),sign=car.speed<0?-1:1,lateral=lateralSlip(car,j)
    const bias=clamp(side*(.14*lateral-1.75*wheelAxis.y),-.31,.36)
    const loose=pocket(patch.x*1.78,patch.z*1.78)
    // Retain the footprint and which face of the cleat met the soil. The
    // spring continues to empty that pocket after the first contact tick.
    w.rake=clamp(.82*pocket(patch.x*.78,patch.z*.78)+.36*Math.sin(c.rotation*CLEATS)+bias,-.82,.93)
    const impulse=clamp(force*(1+.26*loose+.19*w.rake+bias),.05,1.94)
    const count=Math.floor(1.9+impulse*(2.58+1.36*rand())+rand())
    const axis=.52+.51*rand()+.25*loose+.22*w.rake+bias
    const cone=.51+.42*rand()+.17*clamp(c.slip*.23)
    const steep=.27+.23*rand()+.1*impulse+.11*w.rake
    for(let k=0;k<count;k++){
      const u=2*(k+rand())/count-1,a=clamp(axis+cone*u,-.28,1.89)
      back.copy(rollingAxis).multiplyScalar(sign*Math.cos(a)).addScaledVector(wheelAxis,side*Math.sin(a))
      axle.crossVectors(slope,back)
      const lobe=impulse*(1.13-.48*u*u)*(.69+.57*rand())
      const power=(1.81+2.69*impulse)*(.72+.55*rand()),rise=steep*(.58+.74*rand())
      dir.copy(carry).multiplyScalar(.34+.36*rand()).addScaledVector(wheelAxis,-.28*lateral)
      this.curtains.fan(t,patch,1,1,power,rise,-lobe*(.24+.18*rand()))
      this.fragments.touchdown(patch,t,carry,back,axle,slope,power,lobe)
      const grains=Math.ceil(8+49*lobe)
      for(let m=0;m<grains;m++){
        const fine=rand()<.63,f=rand(),speed=power*(.19+.91*f),angle=.096+rise*f
        const lift=speed*Math.sin(angle)*(fine?1:1.29)
        tmp.copy(patch).addScaledVector(axle,(rand()-.44)*.23).addScaledVector(back,.16*rand())
        dir.copy(carry).multiplyScalar(.32+.47*rand()).addScaledVector(wheelAxis,-.28*lateral)
          .addScaledVector(back,speed*Math.cos(angle)).addScaledVector(axle,(rand()-.5)*speed*.42)
          .addScaledVector(slope,lift)
        this.put(tmp,dir,fine?.023+.036*rand():.007+.02*rand(),fine?-rand():rand(),Math.min(3.8,.09+2*lift/GRAVITY))
      }
    }
  }
  bounce(p:T.Vector3,v:T.Vector3,size:number,impact:number,up:T.Vector3){
    const rand=this.rand,energy=clamp(size*impact*5)
    // A skipping clod releases a small downrange fan of fines and grit.
    for(let i=0;i<6+energy*17;i++){
      const mist=i%4!==0,spread=.54+energy*.94
      dir.set((rand()-.5)*spread,0,(rand()-.5)*spread).projectOnPlane(up)
        .addScaledVector(v,.09+rand()*.21).addScaledVector(up,.09+rand()*(.24+.46*energy))
      this.put(p,dir,mist?.041+rand()*.055:.008+rand()*.01,mist?-1.12:rand(),.18+rand()*.32)
    }
  }
  eject(point:T.Vector3){
    const rand=this.rand
    for(let j=0;j<19;j++){
      const azimuth=(j+rand())*TAU/19,elevation=.52+rand()*.95
      const power=3.1+rand()*5.4
      for(let i=0;i<87;i++){
        const s=power*(.17+.83*rand()),a=elevation+(rand()-.5)*.16,b=azimuth+(rand()-.5)*.17
        const horizontal=s*Math.cos(a)
        dir.set(horizontal*Math.cos(b),s*Math.sin(a),horizontal*Math.sin(b))
        const fine=rand()<.51
        this.put(point,dir,fine?.022+rand()*.036:.007+rand()*.023,fine?-rand():rand(),.96+rand()*1.6)
      }
    }
  }
}

// Thin, tapered exposures of hot metal. Only these few hundred grains need
// CPU collision tests. Fast particles skip off the slope and cool on contact.
const SPARKS=384
class Sparks {
  private pool=Array.from({length:SPARKS},()=>({
    p:new T.Vector3(),v:new T.Vector3(),born:0,last:0,life:0,heat:0,width:0,skips:0
  }))
  private index=0
  private count=0
  private geo=new T.InstancedBufferGeometry()
  private origin=new T.InstancedBufferAttribute(new Float32Array(SPARKS*3),3).setUsage(T.DynamicDrawUsage)
  private velocity=new T.InstancedBufferAttribute(new Float32Array(SPARKS*3),3).setUsage(T.DynamicDrawUsage)
  private flare=new T.InstancedBufferAttribute(new Float32Array(SPARKS*3),3).setUsage(T.DynamicDrawUsage)
  private mesh:T.Mesh
  private normal=new T.Vector3()
  rand=randomSequence(941741)
  constructor(scene:T.Scene,private course:Course,dust:Regolith,helmetFrame:{value:T.Matrix4}){
    const geo=this.geo,plane=new T.PlaneGeometry()
    geo.setIndex(plane.index)
    geo.setAttribute('position',plane.getAttribute('position'))
    geo.setAttribute('uv',plane.getAttribute('uv'))
    geo.setAttribute('origin',this.origin);geo.setAttribute('velocity',this.velocity);geo.setAttribute('flare',this.flare)
    geo.instanceCount=0
    const material=new T.ShaderMaterial({
      depthTest:true,depthWrite:false,transparent:true,blending:T.AdditiveBlending,side:T.DoubleSide,
      uniforms:{travel:dust.travel,viewport:dust.viewport,helmetFrame},
      vertexShader:`
        ${pilotClearance}
        uniform float viewport;
        uniform vec3 travel;
        attribute vec3 origin,velocity,flare;
        varying vec2 needle;
        varying vec3 energy;
        void main(){
          vec3 p=(viewMatrix*vec4(origin,1.)).xyz;
          vec3 dv=mat3(viewMatrix)*(velocity-travel);
          float depth=max(.1,-p.z);
          float pixel=2.*depth/(viewport*projectionMatrix[1][1]);
          vec2 motion=dv.xy+p.xy*dv.z/depth;
          float speed=length(motion);
          vec2 axis=motion/max(.0001,speed);
          bool ion=flare.y>1.;
          float width=ion?clamp(flare.z/pixel,1.36,2.59):clamp(flare.z/pixel,.99,1.86);
          float exposure=min(ion?.023:.0115,28.*pixel/max(.01,speed));
          p-=dv*exposure*(1.-uv.y);
          p.xy+=position.x*vec2(-axis.y,axis.x)*width*pixel*(.31+.69*uv.y);
          gl_Position=projectionMatrix*vec4(p,1.);
          needle=vec2(position.x*2.,uv.y);
          float age=flare.x,heat=flare.y;
          float visible=smoothstep(.9,2.25,depth)*(1.-smoothstep(38.,79.,depth));
          visible*=clearPilot(p,viewMatrix);
          vec3 hot=ion?vec3(.22,3.46,9.8):mix(vec3(4.2,1.02,.12),vec3(.66,1.53,2.44),heat);
          vec3 cold=ion?vec3(.016,.37,1.83):vec3(1.7,.21,.024);
          // Let the filaments separate from the socket before reaching
          // full brightness. Otherwise every hot head adds to one pixel.
          float ignition=ion?.24+.76*smoothstep(0.,.105,age):1.;
          energy=mix(hot,cold,age)*visible*ignition*(1.-smoothstep(.17,1.,age));
        }`,
      fragmentShader:`
        varying vec2 needle;
        varying vec3 energy;
        void main(){
          float head=smoothstep(.63,.98,needle.y);
          float edge=1.-smoothstep(.32,1.,abs(needle.x));
          vec3 color=energy*(.28+.72*needle.y)+vec3(1.,.91,.73)*head*energy.g*1.7;
          gl_FragColor=vec4(color,edge*smoothstep(0.,.53,needle.y));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    material.forceSinglePass=true
    const mesh=this.mesh=new T.Mesh(geo,material)
    mesh.renderOrder=6;mesh.frustumCulled=false;scene.add(mesh)
  }
  clear(){
    this.index=this.count=this.geo.instanceCount=0;this.mesh.visible=false
    this.rand=randomSequence(941741)
  }
  put(t:number,p:T.Vector3,v:T.Vector3,heat:number,life:number,width=.008){
    const b=this.pool[this.index]
    b.p.copy(p);b.v.copy(v)
    b.born=b.last=t;b.heat=heat;b.width=width;b.life=life;b.skips=0
    this.index=(this.index+1)%SPARKS;this.count=Math.min(this.count+1,SPARKS)
  }
  tick(t:number){
    for(let i=0;i<this.count;i++){
      const b=this.pool[i]
      if(t-b.born>=b.life||t<=b.last)continue
      const dt=t-b.last
      b.last=t;b.p.addScaledVector(b.v,dt);b.p.y-=.5*GRAVITY*dt*dt;b.v.y-=GRAVITY*dt
      const {x,z}=b.p,h=this.course.h(x,-z)+.006
      if(b.p.y>h)continue
      if(b.skips++>=2){b.life=0;continue}
      b.p.y=h
      const n=this.normal.set(this.course.h(x-.08,-z)-this.course.h(x+.08,-z),.16,
        this.course.h(x,-z+.08)-this.course.h(x,-z-.08)).normalize()
      b.v.addScaledVector(n,-1.46*Math.min(0,n.dot(b.v))).multiplyScalar(.64)
      b.heat*=.24;b.width*=.69
    }
  }
  sync(t:number){
    let n=0
    for(let i=0;i<this.count;i++){
      const b=this.pool[i],age=t-b.born
      if(age<0||age>=b.life)continue
      this.origin.setXYZ(n,b.p.x,b.p.y,b.p.z)
      this.velocity.setXYZ(n,b.v.x,b.v.y,b.v.z)
      this.flare.setXYZ(n++,age/b.life,b.heat,b.width)
    }
    this.geo.instanceCount=n;this.mesh.visible=n>0
    if(n)for(const a of [this.origin,this.velocity,this.flare]){
      a.clearUpdateRanges();a.addUpdateRange(0,n*a.itemSize);a.needsUpdate=true
    }
  }
}

function flare(scene:T.Scene,texture:T.Texture,color:number){
  const s=new T.Sprite(new T.SpriteMaterial({color,map:texture,transparent:true,
    blending:T.AdditiveBlending,toneMapped:false,depthTest:true,depthWrite:false}))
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
        transparent:true,depthWrite:false,depthTest:true,blending:T.AdditiveBlending,side:T.DoubleSide,toneMapped:false,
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
              energy=tint*(exp(-x*x*6.)*.12+exp(-x*x*42.)*.48);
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
    const length=Math.max(.01,from.distanceTo(tip)),size=Math.min(length,6.3)
    this.phase.value=length*2.65
    if(cool)this.tint.value.setRGB(.028,1.19,3.23)
    else this.tint.value.setRGB(3.25,.53,.067)
    this.flash.material.color.copy(this.tint.value)
    this.flash.position.copy(tip);this.flash.scale.setScalar(.83)
    dir.copy(to).sub(from).normalize()
    this.core.position.copy(tip).addScaledVector(dir,-.5*size)
    this.core.quaternion.setFromUnitVectors(tmp.set(0,1,0),dir)
    this.halo.position.copy(this.core.position)
    this.halo.quaternion.copy(this.core.quaternion)
    this.core.scale.set(.034,size,.034)
    this.halo.scale.set(.24,size,.24)
  }
}

// Conform a small patch to the actual height field once, at contact.
class Scorch {
  private surface:T.Mesh<T.PlaneGeometry,T.ShaderMaterial>
  private birth={value:-20}
  private power={value:1}
  constructor(scene:T.Scene,private course:Course,map:T.Texture,time:{value:number}){
    const geo=new T.PlaneGeometry(3.8,3.8,16,16).rotateX(-Math.PI/2)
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
          float r=radius/power+(lumps-.55)*.57+(grit-.55)*.33;
          float charred=1.-smoothstep(.27,.87,r);
          float droplets=smoothstep(.64,.74,grit)*smoothstep(.43,.71,lumps);
          float heat=exp(-3.6*t)*(1.-smoothstep(.14,.58,r))*(.31+2.56*droplets);
          float alpha=charred*(.63+.28*grit)*(1.-smoothstep(7.,11.,t));
          vec3 rgb=vec3(.006,.005,.005)+heat*vec3(4.1,.63,.076);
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

type Zone='cell'|'hub'|'radiator'

// Strike positions are in the same chassis frame as the exported cell
// buckle, hub motor and outer converter fins. The simulation reports a hit
// at the body's centre, so infer the struck side from the other vehicle.
function contact(out:T.Vector3,car:Buggy,side:number,zone:Zone,rival:boolean){
  if(zone==='cell')return out.set(side*.49,1.328-RIDE,1.694)
  if(zone==='hub'){
    const c=car.corners[side<0?2:3]
    return out.set(c.x+side*.246*Math.cos(c.angle),c.y,c.z+side*.246*Math.sin(c.angle))
  }
  return out.set(side*(rival?.222:.26),(rival?.797:.762)-RIDE,rival?2.019:1.977)
}

// End points and spark emitters share the same contacts. The Blender
// assembly in art/pursuer.py uses forward Y, up Z and a floor-level origin.
function wiring(side:number){
  const at=(x:number,y:number,z:number)=>new T.Vector3(side*x,z-RIDE,-y)
  return {
    retainer:at(.683,-1.806,1.15),edge:at(1.259,-1.774,1.259),
    fuse:at(.58,-.837,1.346),rail:at(.814,-.424,1.834),collar:at(.319,-.507,2.133),
    mast:at(.702,-.668,2.064),lamp:at(.506,-2.018,.891),bolt:at(1.127,-1.826,1.31)
  }
}
const left=wiring(-1),right=wiring(1)
function shortCircuit(out:T.Vector3,side:number,sample:number){
  const c=side<0?left:right
  return out.copy(sample<.24?c.retainer:sample<.46?c.edge:sample<.71?c.fuse:sample<.88?c.rail:c.collar)
}
function struckSide(car:Buggy,other:Buggy){
  const right=axle.set(1,0,0).applyQuaternion(car.q)
  return tmp.subVectors(other.pos,car.pos).dot(right)<0?-1:1
}
function struckZone(g:Encounter,rival:boolean,air:boolean,inFlight=false):Zone{
  if(!rival&&(!g.arena||g.arena.carrier===0))return 'cell'
  const hits=(rival?g.hits:g.arena?.hits[1]??0)+(inFlight?1:0)
  return !air&&hits%3===2?'hub':'radiator'
}

// The driver's short is confined to the cargo buckle or the hardware below
// it. Never route the interceptor's body-wide discharge through the cab.
class PlayerShort {
  private points=new T.BufferAttribute(new Float32Array(2*9*6),3).setUsage(T.DynamicDrawUsage)
  private colors=new T.BufferAttribute(new Float32Array(2*9*6),3).setUsage(T.DynamicDrawUsage)
  private arcs:T.LineSegments<T.BufferGeometry,T.LineBasicMaterial>
  private from=new T.Vector3()
  private to=new T.Vector3()
  private born=-10
  private zone:Zone='radiator'
  private side=1
  private glow:T.Sprite
  constructor(scene:T.Scene,texture:T.Texture){
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',this.points);geo.setAttribute('color',this.colors);geo.setDrawRange(0,0)
    const m=new T.LineBasicMaterial({transparent:true,blending:T.AdditiveBlending,vertexColors:true,
      depthTest:true,depthWrite:false,toneMapped:false})
    this.arcs=new T.LineSegments(geo,m)
    this.arcs.renderOrder=6;this.arcs.frustumCulled=false;scene.add(this.arcs)
    this.glow=flare(scene,texture,0xffffff)
  }
  clear(){this.arcs.visible=this.glow.visible=false;this.born=-10}
  strike(t:number,side:number,zone:Zone){
    this.born=t;this.side=side;this.zone=zone
  }
  update(car:Buggy,t:number,light:T.PointLight){
    const arcs=this.arcs,age=t-this.born,side=this.side
    if(!car.active||age<0||age>.225){this.clear();return}
    const frame=Math.floor(t*43),rand=randomSequence((frame+1)*126133)
    const level=Math.exp(-age*15)*(.72+.48*rand())
    arcs.visible=true;arcs.position.copy(car.pos);arcs.quaternion.copy(car.q)
    arcs.material.opacity=level
    const at=contact(this.from,car,side,this.zone,false)
    const glow=this.glow
    glow.position.copy(at).applyQuaternion(car.q).add(car.pos)
    glow.visible=level>.047
    glow.material.color.setRGB(1.3,1.85,2.34)
    glow.material.opacity=level
    glow.scale.setScalar(.69*(.54+.46*level))
    // Let the metal itself catch the flash. Leave a light in the scene at
    // zero intensity between hits, keeping the PBR program count stable.
    const power=level*1.42
    if(power>light.intensity){
      light.position.copy(glow.position).add(dir.set(this.zone==='hub'?side*.17:0,.08,.15).applyQuaternion(car.q))
      light.color.setRGB(.76,.9,1);light.intensity=power;light.distance=1.17
    }
    let n=0
    for(let i=0;i<2;i++){
      if(i&&rand()<.29)continue
      if(this.zone==='cell')this.to.set(side*(i?.33:.453),(i?1.392:.985)-RIDE,i?1.645:1.79)
      else if(this.zone==='hub')this.to.set(at.x-.066*side,at.y+(i?-.21:.26),at.z+(i?.115:-.12))
      else this.to.set(side*(i?.076:.42),(i?.875:.584)-RIDE,1.984)
      tmp.copy(at)
      for(let j=1;j<=9;j++){
        this.points.setXYZ(n++,tmp.x,tmp.y,tmp.z)
        const u=j/9,envelope=Math.sin(Math.PI*u)
        tmp.lerpVectors(at,this.to,u)
        tmp.x+=((rand()-.5)*.051+(this.zone==='hub'?side*.083:0))*envelope
        tmp.y+=((rand()-.5)*.066+.033)*envelope
        tmp.z+=((rand()-.5)*.038+.046)*envelope
        this.points.setXYZ(n++,tmp.x,tmp.y,tmp.z)
        for(let k=n-2;k<n;k++)this.colors.setXYZ(k,i?.19:2.64,i?.78:3.37,i?1.54:4.2)
      }
    }
    arcs.geometry.setDrawRange(0,n);this.points.needsUpdate=this.colors.needsUpdate=true
  }
}

function damageStage(g:Encounter){
  return g.airborneHits||g.hits>=3?3:g.hits
}

// Reuse the actual triangles of the rear fins, optical bank and drive
// sockets. These marks follow hub rotation, leave gaps between the vanes,
// and cannot project through the back of a panel onto another component.
function burnContacts(scene:T.Scene,map:T.Texture){
  const rig=scene.children.find(o=>o.getObjectByName('Wheel2')&&!o.getObjectByName('HelmetRig'))
  if(!rig)return []
  const marks=[]
  for(const side of [-1,1])for(const hub of [false,true]){
    const part=rig.getObjectByName(hub?(side<0?'Wheel2':'Wheel3'):'Body') as T.Mesh
    const p=part.geometry.getAttribute('position'),indices=part.geometry.index!,faces:number[]=[]
    const selected=(j:number)=>hub?p.getX(j)>.09&&p.getY(j)**2+p.getZ(j)**2<.105:
      p.getZ(j)>1.87&&p.getY(j)<1.01&&side*p.getX(j)>0&&side*p.getX(j)<.69
    for(let i=0;i<indices.count;i+=3){
      const a=indices.getX(i),b=indices.getX(i+1),c=indices.getX(i+2)
      if(selected(a)||selected(b)||selected(c))faces.push(a,b,c)
    }
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',p);geo.setIndex(faces)
    const age={value:0},centre=hub?new T.Vector3(.234,0,0):new T.Vector3(side*.222,.797,2.015)
    const mat=new T.ShaderMaterial({
      transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
      uniforms:{map:{value:map},age,centre:{value:centre},side:{value:side},hub:{value:hub}},
      vertexShader:`
        varying vec3 local;
        void main(){
          local=position;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        uniform sampler2D map;
        uniform float age,side;
        uniform bool hub;
        uniform vec3 centre;
        varying vec3 local;
        void main(){
          vec3 d=local-centre;
          float grit=texture2D(map,(d.xy+d.z*vec2(.6,-.74))*.31).r;
          float r=length(d)+.19*(grit-.61);
          float soot=(1.-smoothstep(.072,.212,r))*(.66+.29*grit);
          float heat=(1.-smoothstep(.008,.098,r))*exp(-age*3.7)*smoothstep(.5,.76,grit);
          // The inner lamp on this circuit trips separately from its two
          // neighbours. It flickers back briefly before the relay resets.
          float lamp=0.;
          if(!hub&&local.z>2.014&&abs(side*local.x-.508)<.048&&abs(local.y-.842)<.047){
            float reconnect=smoothstep(.89,.99,sin(age*48.)*cos(age*21.));
            lamp=(1.-reconnect)*(1.-smoothstep(1.16,1.72,age));
          }
          gl_FragColor=vec4(vec3(.005,.004,.004)+vec3(2.1,.31,.035)*heat,max(soot,lamp));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    const mesh=new T.Mesh(geo,mat)
    mesh.renderOrder=3;part.add(mesh)
    marks.push({mesh,side,hub,age,born:-1})
  }
  return marks
}

// Local shorts jump the gaps between conductors. A pixel floor keeps a
// narrow white filament inside the cyan corona, even at long range.
const SEGMENTS=10, BOLTS=14
class RivalDischarge {
  private geo=new T.InstancedBufferGeometry()
  private starts=new T.InstancedBufferAttribute(new Float32Array(BOLTS*SEGMENTS*4),4).setUsage(T.DynamicDrawUsage)
  private ends=new T.InstancedBufferAttribute(new Float32Array(BOLTS*SEGMENTS*3),3).setUsage(T.DynamicDrawUsage)
  private mesh:T.Mesh
  private glow:T.Sprite
  private shock:T.Sprite
  private bay=new T.Vector3()
  private wheel=new T.Vector3()
  private branch=new T.Vector3()
  private marks:ReturnType<typeof burnContacts>
  private born=-10
  private zone:Zone='radiator'
  private air=false
  side=1
  fault=-10
  constructor(scene:T.Scene,texture:T.Texture,viewport:{value:number},gravel:T.Texture){
    this.marks=burnContacts(scene,gravel)
    const geo=this.geo,plane=new T.PlaneGeometry()
    geo.setIndex(plane.index);geo.setAttribute('position',plane.getAttribute('position'))
    geo.setAttribute('start',this.starts);geo.setAttribute('finish',this.ends)
    geo.instanceCount=0
    const material=new T.ShaderMaterial({
      transparent:true,depthWrite:false,depthTest:true,blending:T.AdditiveBlending,side:T.DoubleSide,toneMapped:false,
      uniforms:{viewport},
      vertexShader:`
        uniform float viewport;
        attribute vec4 start;
        attribute vec3 finish;
        varying vec2 arc;
        void main(){
          vec3 a=(modelViewMatrix*vec4(start.xyz,1.)).xyz;
          vec3 b=(modelViewMatrix*vec4(finish,1.)).xyz;
          vec3 p=mix(a,b,position.y+.5);
          vec2 along=normalize(b.xy*(-a.z)+a.xy*b.z+vec2(.000001));
          float pixel=-2.*p.z/(viewport*projectionMatrix[1][1]);
          float w=max(.066,4.8*pixel)*clamp(.63+.37*start.w,.62,1.19);
          p.xy+=w*(position.x*vec2(-along.y,along.x)+.14*position.y*along);
          gl_Position=projectionMatrix*vec4(p,1.);
          arc=vec2(position.x*2.,start.w);
        }`,
      fragmentShader:`
        varying vec2 arc;
        void main(){
          float x=abs(arc.x);
          float core=1.-smoothstep(.055,.255,x);
          vec3 energy=vec3(.023,1.04,4.3)*exp(-7.*x*x)+vec3(2.2,4.3,5.6)*core;
          gl_FragColor=vec4(energy*arc.y,1.);
          #include <colorspace_fragment>
        }`
    })
    material.forceSinglePass=true
    this.mesh=new T.Mesh(geo,material)
    this.mesh.frustumCulled=false;this.mesh.renderOrder=6;scene.add(this.mesh)
    this.glow=flare(scene,texture,0xffffff);this.shock=flare(scene,texture,0xffffff)
  }
  clear(){
    this.mesh.visible=this.glow.visible=this.shock.visible=false
    for(const m of this.marks){m.mesh.visible=false;m.born=-1}
    this.born=this.fault=-10;this.side=1;this.air=false
  }
  strike(t:number,side:number,zone:Zone,air:boolean){
    this.born=t;this.side=side;this.zone=zone;this.air=air
    for(const m of this.marks)if(m.side===side&&m.hub===(zone==='hub'))m.born=t
  }
  age(t:number){return t-this.born}
  private bolt(a:T.Vector3,b:T.Vector3,energy:number,rand:()=>number,out=0,rise=0,aft=0,tap=false){
    tmp.copy(a)
    const length=a.distanceTo(b),steps=clamp(Math.ceil(length*13),4,SEGMENTS)
    const kink=Math.min(.154,length*.248)*(.73+.46*rand())
    for(let j=1;j<=steps;j++){
      const n=this.geo.instanceCount++,u=j/steps,f=4*u*(1-u)
      this.starts.setXYZW(n,tmp.x,tmp.y,tmp.z,energy*(.81+.36*rand()))
      tmp.lerpVectors(a,b,u)
      tmp.x+=f*(out+kink*(rand()-.5))
      tmp.y+=f*(rise+kink*(rand()-.5))
      tmp.z+=f*(aft+kink*(rand()-.5))
      this.ends.setXYZ(n,tmp.x,tmp.y,tmp.z)
      if(tap&&j===(steps>>1))this.branch.copy(tmp)
    }
  }
  update(g:Encounter,t:number,light:T.PointLight,pulse:T.Vector4){
    const r=g.rival
    if(!r.active||g.outro){this.clear();return false}
    for(const m of this.marks){
      m.mesh.visible=m.born>=0
      if(m.mesh.visible)m.age.value=t-m.born
    }
    const age=this.age(t),stage=this.air?3:damageStage(g)
    const duration=stage===3?(this.air?1.92:1.59):stage===2?1.31:.94
    // A replay may open partway through a stun, before any strike event
    // in its own recording. Recover the short without replaying the flash.
    const sustain=this.born<0?.49*smooth(0,.46,g.stun):1-smooth(duration-.32,duration,age)
    // Faults after recovery can restrike one short length of cable. They
    // never reset the time or position of a full impact.
    const fault=(1-smooth(0,.15,t-this.fault))*(.26+.42*g.rivalDamage)
    const live=Math.max(sustain,fault)
    this.mesh.visible=this.glow.visible=live>0
    this.shock.visible=age<.17
    if(!this.mesh.visible)return false
    const frame=Math.floor(t*23),rand=randomSequence((frame+17)*126133)
    const flash=Math.exp(-age*(stage===3?15:22))
    const energy=live*(.66+.35*rand()+.29*flash)
    this.mesh.position.copy(r.pos);this.mesh.quaternion.copy(r.q)
    this.geo.instanceCount=0
    // The rear current path follows the foil retainer and steel bow in
    // art/pursuer.py. Tap actual intermediate vertices for the finer forks.
    const side=this.side,bay=contact(this.bay,r,side,'radiator',true)
    const hub=contact(this.wheel,r,side,'hub',true)
    const {retainer,edge,fuse,rail,collar,lamp,mast,bolt}=side<0?left:right
    this.bolt(bay,retainer,energy,rand,0,.043,.084,true)
    if(flash>.12||rand()<.67)this.bolt(this.branch,lamp,energy*.51,rand,0,0,.031)
    if(sustain>0){
      this.bolt(retainer,edge,energy,rand,0,.117,.089,true)
      if(stage>1||rand()<.54)this.bolt(this.branch,bolt,energy*.68,rand,0,.056,.029)
      // Only the shunted side carries current down to the live motor. The
      // return fork dances between rim bolts as the independent hub drops.
      const motor=energy*(this.zone==='hub'?1.13:stage===1&&age>.39?.6+.26*rand():.82)
      this.bolt(edge,hub,motor,rand,side*.083,.021,.018,true)
      if(stage>1||rand()<.41){
        const c=r.corners[side<0?2:3],a=c.rotation+Math.round(rand()*19)*TAU/20
        end.set(side*.181,.308*Math.cos(a),.308*Math.sin(a)).applyAxisAngle(worldUp,-c.angle)
        end.x+=c.x;end.y+=c.y;end.z+=c.z
        this.bolt(this.branch,end,motor*.61,rand,side*.017)
      }
      const feed=energy*(stage===1&&age>.43?.57+.4*rand():1)
      this.bolt(retainer,fuse,feed*.89,rand,side*.032,.078,.031)
      this.bolt(fuse,rail,feed*.84,rand,side*.106,.046,.03)
      this.bolt(rail,collar,feed*.92,rand,0,.048,.074,true)
      if(stage>1||rand()<.43)this.bolt(this.branch,mast,feed*.56,rand,side*.023,.014,.026)
      if(stage>1&&(stage===3||rand()<.67)){
        const opposite=contact(end,r,-side,'radiator',true)
        this.bolt(bay,opposite,energy*.79,rand,0,-.046,.04)
        if(stage===3){
          this.bolt(opposite,(side<0?right:left).retainer,energy*.71,rand,0,.086,.079)
          end.set(0,2.188-RIDE,.651)
          this.bolt(collar,end,energy*.76,rand,0,.039,.036)
        }
      }
    }
    this.starts.needsUpdate=this.ends.needsUpdate=true
    const glow=this.glow,shock=this.shock
    contact(glow.position,r,this.side,sustain?this.zone:'radiator',true).applyQuaternion(r.q).add(r.pos)
    glow.material.color.setRGB(.076,1.39,4.12)
    glow.material.opacity=energy*(.46+flash*.68)
    glow.scale.setScalar(1.12+.34*stage+flash*.89)
    if(shock.visible){
      shock.position.copy(glow.position)
      shock.material.color.setRGB(1.46,3.27,4.63)
      shock.material.opacity=flash*(this.air?1.32:stage===3?1:.73)
      shock.material.rotation=this.side*.19
      shock.scale.set((this.air?6.7:stage===3?4.7:2.74)*(.67+.33*flash),.14+.27*flash,1)
    }
    const power=energy*(3.1+stage*1.4+flash*7.8)
    if(power>light.intensity){
      light.position.copy(glow.position).add(dir.set(this.side*.19,.42,.18).applyQuaternion(r.q))
      light.color.setRGB(.09,.58,1);light.intensity=power;light.distance=2.84
    }
    // Reproject the spill from the damaged drive on every frame, so it
    // travels with the rover and falls off naturally if it leaves the road.
    tmp.set(this.side*.53,-.13,1.23).applyQuaternion(r.q).add(r.pos)
    const spill=sustain*(1.24+.51*stage+flash*(3.84+.69*stage))*(.87+.17*rand())+fault*.69
    pulse.set(tmp.x,tmp.y,tmp.z,spill)
    return true
  }
}

// A ruptured exchanger vents a stream of dark, expanding particulate.
// No buoyancy or wind in vacuum. Each packet keeps its ejection velocity
// under lunar gravity and thins as the cloud expands.
const PUFFS=40
class Exhaust {
  private source=new T.InstancedBufferAttribute(new Float32Array(PUFFS*4),4).setUsage(T.DynamicDrawUsage)
  private motion=new T.InstancedBufferAttribute(new Float32Array(PUFFS*4),4).setUsage(T.DynamicDrawUsage)
  private geo=new T.InstancedBufferGeometry()
  private head=0
  private next=0
  constructor(scene:T.Scene,map:T.Texture,time:{value:number},pulse:T.Vector4,atlas:SunAtlas){
    const geo=this.geo,plane=new T.PlaneGeometry()
    geo.setIndex(plane.index);geo.setAttribute('position',plane.getAttribute('position'))
    geo.setAttribute('origin',this.source);geo.setAttribute('motion',this.motion);geo.instanceCount=0
    const material=new T.ShaderMaterial({
      transparent:true,depthWrite:false,depthTest:true,
      uniforms:{...atlas.uniform,map:{value:map},time,gravity:{value:GRAVITY},pulse:{value:pulse}},
      vertexShader:`
        ${distantShadow}
        uniform float time,gravity;
        uniform vec4 pulse;
        attribute vec4 origin,motion;
        varying vec3 soot;
        varying vec4 tint;
        void main(){
          float age=time-origin.w;
          gl_Position=vec4(2.,2.,2.,1.);
          if(age<0.||age>1.15)return;
          vec3 p=origin.xyz+motion.xyz*age;
          p.y-=.5*gravity*age*age;
          vec4 v=viewMatrix*vec4(p,1.);
          float phi=origin.w*41.+age*.59;
          vec2 axis=vec2(cos(phi),sin(phi));
          v.xy+=mat2(axis,vec2(-axis.y,axis.x))*position.xy*(.39+1.87*age);
          gl_Position=projectionMatrix*v;
          soot=vec3(position.xy*2.,origin.w);
          vec3 d=p-pulse.xyz;
          vec3 lit=vec3(.023,.027,.032)+vec3(.036)*occludedLight(p);
          lit+=vec3(.014,.089,.23)*pulse.w/(1.+dot(d,d));
          float opacity=motion.w*smoothstep(1.6,3.6,-v.z)*(1.-smoothstep(.13,1.15,age));
          tint=vec4(lit,opacity);
        }`,
      fragmentShader:`
        uniform sampler2D map;
        varying vec3 soot;
        varying vec4 tint;
        void main(){
          float grit=texture2D(map,soot.xy*.05+soot.z*.31,1.).r;
          float radial=dot(soot.xy,soot.xy)+1.72*(.60-grit);
          gl_FragColor=vec4(tint.rgb,tint.a*(1.-smoothstep(.04,1.,radial)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    const mesh=new T.Mesh(geo,material)
    mesh.frustumCulled=false;mesh.renderOrder=5;scene.add(mesh)
  }
  clear(){this.head=this.next=this.geo.instanceCount=0}
  vent(r:Buggy,t:number,side:number,damage:number){
    if(t<this.next)return
    this.next=t+.052-.019*damage
    const i=this.head
    patch.set(side*.48,1.24-RIDE,1.63).applyQuaternion(r.q).add(r.pos)
    dir.set(side*(.52+.34*Math.sin(t*31)),1.34+.51*Math.cos(t*23),3.7+Math.sin(t*11))
      .applyQuaternion(r.q).addScaledVector(r.vel,.7)
    this.source.setXYZW(i,patch.x,patch.y,patch.z,t)
    this.motion.setXYZW(i,dir.x,dir.y,dir.z,.33+.37*damage)
    this.source.needsUpdate=this.motion.needsUpdate=true
    this.head=(i+1)%PUFFS;this.geo.instanceCount=Math.min(PUFFS,this.geo.instanceCount+1)
  }
}

// Two narrow ion vents sit between the outer fins of the rear converter.
// The luminous apertures turn edge-on with the chassis. Their bloom is
// depth-tested separately and never extends along the body to the driver.
class Vents {
  private root=new T.Group()
  private slots=new T.MeshBasicMaterial({color:0xffffff,toneMapped:false,depthTest:true})
  private halos:T.Sprite[]=[]
  constructor(scene:T.Scene,glow:T.Texture){
    const aperture=new T.PlaneGeometry(.031,.149)
    for(const sign of [-1,1]){
      const vent=new T.Mesh(aperture,this.slots)
      vent.position.set(sign*.251,.762-RIDE,1.962)
      const halo=flare(scene,glow,0x66bfff)
      halo.position.copy(vent.position);halo.position.z+=.03
      halo.scale.set(.65,.53,1);halo.visible=true
      this.root.add(vent,halo);this.halos.push(halo)
    }
    scene.add(this.root);this.clear()
  }
  clear(){this.root.visible=false}
  update(g:Encounter,t:number){
    const p=g.player
    this.root.visible=p.active&&g.boosting
    if(!this.root.visible)return
    this.root.position.copy(p.pos);this.root.quaternion.copy(p.q)
    const energy=.88+.12*Math.sin(t*46)+.51*p.boostSurge
    this.slots.color.setRGB(energy,4.4*energy,8.7*energy)
    for(const halo of this.halos)halo.material.opacity=.86*energy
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
  private short:PlayerShort
  private discharge:RivalDischarge
  private exhaust:Exhaust
  private muzzle:T.Sprite[]
  private sparks:Sparks
  private vents:Vents
  private flashLight=new T.PointLight(0xffffff,0,1.17,2)
  private nextFault=0
  constructor(scene:T.Scene,atlas:SunAtlas,private course:Course,gravel:T.Texture,glow:T.Texture,kit:T.Group){
    this.fragments=new Fragments(scene,kit,course,(p,v,size,impact,up)=>this.dust.bounce(p,v,size,impact,up),atlas,gravel)
    this.dust=new Regolith(scene,atlas,course,this.fragments,this.pulse,this.burst,gravel)
    this.sparks=new Sparks(scene,course,this.dust,this.fragments.helmetFrame)
    this.vents=new Vents(scene,glow)
    this.trails=Array.from({length:8},()=>new Track(scene,course,gravel,atlas,this.pulse))
    this.streaks=Array.from({length:6},(_,i)=>new Streak(scene,glow,i%2===0))
    this.burns=Array.from({length:6},()=>new Scorch(scene,course,gravel,this.dust.time))
    this.short=new PlayerShort(scene,glow)
    this.discharge=new RivalDischarge(scene,glow,this.dust.viewport,gravel)
    this.exhaust=new Exhaust(scene,gravel,this.dust.time,this.pulse,atlas)
    scene.add(this.flashLight)
    this.muzzle=[flare(scene,glow,0x84f6ff),flare(scene,glow,0xff7a32)]
    this.hot=flare(scene,glow,0xff4710);this.cold=flare(scene,glow,0x65d8ff);this.light=flare(scene,glow,0xff2e06)
  }
  clear(){
    for(const t of this.trails)t.clear()
    for(const s of this.streaks)s.show(false)
    for(const b of this.burns)b.clear()
    this.short.clear();this.discharge.clear();this.exhaust.clear()
    for(const s of this.muzzle)s.visible=false
    this.dust.clear();this.fragments.clear();this.sparks.clear();this.vents.clear()
    this.flashLight.intensity=this.nextFault=0
    this.burnIndex=this.burst.w=this.pulse.w=0
    this.hot.visible=this.cold.visible=this.light.visible=false
  }
  private damage(g:Encounter,t:number){
    const r=g.rival,stage=damageStage(g),damage=g.rivalDamage
    if(!r.active||g.outro||!stage)return
    const failed=stage===3
    // Live play delivers the strike just after this tick, replay just before.
    // In either order the initial impact owns the contact until it cools.
    if(g.hitMark>.27)return
    if(failed)this.exhaust.vent(r,t,this.discharge.side,damage)
    if(t<this.nextFault)return
    // The second hit trips an intermittent short until the motor recovers.
    // Further hits leave hot debris dropping from the damaged drive bay.
    const age=this.discharge.age(t)
    if(!failed&&(!g.stun||stage===1&&age>.91))return
    const rand=this.sparks.rand
    const cascade=age<.45+stage*.092
    this.nextFault=t+(cascade?.043+rand()*.034:.079+rand()**2*(g.stun?.149:.31))*(1-.43*damage)
    const side=rand()<.77?this.discharge.side:-this.discharge.side
    if(rand()<.48)shortCircuit(patch,side,rand())
    else contact(patch,r,side,rand()<.59?'hub':'radiator',true)
    patch.applyQuaternion(r.q).add(r.pos)
    if(stage>1)this.discharge.fault=t
    const count=Math.floor((cascade?14:5)+rand()*9+damage*14)
    for(let j=0;j<count;j++){
      if(cascade){
        // Secondary shorts run along the upper bow and shower the side
        // panels. Slower than the initial jet so they stay on the silhouette.
        const s=rand()<.73?this.discharge.side:-this.discharge.side
        shortCircuit(patch,s,rand()).applyQuaternion(r.q).add(r.pos)
        dir.set(s*(.84+rand()*5.7),(rand()-.34)*7.3,(rand()-.45)*5.1)
          .applyQuaternion(r.q).addScaledVector(r.vel,.84)
        this.sparks.put(t,patch,dir,2,.16+.26*rand(),.014+.011*rand())
        continue
      }
      const speed=2.8+rand()*(failed?8.6:4.7)
      dir.set(side*(rand()-.21)*.58*speed,(rand()-.53)*.71*speed,speed)
        .applyQuaternion(r.q).addScaledVector(r.vel,.59+.27*rand())
      this.sparks.put(t,patch,dir,failed&&rand()<.54?rand()*.26:2,.16+rand()*(failed?.47:.26),.009+rand()*.01)
    }
    if(failed&&rand()<damage*.52){
      dir.set(side*(rand()-.31),-.35,2.1+rand()*3.7).applyQuaternion(r.q).addScaledVector(r.vel,.53)
      this.fragments.kick(patch,t,dir)
    }
  }
  tick(game:Encounter,advanceLight=false){
    if(advanceLight){
      const decay=Math.exp(-12*STEP)
      this.burst.w*=decay;this.pulse.w*=decay
    }
    const t=this.dust.time.value=game.elapsed+game.outro
    this.fragments.tick(t,false);this.sparks.tick(t)
    const snag=game.stun>0&&damageStage(game)>=2?this.discharge.side:0
    this.dust.trail(game.player,1);this.dust.trail(game.rival,1,1,snag)
    this.damage(game,t)
    for(let j=0;j<4;j++){
      this.trails[j].tick(game.player,j);this.trails[j+4].tick(game.rival,j)
    }
  }
  private strike(g:Encounter,rival:boolean,air:boolean,t:number){
    const car=rival?g.rival:g.player,source=rival?g.player:g.rival
    if(!car.active)return
    const side=struckSide(car,source),rand=this.sparks.rand
    const zone=struckZone(g,rival,air)
    contact(patch,car,side,zone,rival).applyQuaternion(car.q).add(car.pos)
    if(rival){
      this.discharge.strike(t,side,zone,air)
      this.nextFault=t+.086
      const stage=air?3:damageStage(g),count=62+42*stage+(air?39:0)
      this.pulse.set(patch.x,patch.y,patch.z,5+stage)
      // The initial jet sprays aft and out from the contact. Flashover
      // sheds shorter filaments along the bow and through the other hubs.
      for(let j=0;j<count;j++){
        const primary=j<count*.46,s=primary||rand()<(stage===1?.96:.75)?side:-side
        const crown=air&&j>=count-39
        if(primary)contact(patch,car,s,zone,true)
        else if(crown)patch.copy((s<0?left:right).collar)
        else if(rand()<.29)contact(patch,car,s,'hub',true)
        else shortCircuit(patch,s,rand())
        patch.applyQuaternion(car.q).add(car.pos)
        const a=TAU*rand(),speed=3.6+rand()**1.47*(10+stage*3.5)
        dir.set(Math.cos(a)+s*(primary?.45:.16),Math.sin(a)*.77+(crown?.91:.084),.15+rand()*1.39)
          .normalize().multiplyScalar(speed).applyQuaternion(car.q).addScaledVector(car.vel,.62+.37*rand())
        this.sparks.put(t,patch,dir,rand()<.84?2:rand()*.31,.16+rand()**1.29*(.23+.086*stage),.009+rand()*.015)
      }
      return
    }
    this.short.strike(t,side,zone)
    this.burst.set(patch.x,patch.y,patch.z,.41)
    const count=51+Math.floor(15*rand())
    for(let j=0;j<count;j++){
      const angle=TAU*rand(),speed=4+rand()**1.6*12
      const spread=.19+.69*rand()**1.32
      const x=spread*Math.cos(angle),y=spread*Math.sin(angle)
      const lateral=zone==='hub'?.98:zone==='cell'?.72:.51
      dir.set(side*Math.max(.16,lateral+x),Math.min(.1,y-.24),1.-lateral*x)
        .normalize().multiplyScalar(speed).applyQuaternion(car.q).addScaledVector(car.vel,.65+.35*rand())
      this.sparks.put(t,patch,dir,rand()**3*.72,.084+rand()**1.39*.31,.003+rand()**2*.009)
    }
  }
  event(e:Signal,g:Encounter){
    if(!e.point)return
    const p=e.point,strength=e.strength??1,t=g.elapsed+g.outro
    this.dust.time.value=t
    if(e.cue==='impact'){
      const floor=this.course.h(p.x,-p.z),rand=this.sparks.rand
      if(p.y<floor+.52){
        patch.set(p.x,floor+.055,p.z)
        this.fragments.spray(patch,t,.71*strength)
        this.dust.eject(patch)
        this.burns[this.burnIndex++%this.burns.length].mark(patch,t,strength)
      }else patch.copy(p)
      for(let i=0;i<42*strength;i++){
        const a=TAU*rand(),s=2.4+rand()*11
        dir.set(s*Math.sin(a),s*(.06+.65*rand()),s*Math.cos(a))
        this.sparks.put(t,patch,dir,rand()*.28,.1+rand()*.27)
      }
      this.burst.set(patch.x,patch.y+.16,patch.z,3.7)
    }else if(e.cue==='hit'||e.cue==='stagger'){
      this.strike(g,e.cue==='stagger',strength>1,t)
    }else if(e.cue==='bump'){
      const actor=e.actor===1?1:0,car=actor?g.rival:g.player
      // Delayed wheel contacts already fire in trail(). Only chassis bumps
      // need a secondary burst, weighted by the load on each corner.
      if(p.distanceToSquared(car.pos)<.25)for(let j=0;j<4;j++){
        const load=car.corners[j].load
        if(load>GRAVITY)this.dust.compress(car,actor,j,strength*clamp(load*.082,.16,.73))
      }
    }else if(e.cue==='fire'||e.cue==='incoming'){
      const v=e.cue==='fire'?this.pulse:this.burst
      v.set(p.x,p.y,p.z,.86)
    }
  }
  update(g:Encounter,dt:number,height:number){
    const t=this.dust.time.value
    this.dust.travel.value.copy(g.player.vel)
    this.dust.viewport.value=height
    this.dust.sync();this.fragments.sync();this.sparks.sync(t)
    for(const track of this.trails)track.sync()
    for(const b of this.burns)b.update(t)
    this.flashLight.intensity=0
    this.vents.update(g,t)
    this.short.update(g.player,t,this.flashLight)
    const spilling=this.discharge.update(g,t,this.flashLight,this.pulse)
    let i=0
    for(const p of g.pulses){
      if(i===this.streaks.length)break
      const car=p.incoming?g.player:g.rival
      let target=p.end
      if(p.hit&&car.active){
        const side=struckSide(car,p.incoming?g.rival:g.player)
        const zone=struckZone(g,!p.incoming,p.air,true)
        target=contact(patch,car,side,zone,!p.incoming).applyQuaternion(car.q)
          .add(car.pos).addScaledVector(car.vel,p.duration-p.age)
      }
      this.streaks[i++].plot(p.source,target,p.age/p.duration,!p.incoming)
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
      s.material.opacity=intensity*1.73
      s.scale.set(.41+.82*intensity,.22+.4*intensity,1)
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
      s.position.set(v.x,v.y,v.z);s.material.opacity=Math.min(1.1,v.w);s.scale.setScalar(Math.sqrt(v.w)*.79)
    }
    flash(this.hot,this.burst)
    if(spilling)this.cold.visible=false
    else flash(this.cold,this.pulse)
  }
}
