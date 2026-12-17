import * as T from 'three'
import { enamel } from '../palette'
import { distantShadow,SUN,type SunAtlas } from './sun'
import { gameFile } from './file'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Buggy, RIDE, RADIUS } from '../simulation/buggy'
import { clamp,damp,smooth } from '../simulation/course'
import type { Encounter } from '../simulation/encounter'
export async function model(name:string) {
  const data=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(gameFile('/geo/'+name+'.glb'))
  return data.scene
}
// Each assembly shares a single material. Drive its finish from the same
// recorded suspension and travel data in live play, replays and stills.
const systems=new WeakMap<T.Material,T.Vector3>()
export function hardware(powder:T.Texture,rival=false,charge?:{value:number},online?:{value:number},drive?:{value:number},atlas?:SunAtlas,boom?:{value:T.Vector4}){
  // One draw per rigid assembly. Surface channels come from the Blender bake.
  const mat=new T.MeshPhysicalMaterial({vertexColors:true,anisotropy:.48})
  const state=new T.Vector3()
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
    shader.uniforms.systems={value:state}
    shader.uniforms.solar={value:SUN}
    shader.vertexShader=`attribute vec4 _surface;
    varying vec4 finish;
    varying vec3 surfacePos, surfN, globalPos, brushAxis;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      finish=_surface;
      surfacePos=position;
      surfN=normal;
      globalPos=(modelMatrix*vec4(position,1.)).xyz;
      // Exported assemblies have no UVs. Transport the grain direction
      // with each part, including the moving suspension and mirrored rims.
      vec3 tool=abs(normal.x)>.91?vec3(0.,.12,1.):vec3(1.,0.,.12);
      if(abs(finish.b*255.-5.)<.5)tool=vec3(.857,0.,.515);
      brushAxis=mat3(modelViewMatrix)*tool;
    `)
    shader.fragmentShader=`
      ${atlas?distantShadow:''}
      uniform vec3 enamel,systems,solar;
      uniform vec4 boom;
      uniform sampler2D soil;
      uniform float charge, online, drive;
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
      float foil=float(tag==0.&&finish.r>.7&&base.r>.34&&base.g>base.b*2.3)*smoothstep(.33,.61,base.r);
      float gold=max(foil,float(tag==4.));
      float brushed=float(tag==5.|| (tag==0.&&finish.r>.57&&base.r>.105&&abs(base.b-base.r)<.085));
      float pixelSpan=length(fwidth(pn));
      float curvature=length(fwidth(N))/max(.001,pixelSpan);
      float bevel=smoothstep(9.,58.,curvature)*(1.-smoothstep(.024,.087,pixelSpan));
      float polished=bevel*brushed*(.4+.75*dx);
      float striation=.55;
      vec2 dent=vec2(0.);
      if(tag==1.)base=enamel;
      float wear=texture2D(soil,t*vec2(.414,2.39)).r;
      float chipped=(1.-smoothstep(.14,.31,wear))*(1.-smoothstep(.52,.71,dust));
      float scratch=texture2D(soil,(pn.xz+pn.yy*vec2(.41,.8))*vec2(.95,6.1)).r;
      coat=clamp(coat*(1.36-.77*grime)+.037*(.6-scratch),0.,.68);
      // Fine grey material settles in sheltered recesses and on the
      // undersides of the fenders. Its coverage grows with distance driven.
      float arch=smoothstep(.68,.94,abs(pn.x))*(1.-smoothstep(.41,.83,abs(abs(pn.z)-1.38)))
                 *(1.-smoothstep(1.27,1.51,pn.y));
      float deposit=(.14*fade+.21*arch)*(.61+.55*max(0.,-N.y)+.68*(1.-ao));
      coat+=systems.x*deposit*clamp(.68+1.6*(grime-dust)+.45*dx,.13,1.5);
      vec2 brushedUV=vec2(pn.x+.48*pn.z,pn.y+.17*pn.z);
      // Worn lug faces stay metallic. Powder builds on the shoulders
      // and down in the recesses between the 38 rows of chevrons.
      if(tag==2.){
        float radius=length(pn.yz);
        float edge=smoothstep(.087,.166,abs(pn.x));
        float face=smoothstep(.518,.534,radius)*max(0.,dot(N.yz,pn.yz)/max(.01,radius));
        float fill=smoothstep(.31,.431,radius)*(1.-face);
        coat=clamp((.047+(.33+.17*systems.x)*fill+.16*edge)*(.38+.6*grime+.25*dx-.29*dust),.02,.68);
        base=mix(base,vec3(.161,.157,.149),.59*face);
        chipped*=.15;
        ao*=.75+.25*face+.08*edge;
      }else if(tag==3.){
        // Woven insulation on the moving cuffs and pressure suit.
        vec2 w=vec2(t.x+t.y,t.x-t.y)*1290.;
        float fadeWeave=1.-smoothstep(1.4,4.,max(fwidth(w.x),fwidth(w.y)));
        float thread=texture2D(soil,t*1.56).r;
        base*=.91+.172*thread+.097*sin(w.x)*sin(w.y)*fadeWeave;
        coat*=.44; chipped*=.093;
      }else if(tag==4.){
        coat*=.018;chipped=0.;ao=.94+ao*.06;
        base=vec3(.98,.55,.122);
      }else if(tag==5.){
        // Aged aluminium skin on the dish, projected in the two axes of
        // the bent reflector. Faint rolled bands and isolated damaged foil.
        vec3 curved=vec3(pn.x,-pn.z,pn.y-14.);
        vec2 plate=vec2(dot(curved,vec3(.857,-.515,0.)),dot(curved,vec3(.337,.560,.757)));
        brushedUV=plate*.28;
        float wash=texture2D(soil,plate*vec2(.062,.017)).r;
        float ribs=texture2D(soil,plate*vec2(.612,.037)).r;
        float grain=texture2D(soil,plate*vec2(.172,.831)).r;
        base*=.447+.53*wash+.265*ribs+.16*grain;
        base*=1.-.33*(1.-smoothstep(.23,.39,wash+.24*(ribs-.52)));
        chipped=min(1.,.42*chipped+1.-smoothstep(.15,.29,ribs*.46+grain*.31+wash*.23));
        coat=clamp(.35*coat+.11*wash+.08*(1.-grain),0.,.54);
      }
      if(brushed>.5){
        striation=texture2D(soil,brushedUV*vec2(.094,3.8)).r;
        base*=1.+.33*(striation-.55);
        base=mix(base,vec3(.72,.736,.752),.34*polished);
        coat*=1.-.75*polished;
        dent.y=(striation-.55)*.089;
      }
      if(gold>0.){
        // Two crossed sets of creases, band-limited before they become
        // smaller than a pixel. The visor's deposited film is almost smooth.
        vec2 fold=mat2(123.,-49.,38.,182.)*t;
        vec2 resolvable=1.-smoothstep(vec2(.68),vec2(2.9),fwidth(fold));
        vec2 slope=sin(fold+sin(fold.yx*.37)*1.68+(grime-.5)*2.4);
        dent+=resolvable*(.64*slope+.36*clamp(slope*5.,-1.,1.))*(.0028+.172*foil);
        dent+=resolvable*foil*vec2(scratch-dust,dx-grime)*.217;
        coat*=1.-.8*foil;
        chipped*=1.-.82*foil;
        base=mix(base,vec3(.964,.505,.072),foil*.75);
      }
      coat=clamp(coat,0.,.68);
      base=mix(base,vec3(.168,.162,.153),chipped*.77);
      if(base.r>base.g*3.&&base.g>.055&&finish.b<.01){
        base.g*=.94; coat*=.69;
      }
      diffuseColor.rgb=mix(base,vec3(.27,.258,.248),coat);
      diffuseColor.rgb*=mix(.52+.34*grime+.42*dx,1.,gold*.92);
      diffuseColor.rgb*=.78+.22*ao;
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
      // Hermes has twin exchangers behind the folded blankets, a bank of
      // nine rear radiator vanes, and louvres on each side. Drive already
      // encodes the stun waveform, shared with the existing warning lamps.
      if(drive<.5){
        float pulse=clamp((drive-.021)/.32,0.,1.);
        float x=abs(pn.x);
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
          totalEmissiveRadiance+=(vec3(.032,.66,1.47)*heat+vec3(.55,3.86,7.62)*arc)*(.35+1.12*pulse);
        }
        if(tag>5.&&pn.y>2.)totalEmissiveRadiance+=vec3(.48,2.63,4.89)*(.51+1.18*pulse);
      }`:charge?`
      if(tag>5.&&pn.z>1.91&&vColor.r>.9){
        float tube=1.-smoothstep(.009,.034,abs(pn.y-.875));
        totalEmissiveRadiance=vec3(2.94,.068,.012)*(.81+tube*.72+systems.y*1.85);
      }
      if(tag>5.&&pn.y>2.&&pn.z>.51)
        totalEmissiveRadiance+=vec3(2.1,8.9,14.2)*systems.z;
      `:''}
    `).replace('#include <metalnessmap_fragment>',`
      float metalnessFactor=mix(finish.r,.66,chipped*.45);
      metalnessFactor=mix(metalnessFactor,.974,gold);
      metalnessFactor=mix(metalnessFactor,.87,.71*polished)*(1.-coat);
    `).replace('#include <roughnessmap_fragment>',`
      float roughnessFactor=finish.g+coat*.56+.32*(.59-grime)+.14*(.6-dx);
      roughnessFactor+=brushed*(.31*(.55-striation)-.12*polished);
      roughnessFactor=mix(roughnessFactor,.205+.094*grime,foil);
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
      ${atlas?`float visibility=filteredShade(globalPos+worldN*.113+solar*.086,worldN);
      visibility=mix(visibility,1.,.72*(1.-smoothstep(14.,29.,distance(globalPos,cameraPosition))));
      reflectedLight.directDiffuse*=mix(.09,1.,visibility);
      reflectedLight.directSpecular*=visibility;`:''}
      float grazing=pow(1.-clamp(dot(normal,geometryViewDir),0.,1.),3.);
      float earth=max(0.,dot(worldN,normalize(vec3(-.299,.232,-1.))));
      float shade=1.-smoothstep(.006,.17,dot(reflectedLight.directDiffuse,vec3(.213,.715,.072)));
      reflectedLight.indirectSpecular*=1.+.54*gold+.22*polished;
      reflectedLight.indirectSpecular+=ao*shade*grazing*(.23+.77*earth)*vec3(.026,.055,.091);
      reflectedLight.indirectSpecular+=ao*grazing*gold*vec3(.102,.06,.017);
    `)
  }
  return mat
}
export function bindMesh(group:T.Object3D,mat:T.Material) {
  group.traverse(o=>{
    if(o instanceof T.Mesh){o.material=mat; o.castShadow=true;o.receiveShadow=true}
  })
}
const up=new T.Vector3(0,1,0),springVec=new T.Vector3()
export class Rig {
  wheels:T.Object3D[]=[]
  links:T.Object3D[]=[]
  springs:T.Object3D[]=[]
  private hands:(T.Object3D|undefined)[]
  private head?:T.Object3D
  private whip?:T.Object3D
  private state?:T.Vector3
  private flex=0
  private whipSpeed=0
  private lastVel=0
  constructor(readonly root:T.Group,mat:T.Material){
    this.state=systems.get(mat)
    this.hands=['GloveL','GloveR'].map(id=>root.getObjectByName(id))
    this.head=root.getObjectByName('HelmetRig')
    this.whip=root.getObjectByName('AerialRig')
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
    if(this.state)this.state.z=0
    this.head?.rotation.set(0,0,0)
    for(const h of this.hands)h?.rotation.set(0,0,0)
    this.whip?.rotation.set(0,0,0)
    this.flex=this.whipSpeed=this.lastVel=0
  }
  fittings(g:Encounter,dt:number,t:number,title:boolean){
    if(this.state)this.state.z=smooth(0,.13,g.fireFlash)
    if(!this.head||!this.whip)return
    const p=g.player,r=g.rival
    const deflection=.162*p.steer
    for(let i=0;i<2;i++){
      const hand=this.hands[i]
      if(!hand)continue
      const sign=i?1:-1
      hand.rotation.x=damp(hand.rotation.x,sign*deflection-.08*p.shock,13.4,dt)
      hand.rotation.y=sign*hand.rotation.x*.14
    }
    const theta=Math.atan2(r.x-p.x,r.s-p.s)-p.heading
    const look=r.active&&!g.hidden?clamp(Math.atan2(Math.sin(theta),Math.cos(theta)),-.834,.834):0
    const notice=smooth(78,88,p.s)*(1-smooth(107,135,p.s))
    const watch=clamp(notice+(g.warning>0?.61:.1)+.66*smooth(.02,.24,p.air))
    this.head.rotation.y=damp(this.head.rotation.y,title?-.17+.125*Math.sin(.6*t):-look*watch-p.steer*.19,6.15,dt)
    this.head.rotation.x=damp(this.head.rotation.x,.024*Math.sin(t*1.87)-.064*p.shock+.049*g.hitFlash,7.6,dt)
    this.head.rotation.z=damp(this.head.rotation.z,-p.drift*.027,5.7,dt)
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
      this.state.x=1.-Math.exp(-car.travel/330)
      this.state.y=smooth(.82,6.,braking)
    }
  }
}
