import * as T from 'three'
import { enamel } from '../palette'
import { distantShadow,SUN,type SunAtlas } from './sun'
import { gameFile, prefetchedBuffer } from './file'
import { Spring } from './cockpit'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Buggy, RIDE, RADIUS } from '../simulation/buggy'
import { clamp,damp,smooth } from '../simulation/course'
import type { Encounter } from '../simulation/encounter'
const gltfLoader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
export async function model(name:string) {
  const path='/geo/'+name+'.glb'
  const cached=prefetchedBuffer(path)
  if(cached){
    const buf=await cached
    if(buf){
      const data=await gltfLoader.parseAsync(buf,'/geo/')
      return data.scene
    }
  }
  const data=await gltfLoader.loadAsync(gameFile(path))
  return data.scene
}
// Each assembly shares a single material. Drive its finish from the same
// recorded suspension and travel data in live play, replays and stills.
type FinishState={mechanics:T.Vector3,weather:T.Vector3,posture:T.Vector3,lights:T.Vector4}
const systems=new WeakMap<T.Material,FinishState>()

// The upper suit shares the Body draw with the chassis. Use the same
// shoulder weights for the colour pass and the sun's depth pass.
const rigInputs='attribute vec2 _rig; uniform vec3 posture;\n'
const rigVertex='transformed+=posture*_rig.y;'

// The two vehicles use metre-scale assembly coordinates and the same
// baked finish channels. Keep the marks attached as each part articulates.
const chassisFinish=`
      float x=abs(pn.x);
      float underside=max(0.,-N.y);
      float arch=smoothstep(.68,.94,x)*(1.-smoothstep(.42,.84,abs(abs(pn.z)-1.38)))
                 *(1.-smoothstep(1.35,1.51,pn.y));
      float primer=float(tag==0.&&finish.r>.26&&finish.r<.30&&base.r>base.g*3.);
      float paint=max(primer,float(tag==1.||(tag==0.&&abs(finish.r-.18)<.01&&base.r>.55)));
      float bolt=float(tag==0.&&finish.r>.89);
      float webbing=float(tag==0.&&finish.r<.028&&finish.g>.83);
      float fitting=float(tag==0.&&((finish.r>.8&&finish.r<.88)||abs(finish.r-.48)<.01));
      float fin=float(tag==0.&&pn.z>1.878&&x<.323&&abs(pn.y-.766)<.134&&brushed>.5);

      // The long barrel and recovery bar were baked from vertices inside
      // their end fittings. Restore accessibility in the exposed middles.
      vec2 barrel=pn.yz-vec2(1.345,1.277);
      float cell=(1.-smoothstep(.65,.69,x))*(1.-smoothstep(.009,.028,abs(length(barrel)-.321)));
      float strap=abs(x-.457);
      float seam=1.-smoothstep(.002,.045,abs(strap-.063));
      float latch=(1.-smoothstep(.073,.104,strap))*(1.-smoothstep(.083,.121,abs(pn.y-1.316)))
                 *smoothstep(1.566,1.608,pn.z);
      vec2 label=abs(vec2(pn.x,pn.y-1.333))-vec2(.348,.11);
      float lip=(1.-smoothstep(.0,.04,abs(max(label.x,label.y))))*smoothstep(1.53,1.58,pn.z);
      float socket=(1.-smoothstep(.009,.029,length(vec2(x-.319,abs(pn.y-1.332)-.075))))
                   *smoothstep(1.57,1.625,pn.z);
      float pocket=max(cell*max(seam,smoothstep(.59,.65,x)),max(lip,socket));
      float openCell=cell*(1.-pocket)*float(tag==1.);
      ao=mix(ao,max(ao,.59+.27*N.y),openCell);
      float guard=smoothstep(1.89,1.95,pn.z)*(1.-smoothstep(.058,.093,abs(pn.y-.56)));
      float rail=guard*(1.-smoothstep(.55,.64,x))*float(abs(finish.r-.53)<.01);
      ao=max(ao,rail*(.74-.18*abs(N.y)));
      ao=max(ao,webbing*(.49+.12*max(0.,N.z)));
      float recess=1.-ao;
      float fines=clamp(.79+1.46*(grime-dust)+1.94*(.594-dx),.12,1.59);
      float shelter=recess*(.19+.24*underside+.12*abs(N.y)+.12*bolt)+.38*pocket;
      float track=(.13*fade+.21*arch)*(.48+.53*underside+.74*recess);
      coat=.46*coat+(.38+.62*systems.x)*track*fines+shelter*fines*(.64+.36*systems.x);
      coat+=cell*(.14+.22*systems.x)*underside*fines;
      // Dust thrown aft sticks to the axle boots and bumper return,
      // under the folded fender lip and in the sockets of the fasteners.
      float returnLip=arch*smoothstep(.19,.38,abs(abs(pn.z)-1.38));
      float undertray=smoothstep(1.58,1.85,pn.z)*(1.-smoothstep(.57,.78,pn.y));
      float traps=max(axleDust,max(returnLip*(.31+.69*underside),undertray*(.34+.66*underside)));
      traps=max(traps,bolt*(.24+.76*recess)*(1.-bevel));
      coat+=(.43*traps+guard*(.081+.14*max(0.,N.y)))*(.48+.52*systems.x)*fines;
      // Powder lodges just inside the clamp and under the rolled edge.
      // Leave the raised fasteners, stencil faces and wiped surfaces clean.
      float joint=max(latch,max(pocket,returnLip))*recess*(1.-bevel);
      coat+=joint*(.12+.13*systems.x)*fines*(1.-bolt);
      coat*=mix(1.,.38,webbing);
      coat*=mix(1.,.59,paint);
      coat*=mix(1.,.22,float(tag>5.));

      // Travel scours the leading edge and the tops of the fenders.
      // The low-frequency patch controls where a much narrower cut opens
      // through the primer. Limit its contrast before it becomes subpixel.
      float grip=smoothstep(1.21,1.6,pn.y)*(1.-smoothstep(.48,.82,x))
                 *(1.-smoothstep(.61,.97,abs(pn.z)));
      float contact=max(latch,grip);
      float rim=max(bevel,arch*max(0.,-N.z));
      vec2 toolUV=arch>.24?vec2(pn.z+.19*pn.y,pn.x+.21*pn.y+.037*pn.z):
                           vec2(pn.x+.16*pn.z,pn.y+.09*pn.z+.034*pn.x);
      float cut=texture2D(soil,toolUV*vec2(.278,2.92)).r;
      float scuff=1.-smoothstep(.18,.414,cut+.28*(dust-.57));
      scuff*=1.-smoothstep(.011,.042,pixelSpan);
      float abrasion=smoothstep(.41,.71,dust+.78*(grime-.58));
      float chip=max(chipped*.77,scuff*(.21+.79*abrasion));
      float exposed=max(paint,brushed)*(1.-.81*fin);
      float stress=.37+.39*arch+.57*contact+.52*rim+.63*pocket;
      chipped=clamp(chip*stress+rim*.49*max(0.,.8-grime),0.,1.)*exposed;
      polished=max(polished*.57,clamp(.36*bolt+.28*contact+.49*rim+.72*scuff*abrasion,0.,1.)*exposed);
      float rub=max(latch,arch*max(0.,-N.z))*exposed*(.31+.69*bevel);
      polished=max(polished,rub*(.43+.57*scuff));
      brushedUV=mix(brushedUV,toolUV,rub);
      polished*=.51+.49*ao;
      brushed=max(brushed,chipped);
      coat*=1.-.82*max(polished,chipped);
      // The anodised vanes are dark below the cut ends. The turned bolt
      // heads and the copper fittings have different oxides and gloss.
      base=mix(base,vec3(.067,.086,.106)+.147*abs(N.z),fin);
      base=mix(base,base*vec3(.73,.84,.91),fitting*clamp(.36+recess+.6*(dust-grime),0.,1.));
      brushedUV=mix(brushedUV,pn.yx+pn.z*vec2(.13,.19),fin);
      if(webbing>.5){
        vec2 weave=vec2(pn.x,barrel.y-.52*barrel.x)*1470.;
        vec2 thread=sin(weave)*(1.-smoothstep(vec2(.57),vec2(3.),fwidth(weave)));
        base*=1.+.21*thread.x*thread.y+.24*(grime-.58);
      }
`

// Project the forty pressed petals onto the two axes used by the dish
// builder. Wear follows the real, uneven ring spacing, including torn bays.
const panelFinish=`
        vec3 curved=vec3(pn.x,-pn.z,pn.y-14.);
        vec2 plate=vec2(dot(curved,vec3(.85714,-.515084,0.)),dot(curved,vec3(.336912,.560648,.756415)));
        brushedUV=plate*.28;
        float r=length(plate);
        float segment=atan(plate.y,plate.x)*6.366198+20.;
        float j=floor(segment);
        float lo=r<5.6?3.1:r<8.2?5.6:r<11.6?8.2:r<15.4?11.6:
                 r<19.?15.4:r<22.3?19.:r<25.8?22.3:r<29.59?25.8:29.59;
        float hi=r<5.6?5.6:r<8.2?8.2:r<11.6?11.6:r<15.4?15.4:
                 r<19.?19.:r<22.3?22.3:r<25.8?25.8:r<29.59?29.59:34.;
        float side=(.5-abs(fract(segment)-.5))*r*.15708;
        float endDist=min(r-lo,hi-r);
        float border=min(side-.026,endDist-.041);
        float footprint=max(.001,length(fwidth(plate)));
        float fine=1.-smoothstep(.036,.22,footprint);
        float heat=fract(52.982*fract(j*.06711+lo*.389))-.5;
        float wash=texture2D(soil,plate*vec2(.062,.017)).r;
        float ribs=texture2D(soil,plate*vec2(.612,.037)).r;
        float grain=texture2D(soil,plate*vec2(.172,.831)).r;
        float joint=1.-smoothstep(.009,.123+footprint*.47,border);
        joint*=1.-smoothstep(.117,.46,footprint);
        float row=abs(fract((r-lo)*2.42)-.5)*.413;
        float rivet=(1.-smoothstep(.014,.032+footprint*.43,length(vec2(side-.103,row))))*fine;
        base*=vec3(1.)+heat*vec3(.132,.039,-.091);
        base*=.50+.61*wash+.176*ribs+.114*grain;
        base*=1.-.31*(1.-smoothstep(.23,.42,wash+.24*(ribs-.52)));
        base*=1.-joint*(.143+.24*(1.-wash))+.22*rivet;
        chipped=fine*min(1.,.34*chipped+1.-smoothstep(.15,.33,ribs*.46+grain*.31+wash*.23));
        coat=clamp(.29*coat+.095*wash+.073*(1.-grain)+.19*joint,.0,.49);
        polished=max(polished,rivet);
        dent.x+=fine*.071*joint*sign(fract(segment)-.5);
`
export function hardware(powder:T.Texture,rival=false,charge?:{value:number},online?:{value:number},drive?:{value:number},atlas?:SunAtlas,boom?:{value:T.Vector4}){
  // One draw per rigid assembly. Surface channels come from the Blender bake.
  const mat=new T.MeshPhysicalMaterial({vertexColors:true,anisotropy:.48})
  const vehicle=rival||!!charge
  const state={mechanics:new T.Vector3(),weather:new T.Vector3(),posture:new T.Vector3(),lights:new T.Vector4(0,0,0,0)}
  systems.set(mat,state)
  mat.customProgramCacheKey=()=> (rival?'oxide':charge?'meridian':'porcelain')+(atlas?'-sun':'')
  mat.onBeforeCompile=(shader)=>{
    if(atlas)Object.assign(shader.uniforms,atlas.uniform)
    shader.uniforms.enamel=enamel
    shader.uniforms.boom=boom??{value:new T.Vector4(0,0,0,0)}
    shader.uniforms.soil={value:powder}
    shader.uniforms.charge=charge??{value:100}
    shader.uniforms.online=online??{value:0}
    shader.uniforms.drive=drive??{value:1}
    shader.uniforms.systems={value:state.mechanics}
    shader.uniforms.weather={value:state.weather}
    shader.uniforms.posture={value:state.posture}
    if(vehicle)shader.uniforms[rival?'circuits':'panelLight']={value:state.lights}
    shader.uniforms.solar={value:SUN}
    shader.vertexShader=`attribute vec4 _surface;
    ${vehicle?rigInputs+'varying float axleDust;':''}
    varying vec4 finish;
    varying vec3 surfacePos, surfN, globalPos, brushAxis;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      finish=_surface;
      ${vehicle?rigVertex+'axleDust=_rig.x;':''}
      surfacePos=position;
      surfN=normal;
      globalPos=(modelMatrix*vec4(transformed,1.)).xyz;
      // Exported assemblies have no UVs. Transport the grain direction
      // with each part, including the moving suspension and mirrored rims.
      vec3 tool=abs(normal.x)>.91?vec3(0.,.12,1.):vec3(1.,0.,.12);
      if(abs(finish.b*255.-5.)<.5)tool=vec3(.857,0.,.515);
      brushAxis=mat3(modelViewMatrix)*tool;
    `)
    shader.fragmentShader=`
      ${atlas?distantShadow:''}
      uniform vec3 enamel,systems,solar,weather;
      uniform vec4 boom;
      uniform sampler2D soil;
      uniform float charge, online, drive;
      ${vehicle?'varying float axleDust; uniform vec4 '+(rival?'circuits;':'panelLight;'):''}
      varying vec4 finish;
      varying vec3 surfacePos, surfN, globalPos, brushAxis;
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      // In the gap below the dish, a brace can still cross the view
      // even at the shortest chase distance. A small feathered cutaway
      // affects just those close surfaces between the eye and driver.
      if(boom.w>.01){
        vec3 focus=boom.xyz-cameraPosition,offset=globalPos-cameraPosition;
        float t=dot(focus,offset)/max(.01,dot(focus,focus));
        if(t<.98){
          float d=length(offset-t*focus);
          float rad=mix(1.96,2.17,t);
          float mask=(1.-smoothstep(rad,rad+.61,d))*(1.-smoothstep(.84,.98,t));
          float scan=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          if(mask*boom.w>scan)discard;
        }
      }
      #include <color_fragment>
      vec3 pn=surfacePos;
      vec3 N=normalize(surfN);
      vec2 t=pn.xy+vec2(pn.z*.511,pn.z*.634);
      float grime=texture2D(soil,t*.52).r;
      float dust=texture2D(soil,(pn.zy+vec2(pn.x*.78,pn.x*.29))*.251).r;
      float dx=texture2D(soil,t*2.4).r;
      float fade=1.-smoothstep(.07,1.34,pn.y);
      float coat=clamp((.11+.18*fade+.096*max(N.y,0.))*(.89+.37*grime+.44*dx-.81*dust),0.,.76);
      float ao=finish.w;
      vec3 base=diffuseColor.rgb;
      float tag=floor(finish.b*255.+.5);
      float foil=float(tag==0.&&finish.r>.7&&finish.r<.8&&base.r>.34&&base.g>base.b*2.3)*smoothstep(.33,.61,base.r);
      float gold=max(foil,float(tag==4.));
      float brushed=float(tag==5.|| (tag==0.&&finish.r>.57&&base.r>.105&&abs(base.b-base.r)<.085));
      float pixelSpan=length(fwidth(pn));
      float curvature=length(fwidth(N))/max(.001,pixelSpan);
      float bevel=smoothstep(9.,58.,curvature)*(1.-smoothstep(.024,.087,pixelSpan));
      float polished=bevel*brushed*(.4+.75*dx);
      float striation=.55;
      float soot=0.;
      vec2 dent=vec2(0.);
      if(tag==1.)base=enamel;
      float wear=texture2D(soil,t*vec2(.414,2.39)).r;
      float chipped=(1.-smoothstep(.14,.31,wear))*(1.-smoothstep(.52,.71,dust));
      float scratch=texture2D(soil,(pn.xz+pn.yy*vec2(.41,.8))*vec2(.95,6.1)).r;
      coat=clamp(coat*(1.36-.77*grime)+.037*(.6-scratch),0.,.68);
      vec2 brushedUV=vec2(pn.x+.48*pn.z,pn.y+.17*pn.z);
      ${vehicle?chassisFinish:''}
      // The driving faces wipe clean. Powder builds on the shoulders
      // and down in the recesses between the 38 rows of chevrons.
      if(tag==2.){
        float radius=length(pn.yz);
        float edge=smoothstep(.094,.166,abs(pn.x));
        float face=smoothstep(.517,.534,radius)*max(0.,dot(N.yz,pn.yz)/max(.01,radius));
        // The shoe stands 25 mm proud of the carcass. Dust packs between
        // rows and against their flanks, leaving their contact faces wiped.
        float trough=smoothstep(.437,.506,radius)*(1.-smoothstep(.511,.533,radius));
        float fill=max(trough,.46*edge*smoothstep(.314,.384,radius))*(1.-face);
        float packedDust=(.41+.43*systems.x)*fill*(.74+.58*(1.-ao));
        float grit=clamp(.83+1.57*(grime-dust)+1.34*(.59-dx)+.48*(scratch-wear),.12,1.43);
        coat=clamp(.019+packedDust*grit,.01,.68);
        base=mix(base,vec3(.055,.054,.053),.84*face);
        dent+=coat*vec2(dx-grime,scratch-wear)*.29;
        chipped=0.;
        ao*=.83+.17*face+.07*edge;
      }else if(tag==3.){
        // Woven insulation on the moving cuffs and pressure suit.
        vec2 w=vec2(t.x+t.y,t.x-t.y)*1290.;
        float fadeWeave=1.-smoothstep(1.4,4.,max(fwidth(w.x),fwidth(w.y)));
        float thread=texture2D(soil,t*1.56).r;
        base*=.91+.172*thread+.097*sin(w.x)*sin(w.y)*fadeWeave;
        coat*=.36;chipped=0.;
        dent.y+=.033*sin(w.x)*cos(w.y)*fadeWeave;
      }else if(tag==4.){
        coat*=.018;chipped=0.;ao=.94+ao*.06;
        base=vec3(.98,.55,.122);
      }else if(tag==5.){
        ${vehicle?'':panelFinish}
      }
      if(brushed>.5){
        striation=mix(.58,texture2D(soil,brushedUV*vec2(.094,3.8)).r,1.-smoothstep(.022,.15,pixelSpan));
        base*=1.+.48*(striation-.58);
        base=mix(base,vec3(.65,.691,.721),.39*polished);
        coat*=1.-.75*polished;
        dent.y=(striation-.55)*.089;
      }
      if(gold>0.){
        // Two crossed sets of creases, band-limited before they become
        // smaller than a pixel. The visor's deposited film is almost smooth.
        vec2 fold=mat2(123.,-49.,38.,182.)*t;
        vec2 resolvable=1.-smoothstep(vec2(.68),vec2(2.9),fwidth(fold));
        vec2 slope=sin(fold+sin(fold.yx*.37)*1.68+(grime-.5)*2.4);
        dent+=resolvable*(.64*slope+.36*clamp(slope*5.,-1.,1.))*(.0028+.217*foil);
        dent+=resolvable*foil*vec2(scratch-dust,dx-grime)*.272;
        coat*=1.-.8*foil;
        chipped*=1.-.82*foil;
        base=mix(base,vec3(.958,.463,.056),foil*.79);
      }
      coat=clamp(coat,0.,.68);
      base=mix(base,vec3(.49,.512,.535),chipped*.93);
      if(base.r>base.g*3.&&base.g>.055&&finish.b<.01){
        base.g*=.94; coat*=.87;
      }
      diffuseColor.rgb=mix(base,tag==2.?vec3(.392,.385,.369):vec3(.297,.288,.271),coat);
      diffuseColor.rgb*=mix(.506+.35*grime+.45*dx,1.,gold*.92);
      diffuseColor.rgb*=.78+.22*ao;
      ${rival?`
      // The first short burns a crescent around the converter. Carbon
      // then streaks aft across the near fender, beyond the foil clips.
      // All patterns are in assembly space, including during a replay.
      float damage=weather.y;
      float nearBank=step(0.,pn.x*circuits.w);
      float exhaust=1.-smoothstep(.118,.448,abs(x-.476));
      exhaust*=smoothstep(.24,.706,pn.z)*(1.-smoothstep(.059,.626,abs(pn.y-1.223)));
      float spill=smoothstep(.88,1.71,pn.z)*(1.-smoothstep(.07,.37,abs(pn.y-1.254)));
      spill*=1.-smoothstep(.97,1.33,x);
      float plume=texture2D(soil,vec2(pn.x+pn.y*.148+pn.z*.04,pn.z+pn.y*.81)*vec2(.68,.17)).r;
      float trail=clamp(.46+1.65*(.59-plume)+1.32*(dust-grime),.08,1.);
      float bank=mix(.14+.51*damage,1.,nearBank);
      vec3 offset=(pn-vec3(sign(circuits.w)*.26,.797,2.047))*vec3(1.66,1.94,1.61);
      float burn=length(offset)+.28*(grime-dx)+.17*(plume-.54);
      float charred=1.-smoothstep(.16,.54+.53*damage,burn);
      float streaks=smoothstep(.27,.68,.52+1.53*(.59-wear)+.74*(dx-dust));
      float stain=max(exhaust,spill)*bank*(.44+.46*trail+.68*streaks);
      soot=min(.976,damage*max(charred*1.68,stain))*float(tag<2.)*(1.-.42*foil);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012,.009,.008)*(.63+.75*grime),soot);
      float lensPower=1.;
      `:''}
      totalEmissiveRadiance=vColor.rgb*finish.b*7.9*drive*step(5.5,tag);
      if(finish.b>.195&&finish.b<.218){
        diffuseColor.rgb*=.037;
        totalEmissiveRadiance=vColor.rgb*online*3.01;
      }
      // Only the five mint segments have emission byte 91. A wider
      // threshold also picks up the starboard bank of red tail lamps.
      if(tag==91.&&pn.z>1.61&&pn.x>.155&&pn.x<.319){
        float lit=step((floor((pn.x-.17)/.028)+1.)*20.,charge);
        diffuseColor.rgb*=mix(.048,1.,lit);
        totalEmissiveRadiance=lit*(charge>20.?vec3(.39,2.98,2.63):vec3(4.3,.14,.037));
      }
      ${rival?`
      // Hermes has separate left/right fused banks. The roof beacon is
      // on the emergency bus and survives a dead headlamp / tail cluster.
      // Match only the exported red optics (100) and work lights (182).
      if(damage>0.&&(tag==100.||tag==182.)){
        bool beacon=pn.y>2.;
        lensPower=beacon?circuits.z:mix(circuits.y,circuits.x,nearBank);
        diffuseColor.rgb*=mix(.009,1.,min(1.,lensPower));
        totalEmissiveRadiance=vColor.rgb*finish.b*7.9*lensPower;
        if(beacon)totalEmissiveRadiance+=vec3(1.8,.27,.017)*circuits.z;
      }
      // Twin exchangers, nine rear vanes and the side louvres still
      // flash over in phase with the discharge during a stun.
      if(damage>0.||drive<.5){
        float pulse=clamp((drive-.021)/.32,0.,1.);
        bool rear=abs(finish.r-.65)<.01&&pn.z>1.932&&x<.326&&abs(pn.y-.787)<.116;
        bool sides=abs(finish.r-.53)<.01&&x>.968&&x<1.028&&abs(pn.z)<.57&&abs(pn.y-.996)<.122;
        bool exchanger=abs(finish.r-.78)<.01&&abs(x-.428)<.257&&abs(pn.z-1.365)<.276&&abs(pn.y-1.196)<.042;
        if(rear||sides||exchanger){
          float u=sides?pn.z:pn.x;
          float v=exchanger?(pn.z-1.365)*.39:pn.y-(rear?.787:.996);
          float phase=u*27.+pulse*5.9;
          float path=.036*sin(phase)+.015*sin(phase*3.11)+.007*sin(phase*7.29);
          float edge=abs(v-path);
          float arc=1.-smoothstep(.004,.016+min(.035,pixelSpan*.69),edge);
          float facing=rear?abs(N.z):sides?abs(N.x):abs(N.y);
          float heat=mix(.18,1.,facing)*(.33+.67*pow(.5+.5*cos(phase+v*25.),2.));
          float temp=damage*weather.z*(.24+.76*heat)*(1.-smoothstep(.004,.096,abs(v)));
          // More heat escapes between the vanes than from the bright tips.
          totalEmissiveRadiance+=vec3(1.25,.137,.018)*temp*mix(1.2,.38,facing);
          if(drive<.5)totalEmissiveRadiance+=(vec3(.032,.66,1.47)*heat+vec3(.55,3.86,7.62)*arc)*(.35+1.12*pulse);
        }
        if(drive<.5&&tag>5.&&pn.y>2.)totalEmissiveRadiance+=vec3(.48,2.63,4.89)*(.51+1.18*pulse);
      }`:charge?`
      if(tag>5.&&pn.z>1.91&&vColor.r>.9){
        float tube=1.-smoothstep(.009,.034,abs(pn.y-.875));
        totalEmissiveRadiance=vec3(2.94,.068,.012)*(.81+tube*.72+systems.y*1.85);
      }
      if(tag>5.&&pn.y>2.&&pn.z>.51)
        totalEmissiveRadiance+=vec3(2.1,8.9,14.2)*systems.z;
      `:''}
    `).replace('#include <metalnessmap_fragment>',`
      float metalnessFactor=mix(finish.r,.91,chipped);
      metalnessFactor=mix(metalnessFactor,.974,gold);
      metalnessFactor=mix(metalnessFactor,.87,.71*polished)*(1.-coat)*(1.-soot);
      if(tag==2.)metalnessFactor=.024;
    `).replace('#include <roughnessmap_fragment>',`
      float roughnessFactor=finish.g+coat*.56+.32*(.59-grime)+.14*(.6-dx);
      roughnessFactor+=brushed*(.31*(.55-striation)-.12*polished);
      ${vehicle?`
      roughnessFactor=mix(roughnessFactor,clamp(.55+.34*coat+.19*(.62-grime)+.056*primer,.55,.75),paint);
      roughnessFactor=mix(roughnessFactor,.24+.32*coat+.059*grime,bolt);
      roughnessFactor=mix(roughnessFactor,.52+.24*coat+.14*(1.-grime),fitting);
      roughnessFactor=mix(roughnessFactor,.43+.31*coat+.19*(.63-striation),fin);
      roughnessFactor=mix(roughnessFactor,.15+.12*dx,max(chipped,.81*polished));
      if(tag==2.)roughnessFactor=clamp(.875+.12*coat+.063*(1.-dx),.88,.96);
      if(tag==3.||webbing>.5)roughnessFactor=clamp(.81+.13*finish.g+.12*(.58-grime),.79,.98);
      `:`
      // Suppress subpixel glints from the narrow diagonal feed cables.
      roughnessFactor=max(roughnessFactor,.65*smoothstep(.036,.18,pixelSpan));
      `}
      roughnessFactor=mix(roughnessFactor,.191+.104*grime,foil);
      roughnessFactor=mix(roughnessFactor,.93,soot);
      ${rival?'roughnessFactor=mix(.84,roughnessFactor,min(1.,lensPower));':''}
      roughnessFactor=tag==4.?.057+grime*.023:clamp(roughnessFactor,.118,1.);
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 across=cross(normal,brushAxis);
      if(dot(across,across)<.0001)across=cross(normal,abs(normal.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.));
      across=normalize(across);
      vec3 along=cross(across,normal);
      normal=normalize(normal+dent.x*along+dent.y*across);
      // The GGX lobe broadens across the machining lines. Rebuild the
      // tangent frame after the micro-normal tilt for both direct and IBL.
      vec3 bitangent=normalize(cross(normal,across));
      tbn=mat3(cross(bitangent,normal),bitangent,normal);
    `).replace('#include <lights_physical_fragment>',`
      #include <lights_physical_fragment>
      material.anisotropy*=brushed*(1.-coat);
      material.alphaT=mix(pow2(material.roughness),1.,pow2(material.anisotropy));
    `).replace('#include <aomap_fragment>',`
      reflectedLight.indirectDiffuse*=ao;
      reflectedLight.indirectSpecular*=ao;
      reflectedLight.directDiffuse*=mix(.66,1.,ao);
      vec3 worldN=transformDirectionByInverseViewMatrix(nonPerturbedNormal,viewMatrix);
      float visibility=${atlas?'filteredShade(globalPos+worldN*.113+solar*.086,worldN)':'1.'};
      ${atlas?`
      ${vehicle?'':'visibility=mix(visibility,1.,.72*(1.-smoothstep(14.,29.,distance(globalPos,cameraPosition))));'}
      reflectedLight.directDiffuse*=mix(.09,1.,visibility);
      reflectedLight.directSpecular*=visibility;`:''}
      float grazing=pow(1.-clamp(dot(normal,geometryViewDir),0.,1.),3.);
      float earth=max(0.,dot(worldN,normalize(vec3(-.299,.232,-1.))));
      float shade=1.-smoothstep(.006,.17,dot(reflectedLight.directDiffuse,vec3(.213,.715,.072)));
      ${vehicle?`
      // The probe was baked in full sun. Under cover, narrow the sky and
      // return broad, lower-angle light from the open side of the valley.
      // Keep the bottom of each tread pinned in the contact shadow.
      float ground=${atlas?'groundVisibility(globalPos,worldN,weather.x)':'1.'};
      float down=max(0.,-worldN.y);
      float clearance=smoothstep(-.07,.49,globalPos.y-weather.x);
      float rake=max(0.,dot(worldN,vec3(-.764,-.39,.514)));
      float hemisphere=.52+.48*down-.34*max(0.,worldN.y);
      float sky=mix(visibility,ground,.21+.29*down);
      reflectedLight.indirectDiffuse*=mix(.73,1.,sky);
      reflectedLight.indirectSpecular*=mix(.65,1.,sky);
      float cover=(1.-sky)*shade;
      float access=(.24+.76*ao)*(.38+.62*clearance)*(1.-gold)*(1.-.87*soot);
      vec3 bounce=mix(vec3(.139,.141,.146),vec3(.198,.19,.175),ground);
      bounce*=hemisphere*access*(.39+.61*shade+cover*(.39+.98*rake));
      reflectedLight.indirectDiffuse+=bounce*material.diffuseContribution;
      reflectedLight.indirectSpecular+=bounce*material.specularColorBlended*(.61+.39*material.roughness+.41*fin);
      // A grazing reflection rolls over the cage, sidewalls and crimped
      // edges. The broad lobe on rubber falls away before the polished tip.
      float rubber=float(tag==2.);
      float edgeLight=(.39+.61*rake)*(.22+.78*clearance)*access*shade;
      float fresnel=grazing*(.031+.115*cover+.033*ground)+
                    cover*(rubber*(.017+.042*abs(N.x))+.039*fin+.054*polished);
      reflectedLight.indirectSpecular+=vec3(.88,.943,1.)*edgeLight*fresnel;
      ${rival?`
      // The folded oxide panels catch a wider return than the round
      // steel bow. Fade both into the scorched patch and contact shadow.
      float bow=float(abs(finish.r-.78)<.01&&x>.57&&x<.87&&pn.y>1.09);
      float reflected=shade*access*(.49+.47*hemisphere+.43*rake);
      reflectedLight.indirectDiffuse+=material.diffuseContribution*vec3(.21,.17,.14)*primer*reflected;
      reflectedLight.indirectSpecular+=vec3(.08,.096,.113)*reflected*
        (bow*(.3+.7*grazing)+.3*primer*grazing+rubber*.08*abs(N.x));
      reflectedLight.indirectSpecular*=mix(.08,1.,min(1.,lensPower));
      reflectedLight.directSpecular*=mix(.08,1.,min(1.,lensPower));
      `:`
      // Soft OLED spill on the actual moving gloves, bezel and toggles.
      if(panelLight.w>0.){
        vec3 toPanel=panelLight.xyz-globalPos;
        float d2=dot(toPanel,toPanel);
        float facing=max(0.,dot(worldN,toPanel)*inversesqrt(d2+.012));
        float spill=(1.-smoothstep(.035,.53,d2))*(.19+.81*facing)*panelLight.w;
        reflectedLight.indirectDiffuse+=vec3(.052,.14,.195)*spill*ao*shade*material.diffuseContribution;
        reflectedLight.indirectSpecular+=vec3(.016,.042,.064)*spill*ao*material.specularColorBlended;
      }
      `}
      `:''}
      reflectedLight.indirectSpecular*=1.+.54*gold+.22*polished;
      reflectedLight.indirectSpecular+=ao*shade*grazing*(.23+.77*earth)*vec3(.026,.055,.091)${vehicle?'*(.42+.58*sky)':''};
      reflectedLight.indirectSpecular+=ao*grazing*gold*vec3(.102,.06,.017);
    `).replace('#include <opaque_fragment>',`
      #include <opaque_fragment>
      // The opaque HDR target has a spare channel. Preserve vehicle
      // silhouettes through the shutter, and flag distant fine structure
      // for a small antialias resolve. MSAA integrates partial coverage.
      #ifndef TONE_MAPPING
        gl_FragColor.a=${vehicle?'0.':'1.-.5*smoothstep(.038,.146,pixelSpan)'};
      #endif
    `)
  }
  return mat
}
export function bindMesh(group:T.Object3D,mat:T.Material) {
  group.traverse(o=>{
    if(o instanceof T.Mesh){o.material=mat; o.castShadow=true;o.receiveShadow=true}
  })
}

// Bake two weights once per shared assembly. Wheel and arm coordinates
// overlap the helmet and gloves, so position alone cannot identify a hub.
function rigWeights(mesh:T.Mesh,pilot?:T.Vector3){
  const geo=mesh.geometry
  if(geo.hasAttribute('_rig'))return
  const pos=geo.getAttribute('position'),surface=geo.getAttribute('_surface')
  const weights=new Uint8Array(pos.count*2)
  if(mesh.name.startsWith('Wheel')){
    for(let i=0;i<pos.count;i++){
      const radius=Math.hypot(pos.getY(i),pos.getZ(i))
      // Motor seal, two rows of captive bolts and the stepped bead.
      const ring=Math.min(Math.abs(radius-.141),Math.abs(radius-.315))
      weights[2*i]=255*(1-smooth(.29,.352,radius))*(.34+.66*(1-smooth(.012,.048,ring)))
    }
  }else if(mesh.name.startsWith('Arm')){
    for(let i=0;i<pos.count;i++)weights[2*i]=255*(.41+.59*smooth(.11,.4,pos.getX(i)))
  }else if(mesh.name==='Body'&&pilot){
    for(let i=0;i<pos.count;i++){
      const x=Math.abs(pos.getX(i)),y=pos.getY(i),z=pos.getZ(i)
      // Pin the waist, elbows and life support hoses near the pack.
      const cloth=Math.round(surface.getZ(i)*255)===3
      if((cloth&&x<.54)||(x<.24&&y<1.69&&z>-.25&&z<.29))
        weights[2*i+1]=255*smooth(1.19,1.56,y)*(1-smooth(.26,.45,Math.abs(z)))
    }
    const depth=mesh.customDepthMaterial=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
    depth.onBeforeCompile=shader=>{
      shader.uniforms.posture={value:pilot}
      shader.vertexShader=rigInputs+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n'+rigVertex)
    }
  }
  geo.setAttribute('_rig',new T.BufferAttribute(weights,2,true))
}

const up=new T.Vector3(0,1,0),springVec=new T.Vector3()
export class Rig {
  wheels:T.Object3D[]=[]
  links:T.Object3D[]=[]
  springs:T.Object3D[]=[]
  private hands:(T.Object3D|undefined)[]
  private head?:T.Object3D
  private neck=new T.Vector3()
  private heave=new Spring(20,10)
  private whip?:T.Object3D
  private state?:FinishState
  get lights(){return this.state?.lights}
  private flex=0
  private whipSpeed=0
  private lastVel=0
  constructor(readonly root:T.Group,mat:T.Material){
    this.state=systems.get(mat)
    this.hands=['GloveL','GloveR'].map(id=>root.getObjectByName(id))
    this.head=root.getObjectByName('HelmetRig')
    if(this.head)this.neck.copy(this.head.position)
    this.whip=root.getObjectByName('AerialRig')
    root.traverse(o=>{if(o instanceof T.Mesh)rigWeights(o,this.head?this.state?.posture:undefined)})
    bindMesh(root,mat)
    for(let i=0;i<4;i++){
      const sign=i%2===0?-1:1
      const wheel=root.getObjectByName('Wheel'+i)!
      const link=root.getObjectByName('Arm'+i)!
      const spring=root.getObjectByName('Spring'+i)!
      wheel.scale.set(sign,1,1);link.scale.set(sign,1,1)
      this.wheels.push(wheel); this.links.push(link);this.springs.push(spring)
    }
  }
  reset(){
    // Photo scrubbing resets the moving fittings *after* pose(). Keep
    // that frame's tyre deposits and brake load when reposing the driver.
    if(this.state){this.state.mechanics.z=0;this.state.posture.set(0,0,0)}
    this.heave.reset()
    this.head?.position.copy(this.neck)
    this.head?.rotation.set(0,0,0)
    for(const h of this.hands)h?.rotation.set(0,0,0)
    this.whip?.rotation.set(0,0,0)
    this.flex=this.whipSpeed=this.lastVel=0
  }
  damage(g:Encounter,side:number,reduced:boolean){
    if(!this.state)return
    // A ground strike removes 12% of remaining health, so use the recorded
    // hit count for fuse failures and residual health for the burn depth.
    const {weather,lights}=this.state
    const damage=g.rivalDamage,t=g.elapsed
    const level=g.hits>=3?3:g.hits>=2||damage>.45?2:g.hits>0||damage>.2||g.stun>0?1:0
    weather.y=clamp(.27*level+damage)
    weather.z=reduced?.77:.77+.16*Math.sin(t*17)+.07*Math.sin(t*41)
    if(!level){lights.set(1,1,1,0);return}
    // Irregular brownouts on one bank, then a blown fuse. The other bank
    // sputters on its own clock even after the motor has recovered.
    const supply=reduced?.54:smooth(-.43,.63,Math.sin(19*t)+.48*Math.sin(47*t)+.26*Math.cos(7*t))
    const warning=reduced?.65:(.5+.5*Math.sin(t*(level===3?15.7:10.4)))**3
    const bank=level===1?.006+.4*supply*supply:0
    const survivor=level===1?1:level===2?.17+.98*supply:.024+.89*supply*supply
    lights.set(bank,survivor,.22+(level===3?2.1:1.37)*warning,side)
  }
  fittings(g:Encounter,dt:number,t:number,title:boolean){
    if(this.state)this.state.mechanics.z=smooth(0,.13,g.fireFlash)
    if(!this.head||!this.whip)return
    const p=g.player,r=g.rival
    // Look through the turn. As another driver closes, check the side
    // window before their front wheel draws level, then return to the road.
    const sin=Math.sin(p.heading),cos=Math.cos(p.heading)
    const dx=r.x-p.x,ds=r.s-p.s
    const lateral=dx*cos-ds*sin,lead=dx*sin+ds*cos
    const closing=(r.vel.x-p.vel.x)*sin-(r.vel.z-p.vel.z)*cos
    const glance=r.active&&!g.hidden&&!title?smooth(-7,-2,lead)*(1-smooth(1,14,lead))*
      smooth(.65,2.8,Math.abs(lateral))*(1-smooth(9,18,Math.abs(lateral))):0
    const urgency=glance*(.46+.54*smooth(.45,4.8,closing))
    const watch=r.active&&!g.hidden?clamp(urgency+.1+.61*smooth(0,.21,g.warning)+.25*smooth(.02,.29,p.air)):0
    const look=clamp(Math.atan2(lateral,lead),-1.08,1.08)*watch*smooth(-8,-2,lead)
    const turn=clamp(.59*p.steer+.52*p.yaw-.12*p.drift,-1,1)
    const brace=g.boosting?.68+.32*g.boostSurge:0
    const bob=this.heave.step(.056*p.shock+.012*smooth(1.4,4,p.compression)-.014*smooth(0,.21,p.air),dt)
    if(this.state){
      const shift=this.state.posture
      shift.x=damp(shift.x,.059*turn+.04*look,8.4,dt)
      shift.y=-bob
      shift.z=damp(shift.z,.036*brace-.025*urgency-.031*p.shock,10.6,dt)
      this.head.position.copy(this.neck).add(shift)
    }
    const deflection=.24*p.steer
    for(let i=0;i<2;i++){
      const hand=this.hands[i]
      if(!hand)continue
      const sign=i?1:-1
      hand.rotation.x=damp(hand.rotation.x,-sign*deflection+.073*brace-.13*p.shock,13.4,dt)
      hand.rotation.y=sign*hand.rotation.x*.14
    }
    const yaw=title?-.17+.125*Math.sin(.6*t):clamp(-look-.34*turn,-1.12,1.12)
    this.head.rotation.y=damp(this.head.rotation.y,yaw,7.8+6.4*urgency,dt)
    this.head.rotation.x=damp(this.head.rotation.x,.024*Math.sin(t*1.87)+.15*brace-2.4*bob+.12*g.hitFlash,12.6,dt)
    this.head.rotation.z=damp(this.head.rotation.z,-.155*turn-.084*look,8.6,dt)
    const inertia=clamp((p.vel.y-this.lastVel)*.72,-1.8,1.8)
    this.whipSpeed+=inertia
    this.lastVel=p.vel.y
    // A spring at the aerial base absorbs landing and cornering energy.
    const steps=Math.ceil(dt*120)
    for(let i=0;i<steps;i++){
      const target=p.drift*.032+p.steer*.029
      this.whipSpeed+=((target-this.flex)*159-this.whipSpeed*4.7)*dt/steps
      this.flex+=this.whipSpeed*dt/steps
    }
    this.whip.rotation.z=clamp(this.flex,-.31,.31)
    this.whip.rotation.x=clamp(-this.flex*.53+.027*p.vel.y,-.22,.22)
  }
  pose(car:Buggy){
    this.root.visible=car.active
    if(!car.active)return
    this.root.position.copy(car.pos);this.root.quaternion.copy(car.q)
    let braking=0
    for(let i=0;i<4;i++){
      const wheel=this.wheels[i],arm=this.links[i],spring=this.springs[i],c=car.corners[i]
      const sign=Math.sign(c.x),dy=c.y+RIDE-RADIUS
      // Remove lateral slip from the recorded tyre load to isolate braking.
      if(c.touching)braking+=Math.max(0,c.slip-Math.abs(car.drift-car.yaw*c.z-car.speed*c.angle))
      wheel.rotation.set(c.rotation,-c.angle,0,'YXZ')
      wheel.position.y=c.y
      arm.rotation.set(0,0,Math.asin(clamp(sign*dy/.659,-.6,.6)))
      springVec.set(.303*sign,-.543+dy*.68,0)
      spring.scale.y=springVec.length()/.622
      spring.quaternion.setFromUnitVectors(up,springVec.normalize())
    }
    if(this.state){
      this.state.mechanics.x=1.-Math.exp(-car.travel/330)
      this.state.mechanics.y=smooth(.82,6.,braking)
      this.state.weather.x=car.course.h(car.x,car.s)
    }
  }
}
