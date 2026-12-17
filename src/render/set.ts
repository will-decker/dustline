import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clamp, CRATER, GATE_HALF, GATE_X, GATES, POST_DISTANCE, DISH, RIM, GOAL, FINISH, GRAVITY, spans, wrecks, relics, line, randomSequence, smooth, separation, type Boulder, type Course } from '../simulation/course'
import { GOAL_RADIUS } from '../simulation/arena'
import { distantShadow,type SunAtlas } from './sun'
import { hardware } from './models'
import { surveyMap,surveySampling,type Landscape } from './terrain'
import type { Encounter } from '../simulation/encounter'

const tmp=new T.Object3D()
const swatch=new T.Color()
const buriedRim=relics.slice(1+wrecks.length)
function chips(m:Landscape,atlas:SunAtlas){
  const mat=new T.MeshStandardMaterial({color:0x89898a,roughness:.96,metalness:.014})
  mat.onBeforeCompile=s=>{
    Object.assign(s.uniforms,atlas.uniform)
    s.uniforms.soil={value:m.powder}
    s.uniforms.clasts={value:m.gravel}
    s.uniforms.survey={value:surveyMap(m.course)}
    const stone='varying vec3 cliff,globalPoint,groundN; varying vec2 footing;\n'
    s.vertexShader=stone+surveySampling+'\n'+s.vertexShader.replace('#include <begin_vertex>',`
    #include <begin_vertex>
    cliff=position;
    globalPoint=(instanceMatrix*vec4(position,1.)).xyz;
    groundN=normalize(transformedNormal*mat3(viewMatrix));
    float radius=length(instanceMatrix[0].xyz);
    float floorY=bedrock(surveyUV(vec2(globalPoint.x,-globalPoint.z)));
    footing=vec2(globalPoint.y-floorY,radius);`)
    s.fragmentShader=distantShadow+stone+'uniform sampler2D soil,clasts;\n'+s.fragmentShader.replace('#include <color_fragment>',`
    #include <color_fragment>
    vec3 rockN=normalize(groundN);
    vec3 a=pow(abs(rockN),vec3(4.));
    a/=max(.0001,a.x+a.y+a.z);
    vec3 uvw=globalPoint*.095;
    float h=dot(a,vec3(texture2D(clasts,uvw.zy).r,texture2D(clasts,uvw.xz).r,texture2D(clasts,uvw.xy).r));
    uvw=globalPoint*.79;
    float fine=dot(a,vec3(texture2D(soil,uvw.yz).r,texture2D(soil,uvw.zx).r,texture2D(soil,uvw.yx).r));
    vec2 strata=globalPoint.zy+vec2(.43,-.36)*globalPoint.x;
    float flake=texture2D(clasts,strata*vec2(.086,.29)).r;
    float split=texture2D(soil,strata*.052).r-.61;
    float vein=abs(dot(cliff,vec3(.93,.35,-.58))+.07*(flake-.61)+.081*split-.13);
    vein=min(vein,abs(dot(cliff,vec3(-.26,.91,.55))+.099*(h-.61)-.048*split+.34)*1.53);
    float crack=(1.-smoothstep(.002,.033,vein))*smoothstep(.28,1.6,footing.y);
    // Dust fills the cuts on upward faces. The skirt uses actual surface
    // height so its dark seam runs uphill on an inclined contact patch.
    float depth=footing.x+(.61-h)*min(.19,footing.y*.2);
    float base=1.-smoothstep(.0,min(.21,footing.y*.37),depth);
    float skirt=1.-smoothstep(.01,min(.57,footing.y*.7)+.02,depth);
    float dust=clamp(skirt*.67+smoothstep(.18,.87,rockN.y)*(.41+.8*(.7-h)+.4*crack),0.,1.);
    float pitting=(.038*h+.016*flake+.016*fine+.035*split-.023*crack)*(1.-.49*dust);
    float tone=clamp(.96+1.08*(h-.61)+.84*(fine-.61)+.73*(flake-.61)+.43*split-.43*crack,.27,1.58);
    diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.93,.955,.994)*tone,vec3(.177,.171,.162)*(.44+.97*fine),dust*.79);
    diffuseColor.rgb*=1.-base*.59;
    `).replace('#include <normal_fragment_maps>',`
    #include <normal_fragment_maps>
    vec3 dx=-dFdx(vViewPosition),dy=-dFdy(vViewPosition);
    vec3 facet=cross(dx,dy);
    normal=normalize(mix(normal,facet*inversesqrt(max(1e-20,dot(facet,facet))),.33-.14*dust));
    vec3 ax=cross(dy,normal),ay=cross(normal,dx);
    float density=dot(dx,ax);
    vec3 grad=sign(density)*(dFdx(pitting)*ax+dFdy(pitting)*ay);
    float fall=1.-smoothstep(31.,108.,length(vViewPosition));
    normal=normalize(normal-fall*grad/max(abs(density),.00000012));
    `).replace('#include <aomap_fragment>',`
      float sunlight=filteredShade(globalPoint+normalize(groundN)*.149+vec3(.16,.051,.049));
      reflectedLight.directDiffuse*=mix(.045,1.,sunlight);
      reflectedLight.directSpecular*=sunlight;
      reflectedLight.indirectDiffuse*=.72-.43*base;
      reflectedLight.indirectSpecular*=.53-.31*base;
    `)
  }
  return mat
}
function scree(scene:T.Scene,c:Course,glb:T.Group,material:T.MeshStandardMaterial) {
  const rand=randomSequence(20907)
  const batches=new Map<number,Boulder[]>()
  const rocks=[...c.boulders]
  // Angular fragments in loose fans. The traffic line stays nearly clear.
  for(let i=0;i<23900;i++) {
    const s=i<6700?rand()*515-45:rand()*855+470
    const arena=Math.abs(s-CRATER)<111
    const x=(rand()-.5)*(arena?249:130)
    const f=rand()
    const r=.042+f*f*f*.45
    const clearance=separation(x,s)
    if(clearance<4.9 && (r>.131||rand()<.85))continue
    if(clearance>24&&r<.22&&!arena)continue
    if(arena&&r>.32&&Math.hypot(x,s-CRATER)<96)continue
    if((Math.abs(s-GOAL)<20||Math.abs(s-FINISH)<32)&&Math.abs(x+10)<16)continue
    if(s<14&&Math.abs(x)<11&&r>.28)continue
    const sizeY=.45+.83*rand(),angle=rand()*6.284
    rocks.push({s,x,angle,sizeY,r,kind:6+i%3})
    if(f>.74&&rand()>.46){
      for(let j=0;j<6;j++){
        rocks.push({s:s+(rand()-.5)*2.4,x:x+(rand()-.5)*3,angle:rand()*6.28,sizeY:.65+rand()*.4,
          r:(.1+rand()*.32)*r,kind:6+(i+j)%3})
      }
    }
  }
  // Debris follows the foot of fractured rock instead of a uniform field.
  for(const b of c.boulders){
    if(b.r<1.65||Math.abs(b.x)>99)continue
    const start=rand()*6.28
    for(let j=0;j<7;j++){
      const angle=start+(rand()-.5)*3.74,d=b.r*(.77+.85*rand())
      const x=b.x+d*Math.cos(angle),s=b.s+d*Math.sin(angle)
      const r=Math.min(b.r*(.027+.138*rand()**2),.49)
      if(separation(x,s)<5.7||Math.hypot(x,s-CRATER)<99&&r>.26)continue
      rocks.push({x,s,angle,r,sizeY:.61+rand()*.53,kind:6+j%3})
    }
  }
  // Fracture fans below steeper scarps. Orient narrow groups across
  // the fall line and keep every raised slab away from the three routes.
  const talus=randomSequence(181462)
  for(let i=0;i<1020;i++){
    const s=16+talus()*1204,x=(i%2?1:-1)*(9+talus()*48)
    if(Math.abs(s-CRATER)<119||Math.abs(s-GOAL)<22)continue
    const dx=c.h(x+1,s)-c.h(x-1,s),ds=c.h(x,s+1)-c.h(x,s-1)
    if(dx*dx+ds*ds<.205)continue
    const angle=Math.atan2(-dx,ds),u=Math.cos(angle),v=Math.sin(angle)
    for(let j=0;j<10;j++){
      const along=(talus()-.5)*6.1,down=talus()**2*3.14
      const a=x+u*along+v*down,b=s+v*along-u*down
      const r=.097+(.75-.16*down)*talus()**2
      if(Math.min(separation(a,b),Math.abs(a-line(b,2)))<7.3+r)continue
      rocks.push({x:a,s:b,r,angle:angle+talus()*.46,sizeY:.43+talus()*.49,kind:6+j%3})
    }
  }
  // The nine buried rim colliders already mark the torn edge of DS-04.
  // Stack large broken faces inside those volumes, then grade down to a
  // shallow fan of spall on the approach side of each fracture.
  const ejecta=randomSequence(403117)
  for(const foot of buriedRim){
    for(let j=0;j<47;j++){
      const spread=j<5?.55:1.35,angle=ejecta()*Math.PI*2
      const x=foot.x+Math.sin(angle)*foot.r*spread*ejecta()
      const s=foot.s+Math.cos(angle)*foot.r*spread*ejecta()-Math.min(j,10)*.144
      const r=foot.r*(j===0?.92:j<5?.32+.38*ejecta():.031+.26*ejecta()**3)
      if(separation(x,s)<7+r)continue
      rocks.push({x,s,r,angle:angle*.33+.56,sizeY:(j<5?.87:.59)+.58*ejecta(),kind:j<5?j:6+j%3})
    }
  }
  for(const b of rocks){
    const key=100000*b.kind+100*Math.floor((b.s+48)/48)+Math.floor(b.x/(b.kind>5?38:96))
    if(!batches.has(key))batches.set(key,[])
    batches.get(key)!.push(b)
  }
  const groups:{mesh:T.InstancedMesh,s:number,x:number,near:T.BufferGeometry,far?:T.BufferGeometry}[]=[]
  for(const list of batches.values()){
    const kind=list[0].kind
    const geo=(glb.getObjectByName('Rock'+kind) as T.Mesh).geometry
    const mesh=new T.InstancedMesh(geo,material,list.length)
    for(let i=0;i<list.length;i++){
      const {x,s,r,angle,sizeY}=list[i]
      tmp.position.set(x,c.h(x,s)+r*(sizeY*.113-.253),-s)
      tmp.scale.set(r,r*sizeY,r)
      tmp.rotation.set((rand()-.5)*.67,angle,(rand()-.5)*.47)
      tmp.updateMatrix()
      mesh.setMatrixAt(i,tmp.matrix)
      const l=.32+.48*rand()
      mesh.setColorAt(i,swatch.setRGB(l,l*.989,l*.982))
    }
    mesh.castShadow=mesh.receiveShadow=true;scene.add(mesh)
    const proxy=kind<6?glb.getObjectByName('Scree'+kind) as T.Mesh:undefined
    const span=kind>5?38:96
    groups.push({mesh,x:span*(Math.floor(list[0].x/span)+.5),s:Math.floor((list[0].s+48)/48)*48-24,near:geo,far:proxy?.geometry})
  }
  return groups
}
// Recycle a small 3D gravel bed under the camera. Indices always map back
// to the same positions if the rover reverses or a replay takes a second pass.
class Fragments {
  private stones:T.InstancedMesh[]=[]
  private keys:number[]=new Array(25)
  private readonly perCell=15
  constructor(scene:T.Scene,private c:Course,glb:T.Group,mat:T.MeshStandardMaterial){
    for(const kind of [6,7,8]){
      const mesh=new T.InstancedMesh((glb.getObjectByName('Rock'+kind) as T.Mesh).geometry,mat,25*this.perCell)
      mesh.castShadow=mesh.receiveShadow=true
      mesh.frustumCulled=false;mesh.userData.mobile=true
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      this.stones.push(mesh);scene.add(mesh)
    }
  }
  step(px:number,s:number){
    const cx=Math.floor(px/8),cs=Math.floor(s/8)
    let update=false
    for(let i=cx-2;i<=cx+2;i++)for(let j=cs-2;j<=cs+2;j++){
      const k=(i+500)%5+5*((j+500)%5),seed=i+2048*j+1572864
      if(this.keys[k]===seed)continue
      update=true;this.keys[k]=seed
      const rand=randomSequence(Math.imul(seed,0x74b5c791))
      let x=0,z=0
      for(let group=0;group<3;group++){
        for(let a=0;a<this.perCell;a++){
          const plate=a%5===0
          if(plate||a%5>2){x=(i+rand())*8;z=(j+rand())*8}
          else {x+=(rand()-.5)*.84;z+=(rand()-.5)*.72}
          const r=plate?.056+rand()**2*.099:.015+rand()**2*.056
          tmp.position.set(x,this.c.h(x,z)-r*(plate?.124:.19),-z)
          tmp.rotation.set(.58*(rand()-.5),rand()*6.283,.67*(rand()-.5))
          tmp.scale.set(r,r*(plate?.36+rand()*.29:.63+rand()*.54),r*(plate?.8:.95))
          tmp.updateMatrix()
          const l=.48+.514*rand()
          this.stones[group].setMatrixAt(k*this.perCell+a,tmp.matrix)
          this.stones[group].setColorAt(k*this.perCell+a,swatch.setRGB(l,l*.985,l*.976))
        }
      }
    }
    if(update)for(const mesh of this.stones){
      mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor!.needsUpdate=true
    }
  }
}

// One instanced, depth-tested pass for lenses, projected light pools and
// camera-facing shafts. All positions and half-widths are in world metres.
const Profile={lens:0,pool:1,flood:2,guide:3,bar:4,laser:5,arc:6,spark:7} as const
const Circuit={work:0,alarm:1,fault:2,relay:3,gateA:4,gateB:5,cell:6} as const
const ice=0x62ddff
const up=(p:T.Vector3,h:number)=>p.clone().addScaledVector(T.Object3D.DEFAULT_UP,h)
const shortCircuit=`
  float cycle(float t,float delay){
    return mod(t+delay,2.73+delay*.49);
  }
  float discharge(float t,float age){
    return (1.-smoothstep(.11,.54,age))*(.21+.79*abs(sin(t*67.2)))*step(.0001,t);
  }`
class Signals {
  time={value:0}
  cell={value:new T.Vector4()}
  private origin:number[]=[]
  private target:number[]=[]
  private energy:number[]=[]
  private control:number[]=[]
  private faults:T.Vector4[]=[]
  private reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  add(kind:number,circuit:number,p:T.Vector3,q:T.Vector3,width:number,color:number,level:number,phase=0,delay=0){
    this.origin.push(p.x,p.y,p.z,width)
    this.target.push(q.x,q.y,q.z,kind)
    const c=new T.Color(color).multiplyScalar(level)
    this.energy.push(c.r,c.g,c.b)
    this.control.push(circuit,phase,delay)
  }
  flood(p:T.Vector3,q:T.Vector3,width:number,circuit:number=Circuit.work){
    const work=circuit===Circuit.work,col=work?0xb2deff:ice
    this.add(Profile.lens,circuit,p,p,2.31,col,work?2.76:1.78)
    this.add(Profile.flood,circuit,p,q,width,col,work?.214:.137)
    this.add(Profile.pool,circuit,q,q,width,col,work?.204:.143)
  }
  fault(tip:T.Vector3,other:T.Vector3,delay:number){
    const flash=tip.clone().lerp(other,.5)
    this.faults.push(new T.Vector4(flash.x,flash.y,flash.z,delay))
    this.add(Profile.lens,Circuit.fault,flash,flash,5.68,0x89c6ff,5.73,0,delay)
    this.add(Profile.arc,Circuit.fault,tip,other,.46,0x99d8ff,15,0,delay)
    if(!delay)this.add(Profile.pool,Circuit.fault,flash,flash,7,0x61baff,.24)
    const random=randomSequence(4347+Math.round(delay*4096))
    for(let i=0;i<25;i++){
      const velocity=new T.Vector3((random()-.5)*10.2,random()*6.45-4.6,(random()-.38)*6.73)
      this.add(Profile.spark,Circuit.fault,flash,velocity,.14,i%4?0xffad46:0xff7022,8.7,random(),delay)
    }
  }
  // Local light on the broken reflector, with the same phase as each arc.
  // Keeping it in this material avoids extra dynamic lights on the whole set.
  reflector<M extends T.MeshStandardMaterial>(mat:M,c:Course):M{
    const finish=mat.onBeforeCompile,key=mat.customProgramCacheKey()
    mat.customProgramCacheKey=()=>key+'-reflector'
    mat.onBeforeCompile=(shader,renderer)=>{
      finish.call(mat,shader,renderer)
      shader.uniforms.faults={value:this.faults}
      shader.uniforms.arcTime=this.time
      shader.uniforms.survey={value:surveyMap(c)}
      shader.fragmentShader=surveySampling+shortCircuit+'uniform vec4 faults[2]; uniform float arcTime;\n'+
        shader.fragmentShader.replace('#include <opaque_fragment>',`
          // Follow the actual terrain beneath the assembly, including the
          // ribs behind the damaged panels, up to the line of thrown soil.
          vec3 fragment=cameraPosition-vViewPosition*mat3(viewMatrix);
          float contact=fragment.y-bedrock(surveyUV(vec2(fragment.x,-fragment.z)));
          float sediment=texture2D(soil,fragment.xy*vec2(.123,.039)+fragment.z*.067).r;
          contact+=1.72*(sediment-.62);
          outgoingLight*=.31+.46*smoothstep(.03,1.91,contact)+.23*smoothstep(1.1,5.63,contact);
          // Expansion joints in the pressed petals are only 5–8 cm wide.
          // Filter their shoulders in projected metres so the gaps do not
          // alternate between a full black pixel and a sunlit white edge.
          float footprint=clamp(length(fwidth(surfacePos)),.001,.61);
          if(abs(finish.b*255.-5.)<.5){
            vec3 local=surfacePos-vec3(0.,14.,0.);
            vec2 uv=vec2(dot(local,vec3(.857,0.,.515)),dot(local,vec3(.337,.757,-.560)));
            float r=length(uv);
            float theta=atan(uv.y,uv.x+.00001)*6.366198;
            float joint=abs(fract(theta+.5)-.5)*r*.15708;
            const float rings[10]=float[10](3.1,5.6,8.2,11.6,15.4,19.,22.3,25.8,29.59,34.);
            for(int j=0;j<10;j++)joint=min(joint,abs(r-rings[j]));
            float flange=1.-smoothstep(.036,.075+footprint*.58,joint);
            outgoingLight*=1.-flange*min(.47,.117/footprint);
          }
          for(int i=0;i<2;i++){
            vec3 ray=mat3(viewMatrix)*(faults[i].xyz-cameraPosition)+vViewPosition;
            float d2=dot(ray,ray);
            if(d2<169.){
              float age=cycle(arcTime,faults[i].w);
              float light=discharge(arcTime,age);
              float facing=max(.0,dot(normal,ray)*inversesqrt(d2+.001));
              float spill=(1.-smoothstep(56.,169.,d2))*(.27+.73*facing)/(1.+.41*d2);
              outgoingLight*=1.-.51*(1.-smoothstep(1.,21.,d2));
              outgoingLight+=vec3(.89,2.09,4.72)*light*spill;
            }
          }
          #include <opaque_fragment>`)
    }
    return mat
  }
  gate(post:T.Vector3,i:number,side:number,c:Course){
    const circuit=i?Circuit.gateB:Circuit.gateA
    const p=up(post,5.48),q=post.clone()
    q.x-=side*5.8;q.z+=i?-2.9:2.9;q.y=c.h(q.x,-q.z)
    this.flood(p,q,3.3,circuit)
    this.add(Profile.guide,circuit,p,up(p,22),1.43,ice,2.4)
    for(let j=0;j<3;j++){
      const from=up(p,1.29);from.x-=side*(.38+j*1.22)
      const to=from.clone();to.x-=side*.88
      for(const sign of [-1,1])this.add(Profile.bar,circuit,up(from,sign*.83),to,.43,ice,3.44,j*-.22)
    }
  }
  relay(base:T.Vector3,tip:T.Vector3){
    this.add(Profile.laser,Circuit.relay,tip,up(tip,2500),5.42,ice,7.3)
    this.add(Profile.lens,Circuit.relay,tip,tip,13,ice,6.7)
    const feed=up(base,(tip.y-base.y)*.138)
    this.add(Profile.lens,Circuit.relay,feed,feed,6.12,ice,2.31)
    this.add(Profile.guide,Circuit.relay,up(base,1.4),tip,7,ice,3.6)
    this.add(Profile.pool,Circuit.relay,base,base,11.3,ice,.47)
  }
  build(scene:T.Scene,survey:T.Texture,power:{value:number},lamps:{value:number}[]){
    const anchor=new T.Vector3()
    this.add(Profile.guide,Circuit.cell,anchor,up(anchor,16.3),1.61,0xff9435,2.86)
    this.add(Profile.lens,Circuit.cell,anchor,anchor,3.6,0xff7e25,1.26)
    this.add(Profile.pool,Circuit.cell,anchor,anchor,3.1,0xff963d,.31)
    // Subdivision makes the pools conform to the road, and supplies enough
    // points along the plasma filament for a broken, shifting silhouette.
    const plane=new T.PlaneGeometry(2,1,8,12),geo=new T.InstancedBufferGeometry()
    geo.setIndex(plane.index)
    geo.setAttribute('position',plane.attributes.position)
    geo.setAttribute('uv',plane.attributes.uv)
    geo.setAttribute('lamp',new T.InstancedBufferAttribute(new Float32Array(this.origin),4))
    geo.setAttribute('aim',new T.InstancedBufferAttribute(new Float32Array(this.target),4))
    geo.setAttribute('energy',new T.InstancedBufferAttribute(new Float32Array(this.energy),3))
    geo.setAttribute('control',new T.InstancedBufferAttribute(new Float32Array(this.control),3))
    geo.instanceCount=this.origin.length/4
    const mat=new T.ShaderMaterial({
      uniforms:{survey:{value:survey},power,clockTime:this.time,loose:this.cell,gateA:lamps[0],gateB:lamps[1],steady:{value:this.reduced?1:0}},
      transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
      vertexShader:`
        ${surveySampling}
        ${shortCircuit}
        attribute vec4 lamp,aim;
        attribute vec3 energy;
        attribute vec3 control;
        uniform float clockTime,power,gateA,gateB,steady;
        uniform vec4 loose;
        varying vec3 intensity;
        varying vec4 shape;
        void main(){
          float kind=aim.w,circuit=control.x,phase=control.y;
          float along=uv.y,across=position.x;
          float time=clockTime*(1.-steady);
          float fault=cycle(time,control.z);
          float current=1.;
          vec3 p=lamp.xyz,q=aim.xyz;
          if(circuit==${Circuit.alarm}.){
            float flash=fract(.77*time+phase);
            float blink=exp2(-321.*flash*flash)+.68*exp2(-648.*(flash-.193)*(flash-.193));
            current=mix(.122+.94*blink,.33,steady);
          }else if(circuit==${Circuit.fault}.){
            current=discharge(time,fault);
          }else if(circuit==${Circuit.relay}.){
            float ignition=1.-smoothstep(.69,1.35,power);
            current=power*(1.+2.13*ignition*(1.-steady));
          }else if(circuit==${Circuit.gateA}.)current=gateA;
          else if(circuit==${Circuit.gateB}.)current=gateB;
          else if(circuit==${Circuit.cell}.){
            p+=loose.xyz;q+=loose.xyz;current=loose.w;
          }
          float range=length(cameraPosition-p);
          float width=lamp.w;
          if(kind==${Profile.spark}.){
            float age=fault-.086*phase;
            current=(1.-steady)*step(.0,age)*(1.-smoothstep(.15,.91,age+.41*phase));
            vec3 velocity=q;
            velocity.xz+=.92*vec2(cos(phase*73.+time-fault),sin(phase*9.+time-fault));
            p+=velocity*age;p.y-=.5*${GRAVITY}*age*age;
            q=p-.036*(velocity-vec3(0.,${GRAVITY}*age,0.));
          }
          if(circuit!=${Circuit.relay}.)current*=1.-smoothstep(232.,414.,range);
          if(current<=.0001){gl_Position=vec4(2.,2.,2.,1.);return;}
          vec3 world;
          if(kind==${Profile.lens}.){
            width=max(width,range*.016);
            world=p+vec3(across,2.*along-1.,0.)*mat3(viewMatrix)*width;
          }else if(kind==${Profile.pool}.){
            world=p+vec3(across,0.,(along-.5)*2.46)*width;
            world.y=bedrock(surveyUV(vec2(world.x,-world.z)))+.034;
          }else{
            vec3 axis=q-p;
            vec3 side=normalize(cross(axis,cameraPosition-p)+vec3(.000001));
            world=mix(p,q,along);
            if(kind==${Profile.flood}.)width*=.093+.907*along;
            if(kind==${Profile.bar}.)current*=.62+.38*cos(9.14*time+phase*6.2832);
            if(kind==${Profile.arc}.){
              float noise=fract(sin(dot(vec2(along,floor(time*31.)),vec2(87.17,2.767)))*347.14);
              world+=side*(noise-.5)*.79*sin(3.14159*along);
            }
            if(kind==${Profile.guide}.||kind==${Profile.bar}.){
              if(circuit!=${Circuit.relay}.)width*=max(1.,range*.0062);
              current*=smoothstep(.88,3.6,range);
            }
            world+=side*width*across;
          }
          intensity=energy*current;
          shape=vec4(across,along,kind,time);
          gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
        }`,
      fragmentShader:`
        varying vec3 intensity;
        varying vec4 shape;
        void main(){
          float x=shape.x,y=shape.y,kind=shape.z,t=shape.w;
          float r2=x*x+(2.*y-1.)*(2.*y-1.);
          float halo=exp2(-6.*x*x);
          float core=exp2(-332.*x*x);
          float value;
          if(kind<.5){
            value=exp2(-198.*r2)+.197*exp2(-24.*r2)+.046*exp2(-5.*r2);
          }else if(kind<1.5){
            value=exp2(-3.84*r2)*(1.-smoothstep(.44,1.,r2));
          }else if(kind<2.5){
            value=exp2(-3.6*x*x)*(1.-smoothstep(.27,1.,abs(x)))*(.25+.75*exp(-3.1*y))*(1.-smoothstep(.66,1.,y));
          }else if(kind<3.5){
            float pulse=fract(1.76*y-.76*t);
            value=(core*(.52+.48*exp2(-37.*pulse*pulse))+.073*halo)*(1.-smoothstep(.22,1.,y));
          }else if(kind<4.5){
            value=exp2(-24.*x*x)+.13*halo;
          }else if(kind<5.5){
            value=(core+.14*exp2(-38.*x*x)+.021*halo)*(.94+.06*sin(1111.*y-9.*t));
          }else{
            value=core+.26*halo;
          }
          gl_FragColor=vec4(intensity*value,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    mat.forceSinglePass=true
    const mesh=new T.Mesh(geo,mat)
    mesh.frustumCulled=false;mesh.renderOrder=3
    scene.add(mesh)
  }
  step(t:number,game?:Encounter){
    this.time.value=this.reduced?0:t
    const arena=game?.arena
    if(arena&&arena.carrier===-1&&!arena.respawning){
      this.cell.value.set(arena.cell.x,arena.cell.y,arena.cell.z,1)
    }else this.cell.value.w=0
  }
}

// The fixtures are expressed in the same Y-up local coordinates as the
// exported meshes. Curves are merged once. Only the loose ends can swing.
class Harness {
  private cables:T.BufferGeometry[]=[]
  private wire(p:T.Vector3,q:T.Vector3,bend:T.Vector3,width:number,tied=false){
    const a=p.clone().lerp(q,.36).add(bend),b=p.clone().lerp(q,.73).addScaledVector(bend,.71)
    const path=new T.CatmullRomCurve3([p,a,b,q])
    const tube=new T.TubeGeometry(path,22,width,6)
    const uv=tube.getAttribute('uv'),colors=new Float32Array(3*uv.count)
    const length=path.getLength(),phase=this.cables.length*2.17
    for(let i=0;i<uv.count;i++){
      const u=uv.getX(i),dist=(1-u)*length
      const travel=tied?Math.sin(u*Math.PI)*.15:u*u*.67
      uv.setXY(i,travel,Math.sqrt(GRAVITY/length))
      const c=!tied&&dist<.73?0xc07941:dist<1.38&&dist>.96?0xe78a36:0x302e2c
      swatch.setHex(c).toArray(colors,i*3)
    }
    tube.setAttribute('color',new T.BufferAttribute(colors,3))
    tube.setAttribute('offsetPhase',new T.BufferAttribute(new Float32Array(uv.count).fill(phase),1))
    this.cables.push(tube)
  }
  gantry(origin:T.Vector3){
    for(const sign of [-1,1]){
      const p=origin.clone().add(new T.Vector3(sign*16.3,9.15,1.34))
      this.wire(p,p.clone().add(new T.Vector3(-sign*2.16,-4.23,1.19)),new T.Vector3(sign*.72,-.16,.69),.055)
      this.wire(p,p.clone().add(new T.Vector3(-sign*8.47,0.,-.22)),new T.Vector3(0,-1.52,.49),.071,true)
    }
  }
  dish(dish:T.Mesh,lights:Signals){
    // DS-04 has 40 radial longerons. Reconstruct its parabolic rim to
    // register the strobes on the existing caps and wires on the torn ribs.
    const normal=new T.Vector3(-.39,.654,.648).normalize()
    const u=new T.Vector3(.857,0,.515).normalize(),v=new T.Vector3().crossVectors(normal,u).normalize()
    const rim=(k:number,r:number,h:number)=>{
      const a=k*Math.PI/20
      return new T.Vector3(0,14,0).addScaledVector(u,r*Math.cos(a)).addScaledVector(v,r*Math.sin(a))
        .addScaledVector(normal,r*r*.0077+h).applyMatrix4(dish.matrix)
    }
    for(const k of [0,5,10,15,20,25,35]){
      const p=rim(k,34,1.07)
      lights.add(Profile.lens,Circuit.alarm,p,p,5.42,k%10?0xff7018:0xff2811,4.2,k*.029)
    }
    for(const [k,r,length,reach] of [[6,33.9,13,2.9],[13,34,8.6,-2.4],[20,34,13.4,-1.25],[22,25.8,9.4,-2.57],[38,34,9.6,1.6]]){
      const p=rim(k,r,-.34)
      const q=p.clone().add(new T.Vector3(reach,-length,2.68))
      this.wire(p,q,new T.Vector3(-reach*.68,.48,2.48),.093)
    }
    this.wire(rim(15,34,-.33),rim(20,34,-.33),new T.Vector3(-2.54,-7.62,3.79),.073,true)
    const left=rim(21,34,-.23),right=rim(22,22.32,-.19)
    const tip=left.clone().lerp(right,.38).add(new T.Vector3(0,-5.7,2.74))
    const other=tip.clone().add(new T.Vector3(1.65,-.71,.34))
    this.wire(left,tip,new T.Vector3(-1.1,-1.06,1.57),.108,true)
    this.wire(right,other,new T.Vector3(.65,-.98,1.48),.096,true)
    lights.fault(tip,other,0)
    // A second severed connection at the absent upper-right petal.
    const hot=rim(2.2,19.5,.82),cold=rim(2.81,20.9,1.12)
    this.wire(rim(2,22.3,-.27),hot,new T.Vector3(.48,-1.03,1.37),.09,true)
    this.wire(rim(3,22.3,-.27),cold,new T.Vector3(.49,-.73,.93),.09,true)
    lights.fault(hot,cold,1.49)
  }
  build(scene:T.Scene,clockTime:{value:number}){
    const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.69,metalness:.29})
    mat.onBeforeCompile=shader=>{
      shader.uniforms.clockTime=clockTime
      shader.vertexShader='uniform float clockTime; attribute float offsetPhase;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float swing=clockTime*uv.y+offsetPhase;
        transformed.x+=uv.x*sin(swing);
        transformed.z+=uv.x*.43*cos(swing);
        transformed.y+=.041*uv.x*sin(swing)*sin(swing);`)
    }
    const mesh=new T.Mesh(mergeGeometries(this.cables),mat)
    mesh.receiveShadow=true;mesh.userData.mobile=true;scene.add(mesh)
    return mesh
  }
}

// All plant parts are static. Batch by station and stock so the PV grid,
// hundreds of truss members and cable segments cost three draws per bank.
type Fixture={mesh:T.Object3D,s:number,far:number}
const point=(x:number,y:number,z:number)=>new T.Vector3(x,y,z)
const turn=(x:number,y:number,z=0)=>new T.Quaternion().setFromEuler(new T.Euler(x,y,z,'YXZ'))
const steel=0x6d7072,titanium=0xa5a6a4,paint=0xc0bfb3,oxide=0x434244,seal=0x232326,amber=0xcf571b
function industrial(m:Landscape,atlas:SunAtlas,pv=false){
  const mat=new T.MeshStandardMaterial({roughness:pv?.29:.54,metalness:pv?.42:.38})
  mat.customProgramCacheKey=()=>pv?'collector-glass':'weathered-steel'
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,atlas.uniform)
    shader.uniforms.dust={value:m.powder}
    shader.uniforms.wear={value:m.gravel}
    shader.uniforms.survey={value:surveyMap(m.course)}
    const vars='varying vec3 station; varying vec2 panel,edgeScale;\n'
    shader.vertexShader=vars+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      station=(instanceMatrix*vec4(position,1.)).xyz;
      panel=uv;
      vec3 size=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      edgeScale=abs(normal.x)>.5?size.zy:abs(normal.y)>.5?size.xz:size.xy;`)
    shader.fragmentShader=distantShadow+surveySampling+vars+'uniform sampler2D dust,wear;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 at=station.xy+station.z*vec2(.79,.41);
        float grime=texture2D(dust,at*.32).r;
        float scuff=texture2D(wear,at*vec2(.063,.48)).r;
        float mottling=texture2D(wear,at*vec2(.013,.004)).r;
        float stain=texture2D(dust,at*vec2(.27,.013)).r;
        vec2 seams=(.5-abs(panel-.5))*edgeScale;
        // Derivative helper pixels can extrapolate the UV far outside a
        // thin beam in the low resolution reflection capture. Bound the
        // bevel before exponentiation to keep the radiance probe finite.
        float edge=max(0.,min(seams.x,seams.y));
        float chip=(1.-smoothstep(.012,.068,edge))*(1.-smoothstep(.12,.59,scuff));
        float wash=clamp(.44*(mottling-.58)+.38*(stain-.64)+.52*(scuff-.6)+.56*(grime-.62),-.59,.43);
        float soilHeight=bedrock(surveyUV(vec2(station.x,-station.z)));
        float height=station.y-soilHeight+.18*(grime-.6);
        float skirt=1.-smoothstep(.04,1.21,height);
        diffuseColor.rgb*=.91+wash;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.17,.155,.137),chip*.61+skirt*.31);
        diffuseColor.rgb*=1.-.73*(1.-smoothstep(.015,.37,height));
        ${pv?`
          // Silver collectors and thin bus bars disappear independently
          // below pixel scale. Avoid a shimmering grid at glancing angles.
          vec2 cell=panel*vec2(12.,5.);
          vec2 span=max(fwidth(cell),vec2(.0001));
          vec2 d=abs(fract(cell+.5)-.5);
          vec2 rim=(1.-smoothstep(vec2(.007),.014+span,d))*min(vec2(1.),.046/span);
          float trace=abs(fract(cell.x*6.+.5)-.5);
          float wire=(1.-smoothstep(.01,.029+span.x*5.,trace))*(1.-smoothstep(.021,.13,span.x));
          diffuseColor.rgb*=.88+.19*fract(dot(floor(cell),vec2(.73,.41)));
          float sediment=(1.-smoothstep(.01,.25,panel.y+.29*wash))*.34;
          diffuseColor.rgb+=vec3(.17,.19,.21)*max(rim.x,rim.y)+vec3(.041,.043,.045)*wire;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.109,.105,.098),sediment);
        `:''}`)
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=clamp(roughnessFactor+wash*.34+skirt*.45+chip*.19,.17,.98);`)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        // Roll the steel edges and let fractures in the finish catch the sun.
        float bump=-.008*exp(-edge*67.)+.0012*wash-.001*chip;
        vec3 dx=-dFdx(vViewPosition),dy=-dFdy(vViewPosition);
        vec3 u=cross(dy,normal),v=cross(normal,dx);
        float area=dot(dx,u);
        vec3 grad=sign(area)*(u*dFdx(bump)+v*dFdy(bump));
        normal=normalize(normal-grad/max(.000001,abs(area)));`)
      .replace('#include <aomap_fragment>',`
        vec3 worldN=transformDirectionByInverseViewMatrix(normal,viewMatrix);
        float lit=filteredShade(station+worldN*.145+vec3(.083,.032,.028),worldN);
        lit=mix(lit,1.,.73*(1.-smoothstep(18.,34.,length(vViewPosition))));
        reflectedLight.directDiffuse*=lit;
        reflectedLight.directSpecular*=lit;
        reflectedLight.indirectDiffuse*=.76;
        reflectedLight.indirectSpecular*=.74;`)
  }
  return mat
}
class Works {
  private parts:{matrix:T.Matrix4,color:number}[][]=[[],[],[]]
  private shapes=[new T.BoxGeometry(),new T.CylinderGeometry(1,1,1,8),new T.BoxGeometry()]
  private metal:T.Material
  private glass:T.Material
  constructor(private scene:T.Scene,m:Landscape,atlas:SunAtlas,private objects:Fixture[]){
    this.metal=industrial(m,atlas)
    this.glass=industrial(m,atlas,true)
  }
  box(p:T.Vector3,w:number,h:number,d:number,color:number,q?:T.Quaternion,stock=0){
    const matrix=new T.Matrix4().makeScale(w,h,d)
    if(q)matrix.premultiply(new T.Matrix4().makeRotationFromQuaternion(q))
    this.parts[stock].push({matrix:matrix.setPosition(p),color})
  }
  beam(p:T.Vector3,q:T.Vector3,w:number,color:number,round=false){
    const dir=q.clone().sub(p)
    const length=dir.length()
    this.box(p.clone().lerp(q,.5),w,length,w,color,new T.Quaternion().setFromUnitVectors(T.Object3D.DEFAULT_UP,dir.normalize()),round?1:0)
  }
  cable(p:T.Vector3,q:T.Vector3,sag:number,r:number){
    const n=Math.max(6,Math.ceil(p.distanceTo(q)/2.25))
    let last=p
    for(let i=1;i<=n;i++){
      const t=i/n,at=p.clone().lerp(q,t)
      at.y-=4*sag*t*(1-t)
      this.beam(last,at,r,seal,true);last=at
    }
  }
  batch(s:number,far=460){
    for(const [kind,parts] of this.parts.entries()){
      if(!parts.length)continue
      const mesh=new T.InstancedMesh(this.shapes[kind],kind===2?this.glass:this.metal,parts.length)
      for(const [i,p] of parts.entries()){
        mesh.setMatrixAt(i,p.matrix)
        mesh.setColorAt(i,swatch.setHex(p.color))
      }
      mesh.name=kind===2?'PV cells':kind===1?'Feed lines':'Steelwork'
      mesh.receiveShadow=mesh.castShadow=true
      mesh.matrixAutoUpdate=false
      this.scene.add(mesh);this.objects.push({mesh,s,far})
      parts.length=0
    }
  }
}
// Reserve the swept widths of all three paths, including the interceptor
// in the first 24 m where separation() normally ignores its approach.
function verge(s:number,side:number,setback:number,halfDepth=3){
  let limit=-Infinity
  for(let t=s-halfDepth;t<=s+halfDepth;t++)for(let i=0;i<3;i++)limit=Math.max(limit,side*line(t,i))
  return side*(limit+setback)
}

function collectors(w:Works,c:Course,stations:number[],side:number,outer=false){
  let previous:T.Vector3|undefined
  for(const s of stations){
    const x=verge(s,side,outer?39.2:side<0&&s<48?20.4:16.45,6)
    const foot=c.h(x,s),road=c.h(line(s),s)
    const h=outer?Math.max(foot+5.9,road+8.7):Math.max(foot+6.15,road+(side>0?Math.max(6.5,(x-line(s))*.267):7.03))
    const pivot=point(x,h,-s)
    const q=turn(-.934+.062*Math.sin(s*.35),.29+.036*Math.cos(s*.18))
    const local=(a:number,b:number,d:number)=>point(a,b,d).applyQuaternion(q).add(pivot)
    // Paired cast footings, insulated drive and forked elevation yoke.
    w.box(point(x,foot-.56,-s),3.47,3.94,3.11,oxide)
    w.box(point(x,foot+1.39,-s),3.58,.19,3.23,steel)
    w.box(point(x,foot+1.64,-s),2.63,.37,2.47,titanium)
    w.box(point(x,(foot+h)*.5,-s),1.25,h-foot-1.,1.28,steel)
    w.box(point(x,foot+2.15,-s),1.38,.58,1.4,oxide)
    w.box(point(x,foot+2.38,-s),1.43,.146,1.43,amber)
    w.box(point(x,h-.94,-s),2.19,.84,1.73,oxide)
    if(!outer){
      w.box(point(x,foot+.61,-s+1.561),1.83,1.21,.094,seal)
      for(let j=0;j<4;j++)w.box(point(x,foot+.43+j*.191,-s+1.62),1.59,.08,.096,steel)
      for(const sign of [-1,1]){
        w.box(point(x+sign*.47,(h+foot)*.5,-s+.68),.14,h-foot-2.66,.21,titanium)
        w.box(point(x+sign*1.24,foot+.36,-s+1.52),.24,1.85,.22,steel)
      }
      const socket=point(x,foot+2.09,-s+.69)
      w.cable(socket,point(x+1.18,foot+.62,-s+1.65),.68,.073)
    }
    w.beam(local(-9.46,0,-.47),local(9.46,0,-.47),.258,steel,true)
    for(const sign of [-1,1]){
      w.beam(point(x+sign*.56,foot+1.13,-s),local(sign*4.4,0,-.47),.38,oxide)
      w.beam(local(sign*4.4,0,-.47),local(sign*8.7,0,-.17),.17,titanium)
      w.box(local(sign*4.38,0,-.43),1.04,.92,.91,steel,q)
      w.box(local(sign*4.38,0,-.44),.59,.96,.96,amber,q)
    }
    for(const wing of [-1,1]){
      // Split leaves with a daylight gap through the tracker shaft.
      w.box(local(wing*4.91,0,0),9.54,9.06,.16,oxide,q)
      w.box(local(wing*4.91,0,.12),9.38,8.87,.058,0x25333e,q,2)
      for(const y of [-4.48,.01,4.48])w.box(local(wing*4.91,y,.069),9.59,.094,.26,steel,q)
      for(const dx of [.24,4.91,9.58]){
        w.box(local(wing*dx,0,-.024),.101,9.14,.41,titanium,q)
        w.beam(local(wing*dx,-3.94,-.2),local(wing*dx,0,-.91),.13,steel)
        w.beam(local(wing*dx,3.94,-.2),local(wing*dx,0,-.91),.13,steel)
      }
    }
    if(!outer){
      const bus=point(x-side*1.12,h-2.17,-s)
      w.box(bus,1.37,.98,1.28,oxide)
      w.box(up(bus,.39),1.46,.096,1.39,titanium)
      w.cable(bus,local(-side*4.8,-1.9,-.57),1.65,.076)
      if(previous){
        w.cable(previous,bus,1.29,.11)
        w.cable(up(previous,.3),up(bus,.3),.96,.067)
      }
      previous=bus
    }
  }
}
function bridge(w:Works,c:Course,signals:Signals,s:number,high:boolean){
  const left=verge(s,-1,high?16.6:14.7,6),right=verge(s,1,high?17.8:14.7,6)
  const mid=(left+right)*.5,span=right-left,depth=high?3.15:2.28
  let ground=-Infinity
  for(let z=s-5;z<=s+5;z++)for(let x=left;x<=right;x++)ground=Math.max(ground,c.h(x,z))
  const deck=ground+(high?11.42:10.71),top=deck+(high?5.06:3.71)
  const at=(x:number,y:number,d=0)=>point(x,y,-s+d)
  const count=high?12:10,step=span/count
  const mainPier=s===318?-1:1
  // Closed box girder, two open trusses, a grated shoulder and EVA rails.
  w.box(at(mid,deck),span+7.8,.89,depth*2,oxide)
  if(high)w.box(at(mid,top),span+8.4,.51,depth*2+.52,steel)
  // Exposed service trays along the soffit, extending through the supports.
  for(const side of [-1,1]){
    w.box(at(mid,deck-.53,side*depth*.62),span+6.87,.33,.61,steel)
    w.beam(at(left-2,deck-.77,side*depth*.43),at(right+2,deck-.77,side*depth*.43),.184,side>0?oxide:amber,true)
  }
  for(let j=0;j<=count;j++){
    const x=left+step*j
    w.box(at(x,deck-.71),.27,.21,depth*2+.17,titanium)
    if(j<count)w.beam(at(x,deck-.61,-depth),at(x+step,deck-.61,depth),.146,oxide)
    if(!high)w.box(at(x,top),.37,.33,depth*2,steel)
  }
  for(const sign of [-1,1]){
    const z=sign*depth
    w.box(at(mid,deck,z),span+8.22,.95,.39,titanium)
    w.box(at(mid,deck+.17,z+sign*.22),span+8.3,.156,.064,seal)
    w.box(at(mid,top,z),span+8.41,.62,.62,paint)
    w.box(at(mid,top+1.52,z),span+7.97,.092,.091,amber)
    for(let j=0;j<=count;j++){
      const x=left+j*step
      w.box(at(x,(top+deck)*.5,z),.23,top-deck,.26,steel)
      w.box(at(x,top+1,z),.094,1.1,.094,titanium)
      if(j===count)continue
      const y=j%2?top:deck
      w.beam(at(x,y,z),at(x+step,deck+top-y,z),high?.42:.32,j%5===1?amber:high?paint:steel)
      w.box(at(x,y,z+sign*.19),.91,.87,.19,oxide)
      for(const offset of [-.28,.28])w.box(at(x+offset,y,z+sign*.312),.115,.115,.088,titanium)
    }
    // All diagonals below the deck stay on the outside of the safety margin.
    const x=sign>0?right:left,base=c.h(x,s)
    const crown=top+(high&&sign===mainPier?7.13:2.72)
    w.box(at(x,base-.19),5.42,5.82,depth*2+1.54,oxide)
    w.box(at(x,base+2.47),5.62,.62,depth*2+1.74,titanium)
    w.box(at(x,base+2.94),4.71,.37,depth*2+1.12,seal)
    for(const side of [-1,1]){
      const u=side*depth
      w.box(at(x,(base+crown)*.5,u),2.22,crown-base,1.58,paint)
      w.box(at(x+sign*.93,(base+crown)*.5,u),.53,crown-base,1.81,steel)
      w.box(at(x,base+4.36,u),2.31,1.86,1.68,amber)
      w.box(at(x,base+5.81,u),2.38,.41,1.72,seal)
      w.beam(at(x,base+4,u),at(x-sign*6.7,deck,u),.87,steel)
      w.beam(at(x,deck-5,u),at(x-sign*6.7,deck,u),.4,paint)
    }
    for(const offset of [-1,1]){
      w.box(at(x+offset*2.29,base+1.02,depth+.8),.34,2.74,.21,steel)
      w.box(at(x+offset*.73,(base+deck)*.5,depth+.84),.16,deck-base-4,.19,oxide)
      w.beam(at(x-sign*1.22,base+2.9,offset*depth),at(x-sign*1.22,deck-.56,offset*depth),.13,titanium,true)
    }
    const ladder=x+sign*1.73
    for(const a of [-1,1])w.box(at(ladder+.45*a,(base+deck)*.5+1,depth+1.01),.074,deck-base-2,.079,titanium)
    for(let i=base+2.41;i<deck;i+=.43)w.box(at(ladder,i,depth+1.01),.91,.076,.08,steel)
    w.box(at(x,deck+2.02),6.92,4.39,depth*2+2.3,high?paint:steel)
    w.box(at(x,deck+2.06,depth+1.18),6.29,3.71,.21,oxide)
    w.box(at(x-sign*2.09,deck+2.11,depth+1.36),1.07,3.76,.25,amber)
    for(let j=0;j<7;j++)w.box(at(x+sign*.66,deck+1.11+j*.28,depth+1.37),3.31,.119,.38,titanium)
    for(let i=0;i<4;i++){
      const y=base+2.73+(deck-base-2.73)*i/4
      w.beam(at(x,y,i%2?depth:-depth),at(x,y+(deck-base-2.73)/4,i%2?-depth:depth),.54,oxide)
    }
    w.box(at(x,crown),2.73,.84,depth*2+1.29,steel)
    w.box(at(x,crown-.84),2.48,1.23,depth*2+.98,amber)
    const lamp=at(x,crown+1.04,depth)
    w.beam(at(x,crown,depth),lamp,.15,oxide,true)
    signals.add(Profile.lens,Circuit.alarm,lamp,lamp,4.1,0xff3f14,3.7,s*.011)
    if(high&&sign===mainPier){
      w.box(at(x,(crown+top)*.5),1.28,crown-top,depth*2,oxide)
      for(const u of [-depth,depth])for(const offset of [10,16,24]){
        const q=at(x-sign*offset,top,u)
        w.beam(at(x,crown-.78,u),q,.116,steel,true)
        w.box(q,.83,.78,.86,amber)
      }
    }
    const socket=at(x-sign*4.46,deck-.48,depth-.25)
    w.box(socket,1.81,.53,1.07,seal)
    signals.add(Profile.lens,Circuit.work,up(socket,-.28),socket,1.87,0xffe1ae,1.68)
  }
  // The feed gallery continues out to a switch house on the sunward
  // bank. At this sun angle the far span throws the shadow on the road.
  const end=high?(s===72?64:74):right+4
  if(high){
    const start=right+3.9,bays=6,bay=(end-start)/bays
    const base=c.h(end,s)
    w.box(at(end,base-1.4),7.4,7.4,depth*2+3.2,oxide)
    w.box(at(end,(base+deck)*.5),5.8,deck-base,depth*2+1.4,steel)
    w.box(at(end,deck+2),7.4,6.2,depth*2+2.4,paint)
    w.box(at(end,deck+1.81,depth+1.25),6.35,4.84,.29,seal)
    for(let k=-5;k<=5;k++)w.box(at(end+k*.56,deck+1.81,depth+1.48),.24,4.45,.51,titanium)
    for(const u of [-2,0,2]){
      w.beam(at(end+u,deck+5),at(end+u,deck+7.79),.37,oxide,true)
      for(let j=0;j<5;j++)w.box(at(end+u,deck+5.61+j*.39),1.24,.16,1.24,steel)
    }
    w.box(at((start+end)*.5,deck),end-start,.89,depth*2,oxide)
    for(const sign of [-1,1]){
      const z=sign*depth
      w.box(at((start+end)*.5,deck,z),end-start,.89,.39,titanium)
      w.box(at((start+end)*.5,deck+3.64,z),end-start,.41,.43,steel)
      for(let j=0;j<bays;j++){
        const x=start+bay*j,y=j%2?deck:deck+3.64
        w.beam(at(x,y,z),at(x+bay,deck*2+3.64-y,z),.39,paint)
      }
      w.cable(at(right,top+1.82,z),at(end,deck+7.53,z),3.84,.121)
    }
  }else{
    // Enclose the inverters on the low span. From underneath, the
    // maintenance hatch and exposed conduits still read separately.
    const cx=left+step*3.73,width=step*4.72
    w.box(at(cx,deck+2.09),width,3.99,depth*2+1.81,oxide)
    w.box(at(cx,deck+2.02,depth+.94),width-.67,3.33,.27,steel)
    for(let i=0;i<4;i++){
      const u=cx+(i-1.5)*step
      w.box(at(u,deck+1.99,depth+1.11),step-.21,2.91,.19,i===3?amber:seal)
      if(i===3){
        for(const d of [-.72,0,.72])w.box(at(u+d,deck+2,depth+1.23),.33,2.15,.072,oxide,turn(0,0,-.29))
      }else for(let k=0;k<6;k++)w.box(at(u,deck+1.05+.37*k,depth+1.28),step-.49,.16,.39,titanium,turn(.35,0))
    }
    w.box(at(cx,deck+4.04),width+.71,.34,depth*2+2.32,paint)
    w.cable(at(cx+width*.5,deck+1.45,depth+1.04),at(right,deck+1.41,depth+1.04),2.68,.148)
  }
  for(const [y,d,r,col] of [[1.41,-.61,.65,steel],[2.6,.92,.46,oxide],[1.27,1.62,.29,amber]]){
    w.beam(at(left-3,deck+y,d),at(end,deck+y,d),r,col,true)
    for(let j=0;j<=count;j+=2){
      const x=left+step*j
      w.beam(at(x-.13,deck+y,d),at(x+.13,deck+y,d),r+.15,titanium,true)
    }
  }
  w.cable(at(left,deck+.51,depth+.53),at(right,deck+.51,depth+.53),1.08,.101)
  w.cable(at(left,top+.46,-depth),at(right,top+.46,-depth),2.32,.14)
  w.batch(s,840)
}

function impactSite(w:Works,c:Course){
  const rand=randomSequence(4875)
  for(const [i,o] of buriedRim.entries()){
    const base=c.h(o.x,o.s),sign=i%2?1:-1
    const roll=sign*(.21+rand()*.88),q=turn(-.58-rand()*.52,rand()-.32,roll)
    const pivot=point(o.x,base+.84+rand(),-o.s+o.r*.59)
    const bent=(x:number,y:number,z:number)=>point(x,y,z).applyQuaternion(q).add(pivot)
    // Fold a reflector petal across the break, exposing its inner face,
    // a ripped basalt-stained flange and two longitudinal stiffeners.
    const width=o.r*1.26,length=o.r*1.37
    w.box(pivot,width,length,.24,i===1||i===6?amber:i%3?paint:steel,q)
    for(const side of [-1,1]){
      w.box(bent(width*.43*side,0,.18),.18,length+.31,.16,oxide,q)
      w.box(bent(0,side*length*.5,0),width,.18,.38,titanium,q)
    }
    const fold=turn(-.51*sign,0)
    const hinge=bent(0,length*.5,0)
    const bentQ=q.clone().multiply(fold)
    w.box(point(0,.57,0).applyQuaternion(bentQ).add(hinge),width,1.14,.18,i%2?steel:titanium,bentQ)
    if(i%2&&i+1<buriedRim.length){
      const next=buriedRim[i+1]
      const from=point(o.x-o.r*.83,base+4.57,-o.s+o.r*.45)
      const to=point(next.x+next.r*.87,c.h(next.x,next.s)-.37,-next.s+next.r*.81)
      const lower=point(.04,-1.28,1.28)
      const node=(t:number,k:number)=>from.clone().lerp(to,t).addScaledVector(lower,k)
      w.beam(from,to,.34,paint)
      w.beam(node(0,1),node(1,1),.32,steel)
      w.beam(node(.13,0),node(.13,1),.41,amber)
      w.beam(node(0,1),node(.09,1).add(point(-1.5,-1.18,.71)),.19,titanium)
      for(let j=0;j<7;j++)w.beam(node(j/7,j%2),node((j+1)/7,1-j%2),.17,j===3?amber:titanium)
      w.cable(node(.05,1),node(.68,0),2.72,.084)
    }
    for(let j=0;j<7;j++){
      const x=o.x+(rand()-.5)*o.r*2.4,s=o.s-rand()*o.r*1.72
      w.box(point(x,c.h(x,s)+.045,-s),.23+rand()*1.9,.086,.27+.56*rand(),j===0?amber:j%2?oxide:titanium,turn(rand()-.5,rand()*4,rand()-.47))
    }
  }
  w.batch(DISH.s,570)
}

function infrastructure(scene:T.Scene,m:Landscape,atlas:SunAtlas,signals:Signals,objects:Fixture[]){
  const w=new Works(scene,m,atlas,objects),c=m.course
  // The shadow of each inclined wing travels west and down-course.
  // Leave daylight over the fork and jump before the last collector yard.
  collectors(w,c,[20,39],1)
  collectors(w,c,[21,39,57],-1)
  collectors(w,c,[14,31],1,true)
  w.batch(32,390)
  collectors(w,c,[84,115,138],1)
  collectors(w,c,[84,101,120,137],-1)
  collectors(w,c,[85,107,130],1,true)
  w.batch(110,390)
  collectors(w,c,[266,289,305],1)
  collectors(w,c,[285,302],-1)
  w.batch(285,440)
  bridge(w,c,signals,72,true)
  bridge(w,c,signals,155,false)
  bridge(w,c,signals,318,true)
  impactSite(w,c)
  // Small survey parties occupy individual shoulders. Each tripod foot
  // is pinned to the local slope, even in the uneven cover by the fork.
  let start=32
  for(const [s,side,kind] of [[32,-1,1],[65,1,0],[94,-1,2],[137,1,1],[179,-1,0],[238,1,2],[264,-1,1],
    [291,1,0],[335,-1,2],[378,1,1],[491,-1,0],[564,1,1],[642,-1,2],[907,1,1],[986,-1,0],[1056,1,2],[1195,-1,1]]){
    if(s-start>157){w.batch(start+78,265);start=s}
    const x=verge(s,side,8.91)
    if(separation(x,s)<8)continue
    const p=point(x,c.h(x,s),-s)
    if(kind===0){
      w.box(p,3.46,1.55,2.02,oxide)
      w.box(up(p,1.43),2.95,1.68,1.69,paint)
      w.box(up(p,2.31),3.17,.22,1.88,steel)
      w.box(p.clone().add(point(-1.04,1.52,.86)),.44,1.42,.069,amber)
      for(let j=0;j<5;j++)w.box(p.clone().add(point(.36,1.19+.167*j,.89)),1.47,.072,.17,seal)
    }else if(kind===1){
      for(let j=0;j<3;j++){
        const a=j*2.094+.31,u=x+1.24*Math.cos(a),v=s+1.24*Math.sin(a)
        const foot=point(u,c.h(u,v)-.13,-v)
        w.beam(foot,up(p,2.08),.076,amber,true)
        w.beam(foot,foot.clone().lerp(up(p,2.08),.42),.104,steel,true)
      }
      w.box(up(p,2.22),.91,.53,.62,paint,turn(0,-side*.41))
      w.beam(up(p,2.27),up(p,3.62),.038,oxide,true)
      w.box(p.clone().add(point(-.11,2.23,.314)),.336,.29,.28,seal)
    }else{
      const end=point(x+1.76*side,c.h(x+1.76*side,s+5),-s-5)
      for(const anchor of [p,end]){
        w.box(anchor,1.24,1.27,1.32,steel)
        w.beam(up(anchor,.58),up(anchor,1.63),.21,oxide,true)
        w.box(up(anchor,1.36),.71,.27,.72,amber)
      }
      w.cable(up(p,1.09),up(end,1.12),.85,.083)
    }
  }
  w.batch(start+78,265)
}

export class SetDressing {
  readonly boom={value:new T.Vector4(0,0,0,0)}
  private fragments:Fragments
  groups
  lights:T.Sprite[]=[]
  headlamp:T.Sprite
  terminal:T.Sprite
  private route:T.Object3D[]=[]
  private duel:T.Object3D[]=[]
  private active:T.Sprite[][]=[[],[]]
  private lamps=[{value:0},{value:0}]
  private rings:T.MeshBasicMaterial[]=[]
  private glowPoles=new Map<T.Mesh,T.Sprite>()
  private objects:Fixture[]=[]
  private currentDuel=false
  private course:Course
  gate:T.Vector3
  mast:T.Vector3
  power={value:0}
  private masts:{mesh:T.Mesh; angle:number; fold:number}[]=[]
  private restored:T.Sprite[]=[]
  private signals=new Signals()
  private harness:T.Mesh
  constructor(scene:T.Scene,m:Landscape,glb:T.Group,glow:T.Texture,atlas:SunAtlas,deep:T.Group){
    const c=this.course=m.course
    const basalt=chips(m,atlas)
    this.groups=scree(scene,c,glb,basalt)
    this.fragments=new Fragments(scene,c,glb,basalt)
    const kitMaterial=()=>hardware(m.powder,false,undefined,this.power,undefined,atlas,this.boom)
    const mat=kitMaterial()
    const place=(name:string,x:number,s:number,angle=0,scale=1,offsetY=0)=>{
      const mesh=new T.Mesh(((glb.getObjectByName(name)??deep.getObjectByName(name)) as T.Mesh).geometry,mat)
      mesh.position.set(x,c.h(x,s)+offsetY,-s);mesh.rotation.y=angle;mesh.scale.setScalar(scale)
      mesh.castShadow=mesh.receiveShadow=true
      if(name==='Beacon'||name==='Wayfinder'||name==='Launch'){
        this.masts.push({mesh,angle,fold:0})
        mesh.userData.mobile=true
      }
      mesh.updateMatrix();mesh.matrixAutoUpdate=false
      scene.add(mesh)
      const far=name==='Tower'||name==='Dish'?1640:name==='Gantry'?650:name==='Beacon'?183:355
      this.objects.push({mesh,s,far})
      return mesh
    }
    const light=(p:T.Vector3,color:number,diameter:number)=>{
      const sprite=new T.Sprite(new T.SpriteMaterial({map:glow,color,depthWrite:false,blending:T.AdditiveBlending,transparent:true,toneMapped:false}))
      sprite.position.copy(p);sprite.scale.setScalar(diameter);scene.add(sprite)
      return sprite
    }
    const signals=this.signals,harness=new Harness()
    infrastructure(scene,m,atlas,signals,this.objects)
    const mastScale=1.93
    const relay=place('Tower',-42,458,.56,1.36,-.64)
    relay.scale.y=mastScale;relay.updateMatrix()
    const tower=relay.position
    this.gate=new T.Vector3(GATE_X,c.h(GATE_X,GOAL)+2.2,-GOAL)
    this.mast=up(tower,37.88*mastScale)
    this.headlamp=light(this.mast,0xff3e22,12)
    const end=place('Tower',-9,1304,-.92,1.82,-.45).position
    this.terminal=light(end.clone().add(new T.Vector3(0,69,.4)),0xff371e,12)
    signals.relay(tower,this.mast)
    signals.relay(end,up(end,37.88*1.82))
    for(const station of [GOAL,FINISH]){
      for(const a of [-1,1]){
        const post=place('Post',GATE_X+a*(GATE_HALF+.5),station,0,1.12)
        const lens=post.position.clone().add(new T.Vector3(0,5.43,.83))
        this.lights.push(light(lens,0x9beaff,3))
        const aim=lens.clone().add(new T.Vector3(-a*4.17,0,7.43))
        aim.y=c.h(aim.x,-aim.z)
        signals.flood(lens,aim,3.4)
        const pilot=up(post.position,6.88)
        signals.add(Profile.guide,Circuit.relay,pilot,up(pilot,61),2.84,ice,4.2)
        const p=place('Cabin',GATE_X+22*a,station+22,Math.PI*.37*a,1.28,-.15)
        for(const u of [-1,1]){
          const point=new T.Vector3(.86*u,5.49,2.711).applyMatrix4(p.matrix)
          this.restored.push(light(point,0x66e8ff,4.31))
        }
        for(let i=0;i<3;i++)place('Solar',GATE_X+(26+11*i)*a,station+50+i*1.8,-.3,1.07,-.24)
      }
    }
    for (const s of spans){
      const x=line(s)
      const bridge=place('Gantry',x,s,0,1,Math.max(0,Math.min(3,Math.max(c.h(x-20,s),c.h(x+20,s))-c.h(x,s)-1)))
      harness.gantry(bridge.position)
      for(const dx of [-17,-10,10,17]){
        const lens=bridge.position.clone().add(new T.Vector3(dx,8.91,1.63))
        const tx=x+dx*.58,ts=s-(Math.abs(dx)===10?10:5)
        signals.flood(lens,new T.Vector3(tx,c.h(tx,ts),-ts),4.51)
      }
    }
    const dish=place('Dish',DISH.x,DISH.s,.42,1,-.68)
    harness.dish(dish,signals)
    dish.material=signals.reflector(kitMaterial(),c)
    this.harness=harness.build(scene,signals.time)
    for(const [i,b] of wrecks.entries()) {
      const obj=place('Wreck',b.x,b.s,.41+i*1.73,b.r/3.65,-.12)
      obj.rotation.x=.19*Math.sin(i*11);obj.rotation.z=-.28*Math.sin(i*9);obj.updateMatrix()
    }
    // Reserve paired beacons for the fork, landing and checkpoint.
    for(const s of [171,197,248,276,351,391]){
      for(const side of [-1,1]){
        const l=side===-1?1:0
        place('Beacon',line(s,l)+side*5.1,s)
      }
    }
    for (const s of [173,184,281]) {
      const lo=line(s,1),hi=line(s)
      for (const a of [-1,1]){
        const x=a>0?hi-5.44:lo+5.44
        const marker=place('Wayfinder',x,s,0,1.05,-.29)
        marker.scale.x*=-a;marker.updateMatrix()
      }
    }
    for (const s of [353,365,377]){
      const mark=place('Wayfinder',line(s)+6.03,s,.35,1.,-.23)
      mark.updateMatrix()
    }
    for(const s of [409,416,1248,1255]){
      for(const a of [-1,1]){
        const x=GATE_X+a*8
        const b=place('Beacon',x,s,0,1.38)
        const indicator=light(b.position.clone().add(new T.Vector3(0,1.72,.12)),0xff7122,1.5)
        this.lights.push(indicator)
        this.glowPoles.set(b,indicator)
      }
    }
    for(let s=458;s<1234;s+=47){
      const x=line(s),y=line(s,1)
      for(const side of [-1,1]){
        const p=place('Beacon',(side<0?Math.min(x,y):Math.max(x,y))+side*5.26,s)
        if(Math.abs(s-CRATER)<117)this.route.push(p)
        if(Math.abs(x-y)>19){
          const b=place('Beacon',side<0?Math.min(x,y)+4.8:Math.max(x,y)-4.8,s)
          if(Math.abs(s-CRATER)<117)this.route.push(b)
        }
      }
    }
    for(const s of [516,731,1099])for(const side of [-1,1]){
      for(const d of [0,9]){
        const p=place('Launch',line(s-d)+5.18*side,s-d,0,d?.72:.97,-.134)
        if(s===731)this.route.push(p)
      }
    }
    for(const s of [587,598,853,862,991,1011,1161]){
      for(const a of [-1,1]){
        const x=line(s),y=line(s,1)
        const sign=place('Wayfinder',(a<0?Math.min(x,y):Math.max(x,y))+6.03*a,s,a*.31,1.,-.24)
        sign.scale.x*=-a;sign.updateMatrix()
        if(Math.abs(s-CRATER)<117)this.route.push(sign)
      }
    }
    // Pin the ends of the dark basalt divider in the dish shadow.
    for(const s of [797.86,825.1]){
      const post=place('Beacon',3.31,s)
      const lamp=light(post.position.clone().add(new T.Vector3(0,1.72,.12)),0xff7621,1.72)
      this.glowPoles.set(post,lamp)
    }
    const arenaProp=(o:T.Object3D)=>{o.userData.mobile=true;o.visible=false;this.duel.push(o)}
    arenaProp(place('Pad',0,CRATER,0,1,-.52))
    for(let i=0;i<2;i++){
      const gate=GATES[i]
      const receiver=hardware(m.powder,false,undefined,this.lamps[i],undefined,atlas)
      for(const a of [-1,1]){
        const post=place(i?'ReceiverB':'ReceiverA',gate.x+POST_DISTANCE*a,gate.s,i?Math.PI:0)
        signals.gate(post.position,i,a,c)
        post.material=receiver
        arenaProp(post)
        const spot=light(post.position.clone().add(new T.Vector3(0,5.46,0)),0x56ddff,6.9)
        arenaProp(spot);this.active[i].push(spot)
      }
      // Inset landing lights mark the scoring radius, even from behind.
      const lens=new T.MeshBasicMaterial({color:0x50dfff})
      this.rings.push(lens)
      const count=32
      const sockets=new T.InstancedMesh(new T.BoxGeometry(.86,.2,.358),new T.MeshStandardMaterial({color:0x444344,roughness:.66}),count)
      const runway=new T.InstancedMesh(new T.BoxGeometry(.711,.047,.153),lens,count)
      sockets.receiveShadow=true
      for(let n=0;n<count;n++){
        const a=n*2*Math.PI/count,x=gate.x+GOAL_RADIUS*Math.sin(a),s=gate.s+GOAL_RADIUS*Math.cos(a)
        const sx=(c.h(x+.25,s)-c.h(x-.25,s))*2,sz=(c.h(x,s-.25)-c.h(x,s+.25))*2
        tmp.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),new T.Vector3(-sx,1,-sz).normalize())
        tmp.rotateY(-a)
        tmp.position.set(x,c.h(x,s)-.057,-s)
        tmp.scale.setScalar(1);tmp.updateMatrix();sockets.setMatrixAt(n,tmp.matrix)
        tmp.translateY(.107);tmp.updateMatrix();runway.setMatrixAt(n,tmp.matrix)
      }
      for(const lamp of [sockets,runway]){
        scene.add(lamp);arenaProp(lamp)
      }
    }
    for(let k=0;k<36;k++){
      const a=Math.PI*k/18,x=RIM*Math.sin(a),s=CRATER+RIM*Math.cos(a)
      const marker=place('Beacon',x,s,-a,1.74)
      arenaProp(marker)
    }
    for(const sign of [-1,1]){
      for(const j of [-1,1]){
        // The two diagonal takeoffs converge on the cell.
        const x=sign*(40-j*2.37),s=736+j*4.5
        arenaProp(place('Launch',x,s,sign*1.09,.9,-.23))
        arenaProp(place('Launch',sign*75+j*8,CRATER+sign*9,sign===1?0:Math.PI,.93,-.17))
      }
    }
    for(const o of this.duel)o.userData.duelOnly=true
    for(const o of this.route)o.userData.routeOnly=true
    signals.build(scene,surveyMap(c),this.power,this.lamps)
  }
  reset(){
    for(const pole of this.masts){
      pole.fold=0;pole.mesh.rotation.set(0,pole.angle,0);pole.mesh.updateMatrix()
    }
    this.power.value=0
    this.signals.step(0)
    for(const lamp of this.lamps)lamp.value=0
  }
  step(s:number,t:number,game?:Encounter,dt=0){
    this.fragments.step(game?.player.x??0,s)
    const after=game?.outro??0
    const duel=!!game?.arena
    this.signals.step(t,game)
    // Participate in the startup render so the first approach won't compile
    // an extra material mid-drive.
    this.harness.visible=!game||Math.abs(s-CRATER)<395
    if(this.currentDuel!==duel){
      this.currentDuel=duel
      for(const lamp of this.lamps)lamp.value=0
      for(const o of this.duel)o.visible=duel
      for(const o of this.route)o.visible=!duel
    }
    for(const {mesh,s:z,far} of this.objects){
      const gap=Math.abs(s-z)
      mesh.visible=gap<far&&!(duel?mesh.userData.routeOnly:mesh.userData.duelOnly)
      if(mesh instanceof T.Mesh)mesh.castShadow=gap<86
    }
    if(game?.arena){
      for(const [i,lights] of this.active.entries()){
        const level=i===game.arena.gateIndex?.88+.12*Math.cos(t*5.1):0
        this.lamps[i].value=level*1.5
        this.rings[i].color.setRGB(.024+level*.22,.031+level*2.74,.048+level*4.7)
        for(const l of lights)l.material.opacity=level
      }
    }else if(game){
      const dest=game.sector===1?868:game.sector===2?FINISH:GOAL
      const x=dest===868?line(dest):GATE_X
      this.gate.set(x,this.course.h(x,dest)+2.2,-dest)
    }
    this.power.value=smooth(.13,.41,after)+smooth(.5,.69,after)*.38
    for(const light of this.restored)light.material.opacity=this.power.value*.87
    if(game){
      for(const pole of this.masts){
        const v=pole.mesh.position
        if(pole.fold>1.45)continue
        if(pole.fold===0){
          const contact=[game.player,game.rival].some(p=>p.active&&Math.abs(p.s+v.z)<1.76&&
            Math.abs(p.x-v.x)<1.31&&p.pos.y-v.y<1.95)
          if(!contact)continue
        }
        pole.fold=Math.min(1.48,pole.fold+dt*13.2)
        pole.mesh.rotation.x=-pole.fold
        pole.mesh.updateMatrix()
      }
    }
    for(const entry of this.groups){
      const dx=Math.max(0,Math.abs(entry.x-(game?.player.x??0))-(entry.far?48:19))
      const ds=Math.max(0,Math.abs(entry.s-s)-24)
      const dist=dx*dx+ds*ds
      entry.mesh.visible=dist<(entry.far?345**2:59**2)
      entry.mesh.geometry=dist>61**2&&entry.far?entry.far:entry.near
      entry.mesh.castShadow=dist<38**2
    }
    this.headlamp.material.opacity=.23+.76*Math.pow(.5+.5*Math.cos(5.64*t),5)
    this.headlamp.scale.setScalar(clamp(Math.abs(460-s)*.045,3.,22))
    this.terminal.scale.setScalar(clamp(Math.abs(1304-s)*.043,3.,26))
    this.terminal.material.opacity=.23+.76*Math.pow(.5+.5*Math.cos(5.64*t+2),5)
    for(const l of this.lights)l.material.opacity=.95
    for(const [post,lamp] of this.glowPoles){
      lamp.position.set(0,1.72,.12).applyQuaternion(post.quaternion).add(post.position)
      lamp.material.opacity=.87*(1-smooth(.5,1.46,-post.rotation.x))
    }
  }
}
export function softGlow(){
  const tex=document.createElement('canvas');tex.width=tex.height=128
  const ctx=tex.getContext('2d')!,grad=ctx.createRadialGradient(64,64,0,64,64,64)
  for(const [stop,a] of [[0,1],[.065,.87],[.171,.392],[.41,.126],[.76,.028],[1,0]])grad.addColorStop(stop,'rgba(255,255,255,'+a+')')
  ctx.fillStyle=grad;ctx.fillRect(0,0,128,128)
  return new T.CanvasTexture(tex)
}
