import * as T from 'three'
import { gameFile } from './file'
import { clamp, Course, EX, line, mix, smooth } from '../simulation/course'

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

// Match the half-metre collision samples, including the handoff at 416 m.
// RG is a linearly filterable fixed-point height, B is buried rock contact,
// A is the signed distance across the old survey route. No collision changes.
const surveys=new WeakMap<Course,T.DataTexture>()
export function surveyMap(course:Course){
  const existing=surveys.get(course)
  if(existing)return existing
  const rows=2881,bytes=new Uint8Array(EX*rows*4)
  for(let j=0;j<rows;j++){
    const s=j*.5-80,route=line(s)
    for(let i=0;i<EX;i++){
      const x=i*.5-152,k=(j*EX+i)*4,h=Math.round(course.h(x,s)*500)+32768
      bytes[k]=h>>8;bytes[k+1]=h&255
      bytes[k+3]=clamp(Math.round(128+(x-route)*20),0,255)
    }
  }
  for(const {x,s,r} of course.boulders){
    const u=(x+152)*2,v=(s+80)*2,extent=r*3.2
    for(let j=Math.max(0,Math.floor(v-extent));j<=Math.min(rows-1,v+extent);j++){
      for(let i=Math.max(0,Math.floor(u-extent));i<=Math.min(EX-1,u+extent);i++){
        const k=(j*EX+i)*4+2
        const d=Math.hypot(i-u,j-v)*.5/r
        bytes[k]=Math.max(bytes[k],255*(1-smooth(.48,1.56,d)))
      }
    }
  }
  const survey=new T.DataTexture(bytes,EX,rows)
  survey.minFilter=survey.magFilter=T.LinearFilter
  survey.needsUpdate=true
  surveys.set(course,survey)
  return survey
}

// Smooth flank gradients from the original five-metre elevation samples.
// Taking them from the DEM keeps the bedding fixed as horizon tiles change LOD.
function ridgeGradients(outer:Int16Array){
  const size=Math.sqrt(outer.length),data=new Uint8Array(outer.length*2)
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const k=j*size+i
    const dx=outer[k+Math.min(3,size-i-1)]-outer[k-Math.min(3,i)]
    const ds=outer[k+size*Math.min(3,size-j-1)]-outer[k-size*Math.min(3,j)]
    // 30 m baseline, 2 cm quantisation, same 0.78 vertical scale as the skyline.
    data[k*2]=clamp(Math.round(128+dx*.02*.78*127/30),0,255)
    data[k*2+1]=clamp(Math.round(128+ds*.02*.78*127/30),0,255)
  }
  const slopes=new T.DataTexture(data,size,size,T.RGFormat)
  slopes.minFilter=slopes.magFilter=T.LinearFilter
  slopes.needsUpdate=true
  return slopes
}

export const surveySampling=`
  uniform sampler2D survey;
  vec2 surveyUV(vec2 xs){
    return ((xs+vec2(152.,80.))*2.+.5)/vec2(textureSize(survey,0));
  }
  float bedrock(vec2 uv){
    return dot(textureLod(survey,uv,0.).rg,vec2(256.,1.)*.51)-65.536;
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
    ${hash}
    float cloud(vec2 p){
      vec2 i=floor(p),w=fract(p);
      w=w*w*(3.-2.*w);
      return mix(mix(hash23(i).z,hash23(i+vec2(1,0)).z,w.x),
                 mix(hash23(i+vec2(0,1)).z,hash23(i+1.).z,w.x),w.y);
    }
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
      float flux=(.031+.59*pow(m,14.))*(1.-smoothstep(.09,.195,abs(radial)));
      float spot=exp2(-1.85*dot(v,v)/(size*size));
      vec3 starlight=mix(vec3(.63,.78,1.),vec3(1.,.86,.71),seed.y)*spot*flux;
      float lat=dot(d,vec3(-.27,.935,.229));
      vec2 belt=vec2(dot(d,vec3(.96,.28,0.)),lat);
      float dust=cloud(belt*15.+1.3)*.65+cloud(belt*58.)*.35;
      float lane=lat+.084*(dust-.5);
      float band=exp2(-84.*lane*lane)*(1.-.68*exp2(-1550.*lane*lane));
      return exposure*(starlight+vec3(.007,.009,.013)*band*(.28+dust*dust*1.56));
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
      color+=vec3(.79,.87,1.11)*corona*corona+vec3(.128,.188,.289)*corona;
      color+=vec3(.012,.019,.039)*exp2(-24.*a*a);
      const float radius=.032;
      vec2 domain=vec2(dot(d,right),dot(d,up))/radius;
      float r=length(domain);
      float edge=.57*pixel/radius;
      if(r<1.62&&dot(direction,d)>0.){
        float z=sqrt(max(0.,1.-r*r));
        vec3 n=normalize(right*domain.x+up*domain.y-direction*z);
        float diffuse=dot(n,sun);
        float twilight=smoothstep(-.11,.14,diffuse);
        vec2 st=mat2(.88,-.475,.475,.88)*domain;
        vec2 uv=vec2(.5,.501)+vec2(.383,-.383)*st;
        float lod=log2(max(1.,float(textureSize(marble,0).x)*pixel*.383/radius));
        vec3 plate=textureLod(marble,uv,max(0.,lod-.47)).rgb;
        vec3 albedo=max(vec3(.003),plate+.31*(plate-textureLod(marble,uv,lod+.85).rgb));
        float ocean=smoothstep(.028,.135,plate.b-plate.r);
        float ice=smoothstep(.23,.57,min(plate.r,plate.g));
        albedo*=mix(vec3(1.,1.044,1.12),vec3(.45,.94,1.51),ocean);
        vec3 globe=albedo*(.012+twilight*(.26+1.08*max(0.,diffuse)));
        float glint=pow(max(0.,dot(n,normalize(sun-direction))),117.);
        globe+=vec3(.82,.92,1.)*glint*ocean*(1.-ice)*.63;
        // A sparse warm glow around the night-side coasts, filtered at distance.
        float cities=smoothstep(.64,.91,cloud(st*37.)*.58+cloud(st*12.)*.42);
        globe+=vec3(.17,.078,.026)*(1.-twilight)*(1.-ice)*(1.-ocean)*cities;
        float daylight=smoothstep(-.33,.36,diffuse);
        float limb=pow(1.-z,2.6);
        globe+=vec3(.074,.34,.91)*limb*(.034+daylight*.84);
        color=mix(color,globe,1.-smoothstep(1.-edge,1.+edge,r));
        float altitude=abs(r-1.);
        color+=vec3(.12,.48,1.)*daylight*(.76*exp(-altitude*48.)+.054*exp(-altitude*8.6));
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
      survey:{value:surveyMap(m.course)},massif:{value:ridgeGradients(m.outer)},
      hubA:{value:new T.Vector3()},hubB:{value:new T.Vector3(0,200,0)},
      vehicle:{value:new T.Vector4(0,0,0,1)},other:{value:new T.Vector2(0,1)},
      burst:{value:new T.Vector4(0,0,0,0)},pulse:{value:new T.Vector4(0,0,0,0)}},
    lights:true,
    vertexShader:`
      #include <common>
      #include <shadowmap_pars_vertex>
      ${surveySampling}
      uniform sampler2D massif;
      varying vec3 groundPos;
      varying vec4 site;
      void main(){
        vec4 worldPosition=vec4(position,1.);
        vec4 mvPosition=viewMatrix*worldPosition;
        vec3 transformedNormal=mat3(viewMatrix)*vec3(0,1,0);
        groundPos=position;
        vec2 xs=vec2(position.x,-position.z);
        if(abs(xs.x)>112.+40.*smoothstep(424.,459.,xs.y)||abs(xs.y-640.)>720.){
          vec2 uv=((xs+vec2(1920.,1280.))*.2+.5)/vec2(textureSize(massif,0));
          site=vec4((textureLod(massif,uv,0.).rg*255.-128.)/127.,0.,7.);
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
      uniform sampler2D nearSoil,field,hills,gravel,powder,relief,blockers;
      uniform vec3 solar;
      uniform vec2 other;
      uniform vec3 hubA,hubB;
      uniform vec4 vehicle,burst,pulse;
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
      // An eroded paraboloid with a raised lip. Its cast shadow is the
      // intersection of a ray toward the sun with the up-sun rim. Work in
      // crater radii so the same profile applies from pebbles to small bowls.
      void impact(vec2 xs,float pitch,vec2 radii,float strength,float grit,
                  inout vec2 gradient,inout vec3 soil){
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
        float d=rho*(1.+lobes+.071*axis.x*axis.y)+.155*(grit-.62);
        float bowl=max(0.,1.-d*d);
        float depth=.076+.188*age*age;
        float width=mix(.287,.171,fresh);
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
        float blocked=smoothstep(-.021,.041,rise-y-path*max(.063,elevation));
        soil.y*=1.-weight*blocked*(1.-smoothstep(.88,1.,d))*.94;
        soil.z*=1.-weight*bowl*.23;
        float ray=max(0.,sin(angle*19.)*.58+sin(angle*36.)*.42);
        float ejecta=smoothstep(.88,1.09,d)*(1.-smoothstep(1.07,1.54,d));
        soil.x+=weight*(.128*lip+.283*fresh*ejecta*ray-.048*bowl);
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
        float rim=1.-smoothstep(.0,.127,abs(shoulder-.269));
        float tread=xs.y/.0893+abs(lane)*3.6;
        float lug=cos(tread*6.283185)*(1.-smoothstep(.17,.56,fwidth(tread)));
        float worn=(.68+.23*sin(.172*xs.y+.39*axle)+.09*sin(.61*xs.y))*(1.-smoothstep(35.,92.,depth));
        gradient.x+=sign(lane*axle)*rim*.067*worn;
        return worn*(contact*(.283+.122*lug)-.071*rim);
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
        float light=mix(a,b*.938,region)*1.604;
        light*=light;
        vec2 f=xz+.122*sin(xz.yx*.48)+.135*sin(xz*.24+.23*xz.yx);
        float blend=.5+.35*sin(xz.x*.53+xz.y*.16)+.15*sin(xz.y*.46);
        float pebbles=mix(texture2D(gravel,f/13.3).r,texture2D(gravel,f/8.9+.22).r,blend);
        float fines=texture2D(powder,xz/2.65).r;
        float weather=texture2D(gravel,xz/56.,1.1).r;
        // Separate the angular scree from the dust. Preserve the sharp
        // crushed-grain shadows without amplifying low-frequency albedo.
        float detail=1.+(pebbles-.605)*(.89-.78*smoothstep(22.,128.,depth));
        detail*=1.+(fines-.605)*(.92-.85*smoothstep(6.,34.,depth));
        detail*=mix(1.,fine.x,.61);
        vec2 gradient=vec2(0.);
        float track=ruts(xz,depth,pebbles,gradient);
        float open=smoothstep(1.41,5.94,abs(site.w));
        vec3 soil=vec3(1.-track,1.,1.);
        if(depth<146.){
          vec2 at=xz+.041*sin(xz.yx*2.21)+.072*sin(xz*.84);
          impact(at+vec2(7.2,-3.4),12.37,vec2(.74,2.5),
                 (.11+.89*open)*(1.-smoothstep(68.,146.,depth)),pebbles,gradient,soil);
          impact(at+vec2(-1.5,8.3),4.15,vec2(.20,.731),
                 (.41+.59*open)*(1.-smoothstep(29.,74.,depth)),fines,gradient,soil);
        }
        vec2 macro=site.xy;
        vec2 slope=macro+gradient;
        vec3 n=normalize(vec3(-slope.x,1.,slope.y));
        float baseCos=dot(solar,normalize(vec3(-macro.x,1.,macro.y)));
        float incidence=max(0.,dot(n,solar));
        float ratio=clamp((incidence+.016)/(max(0.,baseCos)+.016),.013,3.);
        float scattering=regolith(n,viewToEye);
        // Reconstruct the untextured solar response used by the course bake
        // on gently lit dust. This filters broad albedo noise while preserving
        // the baked shadow line. Fade out before the first coarse terrain LOD.
        float measured=.034+.985*pow(clamp(baseCos/.246,0.,2.65),.72);
        float flatSun=smoothstep(.12,.5,light)*(1.-smoothstep(.12,.46,length(macro)));
        light=mix(light,measured,.43*flatSun*(1.-region)*(1.-smoothstep(33.,58.,depth)));
        // Outcropping breccia beds follow elevation and a shallow bedding
        // angle. Steep eroded scarps expose more layers than the talus fans.
        float bed=groundPos.y+.082*xz.x+.039*xz.y+3.28*sin(xz.x*.032+xz.y*.017);
        float seams=sin(.53*bed+weather*1.9)+.56*sin(1.21*bed+.8*sin(.15*xz.y));
        float bedding=(.31-smoothstep(.55,1.37,seams))*(1.-smoothstep(1.7,4.6,fwidth(bed)));
        float scarp=smoothstep(.064,.39,length(macro));
        float ridge=1.+scarp*(.229*bedding+.41*(weather-.609));
        float face=mix(.79,1.08,smoothstep(.04,.46,baseCos));
        light*=mix(1.,ridge*face,region);
        light*=detail*detail*scattering*soil.x*ratio;
        float farShade=mix(sunOnGround(groundPos+vec3(.018,.159,.008)),1.,region);
        float shade=farShade;
        if(depth<39.){
          float handoff=smoothstep(20.,39.,depth);
          shade=min(mix(getShadowMask(),1.,handoff),mix(farShade,1.,.12*(1.-handoff)));
        }

        shade*=soil.y;
        float contact=site.z*(1.-region);
        float occlusion=.43*cell(groundPos.xz,hubA)+.35*cell(groundPos.xz,hubB);
        occlusion+=contact*contact*.68;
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
        float ambient=mix(.014,.009,region)*(.37+.63*detail)*(.54+.46*fine.y)*soil.z*soil.x;
        vec3 tint=mix(vec3(.7,.83,1.02),vec3(1.045,1.009,.953),smoothstep(.02,.79,light*shade));
        vec3 color=vec3(.72,.859,1.06)*ambient+tint*.193*light*mix(.011,1.,shade);
        // Sparse glass beads. Facets stay fixed to the ground, then gleam
        // only while the sun, normal and moving eye line up.
        if(depth<14.&&shade>.1){
          vec2 q=xz*46.;
          vec3 seed=hash23(floor(q));
          vec2 delta=fract(q)-.5;
          vec3 bead=normalize(n*.52+vec3(seed.x-.5,0.,seed.y-.5)*2.25);
          float shine=dot(bead,normalize(solar+viewToEye));
          float fleck=exp2(-29.*dot(delta,delta))*smoothstep(.87,.98,seed.z);
          color+=vec3(.91,.861,.734)*fleck*smoothstep(.971,.999,shine)
                *shade*smoothstep(.04,.31,incidence)*(1.-smoothstep(6.,14.,depth));
        }
        float z=-toRover.y;
        float localHeight=hubA.y-groundPos.y;
        float cone=abs(abs(toRover.x)-.72)/max(1.05,z*.41);
        float beam=(1.-smoothstep(.33,1.19,cone))*smoothstep(2.,4.3,z)*(1.-smoothstep(7.,22.,z));
        float facing=1.-smoothstep(.3,1.94,abs(localHeight-1.04)*5./max(4.,z));
        color+=vec3(.049,.062,.082)*beam*facing*detail*soil.x*soil.z*(1.-smoothstep(.04,.53,light*shade));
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
    const highlands=high*(1-.22*smooth(151,630,Math.hypot(x,Math.max(0,Math.abs(s-640)-584))))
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
