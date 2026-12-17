import * as T from 'three'
import { enamel } from '../palette'
import { distantShadow,type SunAtlas } from './sun'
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
export function hardware(powder:T.Texture,rival=false,charge?:{value:number},online?:{value:number},drive?:{value:number},atlas?:SunAtlas,boom?:{value:T.Vector4}){
  // One draw per rigid assembly. Surface channels come from the Blender bake.
  const mat=new T.MeshStandardMaterial({vertexColors:true})
  mat.customProgramCacheKey=()=> (rival?'oxide':'porcelain')+(atlas?'-sun':'')
  mat.onBeforeCompile=(shader)=>{
    if(atlas)Object.assign(shader.uniforms,atlas.uniform)
    shader.uniforms.enamel=enamel
    shader.uniforms.boom=boom??{value:new T.Vector4(0,0,0,0)}
    shader.uniforms.soil={value:powder}
    shader.uniforms.charge=charge??{value:100}
    shader.uniforms.online=online??{value:0}
    shader.uniforms.drive=drive??{value:1}
    shader.vertexShader=`attribute vec4 _surface;
    varying vec4 finish;
    varying vec3 surfacePos, surfN, globalPos;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      finish=_surface;
      surfacePos=position;
      surfN=normal;
      globalPos=(modelMatrix*vec4(position,1.)).xyz;
    `)
    shader.fragmentShader=`
      ${atlas?distantShadow:''}
      uniform vec3 enamel;
      uniform vec4 boom;
      uniform sampler2D soil;
      uniform float charge, online, drive;
      varying vec4 finish;
      varying vec3 surfacePos, surfN, globalPos;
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
      if(tag==1.)base=enamel;
      float wear=texture2D(soil,t*vec2(.414,2.39)).r;
      float chipped=(1.-smoothstep(.14,.31,wear))*(1.-smoothstep(.52,.71,dust));
      float scratch=texture2D(soil,(pn.xz+pn.yy*vec2(.41,.8))*vec2(.95,6.1)).r;
      coat=clamp(coat*(1.36-.77*grime)+.037*(.6-scratch),0.,.68);
      // Worn lug faces stay metallic. Powder builds on the shoulders
      // and down in the recesses between the 38 rows of chevrons.
      if(tag==2.){
        float radius=length(pn.yz);
        float edge=smoothstep(.087,.166,abs(pn.x));
        float face=smoothstep(.518,.534,radius)*max(0.,dot(N.yz,pn.yz)/max(.01,radius));
        float fill=smoothstep(.31,.431,radius)*(1.-face);
        coat=clamp((.052+.37*fill+.16*edge)*(.38+.6*grime+.25*dx-.29*dust),.02,.68);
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
        coat*=.034;chipped=0.;ao=.89+ao*.11;
      }else if(tag==5.){
        // Aged aluminium skin on the dish, projected in the two axes of
        // the bent reflector. Faint rolled bands and isolated damaged foil.
        vec3 curved=vec3(pn.x,-pn.z,pn.y-14.);
        vec2 plate=vec2(dot(curved,vec3(.857,-.515,0.)),dot(curved,vec3(.337,.560,.757)));
        float wash=texture2D(soil,plate*vec2(.062,.017)).r;
        float ribs=texture2D(soil,plate*vec2(.612,.037)).r;
        float grain=texture2D(soil,plate*vec2(.172,.831)).r;
        base*=.447+.53*wash+.265*ribs+.16*grain;
        base*=1.-.33*(1.-smoothstep(.23,.39,wash+.24*(ribs-.52)));
        chipped=min(1.,.42*chipped+1.-smoothstep(.15,.29,ribs*.46+grain*.31+wash*.23));
        coat=clamp(.35*coat+.11*wash+.08*(1.-grain),0.,.54);
      }
      base=mix(base,vec3(.168,.162,.153),chipped*.77);
      if(base.r>base.g*3.&&base.g>.055&&finish.b<.01){
        base.g*=1.15; coat*=.72;
      }
      diffuseColor.rgb=mix(base,vec3(.27,.258,.248),coat);
      diffuseColor.rgb*=.52+.34*grime+.42*dx;
      diffuseColor.rgb*=.78+.22*ao;
      totalEmissiveRadiance=vColor.rgb*finish.b*6.7*drive*step(5.5,tag);
      if(finish.b>.195&&finish.b<.218){
        diffuseColor.rgb*=.037;
        totalEmissiveRadiance=vColor.rgb*online*3.01;
      }
      if(finish.b>.3 && finish.b<.4 && pn.z>1.61 && pn.x>.155){
        float lit=step((floor((pn.x-.17)/.028)+1.)*20.,charge);
        diffuseColor.rgb*=mix(.048,1.,lit);
        totalEmissiveRadiance=lit*(charge>20.?vec3(.89,2.9,2.71):vec3(3.4,.14,.051));
      }
    `).replace('#include <metalnessmap_fragment>',`
      float metalnessFactor=mix(finish.r, .66,chipped*.45)*(1.-coat);
    `).replace('#include <roughnessmap_fragment>',`
      float roughnessFactor=tag==4.?.062+grime*.031:clamp(finish.g+coat*.49+.39*(.59-grime)+.19*(.60-dx),.105,1.);
    `).replace('#include <aomap_fragment>',`
      reflectedLight.indirectDiffuse*=ao;
      reflectedLight.indirectSpecular*=ao;
      reflectedLight.directDiffuse*=mix(.66,1.,ao);
      ${atlas?`float visibility=filteredShade(globalPos+vec3(.32,.17,.11));
      visibility=mix(visibility,1.,.84*(1.-smoothstep(14.,29.,distance(globalPos,cameraPosition))));
      reflectedLight.directDiffuse*=mix(.09,1.,visibility);
      reflectedLight.directSpecular*=visibility;`:''}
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
  private flex=0
  private whipSpeed=0
  private lastVel=0
  constructor(readonly root:T.Group,mat:T.Material){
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
    this.head?.rotation.set(0,0,0)
    for(const h of this.hands)h?.rotation.set(0,0,0)
    this.whip?.rotation.set(0,0,0)
    this.flex=this.whipSpeed=this.lastVel=0
  }
  fittings(g:Encounter,dt:number,t:number,title:boolean){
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
    for(let i=0;i<4;i++){
      const wheel=this.wheels[i],arm=this.links[i],spring=this.springs[i],c=car.corners[i]
      const sign=Math.sign(c.x),dy=c.y+RIDE-RADIUS
      wheel.rotation.set(c.rotation,-c.angle,0,'YXZ')
      wheel.position.y=c.y
      arm.rotation.set(0,0,Math.asin(clamp(sign*dy/.659,-.6,.6)))
      springVec.set(.303*sign,-.543+dy*.68,0)
      spring.scale.y=springVec.length()/.622
      spring.quaternion.setFromUnitVectors(up,springVec.normalize())
    }
  }
}
