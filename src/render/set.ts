import * as T from 'three'
import { clamp, CRATER, GATE_HALF, GATE_X, GATES, POST_DISTANCE, DISH, RIM, GOAL, FINISH, spans, wrecks, line, randomSequence, smooth, separation, type Boulder, type Course } from '../simulation/course'
import { GOAL_RADIUS } from '../simulation/arena'
import { distantShadow,type SunAtlas } from './sun'
import { hardware } from './models'
import type { Landscape } from './terrain'
import type { Encounter } from '../simulation/encounter'

const tmp=new T.Object3D()
const swatch=new T.Color()
function chips(soil:T.Texture,atlas:SunAtlas){
  const mat=new T.MeshStandardMaterial({color:0x85878b,roughness:.91,metalness:.03})
  mat.onBeforeCompile=s=>{
    Object.assign(s.uniforms,atlas.uniform)
    s.uniforms.soil={value:soil}
    s.vertexShader='varying vec3 cliff; varying vec3 axis; varying vec3 globalPoint; varying vec3 groundN;\n'+s.vertexShader.replace('#include <begin_vertex>',`
    #include <begin_vertex>
    groundN=normalize(mat3(instanceMatrix)*normal);axis=normal;cliff=position;globalPoint=(instanceMatrix*vec4(position,1.)).xyz;`)
    s.fragmentShader=distantShadow+'uniform sampler2D soil; varying vec3 cliff; varying vec3 axis; varying vec3 globalPoint; varying vec3 groundN;\n'+s.fragmentShader.replace('#include <color_fragment>',`
    #include <color_fragment>
    vec3 a=pow(abs(normalize(axis)),vec3(4.));
    a/=max(.0001,a.x+a.y+a.z);
    vec3 uvw=cliff*.594;
    float h=dot(a,vec3(texture2D(soil,uvw.zy).r,texture2D(soil,uvw.xz).r,texture2D(soil,uvw.xy).r));
    uvw*=3.51;
    float fine=dot(a,vec3(texture2D(soil,uvw.yz).r,texture2D(soil,uvw.zx).r,texture2D(soil,uvw.yx).r));
    float dust=smoothstep(-.3,.4,axis.y);
    vec2 strata=globalPoint.xz+vec2(.38,-.67)*globalPoint.y;
    float flakes=texture2D(soil,strata*.21).x;
    float striae=texture2D(soil,(globalPoint.zy+vec2(.66,.37)*globalPoint.x)*.94).x;
    float fleck=texture2D(soil,strata*2.8).x;
    float pitting=.018*h+.018*fine+.013*flakes+.008*striae+.0033*fleck;
    diffuseColor.rgb*=mix(.27,1.42,flakes)*mix(.42,1.33,striae);
    diffuseColor.rgb*=.19+(.45+dust*.22)*h+.38*fine+.15*cliff.y+.17*fleck;
    `).replace('#include <normal_fragment_maps>',`
    #include <normal_fragment_maps>
    vec3 dx=-dFdx(vViewPosition),dy=-dFdy(vViewPosition);
    vec3 ax=cross(dy,normal),ay=cross(normal,dx);
    float density=dot(dx,ax);
    vec3 grad=sign(density)*(dFdx(pitting)*ax+dFdy(pitting)*ay);
    float fall=1.-smoothstep(16.,88.,length(vViewPosition));
    normal=normalize(normal-fall*grad/max(abs(density),.00000012));
    `).replace('#include <aomap_fragment>',`
      float sunlight=filteredShade(globalPoint+normalize(groundN)*.149+vec3(.16,.051,.049));
      reflectedLight.directDiffuse*=mix(.045,1.,sunlight);
      reflectedLight.directSpecular*=sunlight;
      reflectedLight.indirectDiffuse*=.81;
    `)
  }
  return mat
}
function scree(scene:T.Scene,c:Course,glb:T.Group,soil:T.Texture,atlas:SunAtlas) {
  const material=chips(soil,atlas)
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
  constructor(scene:T.Scene,private c:Course,glb:T.Group,soil:T.Texture,atlas:SunAtlas){
    const mat=chips(soil,atlas)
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
  constructor(scene:T.Scene,m:Landscape,glb:T.Group,glow:T.Texture,atlas:SunAtlas,deep:T.Group){
    const c=this.course=m.course
    this.groups=scree(scene,c,glb,m.powder,atlas)
    this.fragments=new Fragments(scene,c,glb,m.powder,atlas)
    const mat=hardware(m.powder,false,undefined,this.power,undefined,atlas,this.boom)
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
    const {position:tower}=place('Tower',-34,458,.56,1.49,-.64)
    this.gate=new T.Vector3(GATE_X,c.h(GATE_X,GOAL)+2.2,-GOAL)
    this.mast=tower.clone().add(new T.Vector3(0,56.44,.4))
    this.headlamp=light(this.mast,0xff3e22,12)
    const end=place('Tower',-9,1304,-.92,1.82,-.45).position
    this.terminal=light(end.clone().add(new T.Vector3(0,69,.4)),0xff371e,12)
    for(const station of [GOAL,FINISH]){
      for(const a of [-1,1]){
        const post=place('Post',GATE_X+a*(GATE_HALF+.5),station,0,1.12)
        this.lights.push(light(post.position.clone().add(new T.Vector3(0,5.43,.83)),0x9beaff,3))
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
      place('Gantry',x,s,0,1,Math.max(0,Math.min(3,Math.max(c.h(x-20,s),c.h(x+20,s))-c.h(x,s)-1)))
    }
    place('Dish',DISH.x,DISH.s,.42,1,-.68)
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
  }
  reset(){
    for(const pole of this.masts){
      pole.fold=0;pole.mesh.rotation.set(0,pole.angle,0);pole.mesh.updateMatrix()
    }
    this.power.value=0
  }
  step(s:number,t:number,game?:Encounter,dt=0){
    this.fragments.step(game?.player.x??0,s)
    const after=game?.outro??0
    const duel=!!game?.arena
    if(this.currentDuel!==duel){
      this.currentDuel=duel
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
