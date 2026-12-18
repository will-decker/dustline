import * as T from 'three'
import { gameFile, prefetchedBuffer } from './file'
import { clamp, Course, CRATER, EX, ES, NX, NS, line, mix, smooth } from '../simulation/course'

import { distantShadow,SUN, type SunAtlas } from './sun'
async function decodeDeltaGzip(buf:ArrayBuffer){
  const stream=new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))
  const decoded=await new Response(stream).arrayBuffer()
  const words=new Int16Array(decoded)
  for(let i=1;i<words.length;i++)words[i]+=words[i-1]
  return words
}
export async function grid(url:string){
  if(import.meta.env.MODE!=='offline'&&typeof DecompressionStream==='function'&&url.endsWith('.bin')){
    const dgz=url.slice(0,-4)+'.dgz'
    const cached=prefetchedBuffer(dgz)
    if(cached){
      const buf=await cached
      if(buf)return decodeDeltaGzip(buf)
    }
    const res=await fetch(dgz)
    if(res.ok)return decodeDeltaGzip(await res.arrayBuffer())
  }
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
export async function landscapeData(onStep?:()=>void){
  const track=<V>(p:Promise<V>)=>onStep?p.then(v=>{onStep();return v}):p
  const [run,outer,floor,valley,gravel,powder,earth,extension,basin,relief]=await Promise.all([
    track(grid('/maps/run.bin')),track(grid('/maps/valley.bin')),track(map('floor.webp')),track(map('valley.webp')),
    track(map('gravel.webp',true)),track(map('powder.webp',true)),track(map('earth.webp')),track(grid('/maps/extension.bin')),track(map('basin.webp')),track(map('relief.webp',true))])
  earth.colorSpace=T.SRGBColorSpace
  return {course:new Course(run,extension),basin,relief,outer,floor,valley,gravel,powder,earth}
}
export type Landscape=Awaited<ReturnType<typeof landscapeData>>

// Match the half-metre collision samples, including the handoff at 416 m.
// RG is a linearly filterable fixed-point height, B is buried rock contact,
// A is the signed distance across the old survey route. No collision changes.
const surveys=new WeakMap<Course,T.DataTexture>()
const apronHeight=.18
// The stored RG survey remains the collision bed. A shallow, irregular
// lip of settled powder sits on that bed at the base of larger blocks.
export function apronLift(survey:T.DataTexture,x:number,s:number){
  const u=(x+152)*2,v=(s+80)*2,i=Math.floor(u),j=Math.floor(v)
  const d=survey.image.data!,k=(j*EX+i)*4+2
  if(u===i&&v===j)return d[k]*apronHeight/255
  // Loose fragments may fall between samples. Interpolate over the same
  // diagonal as the two terrain triangles below them.
  const a=u-i,b=v-j,row=EX*4
  const fill=a+b<1?d[k]*(1-a-b)+d[k+4]*a+d[k+row]*b:
    d[k+row+4]*(a+b-1)+d[k+row]*(1-a)+d[k+4]*(1-b)
  return fill*apronHeight/255
}
export function surveyMap(course:Course){
  const existing=surveys.get(course)
  if(existing)return existing
  const rows=2881,bytes=new Uint8Array(EX*rows*4)
  const data=course.data,ext=course.extension
  // Direct integer grid reads match Math.round(course.h(i*.5-152, j*.5-80)*500)+32768
  // bit-for-bit without 1.75M bilinear interpolation calls on boot.
  for(let j=0;j<rows;j++){
    const s=j*.5-80,route=line(s)
    const rowBase=j*EX*4
    if(ext&&j>=992){
      const extRow=(j-992<ES?j-992:ES-1)*EX
      for(let i=0;i<EX;i++){
        const k=rowBase+i*4
        const h=ext[extRow+i]+32768
        bytes[k]=h>>8;bytes[k+1]=h&255
        const d=Math.round(128+(i*.5-152-route)*20)
        bytes[k+3]=d<0?0:d>255?255:d
      }
    }else{
      const srcRow=(j<NS?j:NS-1)*NX
      for(let i=0;i<EX;i++){
        const k=rowBase+i*4
        const ci=i<80?0:i>528?448:i-80
        const h=data[srcRow+ci]+32768
        bytes[k]=h>>8;bytes[k+1]=h&255
        const d=Math.round(128+(i*.5-152-route)*20)
        bytes[k+3]=d<0?0:d>255?255:d
      }
    }
  }
  for(const {x,s,r,spine} of course.boulders){
    const u=(x+152)*2,v=(s+80)*2,extent=r*3.5
    const fill=spine?.34:.23+.77*smooth(.54,2.2,r)
    const invR=.5/r,j0=Math.max(0,Math.floor(v-extent)),j1=Math.min(rows-1,v+extent)
    const i0=Math.max(0,Math.floor(u-extent)),i1=Math.min(EX-1,u+extent)
    for(let j=j0;j<=j1;j++){
      const dv=j-v,dv2=dv*dv,rowOff=j*EX,vj=j*.41
      for(let i=i0;i<=i1;i++){
        const du=i-u
        const d=Math.sqrt(du*du+dv2)*invR+.19*strata(i*.41,vj)
        if(d>=1.52)continue
        const t=d<=.68?0:(d-.68)/.84
        const val=255*fill*(1-t*t*(3-2*t))
        const k=(rowOff+i)*4+2
        if(val>bytes[k])bytes[k]=val
      }
    }
  }
  const survey=new T.DataTexture(bytes,EX,rows)
  survey.minFilter=survey.magFilter=T.LinearFilter
  survey.needsUpdate=true
  surveys.set(course,survey)
  return survey
}

function strataCorner(i:number,j:number){
  let h=Math.imul(i,0x27d4eb2d)^Math.imul(j,0x165667b1)
  h=Math.imul(h^(h>>>15),0x85ebca6b)
  return (h^(h>>>13))/2147483648
}
// Linear interpolation over triangular beds gives a fracture a sharp
// change of slope. The offsets are fixed to the survey, even across LODs.
function strata(u:number,v:number){
  const x=Math.floor(u),y=Math.floor(v),a=u-x,b=v-y
  const left=strataCorner(x,y),right=strataCorner(x+1,y+1)
  return a>b?left*(1-a)+strataCorner(x+1,y)*(a-b)+right*b:
    left*(1-b)+strataCorner(x,y+1)*(b-a)+right*a
}

// Sculpt only the distant DEM. The driving surface and its Rapier samples
// stay intact. A tilted, broken sequence of benches cuts across the old
// valley, with a much wider apron on the west wall than on the east.
function highlands(outer:Int16Array){
  const size=Math.sqrt(outer.length),heights=new Float32Array(outer.length)
  const data=new Uint8Array(outer.length*4)
  for(let j=0;j<size;j++){
    const s=5*j-1280,rowOff=j*size
    const ds=Math.max(0,Math.abs(s-640)-584),ds2=ds*ds
    const sShift=s-640,s009=.009*s,s026=.026*s,s068=.068*s
    const westUplift=1-.74*smooth(390,725,s),eastUplift=.33+.67*smooth(75,525,s)
    const saddleS=1-smooth(440,1030,Math.abs(s-930))
    const headwallS=s>1050,sHead=(s-1490)*.23,sAcross=s-1318
    for(let i=0;i<size;i++){
      const k=rowOff+i,x=5*i-1920
      const edge2=x*x+ds2
      if(edge2<22801){heights[k]=outer[k]*.02;continue}
      const edge=Math.sqrt(edge2)
      const h=outer[k]*.02*(1-.22*smooth(151,630,edge))
      heights[k]=h
      if(edge<175)continue
      const west=x<0
      const warp=11*Math.sin(s009+.013*x)+5*Math.sin(s026-.019*x)+1.7*Math.sin(s068+.039*x)
      const bed=h+.048*x+(west?.051:-.024)*sShift+warp
      // Three distinct bed contacts, a dark mare seam and a collapsed
      // section on the far left. Avoid repeating a terrace every N metres.
      const cut=smooth(179,415,edge)*(1-smooth(1380,1850,edge))
      const uplift=west?westUplift:eastUplift
      const fault=15*smooth(9,16,bed)+26*smooth(39,51,bed)+17*smooth(102,108,bed)
      const scar=smooth(7,11,bed)*(1-smooth(14,22,bed))+.83*smooth(32,39,bed)*(1-smooth(49,58,bed))
        +.72*smooth(98,102,bed)*(1-smooth(106,111,bed))
      const saddle=1-.51*smooth(170,520,-x)*saddleS
      heights[k]=h+cut*(uplift*fault*saddle-(1-saddle)*h*.49)
      let basalt=cut*scar*uplift
      // Offset, stepped slabs form the western headwall. The main gully
      // interrupts both ledges, leaving a long fan below a sharp buttress.
      // Bake the displaced elevations into the light horizon as well.
      if(headwallS&&x< -225){
        const w=-x,wall=smooth(253,534,w)*(1-smooth(1100,1450,w))
        const along=w+sHead,across=sAcross-.39*w
        const slab=strata(along/131,across/186)
        const rubble=strata((along-.28*across)/33,(across+.31*along)/49)
        const fold=across+warp*1.43+slab*65+rubble*11
        const crest=wall*smooth(-200,-24,fold)*(1-smooth(139,373,fold))
        const cleft=Math.max(0,1-Math.abs(along-851+.25*across+warp)/73)
        const shelf=fold+31*slab-13*rubble
        const ledge=clamp((fold+17)/34),bench=clamp((shelf-54)/23)
        const spur=Math.max(0,1-Math.abs(along-978+warp)/127)
        const peak=Math.max(0,1-Math.abs(across-81)/192)
        const fan=wall*smooth(-171,-52,fold)*(1-smooth(-44,40,fold))
        heights[k]+=crest*(31*ledge+21*bench+peak*(39*slab+38*spur-49*cleft)+10*rubble)
          +fan*(11+13*cleft+4*rubble)
        const cliff=smooth(-30,-12,fold)*(1-smooth(6,27,fold))
          +.66*smooth(44,58,shelf)*(1-smooth(73,85,shelf))
        basalt+=crest*(.81*cliff+.58*cleft+.29*Math.abs(rubble))+fan*.17
      }
      data[4*k+3]=Math.round(255*Math.min(1,basalt))
    }
  }
  // A collapsed pair of overlapping bowls interrupts the western scarp.
  // Cut these into the 5 m DEM before tracing the sun. The inner wall
  // slumps in two benches, while narrow fans run down the outer apron.
  for(const [cx,cs,radius,depth] of [[-638,1575,152,45],[-773,1493,73,17],
    [-902,1702,104,27],[643,1820,156,29],[791,1261,128,24]]){
    const u=(cx+1920)/5,v=(cs+1280)/5,extent=radius*.36
    for(let j=Math.ceil(v-extent);j<=v+extent;j++)for(let i=Math.ceil(u-extent);i<=u+extent;i++){
      const x=(i-u)*5/radius,s=(j-v)*5/radius,k=j*size+i
      const r=Math.hypot(x,s)
      if(r>1.76)continue
      const joint=strata(i*.092+j*.037,j*.117-i*.016)
      const block=strata(i*.39-j*.16,j*.27+i*.23)
      const scallop=strata(x*4.7+u,s*4.7+v)
      const d=r+.062*joint+.024*block+.057*scallop
      const bench=d+.06*joint-.03*scallop
      const floor=1-.38*smooth(.45,.71,d)-.27*smooth(.63,.714,bench)-.35*smooth(.785,.954,d)
      const rim=clamp(1-Math.abs(d-1.007)*(d<1?8.6:4.9))
      const fan=smooth(.96,1.11,d)*(1-smooth(1.15,1.56+.12*joint,d))
      const face=smooth(.49,.66,bench)*(1-smooth(.71,.8,bench))
        +smooth(.77,.86,d)*(1-smooth(.93,1.02,d))
      heights[k]+=depth*(rim*(.32+.13*joint+.061*block)-floor
        +.075*face*block+fan*(.091+.082*scallop+.044*block))
      const basalt=.32*floor+face*(.47+.23*joint)+fan*(.23+.19*block)
      data[4*k+3]=Math.max(data[4*k+3],Math.round(255*clamp(basalt)))
    }
  }
  // Propagate the sun horizon once along the light vector. RG stores the
  // raking face gradient, B the visibility, A the exposed rock. Sampling
  // this in world coordinates keeps the shadow edge fixed across tile LODs.
  const horizon=new Float32Array(size)
  for(let i=size-1;i>=0;i--)for(let j=size-1;j>=0;j--){
    const k=j*size+i
    const dx=heights[k+Math.min(1,size-i-1)]-heights[k-Math.min(1,i)]
    const ds=heights[k+size*Math.min(1,size-j-1)]-heights[k-size*Math.min(1,j)]
    const ray=i===size-1?heights[k]:mix(horizon[j],horizon[Math.max(j-1,0)],SUN.z/SUN.x)-5*SUN.y/SUN.x
    horizon[j]=Math.max(ray,heights[k])
    data[4*k]=clamp(Math.round(128+dx*10),0,255)
    data[4*k+1]=clamp(Math.round(128+ds*10),0,255)
    data[4*k+2]=Math.round(255*(1-smooth(.03,1.25,ray-heights[k])))
  }
  const slopes=new T.DataTexture(data,size,size)
  slopes.minFilter=slopes.magFilter=T.LinearFilter
  slopes.needsUpdate=true
  return {heights,slopes}
}

export const surveySampling=`
  uniform sampler2D survey;
  vec2 surveyUV(vec2 xs){
    return ((xs+vec2(152.,80.))*2.+.5)/vec2(textureSize(survey,0));
  }
  float bedrock(vec2 uv){
    vec3 bed=textureLod(survey,uv,0.).rgb;
    return dot(bed.rg,vec2(256.,1.)*.51)-65.536+bed.b*${apronHeight};
  }`

// The flood housings, their aim and the light received by stones and soil
// share world-space coordinates. The rear pair reach the shadow cast by
// the counterweight gallery, down-course of the deck in the low sun.
const station=318,deck=22.6
export const transfer={
  s:station,deck,
  lights:[
    [-6,2.7,-3.8,2,5.2],[5,2.7,4.6,-1.6,5.7],
    [-2,-2.7,-1.7,-21.9,5.4],[9,-2.7,6.2,-24,5.9]
  ].map(([x,z,tx,tz,width])=>{
    const lens=new T.Vector3(x,deck-1.62,z-station)
    const aim=new T.Vector3(tx,0,tz-station)
    return {lens,aim,width}
  })
}
function makeLights(){
  return {
    hubA:{value:new T.Vector3()},vehicle:{value:new T.Vector4(0,0,0,1)},
    fixtures:{value:transfer.lights.map(l=>l.lens)},
    throwAxis:{value:transfer.lights.map(({lens,aim,width})=>{
      const ray=aim.clone().sub(lens),focus=ray.length()/width
      return new T.Vector4(...ray.normalize().toArray(),focus)
    })}
  }
}
// A stage owns one atlas. Its ground and rock programs must receive the
// very same live rover pose, including during scrubbing and cockpit shots.
const stageLights=new WeakMap<SunAtlas,ReturnType<typeof makeLights>>()
export function surfaceLights(atlas:SunAtlas){
  let lights=stageLights.get(atlas)
  if(!lights)stageLights.set(atlas,lights=makeLights())
  return lights
}
export const localLighting=`
  uniform vec3 hubA,fixtures[${transfer.lights.length}];
  uniform vec4 vehicle,throwAxis[${transfer.lights.length}];
  vec2 roverSpace(vec3 p){
    return mat2(vehicle.w,-vehicle.z,vehicle.z,vehicle.w)*(p.xz-hubA.xz);
  }
  vec3 localLight(vec3 p,vec3 n,vec2 local){
    vec3 light=vec3(0.);
    if(abs(p.z+${station+10}.)<25.&&abs(p.x)<18.){
      for(int i=0;i<${transfer.lights.length};i++){
        vec3 ray=fixtures[i]-p;
        float d2=dot(ray,ray);
        vec3 dir=ray*inversesqrt(max(.01,d2));
        float cosA=max(0.,-dot(dir,throwAxis[i].xyz));
        float r2=(1.-cosA*cosA)*throwAxis[i].w*throwAxis[i].w;
        float cone=(1.-smoothstep(.35,1.18,r2))*(1.-.46*smoothstep(.01,.52,r2));
        light+=vec3(.904,.99,1.086)*cone*max(0.,dot(dir,n))*157./(119.+d2);
      }
    }
    // Paired dipped beams. Keep the two hot spots separate in the near
    // field, with a broader feather of spill where the beams overlap.
    float z=-local.y-1.61;
    if(z>.32&&z<28.&&abs(local.x)<1.48+.32*z){
      float side=local.x<0.?-1.:1.;
      float x=local.x-side*.88;
      float rise=hubA.y+.19-p.y;
      float off=abs(x-side*.082*z);
      float core=1.-smoothstep(.24+.048*z,.44+.127*z,off);
      float spill=1.-smoothstep(.52+.094*z,.59+.309*z,off);
      float slope=rise/max(1.,z);
      float aperture=smoothstep(-.18,-.025,slope)*(1.-smoothstep(.31,.59,slope));
      float beam=(.78*core+.22*spill)*aperture*smoothstep(.32,1.93,z)*(1.-smoothstep(20.,28.,z));
      vec2 ray=vec2(-vehicle.w*x-vehicle.z*z,vehicle.z*x-vehicle.w*z);
      vec3 dir=normalize(vec3(ray.x,rise,-ray.y));
      // Test the surveyed bed between the emitter and receiver. A crest
      // blocks the light beyond it even when the rover is in flight.
      for(int i=1;i<=3;i++){
        float f=float(i)*.25;
        float h=bedrock(surveyUV(vec2(p.x,-p.z)+ray*f));
        beam*=smoothstep(-.049,.064,p.y+rise*f-h);
      }
      float facing=clamp(.12+dot(n,dir)*(4.3+.35*z),0.,1.64);
      light+=vec3(1.048,1.013,.958)*.124*beam*facing/(1.+.0064*z*z);
    }
    return light;
  }`

const hash=`
  vec3 hash23(vec2 cell){
    vec3 p=fract(cell.xyx*vec3(.1031,.1030,.0973));
    p+=dot(p,p.yxz+33.33);
    return fract((p.xxy+p.yzz)*p.zyx);
  }`

function earthDisc(scene:T.Scene,texture:T.Texture){
  const mat=new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{marble:{value:texture},sun:{value:SUN},direction:{value:new T.Vector3(-.417,.251,-1).normalize()}},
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
    ${hash}
    // Project jittered points from a thin spherical shell onto the sky.
    // No latitude seam or pole, and the seeing disc survives subpixel motion.
    vec3 stars(vec3 d,float pixel,float exposure){
      vec3 q=d*41.,i=floor(q);
      vec3 seed=hash23(i.xy+vec2(89.,173.)*i.z);
      vec3 v=fract(q)-.5-(seed-.5)*.56;
      float radial=dot(v,d);
      v-=radial*d;
      float size=41.*max(.00056,pixel*.67);
      float m=fract(seed.x*17.47+seed.z*73.43);
      float flux=(.005+.29*pow(m,19.))*(1.-smoothstep(.09,.195,abs(radial)));
      float spot=exp2(-1.85*dot(v,v)/(size*size));
      return mix(vec3(.78,.86,1.),vec3(1.,.9,.82),seed.y)*spot*flux*exposure;
    }
    void main(){
      vec3 d=normalize(directionFromEye);
      vec3 right=normalize(cross(direction,vec3(0,1,0)));
      vec3 up=cross(right,direction);
      float pixel=max(length(dFdx(d)),length(dFdy(d)));
      float a=length(d-sun);
      float exposure=smoothstep(.026,.262,d.y)*smoothstep(.16,.71,a);
      vec3 color=vec3(.00029,.00039,.00061)+stars(d,pixel,exposure);
      // The film pass adds the occlusion-tested aperture. Here only the
      // disc, inner corona and faint off-axis veiling light are visible.
      float corona=1./(1.+a*a*1650.);
      color+=vec3(31.,29.,26.)*(1.-smoothstep(.00465-.55*pixel,.00465+.55*pixel,a));
      color+=vec3(1.,.96,.92)*corona*corona+vec3(.154,.154,.16)*corona;
      color+=vec3(.012,.012,.013)*exp2(-24.*a*a);
      const float radius=.0285;
      vec2 domain=vec2(dot(d,right),dot(d,up))/radius;
      float r=length(domain);
      float edge=.57*pixel/radius;
      if(r<1.+edge&&dot(direction,d)>0.){
        float z=sqrt(max(0.,1.-r*r));
        vec3 n=normalize(right*domain.x+up*domain.y-direction*z);
        float diffuse=dot(n,sun);
        float twilight=smoothstep(-.07,.15,diffuse);
        vec2 st=mat2(.88,-.475,.475,.88)*domain;
        vec2 uv=vec2(.5,.501)+vec2(.383,-.383)*st;
        float lod=log2(max(1.,float(textureSize(marble,0).x)*pixel*.383/radius));
        vec3 plate=textureLod(marble,uv,max(0.,lod-.47)).rgb;
        vec3 albedo=max(vec3(.002),plate+.46*(plate-textureLod(marble,uv,lod+.85).rgb));
        float ocean=smoothstep(.028,.135,plate.b-plate.r);
        float clouds=smoothstep(.22,.58,min(plate.r,plate.g));
        albedo*=mix(vec3(.91,.94,.98),vec3(.48,.66,.83),ocean*(1.-clouds));
        vec3 globe=albedo*(.0018+twilight*(.071+.72*max(0.,diffuse)))*(.87+.21*clouds);
        float glint=pow(max(0.,dot(n,normalize(sun-direction))),117.);
        globe+=vec3(.84,.91,1.)*glint*ocean*(1.-clouds)*.116;
        // Filter the sunlit limb within the silhouette. At driving distance
        // the atmosphere covers only a fraction of a pixel.
        float width=max(.013,edge);
        float limb=smoothstep(1.-width,1.,r)*.013/width;
        globe+=vec3(.11,.24,.43)*limb*twilight;
        color=mix(color,globe,1.-smoothstep(1.-edge,1.+edge,r));
      }
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  })
  const sky=new T.Mesh(new T.BoxGeometry(2,2,2),mat)
  sky.frustumCulled=false;sky.renderOrder=4;scene.add(sky)
}

function groundMaterial(m:Landscape,atlas:SunAtlas,slopes:T.DataTexture){
  return new T.ShaderMaterial({
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.lights),...atlas.uniform,blockers:{value:atlas.target.texture},
      nearSoil:{value:m.floor},field:{value:m.basin},relief:{value:m.relief},solar:{value:SUN},hills:{value:m.valley},gravel:{value:m.gravel},powder:{value:m.powder},
      survey:{value:surveyMap(m.course)},massif:{value:slopes},
      ...surfaceLights(atlas),hubB:{value:new T.Vector3(0,200,0)},other:{value:new T.Vector2(0,1)},
      burst:{value:new T.Vector4(0,0,0,0)},pulse:{value:new T.Vector4(0,0,0,0)}},
    lights:true,
    vertexShader:`
      #include <common>
      #include <shadowmap_pars_vertex>
      ${surveySampling}
      varying vec3 groundPos;
      varying vec4 site;
      void main(){
        vec4 worldPosition=vec4(position,1.);
        vec4 mvPosition=viewMatrix*worldPosition;
        vec3 transformedNormal=mat3(viewMatrix)*vec3(0,1,0);
        groundPos=position;
        vec2 xs=vec2(position.x,-position.z);
        if(abs(xs.x)>112.+40.*smoothstep(424.,459.,xs.y)||abs(xs.y-640.)>720.){
          site=vec4(0.,0.,0.,7.);
        }else{
          vec2 uv0=surveyUV(xs);
          vec2 stepUV=1./vec2(textureSize(survey,0));
          vec2 h=textureLod(survey,uv0,0.).ba;
          site=vec4(bedrock(uv0+vec2(stepUV.x,0))-bedrock(uv0-vec2(stepUV.x,0)),
                    bedrock(uv0+vec2(0,stepUV.y))-bedrock(uv0-vec2(0,stepUV.y)),
                    h.x,(h.y*255.-128.)*.05);
        }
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
      ${hash}
      ${surveySampling}
      uniform sampler2D nearSoil,field,hills,gravel,powder,relief,blockers,massif;
      uniform vec3 solar;
      uniform vec2 other;
      ${localLighting}
      uniform vec3 hubB;
      uniform vec4 burst,pulse;
      varying vec3 groundPos;
      varying vec4 site;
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
      // The alpha channel is a linear height field with zero at .25.
      // Trace the view ray first, then a second ray along the local solar
      // horizon. Explicit mip levels keep the cuts stable under motion.
      vec4 grains(vec2 xs,vec3 eye,float dist,inout vec2 gradient){
        // Slightly elongate the pressed grains along the line of travel.
        // Use the same metric for the view ray, normals and shadow trace.
        const vec2 scale=vec2(1./8.53,1./11.21);
        vec2 uv=(xs+.12*sin(xs.yx*.87+xs*.44))*scale;
        vec2 dx=dFdx(uv),dy=dFdy(uv);
        if(dist>=22.)return vec4(1.);
        float texels=float(textureSize(relief,0).x);
        float area=max(dot(dx,dx),dot(dy,dy))*texels*texels;
        float rough=smoothstep(1.25,4.4,abs(site.w));
        float lod=clamp(.5*log2(max(1.,area))-.12-.42*rough,0.,4.6);
        float pixel=exp2(lod)/texels;
        float near=1.-smoothstep(11.,22.,dist);
        // Keep the compacted trail finer than the broken shoulder. Fade
        // relief by footprint as well as range at grazing view angles.
        float amplitude=mix(.032,.064,rough)*near*(1.-.36*smoothstep(2.1,4.6,lod));
        vec2 dir=vec2(eye.x,-eye.z);
        vec2 travel=dir*amplitude*scale/max(.19,eye.y-dot(dir,site.xy));
        vec2 at=uv+travel*.75;
        float previous=.001;
        for(int i=0;i<9;i++){
          float delta=(1.-.125*float(i))-textureLod(relief,at,lod).a;
          if(delta<=0.){
            at+=travel*.125*clamp(-delta/(previous-delta+.0001),0.,1.);
            break;
          }
          previous=delta;
          at-=travel*.125;
        }
        vec4 sample0=textureLod(relief,at,lod);
        vec2 offset=vec2(pixel,0.);
        vec2 slope=vec2(textureLod(relief,at+offset,lod).a-textureLod(relief,at-offset,lod).a,
                        textureLod(relief,at+offset.yx,lod).a-textureLod(relief,at-offset.yx,lod).a);
        vec2 reliefSlope=slope*scale*amplitude/(2.*pixel);
        // Exposed facets retain a steep lip. Powder between the tracks
        // rounds off the edge before it turns into a clipped black speck.
        float clod=smoothstep(.292,.52,sample0.a);
        gradient+=reliefSlope/(1.+length(reliefSlope)*mix(3.8,1.14,max(rough,clod)));
        vec2 key=normalize(vec2(solar.x,-solar.z));
        float elevation=max(.035,solar.y/length(solar.xz)-dot(key,site.xy));
        float blocker=0.;
        float stepM=max(.009,pixel*8.53);
        for(int i=0;i<6;i++){
          float d=stepM*(1.+float(i)*(.89+.43*float(i)));
          float h=textureLod(relief,at+key*scale*d,lod).a;
          blocker=max(blocker,(h-sample0.a)*amplitude-d*elevation);
        }
        float sun=1.-(.58+.24*rough)*smoothstep(.0016,.0053+stepM*.071,blocker);
        float ao=clamp((sample0.b-.67*sample0.g)/.2376,.52,1.14);
        // Green already contains the baked key. Limit its dark tail so
        // the traced penumbra is not applied twice to every tiny grain.
        float dust=clamp(sample0.g*1.628,.87,1.17);
        return mix(vec4(1.),vec4(dust,ao,sun,1.-.086*clod),near);
      }
      // An eroded paraboloid with a raised lip. Its cast shadow is the
      // intersection of a ray toward the sun with the up-sun rim. Work in
      // crater radii so the same profile applies from pebbles to small bowls.
      void impact(vec2 xs,float pitch,vec2 radii,float strength,float grit,
                  inout vec2 gradient,inout vec4 soil){
        vec2 grid=xs/pitch;
        vec3 seed=hash23(floor(grid));
        float radius=mix(radii.x,radii.y,seed.z*seed.z);
        vec2 p=(fract(grid)-.5)*pitch/radius-(seed.xy-.5)*(pitch/radius-3.24);
        p.y*=.91+.18*seed.x;
        float r2=dot(p,p);
        if(r2>2.63||strength<.001)return;
        float age=fract(dot(seed,vec3(21.5,13.8,7.25)));
        float fresh=smoothstep(.24,1.,age);
        float rho=sqrt(r2+.0001);
        vec2 axis=p/rho;
        float angle=atan(axis.y,axis.x+.00001)+seed.y*6.28;
        float lobes=.044*sin(3.*angle)+.026*sin(7.*angle)+.014*sin(15.*angle);
        float d=rho*(1.+lobes+.071*axis.x*axis.y)+.126*(grit-.62);
        float bowl=max(0.,1.-d*d);
        float depth=.082+.21*age*age;
        float width=mix(.271,.159,fresh);
        float edge=(d-.989)/width;
        float lip=exp(-edge*edge);
        float rise=depth*(.181+.043*sin(5.*angle)+.033*sin(11.*angle));
        float y=rise*lip-depth*bowl*sqrt(bowl);
        float slope=3.*depth*d*sqrt(bowl)-2.*rise*edge*lip/width;
        float weight=strength*(.32+.68*fresh)*(1.-smoothstep(1.27,1.57,rho));
        gradient+=axis*slope*weight;
        vec2 key=normalize(vec2(solar.x,-solar.z));
        float along=dot(axis,key)*d;
        float path=sqrt(max(0.,1.-d*d+along*along))-along;
        float elevation=solar.y/length(solar.xz)-dot(site.xy,key);
        float blocked=smoothstep(-.012,.022,rise-y-path*max(.035,elevation));
        // The rim also occludes a narrow wedge of the downhill apron.
        float apron=smoothstep(-.014,.015,rise-y-(d-1.)*max(.035,elevation)/max(.2,-dot(axis,key)));
        float back=smoothstep(.18,.85,-dot(axis,key))*smoothstep(.97,1.065,d);
        soil.y*=1.-weight*max(blocked*(1.-smoothstep(.91,1.,d)),back*apron)*.98;
        soil.z*=1.-weight*bowl*.23;
        float ray=max(0.,sin(angle*5.)*.51+sin(angle*11.)*.32+sin(angle*23.)*.17);
        float ejecta=smoothstep(.88,1.09,d)*(1.-smoothstep(1.07,1.54,d));
        soil.x+=weight*(.169*lip-.24*fresh*ejecta*(.53+ray)-.146*bowl);
        soil.w=max(soil.w,weight*(.83*lip+.68*fresh*ejecta*ray));
      }
      // Narrow shadow-hiding opposition lobe on top of single scattering.
      // Normalise the Lommel-Seeliger disc term around the baked key so
      // we don't apply the macroscopic solar incidence twice.
      float regolith(vec3 n,vec3 eye){
        float mu0=max(.0,dot(n,solar)),mu=max(.0,dot(n,eye));
        float phase=clamp(dot(eye,solar),-1.,1.);
        float tangent=sqrt((1.-phase)/max(.001,1.+phase));
        float opposition=1.+.43/(1.+tangent/.067);
        float disc=clamp(.58/(mu0+mu+.045),.51,1.68);
        return (.949+.078*phase)*opposition*mix(1.,disc,.32);
      }
      // Worn, partially filled tracks from earlier runs. The dynamic wheel
      // strips remain independent and leave their own, much fresher marks.
      float ruts(vec2 xs,float depth,float grit,inout vec2 gradient){
        float drift=sin(xs.y*.084)*.47+sin(xs.y*.226)*.145;
        float axle=site.w+drift;
        float lane=abs(axle)-1.065;
        float shoulder=abs(lane)+.067*(grit-.62);
        float contact=1.-smoothstep(.143,.28,shoulder);
        float rim=1.-smoothstep(.0,.119,abs(shoulder-.269));
        float tread=xs.y/.0893+abs(lane)*3.6;
        float lug=cos(tread*6.283185)*(1.-smoothstep(.17,.56,fwidth(tread)));
        float worn=(.68+.23*sin(.172*xs.y+.39*axle)+.09*sin(.61*xs.y))*(1.-smoothstep(35.,92.,depth));
        gradient.x+=sign(lane*axle)*rim*.098*worn;
        return worn*(contact*(.283+.122*lug)-.071*rim);
      }
      void main(){
        vec2 xz=vec2(groundPos.x,-groundPos.z);
        vec2 uv=(xz+vec2(112.,80.))*4.+.5;
        vec2 big=(xz+vec2(1920.,1280.))*.8+.5;
        float depth=distance(groundPos,cameraPosition);
        float next=smoothstep(424.,459.,xz.y);
        vec3 viewToEye=normalize(cameraPosition-groundPos);
        vec2 gradient=vec2(0.);
        vec4 fine=grains(xz,viewToEye,depth,gradient);
        float region=smoothstep(-18.,-.3,max(abs(xz.x)-112.-40.*next,abs(xz.y-640.)-720.));
        float a=texture2D(nearSoil,uv/vec2(897.,2433.)).r;
        vec2 ext=((xz+vec2(152.,-416.))*4.+.5)/vec2(1217.,3777.);
        a=mix(a,texture2D(field,ext).r,next);
        float b=texture2D(hills,big/3072.).r;
        float light=mix(a,b*.938,region)*1.604;
        light*=light;
        vec2 f=xz+.122*sin(xz.yx*.48)+.135*sin(xz*.24+.23*xz.yx);
        float blend=.5+.35*sin(xz.x*.53+xz.y*.16)+.15*sin(xz.y*.46);
        float pebbles=mix(texture2D(gravel,f/13.3).r,texture2D(gravel,f/8.9+.22).r,blend);
        float fines=texture2D(powder,xz/2.65).r;
        float weather=texture2D(gravel,xz/56.,1.1).r;
        float open=smoothstep(1.41,5.94,abs(site.w));
        // The gravel and powder maps already contain baked sunlight.
        // Keep only part of that contrast under the traced micro-relief.
        float detail=1.+(pebbles-.605)*mix(.43+.27*open,.11,smoothstep(22.,128.,depth));
        detail*=1.+(fines-.605)*mix(.48+.15*open,.07,smoothstep(6.,34.,depth));
        detail*=mix(1.,fine.x,.26);
        float track=ruts(xz,depth,pebbles,gradient);
        // Relative albedo, sunlight, cavity visibility, exposed rock.
        vec4 soil=vec4((1.-track)*fine.w,fine.z,1.,0.);
        if(depth<146.){
          vec2 at=xz+.041*sin(xz.yx*2.21)+.072*sin(xz*.84);
          impact(at+vec2(7.2,-3.4),12.37,vec2(.74,2.5),
                 (.11+.89*open)*(1.-smoothstep(68.,146.,depth)),pebbles,gradient,soil);
          impact(at+vec2(-1.5,8.3),4.15,vec2(.20,.731),
                 (.56+.44*open)*(1.-smoothstep(29.,74.,depth)),fines,gradient,soil);
          if(depth<27.)impact(xz+vec2(3.5,-1.12),1.16,vec2(.061,.257),
                 (.53+.39*open)*(1.-smoothstep(12.,27.,depth)),pebbles,gradient,soil);
        }
        vec2 macro=site.xy;
        vec2 outcrop=vec2(1.,0.);
        if(region>0.){
          vec4 dem=textureLod(massif,(big*.25+.375)/vec2(textureSize(massif,0)),0.);
          macro=mix(macro,(dem.rg*255.-128.)*.01,region);
          outcrop=dem.ba;
        }
        vec2 slope=macro+gradient;
        vec3 n=normalize(vec3(-slope.x,1.,slope.y));
        float baseCos=dot(solar,normalize(vec3(-macro.x,1.,macro.y)));
        float incidence=max(0.,dot(n,solar));
        float ratio=clamp((incidence+.009)/(max(0.,baseCos)+.009),.009,2.65);
        float scattering=regolith(n,viewToEye);
        // Reconstruct the untextured solar response used by the course bake
        // on gently lit dust. This filters broad albedo noise while preserving
        // the baked shadow line. Fade out before the first coarse terrain LOD.
        float measured=.034+.985*pow(clamp(baseCos/.246,0.,2.65),.72);
        float flatSun=smoothstep(.12,.5,light)*(1.-smoothstep(.12,.46,length(macro)));
        light=mix(light,measured,.43*flatSun*(1.-region)*(1.-smoothstep(33.,58.,depth)));
        // Sheared beds underlie the brighter, broken talus. A broad
        // up-sun slope keeps a different value from a cliff in its lee.
        float bed=groundPos.y+.067*xz.x+.029*xz.y+3.28*sin(xz.x*.032+xz.y*.017);
        // Project along the strike of the west wall. Looking up the
        // valley must not stretch every fracture into a horizontal line.
        float west=smoothstep(40.,288.,-xz.x);
        vec2 bedding=mix(vec2(.81*xz.y-.52*xz.x+.12*bed,bed)*vec2(.00179,.0084),
                         vec2(xz.x+.34*xz.y+.23*bed,bed-.14*xz.x)*vec2(.00148,.00223),west);
        float broken=texture2D(gravel,bedding).r;
        // On the low shoulders, slumped cover exposes angular patches of
        // bedrock. Break up the crest without changing the driven profile.
        float shoulder=open*(1.-region)*smoothstep(.116,.47,length(macro));
        float basalt=smoothstep(.09,.39,.59-weather+.72*(.61-broken)+.44*(.61-pebbles));
        soil.x*=1.-.54*shoulder*basalt;
        // Plagioclase-rich dust on high ground gives way to cooler mare
        // fill. Break the contact up at the scale of a talus fan, not at
        // the scale of individual grains. The basin follows the course DEM.
        float deposit=clamp(2.6*(broken-.59)+1.4*(weather-.605),-.8,.8);
        float high=smoothstep(.56,9.3,groundPos.y+2.6*deposit+1.33*open);
        high=max(high,.63*shoulder);
        float rock=max(soil.w,shoulder*(.29+.71*basalt));
        float floorMask=0.;
        if(abs(xz.y-${CRATER}.)<168.&&abs(xz.x)<168.){
          vec2 center=vec2(xz.x,(xz.y-${CRATER}.)*1.045);
          float radius=length(center);
          vec2 radial=center/max(1.,radius);
          // Project the longer streaks from the crest down toward the
          // floor. A few narrow basalt tongues extend beyond the toes.
          vec2 fanUV=radial*.81+center*.00086;
          float fall=texture2D(gravel,fanUV,2.7).r-.605;
          float r=radius+3.8*deposit+clamp(41.*fall,-7.,7.);
          float aprons=smoothstep(72.,96.,r)*(1.-smoothstep(96.,111.,r));
          float lip=smoothstep(99.,112.,r)*(1.-smoothstep(114.,132.,r));
          floorMask=1.-smoothstep(74.,113.,r);
          // Narrow collapsed streaks collect against the inside wall.
          float toe=aprons*open*clamp(.53-.46*deposit+.47*basalt-2.67*fall,0.,1.);
          soil.x*=1.+.18*lip-.39*toe;
          rock=max(rock,max(toe,.51*lip));
        }
        if(region>0.){
          float scarp=smoothstep(.064,.48,length(macro));
          float talus=1.+scarp*(.52*(broken-.609)+.32*(weather-.609));
          float flank=west*smoothstep(.19,.78,length(macro));
          float band=clamp(outcrop.y+.28*flank*basalt,0.,1.);
          rock=max(rock,band*region);
          float mare=1.-band*clamp(.95-.25*broken,.45,.89);
          talus*=1.+flank*(1.22*(broken-.609)+.27*(weather-.609));
          float direct=pow(clamp(baseCos*4.06,0.,2.6),.79)*outcrop.x;
          float rake=(.38+.62*clamp(b*1.29,0.,1.))*direct;
          float ridge=(.62*rake+.24*min(2.2,light)*(.12+.88*outcrop.x))*talus*mare;
          light=mix(light,ridge,region);
        }
        // Bright churned dust fans away from a dark exposed basalt cut.
        // Keep this entirely on the broken reflector side of the trench.
        vec2 scar=xz-vec2(26.,771.);
        if(abs(scar.x)<20.&&abs(scar.y)<20.){
          float lateral=abs(scar.x+.86*(pebbles-.6));
          float margin=1.-smoothstep(6.,15.,lateral);
          float lip=scar.y-.23*scar.x+.024*scar.x*scar.x+4.1*(weather-.6)+1.72*(pebbles-.6);
          float ejecta=1.-smoothstep(0.,15.,abs(lip));
          float cut=1.-smoothstep(1.68,8.9,abs(lip));
          float debris=clamp(.92+1.67*(pebbles-.605),.24,1.47);
          soil.x*=1.+margin*(.173*ejecta*debris-.63*cut);
          soil.z*=1.-.28*cut*margin;
        }
        float available=smoothstep(.036,.38,light);
        light*=detail*detail*scattering*soil.x*ratio;
        float farShade=mix(sunOnGround(groundPos+vec3(.018,.159,.008)),1.,region);
        float shade=farShade;
        if(depth<39.){
          float handoff=smoothstep(20.,39.,depth);
          shade=min(mix(getShadowMask(),1.,handoff),mix(farShade,1.,.12*(1.-handoff)));
        }

        // Only a broad occluder lifts the indirect term. Leave the tiny
        // self-shadows of clods and crater lips dark even on bright flats.
        float shelter=1.-shade*available;
        shade*=soil.y;
        float contact=site.z*(1.-region);
        float occlusion=.43*cell(groundPos.xz,hubA)+.35*cell(groundPos.xz,hubB);
        occlusion+=contact*contact*.68;
        vec2 toRover=roverSpace(groundPos);
        vec2 wheels=abs(toRover)-vec2(1.065,1.38);
        occlusion+=.82*exp(-6.*dot(wheels,wheels)-5.*max(.0,hubA.y-groundPos.y-.85));
        if(hubB.y<150.){
          vec2 rival=mat2(other.y,-other.x,other.x,other.y)*(groundPos.xz-hubB.xz);
          wheels=abs(rival)-vec2(1.065,1.38);
          occlusion+=.8*exp(-6.*dot(wheels,wheels)-5.*max(.0,hubB.y-groundPos.y-.85));
        }
        // Warm return from the sunward slope. Its direction still models
        // the ruts in the umbra, before contact occlusion and wheel shadows.
        float bounce=clamp(.54+.39*n.y+.47*n.x+.19*n.z+.14*weather,.36,1.53);
        float albedo=detail*soil.z*soil.x*mix(1.,fine.y,.79);
        float ambient=mix(.012+.02*shelter+.006*(1.-fine.z),.0057,region)*bounce*albedo;
        ambient*=.83+.17*fine.z;
        vec3 mineral=mix(vec3(.827,.866,.924),vec3(1.21,1.139,1.047),high);
        mineral=mix(mineral,vec3(.692,.735,.798),max(.87*floorMask,.69*rock));
        vec3 color=vec3(1.089,1.018,.951)*ambient*mix(vec3(1.),mineral,.32);
        color+=mineral*vec3(1.034,1.007,.963)*.198*max(0.,light-.017)*shade;
        // Powder is almost entirely diffuse. Fresh glass and exposed
        // basalt give a narrower, directional reflection on crater lips.
        vec3 halfVector=normalize(solar+viewToEye);
        float roughness=mix(.96,.43,rock);
        float spec=pow(max(0.,dot(n,halfVector)),5./pow4(roughness));
        color+=vec3(.99,.97,.94)*(.003+.061*rock)*spec*incidence*shade*available;
        // Sparse glass beads. Facets stay fixed to the ground, then gleam
        // only while the sun, normal and moving eye line up.
        if(depth<14.&&shade>.1){
          vec2 q=xz*46.;
          vec3 seed=hash23(floor(q));
          vec2 delta=fract(q)-.5;
          vec3 bead=normalize(n*.52+vec3(seed.x-.5,0.,seed.y-.5)*2.25);
          float shine=dot(bead,halfVector);
          float fleck=exp2(-29.*dot(delta,delta))*smoothstep(.87,.98,seed.z);
          color+=vec3(.91,.861,.734)*(.28+rock)*fleck*smoothstep(.971,.999,shine)
                *shade*smoothstep(.04,.31,incidence)*(1.-smoothstep(6.,14.,depth));
        }
        color+=localLight(groundPos,n,toRover)*albedo;
        color*=1.-clamp(occlusion,0.,.94);
        color+=vec3(.0007,.0008,.0009)*smoothstep(230.,1600.,depth);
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
  if(n===1){
    const arr=new Uint16Array((h-1)*(w-1)*6)
    let p=0
    for(let r=0;r<h-1;r++){
      const row=w*r,next=row+w
      for(let c=0;c<w-1;c++){
        const a=c+row,b=a+1,d=c+next,e=d+1
        arr[p++]=a;arr[p++]=b;arr[p++]=d;arr[p++]=d;arr[p++]=b;arr[p++]=e
      }
    }
    const index=new T.BufferAttribute(arr,1)
    indices.set(id,index)
    return index
  }
  const t:number[]=[]
  for(let r=0;r<h-1;r+=n)for(let c=0;c<w-1;c+=n){
    const x=Math.min(w-1,c+n),y=Math.min(h-1,r+n)
    const a=c+w*r,b=x+w*r,d=c+w*y,e=x+w*y
    if(c&&r&&x<w-1&&y<h-1) {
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
  const {heights,slopes}=highlands(m.outer)
  const mat=groundMaterial(m,atlas,slopes)
  const survey=surveyMap(m.course)
  const xs=axis(-120,120,0,120),ss=axis(-24,1320,640,690)
  const getHeight=(x:number,s:number)=>{
    const vFar=smooth(-6,1.9,Math.max(Math.abs(x)-112-40*smooth(424,459,s),Math.abs(s-640)-720))
    if(!vFar)return m.course.h(x,s)+apronLift(survey,x,s)
    const u=clamp((x+1920)/5,0,766.99),v=clamp((s+1280)/5,0,766.99)
    const i=u|0,j=v|0,k=i+768*j,dx=u-i,d=heights
    const high=mix(mix(d[k],d[k+1],dx),mix(d[k+768],d[k+769],dx),v-j)
    return vFar===1?high:mix(m.course.h(x,s),high,vFar)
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
    const coarsest=inRange?8:x1< -225&&s1>1080?1:span>790?2:4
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
