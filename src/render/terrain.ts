import * as T from 'three'
import { gameFile } from './file'
import { clamp, Course, mix, smooth } from '../simulation/course'

import { distantShadow,SUN, type SunAtlas } from './sun'
export async function grid(url:string){
  const res=await fetch(gameFile(url))
  if(!res.ok)throw new Error('Unable to read '+url)
  return new Int16Array(await res.arrayBuffer())
}
const loader=new T.TextureLoader()
export async function map(name:string, loop=false) {
  const t=await loader.loadAsync(gameFile('/maps/'+name))
  if(loop)t.wrapS=t.wrapT=T.RepeatWrapping
  t.flipY=false;t.anisotropy=loop?8:4
  return t
}
export async function landscapeData(){
  const [run,outer,floor,valley,gravel,powder,earth,extension,basin,relief]=await Promise.all([
    grid('/maps/run.bin'),grid('/maps/valley.bin'),map('floor.webp'),map('valley.webp'),
    map('gravel.webp',true),map('powder.webp',true),map('earth.jpg'),grid('/maps/extension.bin'),map('basin.webp'),map('relief.webp',true)])
  earth.colorSpace=T.SRGBColorSpace
  return {course:new Course(run,extension),basin,relief,outer,floor,valley,gravel,powder,earth}
}
export type Landscape=Awaited<ReturnType<typeof landscapeData>>

function earthDisc(scene:T.Scene,texture:T.Texture){
  const mat=new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{marble:{value:texture},sun:{value:SUN},direction:{value:new T.Vector3(-.299,.232,-1).normalize()}},
    vertexShader:`
    varying vec3 directionFromEye;
    void main(){
      directionFromEye=position;
      gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
      gl_Position.z=gl_Position.w;
    }`,
    fragmentShader:`
    varying vec3 directionFromEye;
    uniform sampler2D marble;
    uniform vec3 sun, direction;
    void main(){
      vec3 d=normalize(directionFromEye);
      vec3 right=normalize(cross(direction,vec3(0,1,0)));
      vec3 up=cross(right,direction);
      vec2 domain=vec2(dot(d,right),dot(d,up))/.026;
      float r=length(domain);
      vec3 color=vec3(.00029,.00039,.00061);
      float a=length(d-sun);
      color+=vec3(24.,23.,21.)*(1.-smoothstep(.0041,.0052,a));
      if(r<1.34&&dot(direction,d)>0.){
        float z=sqrt(max(0.,1.-r*r));
        float diffuse=dot(normalize(right*domain.x+up*domain.y-direction*z),sun);
        float twilight=smoothstep(-.125,.13,diffuse);
        vec2 st=mat2(.88,-.475,.475,.88)*domain;
        vec3 globe=texture2D(marble,vec2(.5,.501)+vec2(.385,-.385)*st).rgb;
        globe=globe*vec3(.84,1.,1.33)*(.024+twilight*(.4+.81*max(0.,diffuse)));
        globe+=pow(1.-z,2.5)*vec3(.19,.42,.73)*(twilight+.065);
        color=mix(color,globe,1.-smoothstep(.982,1.003,r));
        color+=vec3(.061,.117,.2)*exp(-abs(r-.996)*24.)*twilight;
      }
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  })
  const sky=new T.Mesh(new T.BoxGeometry(2,2,2),mat)
  sky.frustumCulled=false;sky.renderOrder=4;scene.add(sky)
}

function groundMaterial(m:Landscape,atlas:SunAtlas){
  return new T.ShaderMaterial({
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.lights),...atlas.uniform,blockers:{value:atlas.target.texture},
      nearSoil:{value:m.floor},field:{value:m.basin},relief:{value:m.relief},solar:{value:SUN},hills:{value:m.valley},gravel:{value:m.gravel},powder:{value:m.powder},
      hubA:{value:new T.Vector3()},hubB:{value:new T.Vector3(0,200,0)},
      vehicle:{value:new T.Vector4(0,0,0,1)},other:{value:new T.Vector2(0,1)},
      burst:{value:new T.Vector4(0,0,0,0)},pulse:{value:new T.Vector4(0,0,0,0)}},
    lights:true,
    vertexShader:`
      #include <common>
      #include <shadowmap_pars_vertex>
      varying vec3 groundPos;
      void main(){
        vec4 worldPosition=vec4(position,1.);
        vec4 mvPosition=viewMatrix*worldPosition;
        vec3 transformedNormal=mat3(viewMatrix)*vec3(0,1,0);
        groundPos=position;
        gl_Position=projectionMatrix*mvPosition;
        #include <shadowmap_vertex>
      }`,
    fragmentShader:`
      #include <common>
      #include <bsdfs>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ${distantShadow}
      uniform sampler2D nearSoil,field,hills,gravel,powder,relief,blockers;
      uniform vec3 solar;
      uniform vec2 other;
      uniform vec3 hubA,hubB;
      uniform vec4 vehicle,burst,pulse;
      varying vec3 groundPos;
      // The sun's angular radius is about 0.00465 rad. Wires high above
      // the road should leave softer shadows than a pole on the surface.
      float sunOnGround(vec3 world){
        if(geologicalReady<.5)return 1.;
        vec3 p=(geologicalVP*vec4(world,1.)).xyz*.5+.5;
        if(any(lessThan(p,vec3(0.)))||any(greaterThan(p,vec3(1.))))return 1.;
        float inverseZ=textureLod(blockers,p.xy,1.12).r;
        float distanceToBlocker=max(0.,inverseZ+p.z-1.)*1430.;
        if(distanceToBlocker<5.)return filteredShade(world);
        vec2 texel=1./vec2(textureSize(geologicalDepth,0));
        vec2 radius=min(vec2(2.87,4.24)*texel,max(.56*texel,.00465*distanceToBlocker/vec2(1478.,232.)));
        vec2 basis=vec2(.9323,.3616);
        float total=texture(geologicalDepth,p);
        // Shift the compare depth with the ground plane. The vertical
        // texel is foreshortened by the low elevation of the sun.
        for(int i=0;i<10;i++){
          vec2 o=basis*radius*sqrt(.079+float(i)*.093);
          total+=texture(geologicalDepth,p+vec3(o,o.y*.639));
          basis=mat2(-.73737,.67549,-.67549,-.73737)*basis;
        }
        return total/11.;
      }
      float cell(vec2 pos,vec3 car){
        vec2 p=pos-car.xz;
        float dz=max(.0,car.y-groundPos.y-.75);
        return exp(-(.68*dot(p,p)+dz*1.71));
      }
      // Parallax is evaluated only on the soil beside the wheels. The
      // lookup step is a height in metres projected along the eye ray.
      vec2 grains(vec2 xz,vec3 viewDir,float dist){
        vec2 uv=xz/5.72;
        vec2 dx=dFdx(uv),dy=dFdy(uv);
        if(dist>19.)return vec2(1.);
        vec2 path=vec2(viewDir.x,-viewDir.z)/max(.22,viewDir.y)/5.72;
        vec2 at=uv;
        if(dist<11.5){
          float amount=1.-smoothstep(6.,11.5,dist);
          vec2 step=path*(.0048*amount);
          // Scan from the tops of raised stones to the surface. Interpolate
          // the last step to keep small features stable at driving speed.
          at+=step*4.;
          float prev=.01;
          for(int i=0;i<7;i++){
            float delta=(.0292-.0048*float(i))-.04*textureGrad(relief,at,dx,dy).a;
            if(delta<=0.){
              at+=step*clamp(-delta/(prev-delta+.0001),0.,1.);
              break;
            }
            prev=delta;at-=step;
          }
        }
        vec3 rgb=textureGrad(relief,at,dx,dy).rgb;
        return mix(vec2(rgb.g*1.628,clamp((rgb.b-rgb.g*.67)/.2376,.33,1.29)),vec2(1.),smoothstep(7.,19.,dist));
      }
      void main(){
        vec2 xz=vec2(groundPos.x,-groundPos.z);
        vec2 uv=(xz+vec2(112.,80.))*4.+.5;
        vec2 big=(xz+vec2(1920.,1280.))*.8+.5;
        float depth=distance(groundPos,cameraPosition);
        float next=smoothstep(424.,459.,xz.y);
        vec3 viewToEye=normalize(cameraPosition-groundPos);
        vec2 fine=grains(xz,viewToEye,depth);
        float region=smoothstep(-18.,-.3,max(abs(xz.x)-112.-40.*next,abs(xz.y-640.)-720.));
        float a=texture2D(nearSoil,uv/vec2(897.,2433.)).r;
        vec2 ext=((xz+vec2(152.,-416.))*4.+.5)/vec2(1217.,3777.);
        a=mix(a,texture2D(field,ext).r,next);
        float b=texture2D(hills,big/3072.).r;
        float light=mix(a,b*.925,region)*1.604;
        light*=light;
        vec2 f=xz+.28*sin(xz.yx*.48)+.3*sin(xz*.24+.23*xz.yx);
        // Two incommensurate repeats and a low frequency warp break up obvious tiles.
        float blend=.5+.35*sin(xz.x*.53+xz.y*.16)+.15*sin(xz.y*.46);
        float pebbles=mix(texture2D(gravel,f/17.3).r,texture2D(gravel,f/11.9+.22).r,blend);
        float fines=texture2D(powder,xz/2.85).r;
        float weather=texture2D(gravel,xz/82.).r;
        float detail=mix(1.,pebbles*1.60,.81-.62*smoothstep(32.,200.,depth));
        detail*=mix(1.,fines*1.64,.44-.36*smoothstep(8.,39.,depth));
        detail*=mix(1.,fine.x,.53);
        detail*=mix(1.,weather*1.64,.14+.2*smoothstep(9.,50.,depth));
        // Stronger backscatter when looking along the shadow of the rover.
        float phase=dot(viewToEye,solar);
        float scattering=.975+.069*phase+.125*pow(max(0.,phase),10.);
        light*=detail*detail*scattering;
        float farShade=mix(sunOnGround(groundPos+vec3(.018,.159,.008)),1.,region);
        float shade=farShade;
        if(depth<39.){
          float handoff=smoothstep(20.,39.,depth);
          shade=min(mix(getShadowMask(),1.,handoff),mix(farShade,1.,.12*(1.-handoff)));
        }

        float occlusion=.43*cell(groundPos.xz,hubA)+.35*cell(groundPos.xz,hubB);
        vec2 local=groundPos.xz-hubA.xz;
        vec2 toRover=mat2(vehicle.w,-vehicle.z,vehicle.z,vehicle.w)*local;
        vec2 wheels=abs(toRover)-vec2(1.065,1.38);
        occlusion+=.82*exp(-6.*dot(wheels,wheels)-5.*max(.0,hubA.y-groundPos.y-.85));
        if(hubB.y<150.){
          vec2 rival=mat2(other.y,-other.x,other.x,other.y)*(groundPos.xz-hubB.xz);
          wheels=abs(rival)-vec2(1.065,1.38);
          occlusion+=.8*exp(-6.*dot(wheels,wheels)-5.*max(.0,hubB.y-groundPos.y-.85));
        }
        // The dark flank is lit by reflected ground light and the two headlamps.
        float ambient=mix(.0153,.009,region)*(.34+.66*detail)*(.54+.46*fine.y);
        vec3 tint=mix(vec3(.68,.81,1.03),vec3(1.04,1.004,.955),smoothstep(.02,.83,light*shade));
        vec3 color=vec3(.8,.88,1.)*ambient+tint*.188*light*mix(.019,1.,shade);
        float z=-toRover.y;
        float localHeight=hubA.y-groundPos.y;
        float cone=abs(abs(toRover.x)-.72)/max(1.05,z*.41);
        float beam=(1.-smoothstep(.33,1.19,cone))*smoothstep(2.,4.3,z)*(1.-smoothstep(7.,22.,z));
        float facing=1.-smoothstep(.3,1.94,abs(localHeight-1.04)*5./max(4.,z));
        color+=vec3(.049,.062,.082)*beam*facing*detail*(1.-smoothstep(.04,.53,light*shade));
        color*=1.-clamp(occlusion,0.,.94);
        color+=vec3(.0015,.002,.003)*smoothstep(170.,1600.,depth);
        vec3 p=burst.xyz-groundPos;
        color+=burst.w*vec3(1.,.292,.058)/(1.+dot(p,p))*detail;
        p=pulse.xyz-groundPos;
        color+=pulse.w*vec3(.31,.74,1.)/(1.+dot(p,p))*detail;
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
}
// Dense half-meter tiles on the run, continuous shared edges into a sparse horizon.
function axis(lo:number,hi:number,mid:number,drive:number){
  const values:number[]=[]
  for(let i=-1916+mid;i<=1916+mid;){
    values.push(i)
    const edge=Math.max(0,Math.abs(i-mid)-drive)
    i+=i>=lo&&i<hi?.5:edge<64?1:edge<128?2:edge<320?4:edge<590?8:edge<1050?12:16
    if(i>lo&&values[values.length-1]<lo)i=lo
  }
  return values
}
// All levels retain the full-resolution outer edge. A small triangle fan
// along the borders makes independently selected tiles meet without cracks.
const indices=new Map<string,T.BufferAttribute>()
function tileIndex(w:number,h:number,n:number) {
  const id=w+'_'+h+'_'+n
  if(indices.has(id))return indices.get(id)!
  const t:number[]=[]
  for(let r=0;r<h-1;r+=n)for(let c=0;c<w-1;c+=n){
    const x=Math.min(w-1,c+n),y=Math.min(h-1,r+n)
    const a=c+w*r,b=x+w*r,d=c+w*y,e=x+w*y
    if(n===1||c&&r&&x<w-1&&y<h-1) {
      t.push(a,b,d,d,b,e)
    }else{
      const mid=((c+x)>>1)+w*((r+y)>>1)
      const edge=(a:number,b:number,s:number)=>{
        for(let i=a;i!==b;i+=s)t.push(mid,i,i+s)
      }
      edge(a,b,r===0?1:b-a);edge(b,e,x===w-1?w:e-b)
      edge(e,d,y===h-1?-1:d-e);edge(d,a,c===0?-w:a-d)
    }
  }
  const index=new T.BufferAttribute(new Uint16Array(t),1)
  indices.set(id,index)
  return index
}
export function buildTerrain(scene:T.Scene,m:Landscape,atlas:SunAtlas){
  earthDisc(scene,m.earth)
  const mat=groundMaterial(m,atlas)
  const xs=axis(-120,120,0,120),ss=axis(-24,1320,640,690)
  const getHeight=(x:number,s:number)=>{
    const vFar=smooth(-6,1.9,Math.max(Math.abs(x)-112-40*smooth(424,459,s),Math.abs(s-640)-720))
    if(!vFar)return m.course.h(x,s)
    const u=clamp((x+1920)/5,0,766.99),v=clamp((s+1280)/5,0,766.99)
    const i=u|0,j=v|0,k=i+768*j,dx=u-i,d=m.outer
    const high=mix(mix(d[k],d[k+1],dx),mix(d[k+768],d[k+769],dx),v-j)*.02
    const highlands=high*(1-.37*smooth(151,630,Math.hypot(x,Math.max(0,Math.abs(s-640)-584))))
    return vFar===1?highlands:mix(m.course.h(x,s),highlands,vFar)
  }
  const tiles:{geom:T.BufferGeometry,x0:number,x1:number,s0:number,s1:number,levels:T.BufferAttribute[]}[]=[]
  const stride=96
  for(let i=0;i<xs.length-1;i+=stride) for(let j=0;j<ss.length-1;j+=stride) {
    const w=Math.min(stride+1,xs.length-i),h=Math.min(stride+1,ss.length-j)
    const pos=new Float32Array(w*h*3)
    let p=0
    for(let r=0;r<h;r++)for(let c=0;c<w;c++){
      const x=xs[i+c],s=ss[j+r]
      pos[p++]=x;pos[p++]=getHeight(x,s);pos[p++]=-s
    }
    const geom=new T.BufferGeometry()
    geom.setAttribute('position',new T.BufferAttribute(pos,3))
    const x0=xs[i],s0=ss[j],x1=xs[i+w-1],s1=ss[j+h-1]
    const inRange=x0<150&&x1>-150&&s0<1350&&s1>-55
    const span=Math.max(x1-x0,s1-s0)
    const coarsest=inRange?8:span>790?2:4
    const levels=[1,2,4,8].map(n=>tileIndex(w,h,Math.min(n,coarsest)))
    geom.setIndex(levels[0]);geom.computeBoundingSphere()
    const mesh=new T.Mesh(geom,mat)
    mesh.receiveShadow=true;mesh.castShadow=inRange
    mesh.matrixAutoUpdate=false;scene.add(mesh)
    tiles.push({geom,x0,x1,s0,s1,levels})
  }
  let lx=1e8,ls=1e8
  function lod(x:number,s:number){
    if((x-lx)**2+(s-ls)**2<16)return
    lx=x;ls=s
    for(const t of tiles) {
      const d2=(clamp(x,t.x0,t.x1)-x)**2+(clamp(s,t.s0,t.s1)-s)**2
      const pick=t.levels[d2<61**2?0:d2<134**2?1:d2<284**2?2:3]
      if(t.geom.index!==pick)t.geom.setIndex(pick)
    }
  }
  return {uniforms:mat.uniforms,lod}
}
