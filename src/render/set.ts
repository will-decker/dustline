import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clamp, CRATER, GATE_HALF, GATE_X, GATES, POST_DISTANCE, DISH, RIM, GOAL, FINISH, GRAVITY, spans, wrecks, line, randomSequence, smooth, separation, type Boulder, type Course } from '../simulation/course'
import { GOAL_RADIUS } from '../simulation/arena'
import { distantShadow,type SunAtlas } from './sun'
import { hardware } from './models'
import { surveyMap,surveySampling,type Landscape } from './terrain'
import type { Encounter } from '../simulation/encounter'

const tmp=new T.Object3D()
const swatch=new T.Color()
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
  constructor(scene:T.Scene,private c:Course,glb:T.Group,mat:T.MeshStandardMaterial){
    for(const kind of [6,7,8]){
      const mesh=new T.InstancedMesh((glb.getObjectByName('Rock'+kind) as T.Mesh).geometry,mat,25*9)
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
        for(let a=0;a<9;a++){
          if(a<6){x=(i+rand())*8;z=(j+rand())*8}
          else {x+=(rand()-.5)*1.06;z+=(rand()-.5)*.964}
          const r=.012+rand()**3*(a===5?.095:.051)
          tmp.position.set(x,this.c.h(x,z)-r*.194,-z)
          tmp.rotation.set(rand()-.5,rand()*6.283,rand()-.5)
          tmp.scale.set(r,r*(.55+rand()*.67),r)
          tmp.updateMatrix()
          const l=.48+.514*rand()
          this.stones[group].setMatrixAt(k*9+a,tmp.matrix)
          this.stones[group].setColorAt(k*9+a,swatch.setRGB(l,l*.985,l*.976))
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
  reflector<M extends T.MeshStandardMaterial>(mat:M):M{
    const finish=mat.onBeforeCompile,key=mat.customProgramCacheKey()
    mat.customProgramCacheKey=()=>key+'-reflector'
    mat.onBeforeCompile=(shader,renderer)=>{
      finish.call(mat,shader,renderer)
      shader.uniforms.faults={value:this.faults}
      shader.uniforms.arcTime=this.time
      shader.fragmentShader=shortCircuit+'uniform vec4 faults[2]; uniform float arcTime;\n'+
        shader.fragmentShader.replace('#include <opaque_fragment>',`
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
  private objects:{mesh:T.Object3D,s:number,far:number}[]=[]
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
    const {position:tower}=place('Tower',-34,458,.56,1.49,-.64)
    this.gate=new T.Vector3(GATE_X,c.h(GATE_X,GOAL)+2.2,-GOAL)
    this.mast=tower.clone().add(new T.Vector3(0,56.44,.4))
    this.headlamp=light(this.mast,0xff3e22,12)
    const end=place('Tower',-9,1304,-.92,1.82,-.45).position
    this.terminal=light(end.clone().add(new T.Vector3(0,69,.4)),0xff371e,12)
    signals.relay(tower,up(tower,37.88*1.49))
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
    dish.material=signals.reflector(kitMaterial())
    this.harness=harness.build(scene,signals.time)
    for(const [i,b] of wrecks.entries()) {
      const obj=place('Wreck',b.x,b.s,.41+i*1.73,b.r/3.65,-.12)
      obj.rotation.x=.19*Math.sin(i*11);obj.rotation.z=-.28*Math.sin(i*9);obj.updateMatrix()
    }
    // Sparse amber survey poles, set just outside the driven line.
    for(const s of [13,37,63,93,119,142,164,186,209,236,260,285,308,331,354,376,395,407]){
      for(const side of [-1,1]){
        const l=side===-1?1:0
        place('Beacon',line(s,l)+side*5.1,s)
      }
      if(s>=186&&s<=285) {
        place('Beacon',line(s,0)-5.05,s)
        place('Beacon',line(s,1)+5.05,s)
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
    for(const s of [402,410,416,1240,1248,1255]){
      for(const a of [-1,1]){
        const x=GATE_X+a*8
        const b=place('Beacon',x,s,0,1.38)
        const indicator=light(b.position.clone().add(new T.Vector3(0,1.72,.12)),0xff7122,1.5)
        this.lights.push(indicator)
        this.glowPoles.set(b,indicator)
      }
    }
    for(let s=447;s<1234;s+=23){
      const x=line(s),y=line(s,1)
      for(const side of [-1,1]){
        const p=place('Beacon',(side<0?Math.min(x,y):Math.max(x,y))+side*5.26,s)
        if(Math.abs(s-CRATER)<117)this.route.push(p)
        if(Math.abs(x-y)>15){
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
