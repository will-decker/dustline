import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clamp, CRATER, GATE_HALF, GATE_X, GATES, POST_DISTANCE, DISH, RIM, GOAL, FINISH, GRAVITY, spans, wrecks, relics, line, randomSequence, smooth, separation, type Boulder, type Course } from '../simulation/course'
import { GOAL_RADIUS } from '../simulation/arena'
import { distantShadow,type SunAtlas } from './sun'
import { hardware } from './models'
import { apronLift,localLighting,surfaceLights,surveyMap,surveySampling,transfer,type Landscape } from './terrain'
import type { Encounter } from '../simulation/encounter'

const tmp=new T.Object3D()
const swatch=new T.Color()
const buriedRim=relics.slice(1+wrecks.length)

// Fracture each of the six source blocks once. Both LODs index these same
// vertices, so a chipped silhouette survives the switch to the scree mesh.
// Leave the shared GLB untouched (the particle system also uses its chips).
function fracturedBlock(source:T.BufferGeometry,kind:number){
  const g=new T.BufferGeometry().setIndex(source.index)
  const pos=source.getAttribute('position').clone()
  const color=new T.BufferAttribute(new Uint8Array(pos.count*3),3,true)
  const joints=new T.BufferAttribute(new Float32Array(pos.count*2),2)
  const p=new T.Vector3(),rand=randomSequence(98417+kind*349)
  const cut=point(.74+rand()*.6,.33+rand()*.47,.42+rand()*.31).normalize()
  const split=point(.82,.25+rand()*.49,-.58+rand()*.37).normalize()
  const bedding=point(-.38+rand()*.21,.9,.16+rand()*.33).normalize()
  const crown=point(-.25+.35*rand(),1,.32*rand()).normalize()
  const ao=source.getAttribute('_surface')
  for(let i=0;i<pos.count;i++){
    p.fromBufferAttribute(pos,i)
    const ripple=Math.sin(p.x*11+p.y*7-p.z*5+kind)*Math.cos(p.z*13-p.x*4)
    const a=p.dot(split)-.14+.047*ripple,b=p.dot(bedding)-.47+.052*ripple
    joints.setXY(i,a,b)
    const fissure=clamp(1-Math.abs(a)/.136),shelf=clamp(1-Math.abs(b)/.097)
    if(kind<6){
      // Plane off opposing corners with a rolled margin at each fresh
      // edge. Adjacent duplicated vertices must get identical offsets.
      const d=p.dot(cut),excess=Math.abs(d)-.92+.029*ripple
      const bevel=excess>.062?excess:Math.max(0,excess+.062)**2/.248
      p.addScaledVector(cut,-Math.sign(d)*bevel)
      // The upper slab broke across the bedding plane. A recessed
      // underside and a chipped, slanted crown leave a hard shadow line.
      const step=smooth(-.048,.038,b)
      const spall=clamp(1-Math.abs(a+.75*b-.32+.07*ripple)/.149)
      p.multiplyScalar(.968+.058*step-.143*fissure-.138*shelf-.097*spall+.029*ripple)
      p.y-=.081*smooth(-.05,.13,a)*smooth(-.4,.47,p.y)
      p.y-=.86*Math.max(0,p.dot(crown)-.8+.055*ripple)
      pos.setXYZ(i,p.x,p.y,p.z)
    }
    const face=kind<6?.41+.16*smooth(-.07,.18,b)+.045*ripple-.15*fissure-.106*shelf:.84
    const value=face*(.57+.43*ao.getW(i))
    color.setXYZ(i,value*.938,value*.967,value)
  }
  g.setAttribute('position',pos).setAttribute('color',color).setAttribute('joints',joints)
  g.computeVertexNormals()
  return g
}

function chips(m:Landscape,atlas:SunAtlas){
  const mat=new T.MeshStandardMaterial({color:0x89898a,roughness:.96,metalness:.014,vertexColors:true})
  mat.onBeforeCompile=s=>{
    Object.assign(s.uniforms,atlas.uniform,surfaceLights(atlas))
    s.uniforms.soil={value:m.powder}
    s.uniforms.clasts={value:m.gravel}
    s.uniforms.survey={value:surveyMap(m.course)}
    const stone='varying vec3 globalPoint,groundN; varying vec2 footing,fracture;\n'
    s.vertexShader=stone+surveySampling+'\nattribute vec2 joints;\n'+s.vertexShader.replace('#include <begin_vertex>',`
    #include <begin_vertex>
    fracture=joints;
    globalPoint=(instanceMatrix*vec4(position,1.)).xyz;
    groundN=normalize(transformedNormal*mat3(viewMatrix));
    float radius=length(instanceMatrix[0].xyz);
    float floorY=bedrock(surveyUV(vec2(globalPoint.x,-globalPoint.z)));
    footing=vec2(globalPoint.y-floorY,radius);`)
    s.fragmentShader=distantShadow+surveySampling+localLighting+stone+'uniform sampler2D soil,clasts;\n'+s.fragmentShader.replace('#include <color_fragment>',`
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
    float vein=min(abs(fracture.x+.083*(flake-.61)+.068*split),
                   abs(fracture.y+.12*(h-.61)-.052*split)*1.39);
    float width=max(.003,fwidth(vein));
    float crack=(1.-smoothstep(.006,.024+width,vein))*min(1.,.05/width)*smoothstep(.28,1.6,footing.y);
    // Dust fills the cuts on upward faces. The skirt uses actual surface
    // height so its dark seam runs uphill on an inclined contact patch.
    float depth=footing.x+(.61-h+.61*split)*min(.41,footing.y*.38);
    float base=1.-smoothstep(.0,min(.21,footing.y*.37),depth);
    float skirt=1.-smoothstep(.01,min(.57,footing.y*.7)+.02,depth);
    float dust=clamp(skirt*.49+smoothstep(.47,.9,rockN.y)*(.69+.81*(.7-h)+.12*crack),0.,1.);
    float pitting=(.029*h+.013*flake+.006*fine+.032*split-.041*crack)*(1.-.56*dust);
    float tone=clamp(.87+.92*(h-.61)+.53*(fine-.61)+.86*(flake-.61)+.61*split-.62*crack,.16,1.43);
    diffuseColor.rgb=mix(diffuseColor.rgb*tone,vec3(.152,.153,.151)*(.44+.97*fine),dust*.79);
    diffuseColor.rgb*=1.-base*.73;
    `).replace('#include <roughnessmap_fragment>',`
    #include <roughnessmap_fragment>
    roughnessFactor=mix(clamp(.67+.33*split+.26*(h-.61),.54,.86),.97,dust);
    `).replace('#include <normal_fragment_maps>',`
    #include <normal_fragment_maps>
    vec3 dx=-dFdx(vViewPosition),dy=-dFdy(vViewPosition);
    vec3 facet=cross(dx,dy);
    normal=normalize(mix(normal,facet*inversesqrt(max(1e-20,dot(facet,facet))),.66-.38*dust));
    vec3 ax=cross(dy,normal),ay=cross(normal,dx);
    float density=dot(dx,ax);
    vec3 grad=sign(density)*(dFdx(pitting)*ax+dFdy(pitting)*ay);
    float fall=1.-smoothstep(31.,108.,length(vViewPosition));
    normal=normalize(normal-fall*grad/max(abs(density),.00000012));
    `).replace('#include <aomap_fragment>',`
      float sunlight=filteredShade(globalPoint+normalize(groundN)*.149+vec3(.16,.051,.049));
      reflectedLight.directDiffuse*=mix(.045,1.,sunlight);
      reflectedLight.directSpecular*=sunlight;
      reflectedLight.indirectDiffuse*=.84-.49*base;
      vec3 face=transformDirectionByInverseViewMatrix(normal,viewMatrix);
      vec3 lamps=localLight(globalPoint,face,roverSpace(globalPoint));
      float bounce=(1.-sunlight)*(.076+.046*face.x+.021*face.z);
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*(lamps*4.3+vec3(1.08,1.,.94)*bounce);
      reflectedLight.indirectSpecular*=.53-.31*base;
    `)
  }
  return mat
}
function scree(scene:T.Scene,c:Course,glb:T.Group,blocks:T.BufferGeometry[],material:T.MeshStandardMaterial) {
  const rand=randomSequence(20907)
  const survey=surveyMap(c)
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
  // Low, partly buried fans on the exposed lip of the basin. A few
  // fractured plates cast longer shadows than the surrounding gravel.
  // Keep both trench and jump tracks free of the larger fragments.
  for(const [cx,cs,radius,yaw] of [[-12.8,665,.31,.45],[-4.86,686.7,.32,1.21],
    [2.19,693.8,.38,.67],[4.6,701,.27,.78],[-11.6,709,.41,-.4],[9.7,728,.36,-.62]]){
    const u=Math.cos(yaw),v=Math.sin(yaw)
    for(let i=0;i<19;i++){
      const along=i===0?0:(talus()-.42)*3.91,across=i===0?0:(talus()-.5)*1.28
      const x=cx+along*u-across*v,s=cs+along*v+across*u
      const r=i===0?radius:radius*(.13+.52*talus()**2)/(1+.44*Math.abs(along))
      if(separation(x,s)<1.96+r)continue
      rocks.push({x,s,r,angle:yaw+.58*talus(),sizeY:.56+.24*talus(),kind:6+i%3})
    }
  }
  // Keep a solid core at each buried rim collider. The two broken
  // longerons landed at the west end, where the clasts pile up and a
  // skirt of smaller fragments runs out towards the approaching driver.
  const ejecta=randomSequence(403117)
  for(const [i,foot] of buriedRim.entries()){
    const crush=1-smooth(3,18,Math.abs(foot.x-26))
    for(let j=0;j<14+crush*85;j++){
      const angle=ejecta()*Math.PI*2,scale=foot.r
      const spread=j<5?.51:1.08+crush*.7
      const x=foot.x+Math.sin(angle)*scale*spread*ejecta()
      const s=foot.s+Math.cos(angle)*scale*spread*ejecta()-Math.min(1,j/10)*(1+crush*3.8)
      const r=scale*(j===0?.94:j<5?.26+(.23+.27*crush)*ejecta():.03+(.14+.18*crush)*ejecta()**3)
      if(separation(x,s)<7+r)continue
      rocks.push({x,s,r,angle:angle*.31+.58,sizeY:(j<5?.79+crush*.52:.57)+.41*ejecta(),kind:j<5?(i+j)%6:6+j%3})
    }
  }
  // Spalls settle in pockets against the buried apron. Start each fan
  // with a thick plate, then run smaller pieces out along its fracture.
  // These use the same batches and short draw distance as loose scree.
  for(const b of c.boulders){
    if(b.spine||b.r<1.38||separation(b.x,b.s)>39)continue
    const inward=Math.sign(line(b.s)-b.x)
    for(let fan=0;fan<3;fan++){
      const angle=Math.atan2(-1,inward*.48)+fan*2.12+.49*(talus()-.5)
      const u=Math.cos(angle),v=Math.sin(angle)
      for(let j=0;j<8;j++){
        const along=b.r*(1+.28*talus()+.034*j),across=b.r*(talus()-.5)*(.62+.148*j)
        const x=b.x+u*along-v*across,s=b.s+v*along+u*across
        const r=Math.min(.77,b.r*(j===0?.214+.088*talus():.038+.152*talus()**2))
        if(separation(x,s)<4.89+r||Math.hypot(x,s-CRATER)<96&&r>.26)continue
        rocks.push({x,s,r,angle:angle+.89*talus(),sizeY:j===0?1.12:.58+talus()*.67,kind:6+(fan+j+1)%3})
      }
    }
  }
  const proxies=blocks.slice(0,6).map((geo,kind)=>{
    const source=(glb.getObjectByName('Scree'+kind) as T.Mesh).geometry
    const g=new T.BufferGeometry().setIndex(source.index)
    for(const [name,attribute] of Object.entries(geo.attributes))g.setAttribute(name,attribute)
    return g
  })
  for(const b of rocks){
    const key=100000*b.kind+100*Math.floor((b.s+48)/48)+Math.floor(b.x/(b.kind>5?38:96))
    if(!batches.has(key))batches.set(key,[])
    batches.get(key)!.push(b)
  }
  const groups:{mesh:T.InstancedMesh,s:number,x:number,near:T.BufferGeometry,far?:T.BufferGeometry}[]=[]
  for(const list of batches.values()){
    const kind=list[0].kind
    const geo=blocks[kind]
    const mesh=new T.InstancedMesh(geo,material,list.length)
    for(let i=0;i<list.length;i++){
      const {x,s,r,angle,sizeY}=list[i]
      const lift=kind<6?0:apronLift(survey,x,s)
      tmp.position.set(x,c.h(x,s)+lift+r*(sizeY*.113-.253),-s)
      tmp.scale.set(r,r*sizeY,r)
      tmp.rotation.set((rand()-.5)*.67,angle,(rand()-.5)*.47)
      tmp.updateMatrix()
      mesh.setMatrixAt(i,tmp.matrix)
      const l=.32+.48*rand()
      mesh.setColorAt(i,swatch.setRGB(l,l*.989,l*.982))
    }
    mesh.castShadow=mesh.receiveShadow=true;scene.add(mesh)
    const span=kind>5?38:96
    groups.push({mesh,x:span*(Math.floor(list[0].x/span)+.5),s:Math.floor((list[0].s+48)/48)*48-24,near:geo,far:proxies[kind]})
  }
  return groups
}
// Recycle a small 3D gravel bed under the camera. Indices always map back
// to the same positions if the rover reverses or a replay takes a second pass.
class Fragments {
  private stones:T.InstancedMesh[]=[]
  private keys:number[]=new Array(25)
  private readonly perCell=15
  constructor(scene:T.Scene,private c:Course,blocks:T.BufferGeometry[],mat:T.MeshStandardMaterial){
    for(const kind of [6,7,8]){
      const mesh=new T.InstancedMesh(blocks[kind],mat,25*this.perCell)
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
          const shoulder=smooth(1.3,4.3,separation(x,z))
          const r=plate?.059+.045*shoulder+rand()**2*(.078+.105*shoulder):.018+rand()**2*(.053+.031*shoulder)
          tmp.position.set(x,this.c.h(x,z)-r*(plate?.21:.26),-z)
          tmp.rotation.set(.58*(rand()-.5),rand()*6.283,.67*(rand()-.5))
          tmp.scale.set(r,r*(plate?.49+rand()*.29:.63+rand()*.54),r*(plate?.8:.95))
          tmp.updateMatrix()
          const l=.68+.29*rand()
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

// Work lights have an emitter and a ground footprint. The space in between
// stays empty. The line primitives are reserved for game signals and faults.
const Profile={lens:0,pool:1,guide:2,bar:3,laser:4,arc:5,spark:6} as const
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
    this.add(Profile.lens,circuit,p,p,work?.91:1.19,col,work?1.64:1.78)
    this.add(Profile.pool,circuit,q,q,width,col,work?.204:.143)
  }
  fault(tip:T.Vector3,other:T.Vector3,delay:number){
    const flash=tip.clone().lerp(other,.5)
    this.faults.push(new T.Vector4(flash.x,flash.y,flash.z,delay))
    this.add(Profile.lens,Circuit.fault,flash,flash,2.17,0x89c6ff,3.2,0,delay)
    this.add(Profile.arc,Circuit.fault,tip,other,.31,0x99d8ff,9,0,delay)
    if(!delay)this.add(Profile.pool,Circuit.fault,flash,flash,7,0x61baff,.24)
    const random=randomSequence(4347+Math.round(delay*4096))
    for(let i=0;i<14;i++){
      const velocity=new T.Vector3((random()-.5)*10.2,random()*6.45-4.6,(random()-.38)*6.73)
      this.add(Profile.spark,Circuit.fault,flash,velocity,.11,i%4?0xffad46:0xff7022,5.4,random(),delay)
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
            outgoingLight*=1.-flange*min(.34,.089/footprint);
          }else if(finish.b*255.>5.5){
            outgoingLight*=.47;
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
              outgoingLight+=vec3(.58,1.27,2.69)*light*spill;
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
            float angle=circuit<=${Circuit.alarm}. ? .0062 : .016;
            width=max(width,range*angle);
            world=p+vec3(across,2.*along-1.,0.)*mat3(viewMatrix)*width;
          }else if(kind==${Profile.pool}.){
            world=p+vec3(across,0.,(along-.5)*2.46)*width;
            world.y=bedrock(surveyUV(vec2(world.x,-world.z)))+.034;
          }else{
            vec3 axis=q-p;
            vec3 side=normalize(cross(axis,cameraPosition-p)+vec3(.000001));
            world=mix(p,q,along);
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
          float x=shape.x,y=shape.y,kind=floor(shape.z+.5),t=shape.w;
          float r2=x*x+(2.*y-1.)*(2.*y-1.);
          float halo=exp2(-6.*x*x);
          float core=exp2(-332.*x*x);
          float value;
          if(kind==${Profile.lens}.){
            value=exp2(-198.*r2)+.197*exp2(-24.*r2)+.046*exp2(-5.*r2);
          }else if(kind==${Profile.pool}.){
            value=exp2(-3.84*r2)*(1.-smoothstep(.44,1.,r2));
          }else if(kind==${Profile.guide}.){
            float pulse=fract(1.76*y-.76*t);
            value=(core*(.52+.48*exp2(-37.*pulse*pulse))+.073*halo)*(1.-smoothstep(.22,1.,y));
          }else if(kind==${Profile.bar}.){
            value=exp2(-24.*x*x)+.13*halo;
          }else if(kind==${Profile.laser}.){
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

// Same paraboloid and nonuniform expansion joints as art/deepspace.py.
// Use its coordinates for both the reflector skin and the torn ends, so
// the break still lines up with the foot of the dish from either route.
const rings=[3.1,5.6,8.2,11.6,15.4,19,22.3,25.8,29.59,34]
const dishNormal=new T.Vector3(-.39,.654,.648).normalize()
const dishU=new T.Vector3(.857,0,.515).normalize()
const dishV=new T.Vector3().crossVectors(dishNormal,dishU).normalize()
function petal(k:number,r:number,h=0){
  const a=k*Math.PI/20
  return new T.Vector3(0,14,0).addScaledVector(dishU,r*Math.cos(a))
    .addScaledVector(dishV,r*Math.sin(a)).addScaledVector(dishNormal,r*r*.0077+h)
}
function reflectorSkin(source:T.BufferGeometry){
  // Restore the missing tiles outside the failed sectors 21–24. Give
  // the additions the exported ceramic finish and merge into the same
  // draw so both the silhouette and the sun atlas see the solid skin.
  const pieces=[source],rand=randomSequence(41224)
  const plate=(k:number,j:number)=>{
    const tile=new T.BoxGeometry(1,1,1,1,2,1)
    tile.deleteAttribute('uv')
    const pos=tile.getAttribute('position')
    const tint=159+Math.floor(rand()*47)
    const color=new Uint8Array(4*pos.count),finish=new Uint8Array(4*pos.count)
    const inner=rings[j]+.041,outer=rings[j+1]-.041
    const arc=1-.052/(inner*Math.PI/20)
    for(let n=0;n<pos.count;n++){
      const r=pos.getX(n)<0?inner:outer
      const side=pos.getZ(n)
      const p=petal(k+.5+pos.getY(n)*arc,r,(side-.5)*.074)
      pos.setXYZ(n,p.x,p.y,p.z)
      color.set([tint,tint-5,tint-13,255],4*n)
      finish.set([56,124,5,side>0?202:126],4*n)
    }
    tile.computeVertexNormals()
    tile.setAttribute('color',new T.BufferAttribute(color,4,true))
    tile.setAttribute('_surface',new T.BufferAttribute(finish,4,true))
    pieces.push(tile)
  }
  for(const [k,first] of [[5,5],[6,3],[7,4],[8,6],[13,8],[31,7],[32,6],[33,7],[38,8]]){
    for(let j=first;j<rings.length-1;j++)plate(k,j)
  }
  for(const [k,j] of [[2,5],[3,4],[11,7],[17,7],[26,5],[27,5],[12,2],[28,8],[36,7]])plate(k,j)
  // Tone the assembly once in its rest pose. The glazed tiles keep a
  // common ivory value, while oxidised trusses read through the breach
  // and across the face without white glints on every thin feed leg.
  const g=mergeGeometries(pieces)
  const pos=g.getAttribute('position'),finish=g.getAttribute('_surface'),color=g.getAttribute('color')
  const p=new T.Vector3()
  for(let i=0;i<pos.count;i++){
    const tag=Math.round(finish.getZ(i)*255)
    p.fromBufferAttribute(pos,i);p.y-=14
    const axial=p.dot(dishNormal),radius2=p.lengthSq()-axial*axial
    const height=axial-.0077*radius2
    // The failed carriage has slid down the four feed legs. Compress
    // just the exposed stays along the optical axis. Keep the focus
    // housing rigid, and the rim, cable anchors and buried feet fixed.
    if(axial>5.8&&height>1.2){
      const travel=radius2<16&&axial>26?1:clamp((axial-5.8)/23.73)
      p.addScaledVector(dishNormal,-5.5*travel)
      pos.setXYZ(i,p.x,p.y+14,p.z)
    }
    if(tag===5){
      const tile=.59*color.getX(i)+.26
      color.setXYZ(i,tile,tile*.977,tile*.93)
      finish.setY(i,Math.max(.56,finish.getY(i)))
    }else if(tag===0){
      // Feed legs are long, unsegmented tubes with one end on a petal
      // and the other inside the hub. Tint both ends of the white stock.
      const leg=Math.round(finish.getX(i)*255)===71&&
        (axial>25||radius2>26.6**2&&radius2<27.4**2&&Math.abs(height)<.3)
      const web=height<-.08||height>.32
      const foil=finish.getX(i)>.73&&color.getX(i)>color.getZ(i)*2
      if(!leg&&(!web||radius2<16||foil))continue
      const tone=leg?.27:height>.32?.32:.48
      color.setXYZ(i,tone*color.getX(i),tone*color.getY(i),tone*color.getZ(i))
      finish.setY(i,Math.max(.69,finish.getY(i)))
    }
  }
  return g
}

// Reuse the marked HADLEY sign, its switchgear and the surviving bays.
// End the span at the -12 m joint. Clip the long rails to the same plane
// without changing the shared GLB or leaving an isolated western pier.
const lastBay=-12.11
function checkpointArm(source:T.BufferGeometry){
  const g=source.clone(),p=g.getAttribute('position'),index=g.index!
  const faces:number[]=[]
  for(let i=0;i<index.count;i+=3){
    const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2)
    if(Math.max(p.getX(a),p.getX(b),p.getX(c))>lastBay)faces.push(a,b,c)
  }
  for(let i=0;i<p.count;i++)if(p.getX(i)<lastBay)p.setX(i,lastBay)
  return g.setIndex(faces)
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
    const p=origin.clone().add(new T.Vector3(16.3,9.15,1.34))
    this.wire(p,p.clone().add(new T.Vector3(-2.16,-1.93,1.19)),new T.Vector3(.72,-.16,.69),.055)
    this.wire(p,p.clone().add(new T.Vector3(-8.47,0.,-.22)),new T.Vector3(0,-1.52,.49),.071,true)
  }
  dish(dish:T.Mesh,lights:Signals){
    const rim=(k:number,r:number,h:number)=>petal(k,r,h).applyMatrix4(dish.matrix)
    for(const k of [0,5,10,15,20,25,35]){
      const p=rim(k,34,1.07)
      lights.add(Profile.lens,Circuit.alarm,p,p,1.38,k%10?0xff782a:0xff431a,1.73,k*.029)
    }
    for(const [k,r,length,reach] of [[20,34,13.4,1.25],[22,25.8,9.4,-2.57],[24,22.3,7.9,2.8]]){
      const p=rim(k,r,-.34)
      const q=p.clone().add(new T.Vector3(reach,-length,2.68))
      this.wire(p,q,new T.Vector3(-reach*.68,.48,2.48),.093)
    }
    this.wire(rim(20,34,-.33),rim(23,19,-.33),new T.Vector3(.86,-6.62,4.79),.088,true)
    const left=rim(21,34,-.23),right=rim(22,22.32,-.19)
    const tip=left.clone().lerp(right,.38).add(new T.Vector3(0,-5.7,2.74))
    const other=tip.clone().add(new T.Vector3(1.65,-.71,.34))
    this.wire(left,tip,new T.Vector3(-1.1,-1.06,1.57),.108,true)
    this.wire(right,other,new T.Vector3(.65,-.98,1.48),.096,true)
    lights.fault(tip,other,0)
    // Both short circuits follow the same severed feed.
    const hot=rim(23.31,20.9,.82),cold=rim(23.82,22.2,1.12)
    this.wire(rim(23,22.3,-.27),hot,new T.Vector3(.48,-1.03,1.37),.09,true)
    this.wire(rim(24,22.3,-.27),cold,new T.Vector3(.49,-.73,.93),.09,true)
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

// A waist-high cable drum on two skids. Use the bank's existing steel
// and feed-line batches, including the lead running up to the disconnect.
function serviceReel(w:Works,c:Course,x:number,s:number,socket:T.Vector3){
  const q=turn(0,-.81)
  const base=point(x,c.h(x,s),-s)
  const at=(a:number,h:number,b:number)=>point(a,h,b).applyQuaternion(q).add(base)
  // Levelling feet keep both skids clear on the sloping collector bank.
  for(const a of [-.51,.51])for(const z of [-.43,.43]){
    const p=at(a,0,z)
    base.y=Math.max(base.y,c.h(p.x,-p.z))
  }
  base.y+=.1
  w.beam(at(0,.61,-.34),at(0,.61,.34),.39,seal,true)
  for(const side of [-1,1]){
    const z=side*.36
    w.beam(at(0,.61,z-.037),at(0,.61,z+.037),.544,steel,true)
    w.beam(at(0,.61,z),at(0,.61,z*1.28),.162,amber,true)
    w.box(at(0,-.048,z*1.2),1.3,.23,.19,oxide,q)
    for(const a of [-.51,.51]){
      const p=at(a,.04,z*1.2)
      w.beam(p,at(0,.61,z*1.2),.083,titanium)
      w.beam(p,point(p.x,c.h(p.x,-p.z)-.09,p.z),.085,steel,true)
    }
  }
  w.cable(at(.34,.54,.08),socket,.47,.042)
}

function surveyTripod(w:Works,c:Course,x:number,s:number,side:number,scale=1){
  const p=point(x,c.h(x,s),-s)
  const head=up(p,2.08*scale)
  for(let j=0;j<3;j++){
    const a=j*2.094+.31,u=x+1.24*scale*Math.cos(a),v=s+1.24*scale*Math.sin(a)
    const foot=point(u,c.h(u,v)-.13,-v)
    w.beam(foot,head,.076*scale,amber,true)
    w.beam(foot,foot.clone().lerp(head,.42),.104*scale,steel,true)
  }
  const q=turn(0,-side*.41)
  const body=up(p,2.22*scale)
  w.box(body,.91*scale,.53*scale,.62*scale,paint,q)
  w.beam(body,up(body,1.4*scale),.038*scale,oxide,true)
  w.box(body.clone().add(point(-.11,.01,.314).applyQuaternion(q).multiplyScalar(scale)),.336*scale,.29*scale,.28*scale,seal,q)
}

// One tracker farm climbs the east bank. The near leaf has torn off
// its lower cell pack, the next drive has slumped against its stops.
function collectors(w:Works,c:Course){
  let previous:T.Vector3|undefined
  for(const [s,setback,pitch,yaw,damage] of [[118,23,-.91,.29,-1],[139,16.8,-.64,.19,1],[161,24,-1.04,.38,0]]){
    const x=verge(s,1,setback,7),foot=c.h(x,s)
    const h=Math.max(foot+6.75,c.h(line(s),s)+.264*(x-line(s)))
    const pivot=point(x,h,-s)
    const tracker=turn(pitch,yaw)
    // Paired cast footings, insulated drive and forked elevation yoke.
    w.box(point(x,foot-.56,-s),3.47,3.94,3.11,oxide)
    w.box(point(x,foot+1.39,-s),3.58,.19,3.23,steel)
    w.box(point(x,foot+1.64,-s),2.63,.37,2.47,titanium)
    w.box(point(x,(foot+h)*.5,-s),1.25,h-foot-1.,1.28,steel)
    w.box(point(x,foot+2.15,-s),1.38,.58,1.4,oxide)
    w.box(point(x,foot+2.38,-s),1.43,.146,1.43,amber)
    w.box(point(x,h-.94,-s),2.19,.84,1.73,oxide)
    w.box(point(x,foot+.61,-s+1.561),1.83,1.21,.094,seal)
    for(let j=0;j<4;j++)w.box(point(x,foot+.43+j*.191,-s+1.62),1.59,.08,.096,steel)
    for(const sign of [-1,1]){
      w.box(point(x+sign*.47,(h+foot)*.5,-s+.68),.14,h-foot-2.66,.21,titanium)
      w.box(point(x+sign*1.24,foot+.36,-s+1.52),.24,1.85,.22,steel)
    }
    const socket=point(x,foot+2.09,-s+.69)
    w.cable(socket,point(x+1.18,foot+.62,-s+1.65),.68,.073)
    if(damage){
      const isolator=point(x-1.76,foot+.74,-s+.82)
      w.box(isolator,.23,.63,.45,amber)
      serviceReel(w,c,x-(damage<0?6.86:4.16),s-(damage<0?5.33:3.8),isolator)
    }
    const bus=point(x-1.12,h-2.17,-s)
    w.box(bus,1.37,.98,1.28,oxide)
    w.box(up(bus,.39),1.46,.096,1.39,titanium)
    if(previous){
      w.cable(previous,bus,1.29,.11)
      w.cable(up(previous,.3),up(bus,.3),.96,.067)
    }
    previous=bus
    for(const wing of [-1,1]){
      const broken=damage===wing
      const q=tracker.clone()
      if(broken)q.multiply(wing<0?turn(.24,-.37,.61):turn(-.44,.59,-.51))
      const leaf=(a:number,b:number,d:number)=>point(a*wing,b,d).applyQuaternion(q).add(pivot)
      w.beam(leaf(0,0,-.47),leaf(9.46,0,-.47),.258,steel,true)
      w.beam(point(x+wing*.56,foot+1.13,-s),leaf(broken?2.2:4.4,0,-.47),.38,oxide)
      w.beam(leaf(4.4,0,-.47),leaf(8.7,0,-.17),.17,titanium)
      w.box(leaf(4.38,0,-.43),1.04,.92,.91,steel,q)
      w.box(leaf(4.38,0,-.44),.59,.96,.96,amber,q)
      // Leave the bare frame around the missing quadrant. A torn feed
      // hangs from the bus instead of passing through the failed hinge.
      if(broken)w.cable(leaf(4.9,0,.17),leaf(9.52,-2.2,.21),1.76,.061)
      else w.cable(bus,leaf(4.8,-1.9,-.57),1.15,.067)
      for(const a of [2.56,7.26])for(const b of [-2.25,2.25]){
        if(broken&&a>5&&b<0)continue
        w.box(leaf(a,b,0),4.7,4.48,.16,oxide,q)
        w.box(leaf(a,b,.12),4.57,4.33,.058,0x25333e,q,2)
      }
      for(const y of [-4.48,.01,4.48])w.box(leaf(4.91,y,.069),9.59,.094,.26,steel,q)
      for(const dx of [.24,4.91,9.58]){
        w.box(leaf(dx,0,-.024),.101,9.14,.41,titanium,q)
        for(const y of [-3.94,3.94])w.beam(leaf(dx,y,-.2),leaf(dx,0,-.91),.13,steel)
      }
    }
  }
  w.batch(139,420)
}
// A cable-stayed transfer arm reaches out from the switch house. The
// free end leaves the Earth sightline open on the west side of the road.
function bridge(w:Works,c:Course,signals:Signals){
  const {s,deck,lights}=transfer
  const left=-9.4,pier=verge(s,1,18,6),end=86,tip=pier+4.1
  const mid=(left+end)*.5,span=end-left,depth=3.15,top=deck+22.8
  const at=(x:number,y:number,d=0)=>point(x,y,d-s)
  const alarm=(x:number,y:number,phase:number)=>{
    const p=at(x,y+1.17,depth)
    w.beam(at(x,y,depth),p,.15,oxide,true)
    w.box(p,.32,.44,.32,amber)
    signals.add(Profile.lens,Circuit.alarm,p,p,4.3,0xff4013,3.7,phase)
  }
  // The two steel box girders thicken at the pier. A recessed track,
  // transverse diaphragms and paired service lines read from below.
  w.box(at(mid,deck),span,.94,depth*2,oxide)
  for(const side of [-1,1]){
    const z=side*depth
    w.box(at(mid,deck+.11,z),span,.99,.47,titanium)
    w.box(at(mid,deck+.13,z+side*.26),span,.19,.074,seal)
    w.box(at(mid,deck-.64,z*.49),span,.34,.56,steel)
    w.beam(at(left,deck-.78,z*.68),at(end,deck-.78,z*.68),.17,side>0?oxide:amber,true)
    w.beam(at(left,deck+1.27,z),at(pier,deck+3.71,z),.48,paint)
    w.beam(at(pier,deck+3.71,z),at(end,deck+2.41,z),.48,paint)
    for(const [lo,hi,base,rise,count] of [[left,pier,1.27,2.44,8],[pier,end,3.71,-1.3,6]]){
      for(let j=0;j<count;j++){
        const x=lo+(hi-lo)*j/count,next=x+(hi-lo)/count
        const h=base+rise*j/count
        w.box(at(x,deck+h*.5,z),.21,h,.21,steel)
        w.beam(at(x,deck+(j%2?h:0),z),at(next,deck+(j%2?0:h+rise/count),z),.26,steel)
        if(side>0)w.box(at(x,deck-.63),.23,.17,depth*2+.18,titanium)
      }
    }
    // The portal carries the arm in two inclined legs with stays fanning
    // out from the sheave head. A tie-back terminates at the ballast.
    const foot=c.h(pier,s)
    for(const x of [pier-4.4,pier+5.7]){
      w.beam(at(x,foot+.46,z),at(pier,deck+1.19,z),1.63,paint)
      w.beam(at(x,foot+.46,z),at(pier+(x-pier)*.77,foot+(deck-foot)*.25,z),1.75,oxide)
    }
    w.beam(at(pier,deck,z),at(tip,top,z),1.89,paint)
    w.beam(at(pier+6.7,deck,z),at(tip,top,z),.91,steel)
    for(let k=0;k<3;k++){
      const x=left+1.23+11.7*k
      const anchor=at(x,deck+1.27+2.44*(x-left)/(pier-left),z)
      w.beam(at(tip,top-.44-k*1.18,z),anchor,.115,steel,true)
      w.box(anchor,.86,.97,.74,amber)
    }
    w.beam(at(tip,top-.41,z),at(end,deck+4.32,z),.17,steel,true)
    w.cable(at(tip,top-2.71,z),at(end,deck+4.32,z),1.53,.112)
  }
  w.box(at(pier,c.h(pier,s)-.74),14.1,6.76,9.77,oxide)
  w.box(at(pier,c.h(pier,s)+2.16),14.42,.72,10.14,titanium)
  // Access to the hoist drive on the inboard face of the plinth. Keep
  // a low silhouette below the stays and outside the pursuit route.
  const hatch=(dx:number,h:number,z:number)=>at(pier-7.08+dx,c.h(pier,s)+h,z)
  w.box(hatch(0,.73,1.4),.16,2.31,1.71,seal)
  w.box(hatch(-.09,.73,1.4),.09,2.09,1.53,steel)
  w.box(hatch(-.17,.66,1.86),.14,.37,.09,titanium)
  w.box(hatch(-.51,-.43,1.4),1.22,.15,2.66,titanium)
  for(const z of [.36,2.44]){
    w.beam(hatch(-.34,-.36,z),hatch(-.34,1.48,z),.059,amber,true)
    w.beam(hatch(-.34,1.48,z),hatch(0,1.48,z),.059,amber,true)
    w.beam(hatch(-1.04,-.46,z),hatch(0,-1.19,z),.12,steel)
    w.beam(hatch(-1.03,-.36,z),hatch(-1.03,.7,z),.046,steel,true)
    w.beam(hatch(-1.03,.7,z),hatch(-.34,.7,z),.046,amber,true)
  }
  const sill=hatch(-1.14,0,1.4),bottom=c.h(sill.x,-sill.z)-sill.y
  for(const z of [1.01,1.79]){
    const stile=hatch(-1.14,.45,z)
    w.beam(stile,point(stile.x,c.h(stile.x,-stile.z)-.12,stile.z),.054,titanium,true)
  }
  for(let h=-.54;h>bottom;h-=.32){
    w.beam(hatch(-1.14,h,1.01),hatch(-1.14,h,1.79),.046,steel,true)
  }
  serviceReel(w,c,pier-9.17,s-3.88,hatch(-.12,.94,3.24))
  surveyTripod(w,c,verge(s-9,1,7.9),s-9,1,.66)
  w.box(at(tip,top),3.04,2.16,depth*2+1.68,oxide)
  w.box(at(tip,top+.63),3.29,.74,depth*2+1.88,amber)
  w.box(at(tip,top-3.69),2.11,.73,depth*2,steel)
  alarm(tip,top+1.07,0)
  // A parked hoist and independent reeving drums, entirely above the
  // jump envelope. The load block is the lowest point over the road.
  const trolley=12.8
  w.box(at(trolley,deck),5.91,2.86,depth*2+1.19,paint)
  w.box(at(trolley,deck,depth+.68),5.52,2.46,.19,oxide)
  w.box(at(trolley-1.59,deck,depth+.84),1.73,2.25,.19,amber)
  for(let j=0;j<7;j++)w.box(at(trolley+.84,deck-.86+j*.28,depth+.85),3.21,.126,.26,steel)
  for(const x of [trolley-1.52,trolley+1.52]){
    w.beam(at(x,deck-1.45,-2.3),at(x,deck-1.45,2.3),.57,seal,true)
    for(const z of [-1.46,1.46])w.beam(at(x,deck-1.49,z),at(x,deck-3.64,z),.078,steel,true)
  }
  w.box(at(trolley,deck-3.61),4.31,.54,3.36,oxide)
  w.box(at(trolley,deck-3.56,1.72),4.38,.28,.14,amber)
  w.cable(at(left,deck+.66,depth+.25),at(trolley-2.9,deck+.41,depth+.52),1.58,.092)
  w.box(at(left,deck+.4),1.12,2.87,depth*2+.52,paint)
  alarm(left,deck+1.81,.38)
  // The switch house anchors the east stay. Its deep overhang casts
  // across the track roughly twenty metres beyond the crossing.
  const base=c.h(end,s)
  w.box(at(end,base-1.4),9.4,7.4,depth*2+4.2,oxide)
  w.box(at(end,(base+deck)*.5),6.83,deck-base,depth*2+2.7,steel)
  w.box(at(end-3,deck+1.36),13.6,6.2,depth*2+4.4,paint)
  w.box(at(end-3,deck+1.35,depth+2.22),12.27,4.98,.29,seal)
  for(let k=-9;k<=9;k++)w.box(at(end-3+k*.61,deck+1.33,depth+2.46),.27,4.48,.51,titanium)
  for(const u of [-2,0,2]){
    w.beam(at(end+u,deck+4.46),at(end+u,deck+7.79),.37,oxide,true)
    for(let j=0;j<5;j++)w.box(at(end+u,deck+5.61+j*.39),1.24,.16,1.24,steel)
  }
  for(const {lens,aim} of lights){
    const dir=aim.clone().sub(lens).normalize()
    const q=new T.Quaternion().setFromUnitVectors(point(0,0,1),dir)
    const back=lens.clone().addScaledVector(dir,-.37)
    w.beam(up(lens,1.36),back,.28,steel)
    w.box(back,1.69,.83,.59,seal,q)
    w.box(lens,1.42,.55,.11,paint,q)
    // Recess the emitters just above the lower lip of the glass. The
    // surface shader evaluates the full throw on regolith and basalt.
    for(const dx of [-.46,0,.46]){
      const p=point(dx,-.13,.074).applyQuaternion(q).add(lens)
      signals.add(Profile.lens,Circuit.work,p,p,.72,0xe5f3ff,2.31)
    }
  }
  w.batch(s,840)
}

function impactSite(w:Works,c:Course,dish:T.Mesh){
  const rand=randomSequence(4875)
  const rim=(k:number,r:number)=>petal(k,r,-.27).applyMatrix4(dish.matrix)
  const foot=(x:number,s:number,h:number)=>point(x,c.h(x,s)+h,-s)
  // Follow the sheared radial members through the open bay, over the
  // buckle and into the pile. Vary web pitch with the length of each run.
  const rib=(from:T.Vector3,to:T.Vector3,offset:T.Vector3)=>{
    const node=(t:number,side:number)=>from.clone().lerp(to,t).addScaledVector(offset,side)
    const count=Math.ceil(from.distanceTo(to)/2.21)
    w.beam(from,to,.39,paint)
    w.beam(node(0,1),node(1,1),.29,steel)
    for(let j=0;j<count;j++){
      w.beam(node(j/count,j%2),node((j+1)/count,1-j%2),.158,titanium)
      if(j%3===0)w.beam(node(j/count,0),node(j/count,1),.19,oxide)
    }
  }
  const buckle=foot(17.8,778.6,8.36),heel=foot(24.3,768.2,.12)
  const keel=point(1.72,-.88,.51)
  rib(rim(22,22.3),buckle,keel)
  rib(buckle,heel,keel)
  rib(rim(23,19),foot(31.1,771.9,.63),point(-1.07,-.32,1.5))
  rib(foot(18.9,770.4,.16),foot(34.9,774.3,4.13),point(.31,-1.22,1.16))
  w.cable(buckle,rim(23,19),4.6,.13)
  w.cable(buckle,foot(28.2,770,1.74),4.18,.105)
  // Only the near end of the buried rim shed ceramic. Stacked petals
  // fold around different crease lines, with one enamel perimeter cap.
  for(const [x,s,h,width,length,pitch,yaw,roll,finish] of [
    [19.3,772,2.73,4.91,6.64,-.44,.38,.67,paint],
    [22.6,771,2.12,4.4,7.17,-1.22,-.39,.31,steel],
    [25.8,770.2,3.38,5.32,7.81,-.81,.13,-.52,paint],
    [26.1,768.4,1.24,5.37,3.42,-1.09,.37,-.33,amber],
    [30.5,773,2.71,4.6,7.01,-.57,.82,-.64,titanium],
    [34.9,774,1.18,4.8,5.18,-1.32,.72,-.24,oxide]
  ]){
    const pivot=foot(x,s,h),q=turn(pitch,yaw,roll)
    const bent=(a:number,b:number,d:number)=>point(a,b,d).applyQuaternion(q).add(pivot)
    w.box(pivot,width,length,.25,finish,q)
    for(const side of [-1,1]){
      w.box(bent(width*.43*side,0,.18),.18,length+.31,.16,oxide,q)
      w.box(bent(0,side*length*.5,0),width,.18,.38,titanium,q)
    }
    const fold=q.clone().multiply(turn(.72*Math.sign(roll),0))
    const hinge=bent(0,length*.5,0)
    w.box(point(0,.81,0).applyQuaternion(fold).add(hinge),width,1.62,.18,titanium,fold)
  }
  for(let j=0;j<42;j++){
    const x=17+rand()*20,s=768+.27*(x-23)+rand()*4.1-rand()**2*6
    if(separation(x,s)<8.6)continue
    w.box(foot(x,s,.045),.23+rand()*1.9,.086,.27+.56*rand(),j%3?oxide:titanium,turn(rand()-.5,rand()*4,rand()-.47))
  }
  w.batch(DISH.s,570)
}

function infrastructure(scene:T.Scene,m:Landscape,atlas:SunAtlas,signals:Signals,objects:Fixture[],dish:T.Mesh,gate:T.Vector3){
  const w=new Works(scene,m,atlas,objects),c=m.course
  collectors(w,c)
  bridge(w,c,signals)
  impactSite(w,c,dish)
  // The checkpoint lost its west bay. Cap the exposed feeds, support
  // the remaining sign from the east, and step the old west footing
  // down into the bank at the existing collision column.
  const at=(dx:number,dy:number,dz=0)=>gate.clone().add(point(dx,dy,dz))
  for(const z of [-1.36,1.36]){
    w.beam(at(20,2.82,z),at(10.8,9.19,z),.59,steel)
    w.beam(at(16.6,5.19,z),at(16.6,9.19,z),.39,oxide)
  }
  w.box(at(lastBay,10.87),.6,4.06,3.31,steel)
  w.box(at(lastBay,11.11,1.7),.65,2.47,.14,amber)
  w.beam(at(lastBay,9.19,1.14),at(lastBay,7.86,1.14),.17,oxide)
  const pad=c.h(gate.x-20,-gate.z)-gate.y
  w.box(at(-20,pad-.89),3.28,4.8,3.76,oxide)
  w.box(at(-20,pad+1.46),3.54,.39,3.89,steel)
  for(const z of [-1.36,1.36]){
    w.box(at(-20,pad+2.32,z),.73,1.61,.68,paint)
    w.box(at(-20,pad+2.6,z),.81,.41,.75,amber)
  }
  w.batch(-gate.z,650)
  // At the disused approach crossing only the two abutments remain.
  // The footings follow the original fixed collision columns at ±20 m.
  const approach=spans[0]
  for(const side of [-1,1]){
    const x=line(approach)+20*side
    const foot=point(x,c.h(x,approach),-approach)
    w.box(foot,3.3,3.72,3.75,oxide)
    w.box(up(foot,1.82),3.42,.46,3.85,steel)
    const height=side>0?8.69:10.23
    for(const z of [-1.31,1.31]){
      const root=foot.clone().add(point(0,0,z))
      w.box(up(root,height*.5),1.4,height,.82,paint)
      w.box(up(root,height-.45),1.53,.53,.93,amber)
      w.beam(up(root,3),up(foot,height-1.23),.35,steel)
    }
    w.box(up(foot,height),3.12,.49,3.81,steel)
    const lamp=up(foot,height+.41)
    signals.add(Profile.lens,Circuit.alarm,lamp,lamp,2.6,0xff6b24,2.32,side*.4)
    const at=(u:number,h:number,d:number)=>foot.clone().add(point(u,h,d))
    if(side<0){
      // The access ladder still reaches a short, torn-off rail seat.
      for(const u of [-.52,.52])w.beam(at(u,2.01,1.87),at(u,height+.92,1.87),.096,steel)
      for(let h=2.19;h<height+.46;h+=.45)w.beam(at(-.52,h,1.87),at(.52,h,1.87),.083,oxide)
      w.beam(at(-1.18,height+.45,.61),at(3.37,height-.06,.61),.48,steel)
      w.beam(at(.21,height-2.52,.61),at(2.4,height,.61),.32,oxide)
      w.cable(at(3.21,height,.61),at(.47,4.52,1.42),2.65,.107)
    }else{
      // On the opposite bank a disconnected feeder hangs down the pier.
      w.box(at(0,4.21,1.33),2.58,4.28,1.16,seal)
      for(let j=0;j<6;j++)w.box(at(0,3.78+j*.42,1.94),2.32,.23,.32,steel)
      for(const u of [-1.24,1.24])w.cable(at(u,height,1.64),at(-u,6.35,1.53),1.97,.112)
    }
  }
  w.batch(approach,390)
  // Small survey parties occupy individual shoulders. Each tripod foot
  // is pinned to the local slope, even in the uneven cover by the fork.
  let start=137
  for(const [s,side,kind] of [[137,1,1],[238,1,2],[264,-1,1],
    [335,-1,2],[378,1,1],[491,-1,0],[564,1,1],[642,-1,2],[907,1,1],[986,-1,0],[1056,1,2],[1195,-1,1]]){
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
      surveyTripod(w,c,x,s,side)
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
    const blocks=Array.from({length:9},(_,i)=>fracturedBlock((glb.getObjectByName('Rock'+i) as T.Mesh).geometry,i))
    this.groups=scree(scene,c,glb,blocks,basalt)
    this.fragments=new Fragments(scene,c,blocks,basalt)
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
    // Set the mast back on the west bench. Its tip passes below Earth's
    // limb, leaving the entire silhouette separate from the transfer arm.
    const mastScale=1.48
    const tower=place('Tower',-146,432,.56,mastScale,-.64).position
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
      }
    }
    // The marked Dish Crater checkpoint still spans the road. Keep
    // its sign, hanging lines and lamps clear of the low racing line.
    const s=spans[1],x=line(s)
    const base=Math.max(c.h(x-20,s),c.h(x+20,s))+.57
    const checkpoint=place('Gantry',x,s,0,1,base-c.h(x,s))
    checkpoint.geometry=checkpointArm(checkpoint.geometry)
    harness.gantry(checkpoint.position)
    for(const dx of [-10,10,17]){
      const lens=checkpoint.position.clone().add(new T.Vector3(dx,8.91,1.63))
      const tx=x+dx*.58,ts=s-(Math.abs(dx)===10?10:5)
      signals.flood(lens,new T.Vector3(tx,c.h(tx,ts),-ts),4.51)
    }
    const dish=place('Dish',DISH.x,DISH.s,.42,1,-.68)
    dish.geometry=reflectorSkin(dish.geometry)
    infrastructure(scene,m,atlas,signals,this.objects,dish,checkpoint.position)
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
    this.headlamp.scale.setScalar(clamp(Math.abs(this.mast.z+s)*.045,3.,22))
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
