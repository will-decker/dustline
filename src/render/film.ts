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
  private down:T.WebGLRenderTarget[]
  private up:T.WebGLRenderTarget[]
  private streak:T.WebGLRenderTarget
  private stretch:FullScreenQuad
  private combine:FullScreenQuad
  private meter:FullScreenQuad
  private adaptation:T.WebGLRenderTarget[]
  private reading=0
  private response={value:new T.Vector2()}
  private evStep={value:1}
  private exposure:{value:T.Texture}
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
  private kinetic={value:new T.Vector2()}
  private touchDown=0
  private boost=0
  private lastAir=0
  private projection={value:1}
  private vignette={value:0}
  private intensity={value:0}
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
    // Four linear HDR levels. No draw ever samples its own attachment.
    const buffer=()=>new T.WebGLRenderTarget(1,1,opts)
    this.down=Array.from({length:4},buffer)
    this.up=Array.from({length:3},buffer)
    this.glowA=this.up[0]
    this.glowB=this.down[0]
    this.streak=buffer()
    this.adaptation=[buffer(),buffer()]
    this.exposure={value:this.adaptation[0].texture}
    this.bright=pass({source:{value:this.target.texture},size:this.d},`
      uniform sampler2D source;
      uniform vec2 size;
      // Karis weights tame subpixel speculars without clipping a lamp's
      // colour. The unused alpha channel carries log luminance to the meter.
      void gatherLight(vec2 p,inout vec4 sum,inout float weight){
        vec3 c=max(vec3(0.),texture2D(source,p).rgb);
        float l=dot(c,vec3(.2126,.7152,.0722));
        float peak=max(c.r,max(c.g,c.b));
        float w=1./(1.+l);
        float knee=clamp(peak-.47,0.,.72);
        float energy=max(peak-.83,knee*knee/1.44);
        sum.rgb+=c*(w*min(energy,14.)/max(peak,.0001));
        sum.a+=log2(clamp(l,.012,.48));
        weight+=w;
      }
      void main(){
        vec2 p=gl_FragCoord.xy*size*2.,a=size*.5,b=vec2(-a.x,a.y);
        vec4 sum=vec4(0.);
        float w=0.;
        gatherLight(p-a,sum,w);gatherLight(p+a,sum,w);
        gatherLight(p-b,sum,w);gatherLight(p+b,sum,w);
        gl_FragColor=vec4(sum.rgb/max(.0001,w),sum.a*.25);
      }`)
    this.soften=pass({source:{value:this.glowB.texture},u:this.du},`
      uniform sampler2D source;
      uniform vec2 u;
      void main(){
        vec2 p=gl_FragCoord.xy*u*2.,b=vec2(-u.x,u.y);
        gl_FragColor=(4.*texture2D(source,p)+texture2D(source,p+u)+texture2D(source,p-u)
          +texture2D(source,p+b)+texture2D(source,p-b))*.125;
      }`)
    // A separable line spread on the brightest cores only. Preserve the
    // vertical resolution of the half-size image even on the very wide taps.
    this.stretch=pass({source:{value:this.glowB.texture},u:this.du},`
      uniform sampler2D source;
      uniform vec2 u;
      vec3 core(vec2 uv){
        vec3 c=texture2D(source,uv).rgb;
        return c*smoothstep(.38,2.4,max(c.r,max(c.g,c.b)));
      }
      void main(){
        vec2 p=gl_FragCoord.xy*u*vec2(2.,1.),h=vec2(u.x,0.);
        vec3 c=.24*core(p);
        c+=.19*(core(p-h)+core(p+h));
        c+=.12*(core(p-3.*h)+core(p+3.*h));
        c+=.07*(core(p-5.*h)+core(p+5.*h));
        gl_FragColor=vec4(c,1.);
      }`)
    this.combine=pass({source:{value:this.down[3].texture},fine:{value:this.glowB.texture},u:this.du,
      line:{value:this.streak.texture},last:{value:false}},`
      uniform sampler2D source,fine,line;
      uniform vec2 u;
      uniform bool last;
      void main(){
        vec2 p=gl_FragCoord.xy*u*.5,h=vec2(.75*u.x,0.),v=vec2(0.,.75*u.y);
        vec2 a=.5*(h+v),b=.5*(h-v);
        vec3 wide=texture2D(source,p+h).rgb+texture2D(source,p-h).rgb+
                  texture2D(source,p+v).rgb+texture2D(source,p-v).rgb;
        wide+=2.*(texture2D(source,p+a).rgb+texture2D(source,p-a).rgb+
                  texture2D(source,p+b).rgb+texture2D(source,p-b).rgb);
        vec3 c=mix(texture2D(fine,st).rgb,wide/12.,.72);
        if(last){
          vec2 dx=vec2(u.x,0.);
          vec2 q=vec2(p.x,st.y);
          vec3 ray=.16*texture2D(line,q).rgb;
          ray+=.19*(texture2D(line,q-1.5*dx).rgb+texture2D(line,q+1.5*dx).rgb);
          ray+=.14*(texture2D(line,q-4.5*dx).rgb+texture2D(line,q+4.5*dx).rgb);
          ray+=.09*(texture2D(line,q-8.5*dx).rgb+texture2D(line,q+8.5*dx).rgb);
          c+=ray*vec3(.21,.31,.44);
        }
        gl_FragColor=vec4(c,1.);
      }`)
    // One fragment per frame integrates the road and cab, excluding the
    // black sky above them. Store exposure in stops, never stall for readback.
    this.meter=pass({source:{value:this.down[3].texture},previous:this.exposure,response:this.response,evStep:this.evStep,
      sky:{value:depthTexture},sunUV:this.sunlight,size:this.d},`
      uniform sampler2D source,previous,sky;
      uniform vec2 response,size;
      uniform float evStep;
      uniform vec4 sunUV;
      void main(){
        float average=0.,visibility=0.;
        for(int j=0;j<5;j++)for(int i=0;i<7;i++){
          vec2 p=vec2(.5,.34)+vec2(float(i)-3.,float(j)-2.)*vec2(.08,.09);
          average+=texture2D(source,p).a;
        }
        average/=35.;
        // Filter the requested stop first. A brief pulse crossing the cab
        // should not close the iris as if the entire road had lit up.
        vec4 old=texture2D(previous,vec2(.5));
        float requested=.78*(1.-smoothstep(-5.78,-3.63,average));
        float target=mix(old.a,requested,min(1.,response.y*2.14));
        float change=(target-old.r)*(target>old.r?response.x:response.y);
        float ev=old.r+clamp(change,-evStep,evStep);
        // Resolve visibility over the solar disc once. Every photo tile
        // reuses this full-frame result, including ghosts opposite the sun.
        if(sunUV.w>0.){
          for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
            vec2 p=sunUV.xy+vec2(float(i),float(j))*size*sunUV.z*.61;
            visibility+=smoothstep(.9999986,.9999998,texture2D(sky,p).r);
          }
        }
        gl_FragColor=vec4(ev,visibility/9.,average,target);
      }`)
    this.grade=pass({exposed:{value:this.target.texture},depth:{value:depthTexture},sky:{value:depthTexture},crop:this.crop,scatter:{value:this.glowA.texture},
      hubs:this.hubs,axles:this.axles,wheelMotion:this.wheelMotion,
      invVP:this.clipToWorld,oldVP:this.previousClip,truck:this.a,opponent:this.b,size:this.d,
      sunUV:this.sunlight,shutter:this.motion,occlusion:this.contact,focus:this.focus,clockTime:this.time,vignette:this.vignette,
      impact:this.impact,adapt:this.intensity,exposureMap:this.exposure,kinetic:this.kinetic,projectionScale:this.projection},`
      uniform sampler2D exposed, depth, sky, scatter;
      uniform sampler2D exposureMap;
      uniform vec4 crop;
      uniform mat4 invVP,oldVP,wheelMotion[8];
      uniform vec3 hubs[8],axles[8];
      uniform vec3 truck,opponent;
      uniform vec4 sunUV;
      uniform vec2 size,kinetic;
      uniform float shutter,clockTime,vignette,impact,adapt,occlusion,focus,projectionScale;
      float grain(vec2 pixel){
        return fract(52.982*fract(dot(pixel,vec2(.06711056,.00583715))));
      }
      vec4 reconstruct(vec2 uv){
        float depthSample=texture2D(depth,uv).r;
        return invVP*vec4(uv*2.-1.,depthSample*2.-1.,1.);
      }
      // Rotate and stratify the spiral in full-frame pixel coordinates.
      // Weight by separation in metres so unrelated silhouettes don't halo.
      float localShade(vec2 uv,vec4 p,vec2 pixel){
        vec3 pos=p.xyz/max(p.w,1e-5);
        vec3 dx=dFdx(pos),dy=dFdy(pos);
        vec3 n=cross(dx,dy);
        float footprint=max(length(dx),length(dy));
        if(p.w<.029||occlusion<=0.||dot(n,n)<1e-18||footprint>.24)return 1.;
        n=normalize(n);
        float pixelRadius=clamp(.143*projectionScale*p.w/size.y,3.,32.);
        float phase=grain(pixel)*6.28318;
        float jitter=grain(pixel.yx+19.);
        vec2 stepDir=vec2(cos(phase),sin(phase));
        float value=0.;
        float bias=clamp(footprint*.36,.0015,.009);
        for(int i=0;i<12;i++){
          float m=(float(i)+jitter)/12.;
          vec2 at=uv+size*stepDir*(1.18+(pixelRadius-1.)*m*m);
          // Reconstruct at the actual depth texel centre.
          at=(floor(at/size)+.5)*size;
          vec4 q=reconstruct(at);
          vec3 d=q.xyz/max(q.w,1e-5)-pos;
          float d2=dot(d,d);
          float horizon=clamp((dot(d,n)-bias)*inversesqrt(max(d2,.000001))-.075,0.,1.);
          value+=horizon*(1.-smoothstep(.012,.182,d2))/(1.+d2*8.);
          stepDir=mat2(-.73737,.67549,-.67549,-.73737)*stepDir;
        }
        return 1.-min(.46,value*.117)*occlusion*smoothstep(.029,.066,p.w)*(1.-smoothstep(.08,.24,footprint));
      }
      float ghost(vec2 p,float radius){
        float d=length(p)/radius;
        return .12*(1.-smoothstep(.61,1.,d))+exp(-abs(d-.88)*18.);
      }
      vec3 aperture(vec2 uv,float visible){
        if(sunUV.w*visible<=0.)return vec3(0.);
        vec2 aspect=vec2(size.y/size.x,1.);
        vec2 centre=(uv-.5)*aspect,axis=(sunUV.xy-.5)*aspect;
        vec3 rings=vec3(.009,.017,.024)*ghost(centre+.46*axis,.084)
                 +vec3(.019,.009,.004)*ghost(centre+.89*axis,.026)
                 +vec3(.006,.012,.009)*ghost(centre-.34*axis,.043);
        vec2 p=(uv-sunUV.xy)/(size*sunUV.z);
        float d=length(p);
        vec2 a=abs(mat2(.9914,.1305,-.1305,.9914)*p);
        float blades=min(min(a.x,a.y),.7071*abs(a.x-a.y));
        float light=1.53/(1.+d*d*.71)+.071/(1.+d*d*.0043);
        light+=.41*exp(-blades*2.4-.151*d);
        vec3 streak=vec3(.026,.058,.096)*exp(-abs(p.y)*2.6-abs(p.x)*.025);
        vec3 veil=vec3(.012,.021,.042)/(1.+d*d*.00065);
        return visible*sunUV.w*(vec3(1.,.904,.764)*light*(1.-smoothstep(36.,81.,d))+.76*(rings+streak+veil));
      }
      vec3 shutterSample(vec2 uv,vec4 p,float noise){
        vec4 centre=texture2D(exposed,uv);
        vec3 c=centre.rgb;
        if(focus>.1&&p.w<.11&&p.w>.0004){
          // Fill the aperture, so defocused stays behind the title don't
          // split into multiple parallel lines.
          vec2 r=vec2(1.95*focus)*(1.-smoothstep(.03,.11,p.w))*size;
          vec2 a=vec2(r.x,0.),b=vec2(0.,r.y),d=r*.579,e=vec2(d.x,-d.y);
          vec3 outer=texture2D(exposed,uv+a).rgb+texture2D(exposed,uv-a).rgb+
                     texture2D(exposed,uv+b).rgb+texture2D(exposed,uv-b).rgb;
          vec3 inner=texture2D(exposed,uv+d).rgb+texture2D(exposed,uv-d).rgb+
                     texture2D(exposed,uv+e).rgb+texture2D(exposed,uv-e).rgb;
          return c*.16+outer*.093+inner*.117;
        }
        // Thin distant hardware carries a half-alpha coverage marker.
        // Resolve the remaining subpixel energy in the MSAA image without
        // softening adjacent terrain, stencils, cables at eye level or HUD.
        if(p.w<.05&&centre.a>=.49&&centre.a<.998){
          vec2 a=.52*size,b=vec2(-a.x,a.y);
          vec3 neighbours=texture2D(exposed,uv-a).rgb+texture2D(exposed,uv+a).rgb+
                          texture2D(exposed,uv-b).rgb+texture2D(exposed,uv+b).rgb;
          c=mix(c,.25*neighbours,.49*(1.-smoothstep(.52,1.,centre.a)));
        }
        if(shutter<.01||p.w<.012)return c;
        vec3 world=p.xyz/p.w;
        float da=distance(world,truck),db=distance(world,opponent);
        float nearCar=min(da,db);
        if(nearCar<=4.5&&(nearCar>=2.47||centre.a>=.5))return c;
        vec4 prev=oldVP*vec4(world,1.);
        float edge=smoothstep(.17,.79,length((uv-.5)*vec2(size.y/size.x,1.)));
        float road=edge*smoothstep(.018,.096,p.w)*(1.-smoothstep(.35,.68,uv.y));
        float sweep=.61+road*(.5+.81*kinetic.x);
        vec2 delta=shutter*sweep*(uv-(prev.xy/max(.1,prev.w)*.5+.5));
        // Keep the berms behind both axles in focus. Feather in metres
        // so the sharp patch follows the tyres through a turn or a jump.
        delta*=smoothstep(4.5,5.65,nearCar)*smoothstep(.39,.98,centre.a);
        bool rotating=false;
        // Follow each spinning cleat through the shutter interval. Use
        // the true wheel transform from the previous draw, which also
        // accounts for steering, suspension travel and replay time scale.
        if(nearCar<2.47&&centre.a<.5){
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
            if(dot(v,v)<.016){
              delta=.26*v;
              rotating=true;
            }
          }
        }
        float px=length(delta/size);
        if(px<.52)return c;
        float span=rotating?.0042:.012+.012*road*kinetic.x;
        delta*=min(1.,span/(px*size.y));
        // Mirrored pairs keep the shutter centred. The depth test keeps
        // bright road texels out of dark rotating cleats and vice versa.
        vec3 acc=c;
        float sum=1.;
        for(int k=0;k<4;k++){
          float u=(float(k)+.67+noise*.77)*.125;
          float w=1.-1.42*u*u;
          for(int side=-1;side<=1;side+=2){
            vec2 at=uv+delta*u*float(side);
            float q=reconstruct(at).w;
            float weight=w*(1.-smoothstep(.029,.13,abs(q-p.w)/p.w));
            vec4 tap=texture2D(exposed,at);
            weight*=rotating?1.-smoothstep(.1,.63,tap.a):smoothstep(.25,.83,tap.a);
            acc+=tap.rgb*weight;
            sum+=weight;
          }
          noise=fract(noise+.618034)-.5;
        }
        return mix(c,acc/sum,smoothstep(.52,2.,px));
      }
      void main(){
        vec2 uv=st;
        vec2 frame=crop.xy+uv*crop.zw;
        vec2 pixel=gl_FragCoord.xy+floor(crop.xy/(size*crop.zw)+.5);
        vec2 d=(frame-.5)*vec2(1.,.87);
        float r2=dot(d,d);
        float n=grain(pixel+mod(floor(clockTime*48.),137.))-.5;
        vec2 radial=(frame-.5)*vec2(size.y/size.x,1.);
        float radius=length(radial);
        if(kinetic.y>0.){
          float wave=(radius-.08-(1.-kinetic.y)*.84)*14.;
          uv+=(uv-.5)*(.024*kinetic.y*wave*exp(-wave*wave));
        }
        vec4 worldPoint=reconstruct(uv);
        vec3 x=shutterSample(uv,worldPoint,n);
        float fringe=(.84*kinetic.x+2.9*kinetic.y)*smoothstep(.22,.99,radius);
        if(fringe>.008){
          vec2 split=radial*fringe*size;
          vec2 rb=vec2(texture2D(exposed,uv+split).r,texture2D(exposed,uv-split).b);
          // Apply only the colour displacement. Mixing the sharp source
          // into two blurred channels would leave green grit on fast ground.
          vec4 raw=texture2D(exposed,uv);
          vec2 residual=rb-raw.rb;
          x.rb+=.25*clamp(residual,-x.rb,x.rb+.05)*smoothstep(.35,.98,raw.a);
        }
        x*=localShade(uv,worldPoint,pixel);
        vec2 reading=texture2D(exposureMap,vec2(.5)).rg;
        float ev=reading.r*adapt;
        vec2 scatterUV=uv/(size*2.*vec2(textureSize(scatter,0)));
        vec3 bloom=texture2D(scatter,scatterUV).rgb;
        x+=bloom*(.18+.035*ev)+aperture(frame,reading.g);
        x*=mix(1.035,.55+vignette,smoothstep(.018,.48,r2));
        const vec3 y=vec3(.2126,.7152,.0722);
        float sceneY=dot(x,y);
        x*=mix(vec3(.936,1.008,1.066),vec3(1.026,1.023,.984),smoothstep(.04,.39,sceneY));
        // Protect the ridges beyond the shadow boundary while the meter
        // still favours the dark foreground. No screen-space exposure mask.
        float peak=max(x.r,max(x.g,x.b));
        x*=exp2(ev*(1.-.87*smoothstep(.038,.32,max(sceneY,.34*peak))));
        x+=vec3(.48,.039,.006)*impact*smoothstep(.067,.53,r2);
        // A gentler toe retains the cool reflected light. Compress high
        // scene luminance before AgX, keeping the specular hue intact.
        float lum=dot(x,y);
        float toe=.016+.012*(1.-smoothstep(.011,.092,lum));
        x*=1.012*pow(clamp((lum+toe)/.196,.086,4.48),.324)/(1.+.072*max(0.,lum-.44));
        x=mix(x,vec3(dot(x,y)),.38*smoothstep(2.6,11.,lum));
        #ifdef TONE_MAPPING
          x=AgXToneMapping(x);
        #endif
        float l=dot(x,y);
        x=mix(vec3(l),x,1.+.24*(1.-smoothstep(.43,.93,l)));
        gl_FragColor=vec4(max(vec3(0.),x),1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb+=n*(.004+.018*smoothstep(.001,.16,l))*(1.-smoothstep(.65,1.,l));
      }`,true)
    this.resize()
  }
  resize(){
    const {width:w,height:h}=this.renderer.domElement
    this.target.setSize(w,h)
    for(let i=0;i<this.down.length;i++){
      const scale=2**(i+1),x=Math.ceil(w/scale),y=Math.ceil(h/scale)
      this.down[i].setSize(x,y)
      this.up[i]?.setSize(x,y)
    }
    this.streak.setSize(this.down[1].width,this.glowB.height)
    this.d.value.set(1/w,1/h)
    this.initialized=false
  }
  reset(){this.initialized=false;this.touchDown=this.lastAir=this.boost=0}
  private optics(dt:number,tile:boolean){
    const renderer=this.renderer
    renderer.setRenderTarget(this.down[0]);this.bright.render(renderer)
    const blur=(this.soften.material as T.ShaderMaterial).uniforms
    for(let i=1;i<this.down.length;i++){
      const src=this.down[i-1]
      blur.source.value=src.texture
      this.du.value.set(1/src.width,1/src.height)
      renderer.setRenderTarget(this.down[i]);this.soften.render(renderer)
    }
    if(!tile){
      // Dilate slowly in the shadow, contract quickly on return to sunlight.
      // Cuts and still frames start with a deterministic meter reading.
      if(this.initialized){
        // A zero-time repaint (pause, input, or photo UI) keeps the iris
        // where it was. Only a reset or a deliberate cut reseeds the meter.
        this.response.value.set(damp(0,1,1.64,dt),damp(0,1,2.97,dt))
        this.evStep.value=Math.min(.052,dt*.98)
      }else{
        this.response.value.set(1,1)
        this.evStep.value=1
      }
      this.reading=1-this.reading
      const next=this.adaptation[this.reading]
      renderer.setRenderTarget(next);this.meter.render(renderer)
      this.exposure.value=next.texture
    }
    this.du.value.set(1/this.glowB.width,1/this.glowB.height)
    renderer.setRenderTarget(this.streak);this.stretch.render(renderer)
    const u=(this.combine.material as T.ShaderMaterial).uniforms
    let src=this.down[3]
    for(let i=this.up.length-1;i>=0;i--){
      u.source.value=src.texture
      u.fine.value=this.down[i].texture
      u.last.value=i===0
      this.du.value.set(1/src.width,1/src.height)
      src=this.up[i]
      renderer.setRenderTarget(src);this.combine.render(renderer)
    }
  }
  // Render a new camera frustum for every section of a photograph. The
  // 16-pixel stride preserves the phase of all four levels, even at odd
  // viewport sizes. Each side covers the full filter footprint (<60 px).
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
    const part=(size:number,canvas:number,phase:number)=>{
      // Reserve an extra cell so the first texel also matches a native
      // full-frame draw. The framebuffer origin is at the bottom left.
      const available=16*Math.max(1,Math.floor((canvas-144)/16))
      const span=16*Math.ceil(size/Math.ceil(size/available)/16)
      const centre=(canvas-span)*.5
      const offset=phase+16*Math.round((centre-phase)/16)
      return [span,clamp(offset,64,canvas-span-64)]
    }
    const [sw,ox]=part(width,w,0),[sh,oy]=part(height,h,h-height)
    const lens=cam.clone(),tmp=this.target.clone()
    const p=(this.grade.material as T.ShaderMaterial).uniforms
    const bright=(this.bright.material as T.ShaderMaterial).uniforms
    try{
      if(!this.initialized)this.render(scene,cam,game,0,false,clock)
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
    const moving=this.initialized&&dt>0&&!hero&&!tile&&!this.reduced
    const speed=Math.abs(car.speed)
    this.boost=moving?damp(this.boost,game.boosting?1:0,7.6,dt):0
    const shutter=.0053+.0036*smooth(8,17,speed)+.0018*this.boost
    this.motion.value=moving?clamp(shutter/dt,0,.92):0
    this.projection.value=f[5]
    this.focus.value=hero?1.:smooth(1.1,2.68,game.outro)*.62
    this.vignette.value=hero?-.087:.044
    this.time.value=clock
    this.impact.value=tile?0:game.hitFlash*2
    this.intensity.value=hero?0:1
    this.kinetic.value.set(0,0)
    if(!tile){
      if(this.motion.value>0){
        // Landing can occur between two draws. Catch the end of a flight
        // even when the one-tick landing impulse has already been consumed.
        const landed=this.lastAir>.32&&car.ground>0
        this.touchDown=Math.max(0,this.touchDown-dt*3.35,
          landed?smooth(.44,2.55,this.lastAir)*.77:0,smooth(.34,.96,car.shock)*.51)
        const rush=smooth(12,21.8,speed)
        this.kinetic.value.set(rush+(1.-rush)*this.boost*.82,Math.max(this.touchDown,this.impact.value))
      }else this.touchDown=0
      this.lastAir=car.air
    }
    this.optics(dt,!!tile)
    this.initialized=true
    renderer.setRenderTarget(null);this.grade.render(renderer)
  }
}
