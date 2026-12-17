import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { SUN } from './sun'
import type { Encounter } from '../simulation/encounter'
import { clamp, damp, smooth } from '../simulation/course'

const vtx=`
  varying vec2 st;
  void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}
`
function pass(uniforms:T.ShaderMaterial['uniforms'],body:string,final=false) {
  const mat=new T.ShaderMaterial({vertexShader:vtx,fragmentShader:'varying vec2 st;\n'+body,
    uniforms,depthTest:false,depthWrite:false,toneMapped:final})
  return new FullScreenQuad(mat)
}

// A short shutter integrates the moving landscape. Reproject per pixel from the
// actual depth buffer, preserving both vehicles and the view on the horizon.
export class Film {
  target:T.WebGLRenderTarget
  glowA:T.WebGLRenderTarget
  glowB:T.WebGLRenderTarget
  bright:FullScreenQuad
  soften:FullScreenQuad
  grade:FullScreenQuad
  private initialized=false
  private previous=new T.Matrix4()
  private current=new T.Matrix4()
  private d={value:new T.Vector2()}
  private du={value:new T.Vector2()}
  private clipToWorld={value:new T.Matrix4()}
  private previousClip={value:new T.Matrix4()}
  private a={value:new T.Vector3()}
  private b={value:new T.Vector3()}
  private axles={value:Array.from({length:8},()=>new T.Vector3())}
  private hubs={value:Array.from({length:8},()=>new T.Vector3())}
  private wheelMotion={value:Array.from({length:8},()=>new T.Matrix4())}
  private lastWheel=Array.from({length:8},()=>new T.Matrix4())
  private sunlight={value:new T.Vector4()}
  private crop={value:new T.Vector4(0,0,1,1)}
  private disk=new T.Vector3()
  private motion={value:0}
  private time={value:0}
  private impact={value:0}
  private vignette={value:0}
  private intensity={value:0}
  private inShade=0
  contact={value:1}
  private focus={value:0}
  enabled=true
  reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  constructor(readonly renderer:T.WebGLRenderer,private wheels:T.Object3D[]){
    const w=renderer.domElement.width,h=renderer.domElement.height
    this.enabled=renderer.extensions.has('EXT_color_buffer_float')
    const opts={type:this.enabled?T.HalfFloatType:T.UnsignedByteType,depthBuffer:false}
    const depthTexture=new T.DepthTexture(w,h)
    this.target=new T.WebGLRenderTarget(w,h,{...opts,samples:Math.min(4,renderer.capabilities.maxSamples),depthTexture,depthBuffer:true})
    this.glowA=new T.WebGLRenderTarget(2,2,opts)
    this.glowB=new T.WebGLRenderTarget(2,2,opts)
    this.bright=pass({source:{value:this.target.texture},size:this.d},`
      uniform sampler2D source;
      uniform vec2 size;
      vec3 high(vec2 p){
        vec3 x=texture2D(source,p).rgb;
        float l=max(x.r,max(x.b,x.g));
        return min(vec3(3.),x*smoothstep(.44,1.6,l));
      }
      void main(){
        gl_FragColor=vec4((high(st+size)+high(st-size)+high(st+vec2(-size.x,size.y))+high(st+vec2(size.x,-size.y)))*.25,1.);
      }`)
    this.soften=pass({source:{value:this.glowA.texture},u:this.du},`
      uniform sampler2D source;
      uniform vec2 u;
      void main(){
        vec3 x=texture2D(source,st).rgb*.227;
        x+=(texture2D(source,st-1.385*u).rgb+texture2D(source,st+1.385*u).rgb)*.3162;
        x+=(texture2D(source,st-3.231*u).rgb+texture2D(source,st+3.231*u).rgb)*.0703;
        gl_FragColor=vec4(x,1.);
      }`)
    this.grade=pass({exposed:{value:this.target.texture},depth:{value:depthTexture},sky:{value:depthTexture},crop:this.crop,scatter:{value:this.glowA.texture},
      hubs:this.hubs,axles:this.axles,wheelMotion:this.wheelMotion,
      invVP:this.clipToWorld,oldVP:this.previousClip,truck:this.a,opponent:this.b,size:this.d,
      sunUV:this.sunlight,shutter:this.motion,occlusion:this.contact,focus:this.focus,clockTime:this.time,vignette:this.vignette,impact:this.impact,adapt:this.intensity},`
      uniform sampler2D exposed, depth, sky, scatter;
      uniform vec4 crop;
      uniform mat4 invVP,oldVP,wheelMotion[8];
      uniform vec3 hubs[8],axles[8];
      uniform vec3 truck,opponent;
      uniform vec4 sunUV;
      uniform vec2 size;
      uniform float shutter,clockTime,vignette,impact,adapt,occlusion,focus;
      float grain(vec2 pixel){
        return fract(52.982*fract(dot(pixel,vec2(.06711056,.00583715))));
      }
      vec4 reconstruct(vec2 uv){
        float depthSample=texture2D(depth,uv).r;
        return invVP*vec4(uv*2.-1.,depthSample*2.-1.,1.);
      }
      // Short-range ambient occlusion. A fixed spiral and a projected radius
      // keep the shading local to small cavities under the suspension, chassis
      // and loose rocks, including the parts in the sun's shadow.
      float localShade(vec2 uv,vec4 p){
        vec3 pos=p.xyz/max(p.w,1e-5);
        vec3 n=cross(dFdx(pos),dFdy(pos));
        if(p.w<.029||occlusion<=0.||dot(n,n)<1e-18)return 1.;
        n=normalize(n);
        float pixelRadius=clamp(.29*p.w/size.y,3.,32.);
        float phase=grain(gl_FragCoord.xy)*6.28318;
        vec2 stepDir=vec2(cos(phase),sin(phase));
        float value=0.;
        for(int i=0;i<10;i++){
          float m=(float(i)+.65)*.1;
          vec2 at=uv+size*stepDir*max(1.45,pixelRadius*m*m);
          vec4 q=reconstruct(at);
          vec3 d=q.xyz/max(q.w,1e-5)-pos;
          float d2=dot(d,d);
          float horizon=clamp((dot(d,n)-.004)*inversesqrt(max(d2,.00001))-.092,0.,1.);
          value+=horizon/(1.+d2*6.);
          stepDir=mat2(-.73737,.67549,-.67549,-.73737)*stepDir;
        }
        return 1.-min(.45,value*.123)*occlusion*smoothstep(.029,.066,p.w);
      }
      // A bright aperture only when the sun actually clears the ridge.
      // Visibility comes from the depth buffer, so even a passing rover
      // occludes the glint. The rest of the black sky stays unlit.
      float freeSky(vec2 at){
        return smoothstep(.9999986,.9999998,texture2D(sky,at).r);
      }
      vec3 aperture(vec2 uv){
        if(sunUV.w<=0.)return vec3(0.);
        vec2 offset=size*sunUV.z*.61;
        vec2 p=(uv-sunUV.xy)/(size*sunUV.z);
        float d=length(p);
        if(d>81.)return vec3(0.);
        float energy=.2*(freeSky(sunUV.xy)+freeSky(sunUV.xy+offset)+freeSky(sunUV.xy-offset)
            +freeSky(sunUV.xy+vec2(-offset.x,offset.y))+freeSky(sunUV.xy+vec2(offset.x,-offset.y)));
        vec2 a=abs(mat2(.9914,.1305,-.1305,.9914)*p);
        float blades=min(min(a.x,a.y),.7071*abs(a.x-a.y));
        float light=1.51/(1.+d*d*.71)+.062/(1.+d*d*.0043);
        light+=.49*exp(-blades*2.47-.137*d)+.064*exp(-abs(a.y)*3.3-.051*d);
        return energy*sunUV.w*vec3(1.,.893,.758)*light*(1.-smoothstep(36.,81.,d));
      }
      vec3 shutterSample(vec2 uv,vec4 p,float noise){
        vec3 c=texture2D(exposed,uv).rgb;
        if(focus>.1&&p.w<.11&&p.w>.0004){
          vec2 r=vec2(1.73*focus)*(1.-smoothstep(.03,.11,p.w))*size;
          vec3 defocused=texture2D(exposed,uv+r).rgb+texture2D(exposed,uv-r).rgb+
            texture2D(exposed,uv+r*vec2(-1.,1.)).rgb+texture2D(exposed,uv+r*vec2(1.,-1.)).rgb;
          return c*.28+defocused*.18;
        }
        if(shutter<.01)return c;
        if(p.w<.012)return c;
        vec3 world=p.xyz/p.w;
        float da=distance(world,truck),db=distance(world,opponent);
        float nearCar=min(da,db);
        vec4 prev=oldVP*vec4(world,1.);
        vec2 delta=shutter*(uv-(prev.xy/prev.w*.5+.5))*smoothstep(2.28,3.16,nearCar);
        // Follow each spinning cleat through the shutter interval. Use
        // the true wheel transform from the previous draw, which also
        // accounts for steering, suspension travel and replay time scale.
        if(nearCar<2.47){
          int i=da<db?0:4;
          vec3 local=world-(da<db?truck:opponent);
          int j=i+(dot(local,hubs[i+1]-hubs[i])>0.?1:0)+(dot(local,hubs[i+2]-hubs[i])>0.?2:0);
          vec3 rel=world-hubs[j];
          float axial=abs(dot(rel,axles[j]));
          float radial2=dot(rel,rel)-axial*axial;
          if((axial<.198&&radial2<.299)||(axial<.25&&radial2<.034)){
            vec4 last=wheelMotion[j]*vec4(world,1.);
            vec2 v=(uv-(last.xy/max(.1,last.w)*.5+.5))*shutter;
            // A shorter exposure keeps the shape of the tread visible.
            if(dot(v,v)<.016)delta=.565*v;
          }
        }
        float px=length(delta/size);
        if(px<.52)return c;
        delta*=min(1.,.016/(px*size.y));
        // Symmetric taps leave edge positions unchanged. A fraction of a pixel
        // of jitter avoids regular bands on the wheels' sharply cut tracks.
        vec3 acc=c;
        for(int k=0;k<6;k++){
          float u=(float(k)-2.5+noise*.6)/6.;
          acc+=texture2D(exposed,uv+delta*u).rgb;
        }
        return mix(c,acc/7.,smoothstep(.52,2.,px));
      }
      void main(){
        vec2 uv=st;
        vec2 frame=crop.xy+uv*crop.zw;
        vec2 d=(frame-.5)*vec2(1.,.87);
        float r2=dot(d,d);
        float n=grain(gl_FragCoord.xy+mod(floor(clockTime*48.),137.))-.5;
        vec4 worldPoint=reconstruct(uv);
        vec3 x=shutterSample(uv,worldPoint,n)*localShade(uv,worldPoint);
        x+=texture2D(scatter,uv).rgb*.178+aperture(frame);
        x*=mix(1.03,.51+vignette,smoothstep(.018,.48,r2));
        x*=mix(vec3(.98,1.018,1.046),vec3(1.045,1.019,.976),smoothstep(.06,.49,dot(x,vec3(.23,.63,.14))));
        x*=1.+adapt*(1.-smoothstep(.02,.46,max(x.r,x.g)));
        x+=vec3(.48,.039,.006)*impact*smoothstep(.067,.53,r2);
        gl_FragColor=vec4(x,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float l=dot(gl_FragColor.rgb,vec3(.22,.65,.13));
        gl_FragColor.rgb=mix(vec3(l),gl_FragColor.rgb,1.068);
        gl_FragColor.rgb+=vec3(.007,.01,.018)*(1.-smoothstep(0.,.19,l));
        gl_FragColor.rgb+=n*(.009+.021*min(1.,l*4.));
      }`,true)
    this.resize()
  }
  resize(){
    const {width:w,height:h}=this.renderer.domElement
    this.target.setSize(w,h)
    this.glowA.setSize(Math.ceil(w/4),Math.ceil(h/4));this.glowB.setSize(this.glowA.width,this.glowA.height)
    this.d.value.set(1/w,1/h)
    this.initialized=false
  }
  reset(){this.initialized=false;this.inShade=0}
  // Render a new camera frustum for every section of a photograph. The
  // complete preview depth stays bound for sun visibility. Overlap leaves
  // room for the glow filter and the 32-pixel contact-shadow kernel.
  photograph(scene:T.Scene,cam:T.PerspectiveCamera,game:Encounter,clock:number){
    const src=this.renderer.domElement,w=src.width,h=src.height
    if(w<144||h<144)throw Error('Enlarge the game window.')
    const max=Math.min(matchMedia('(pointer:coarse)').matches?2304:3840,Math.max(w,h)*4)
    const scale=Math.min(max/Math.max(w,h),Math.sqrt(8294400/(w*h)))
    const width=Math.round(w*scale),height=Math.round(h*scale)
    const plate=document.createElement('canvas')
    plate.width=width;plate.height=height
    const ctx=plate.getContext('2d',{alpha:false})
    if(!ctx)throw Error('Unable to create a photograph.')
    const part=(size:number,canvas:number)=>4*Math.ceil(size/Math.ceil(size/(canvas-88))/4)
    const sw=part(width,w),sh=part(height,h)
    const ox=Math.floor((w-sw)/8)*4,oy=Math.floor((h-sh)/8)*4
    const lens=cam.clone(),tmp=this.target.clone()
    const p=(this.grade.material as T.ShaderMaterial).uniforms
    const bright=(this.bright.material as T.ShaderMaterial).uniforms
    try{
      p.exposed.value=bright.source.value=tmp.texture
      p.depth.value=tmp.depthTexture
      for(let y=0;y<height;y+=sh)for(let x=0;x<width;x+=sw){
        this.crop.value.set((x-ox)/width,1-(y-oy+h)/height,w/width,h/height)
        lens.setViewOffset(width,height,x-ox,y-oy,w,h)
        this.render(scene,lens,game,0,false,clock,tmp)
        const dx=Math.min(sw,width-x),dy=Math.min(sh,height-y)
        ctx.drawImage(src,ox,oy,dx,dy,x,y,dx,dy)
      }
      if(this.renderer.getContext().isContextLost())throw Error('The graphics context was lost.')
    }finally{
      this.crop.value.set(0,0,1,1)
      p.exposed.value=bright.source.value=this.target.texture
      p.depth.value=this.target.depthTexture
      this.renderer.setRenderTarget(null)
      tmp.dispose()
      this.initialized=false
      this.render(scene,cam,game,0,false,clock)
    }
    return plate
  }
  render(scene:T.Scene,cam:T.PerspectiveCamera,game:Encounter,dt:number,hero:boolean,clock:number,tile?:T.WebGLRenderTarget){
    const renderer=this.renderer
    if(!this.enabled){renderer.render(scene,cam);return}
    const car=game.player
    this.a.value.copy(car.pos)
    if(game.rival.active)this.b.value.copy(game.rival.pos)
    else this.b.value.set(0,200,0)
    renderer.setRenderTarget(tile??this.target)
    renderer.render(scene,cam)
    this.current.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
    const dl=this.disk.copy(SUN).transformDirection(cam.matrixWorldInverse)
    const f=cam.projectionMatrix.elements
    const k=.5/Math.max(.01,-dl.z)
    const sx=.5+k*dl.x*f[0],sy=.5+k*dl.y*f[5]
    const rim=dl.z<0?smooth(0,.013,Math.min(sx,sy,1-sx,1-sy)):0
    if(!tile)this.sunlight.value.set(sx,sy,Math.max(1,.002325*f[5]*this.target.height),rim)
    for(let i=0;i<this.wheels.length;i++){
      const m=this.wheels[i].matrixWorld
      this.axles.value[i].setFromMatrixColumn(m,0).normalize()
      this.hubs.value[i].setFromMatrixPosition(m)
      this.wheelMotion.value[i].copy(m).invert().premultiply(this.lastWheel[i])
      this.lastWheel[i].multiplyMatrices(this.current,m)
    }
    this.clipToWorld.value.copy(this.current).invert()
    this.previousClip.value.copy(this.previous)
    this.previous.copy(this.current)
    this.motion.value=this.initialized && dt>0 && !hero && !this.reduced ? clamp(.0085/dt,0,.92):0
    this.initialized=true
    this.focus.value=hero?1.:smooth(1.1,2.68,game.outro)*.62
    this.vignette.value=hero?-.087:.044
    this.time.value=clock
    this.impact.value=game.hitFlash*2
    let inShadow=0
    for(let i=1;i<46;i+=2){
      const h=game.course.h(car.x+i,car.s-.33*i)
      if(h>car.pos.y-.33+.267*i){inShadow=1;break}
    }
    this.inShade=damp(this.inShade,inShadow,2.1,dt)
    this.intensity.value=this.inShade*.92
    renderer.setRenderTarget(this.glowA);this.bright.render(renderer)
    const u=(this.soften.material as T.ShaderMaterial).uniforms
    u.source.value=this.glowA.texture;this.du.value.set(1.49/this.glowA.width,0)
    renderer.setRenderTarget(this.glowB);this.soften.render(renderer)
    u.source.value=this.glowB.texture;this.du.value.set(0,1.16/this.glowB.height)
    renderer.setRenderTarget(this.glowA);this.soften.render(renderer)
    renderer.setRenderTarget(null);this.grade.render(renderer)
  }
}
