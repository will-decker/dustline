import * as T from 'three'
import { type Course, GRAVITY, randomSequence, smooth } from '../simulation/course'
import { distantShadow, type SunAtlas } from './sun'

const temp=new T.Object3D(), normal=new T.Vector3()
const count=512
class Chip {
  p=new T.Vector3()
  v=new T.Vector3()
  spin=new T.Vector3()
  rotation=new T.Vector3()
  shape=new T.Vector3()
  shade=new T.Color()
  size=0
  born=-10
  last=0
  bounced=false
}

// The small, fractured basalt mesh is shared by all the clods. Only the live
// subset collides with the height field. Build render matrices once per frame,
// even during 120 Hz simulation, replay pre-roll and long seeks.
export class Fragments {
  pool=Array.from({length:count},()=>new Chip())
  mesh:T.InstancedMesh
  index=0
  rng=randomSequence(81001)
  private live:Chip[]=[]
  private dirty=false
  constructor(scene:T.Scene,kit:T.Group,private course:Course,
              private onBounce?:(p:T.Vector3,v:T.Vector3,size:number)=>void,atlas?:SunAtlas){
    const geo=(kit.getObjectByName('Rock7') as T.Mesh).geometry
    const mat=new T.MeshStandardMaterial({color:0x635f5c,roughness:1,flatShading:true})
    if(atlas)mat.onBeforeCompile=s=>{
      // The local directional pass already shadows the moving instances.
      // Keep a clod in the distant dish's umbra outside that camera too.
      Object.assign(s.uniforms,atlas.uniform)
      const pos='varying vec3 clodPosition;\n'
      s.vertexShader=pos+s.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        clodPosition=(instanceMatrix*vec4(transformed,1.)).xyz;
      `)
      s.fragmentShader=distantShadow+pos+s.fragmentShader.replace('#include <aomap_fragment>',`
        #include <aomap_fragment>
        float key=occludedLight(clodPosition+vec3(0.,.083,0.));
        reflectedLight.directDiffuse*=key;
        reflectedLight.directSpecular*=key*.13;
        reflectedLight.indirectSpecular*=.12;
      `)
    }
    const mesh=this.mesh=new T.InstancedMesh(geo,mat,count)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.setColorAt(0,new T.Color())
    mesh.instanceColor!.setUsage(T.DynamicDrawUsage)
    mesh.userData.mobile=true
    mesh.castShadow=mesh.receiveShadow=true
    mesh.frustumCulled=false
    mesh.visible=false;mesh.count=0
    scene.add(mesh)
  }
  clear(){
    this.rng=randomSequence(81001)
    this.index=this.live.length=this.mesh.count=0
    this.dirty=this.mesh.visible=false
    for(const b of this.pool)b.born=-10
  }
  private spawn(p:T.Vector3,t:number,size:number){
    const b=this.pool[this.index++%count],rand=this.rng
    if(b.born<0)this.live.push(b)
    b.born=b.last=t;b.bounced=false;b.size=size
    b.p.copy(p);b.p.y+=size*.62
    // Flaky chips, angular splinters and stockier stones have different
    // silhouettes. Keep the same albedo when the live instance list compacts.
    b.shape.set(.78+rand()*.79,.32+rand()*.73,.51+rand()*.69)
    const shade=.29+rand()*.61
    b.shade.setRGB(shade,shade*.995,shade*.978)
    b.spin.set((rand()-.5)*32,(rand()-.5)*25,(rand()-.5)*41)
    b.rotation.set(rand()*6.28,rand()*6.28,rand()*6.28)
    this.dirty=true
    return b
  }
  kick(p:T.Vector3,t:number,velocity:T.Vector3,shear=0){
    const mass=this.rng()**2
    const b=this.spawn(p,t,.019+(.038+.024*shear)*mass)
    b.v.copy(velocity)
    b.v.y*=1-.31*mass
    b.spin.multiplyScalar(1.28-.65*mass)
  }
  touchdown(p:T.Vector3,t:number,carry:T.Vector3,fan:T.Vector3,across:T.Vector3,power:number,force:number){
    const rand=this.rng,n=Math.floor(force*(1.8+rand()*2.7)+rand())
    for(let i=0;i<n;i++){
      const mass=rand()**2
      const b=this.spawn(p,t,.019+(.021+.029*force)*mass)
      b.p.addScaledVector(across,(rand()-.5)*.19).addScaledVector(fan,.14+.11*rand())
      b.p.y=this.course.h(b.p.x,-b.p.z)+.024+b.size*.62
      b.shape.y*=.79
      const reach=power*(.61+rand()*.54)*(1.-mass*.42)
      b.v.set(carry.x,0,carry.z).multiplyScalar(.17+.38*rand())
        .addScaledVector(fan,reach).addScaledVector(across,reach*(rand()-.5)*.46)
      b.v.y=.3+reach*(.15+.39*rand())
      b.spin.multiplyScalar(1.63-.83*mass)
    }
  }
  spray(p:T.Vector3,t:number,scale:number,carry?:T.Vector3){
    const rand=this.rng
    for(let j=0;j<scale*156;j++){
      const b=this.spawn(p,t,(.014+.106*rand()**2.4)*(carry?.68:1))
      const a=rand()*Math.PI*2,x=Math.cos(a),z=Math.sin(a),rad=.024+.17*rand()
      b.p.x+=x*rad;b.p.z+=z*rad
      const spread=1+rand()*(carry?3.6:5.8)
      b.v.set(x*spread,(carry?.57:1)*(.55+3.35*rand()**1.4),z*spread)
      if(carry){
        const f=.34+rand()*.33
        b.v.x+=carry.x*f;b.v.z+=carry.z*f
      }
    }
  }
  tick(t:number,draw=true){
    if(!this.live.length)return
    this.dirty=true
    for(let i=this.live.length-1;i>=0;i--){
      const b=this.live[i],dt=Math.max(0,t-b.last)
      b.last=t
      b.rotation.addScaledVector(b.spin,dt)
      b.p.addScaledVector(b.v,dt)
      b.p.y-=.5*GRAVITY*dt*dt
      b.v.y-=GRAVITY*dt
      const {x,z}=b.p, floor=this.course.h(x,-z)+.52*b.size
      if(t-b.born>5.6||(b.p.y<=floor&&b.bounced)){
        b.born=-10
        this.live[i]=this.live[this.live.length-1];this.live.pop()
        continue
      }
      if(b.p.y>floor)continue
      b.p.y=floor
      // Reflect in the slope normal. Horizontal momentum survives a glancing
      // skip, while the normal component is lost to compression of the soil.
      normal.set(this.course.h(x-.12,-z)-this.course.h(x+.12,-z),.24,
        this.course.h(x,-z+.12)-this.course.h(x,-z-.12)).normalize()
      const impact=-b.v.dot(normal)
      if(impact<=0)continue
      b.bounced=true
      b.v.addScaledVector(normal,impact*1.59).multiplyScalar(.56)
      b.spin.multiplyScalar(.56)
      if(b.size>.039&&impact>.55)this.onBounce?.(b.p,b.v,b.size)
    }
    if(draw)this.sync()
  }
  sync(){
    if(!this.dirty)return
    this.dirty=false
    const mesh=this.mesh
    let n=0
    for(const b of this.live){
      const age=b.last-b.born
      temp.position.copy(b.p)
      temp.rotation.setFromVector3(b.rotation)
      temp.scale.copy(b.shape).multiplyScalar(b.size*(1-smooth(4.8,5.6,age)))
      temp.updateMatrix()
      mesh.setMatrixAt(n,temp.matrix)
      mesh.setColorAt(n++,b.shade)
    }
    mesh.count=n;mesh.visible=n>0
    if(n)for(const a of [mesh.instanceMatrix,mesh.instanceColor!]){
      a.clearUpdateRanges();a.addUpdateRange(0,n*a.itemSize);a.needsUpdate=true
    }
  }
}
