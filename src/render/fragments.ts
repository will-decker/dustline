import * as T from 'three'
import { type Course, GRAVITY, randomSequence,STEP,smooth } from '../simulation/course'

const temp=new T.Object3D()
class Chip {
  p=new T.Vector3()
  v=new T.Vector3()
  spin=new T.Vector3()
  size=0
  born=-10
  bounced=false
}
const count=182
// The finest grains are GPU point sprites. Larger shards use actual basalt
// geometry and cast their own shadows as they jump and bounce in lunar gravity.
export class Fragments {
  pool=Array.from({length:count},()=>new Chip())
  mesh:T.InstancedMesh
  index=0
  rng=randomSequence(81001)
  constructor(scene:T.Scene,kit:T.Group,private course:Course){
    const geo=(kit.getObjectByName('Rock7') as T.Mesh).geometry
    const mat=new T.MeshStandardMaterial({color:0x626163,roughness:.92})
    const mesh=this.mesh=new T.InstancedMesh(geo,mat,count)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.userData.mobile=true
    mesh.castShadow=mesh.receiveShadow=true
    mesh.frustumCulled=false
    mesh.visible=false
    const color=new T.Color()
    for(let i=0;i<count;i++){
      const v=.23+.9*this.rng()
      mesh.setColorAt(i,color.setRGB(v,v*.985,v*.971))
    }
    scene.add(mesh)
  }
  clear(){
    this.rng=randomSequence(81001)
    this.index=0;this.mesh.visible=false
    for(const b of this.pool)b.born=-10
  }
  spray(p:T.Vector3,t:number,scale:number,carry?:T.Vector3){
    const rng=this.rng
    for(let j=0;j<scale*145;j++){
      const b=this.pool[this.index++%count]
      b.born=t
      const a=rng()*2*Math.PI, rad=.014+.25*rng()
      b.bounced=false
      b.p.set(p.x+rad*Math.cos(a),p.y+.049,p.z+rad*Math.sin(a))
      b.size=(.012+.087*rng()**2)*(carry?.73:1)
      const spread=1.2+rng()*4.6
      b.v.set(Math.cos(a)*spread-.78,(carry?.37:1)*(.54+3.8*rng()**1.34),Math.sin(a)*spread)
      if(carry)b.v.addScaledVector(carry,.38+rng()*.29)
      b.spin.set(rng()*18,rng()*16,rng()*23)
    }
    this.mesh.visible=true
  }
  tick(t:number){
    if(!this.mesh.visible)return
    let n=0
    for(const b of this.pool){
      const life=t-b.born
      if(life>2.7)continue
      b.v.y-=GRAVITY*STEP
      b.p.addScaledVector(b.v,STEP)
      const floor=this.course.h(b.p.x,-b.p.z)+.4*b.size
      if(b.p.y<floor){
        if(b.bounced||b.v.y>0){b.born=-10;continue}
        b.bounced=true
        b.v.multiplyScalar(.36);b.v.y*=-1
        b.p.y=floor
      }
      temp.position.copy(b.p)
      temp.rotation.set(life*b.spin.x,life*b.spin.y,life*b.spin.z)
      temp.scale.set(1,.73,1).multiplyScalar(b.size*(1-smooth(2.1,2.7,life)))
      temp.updateMatrix()
      this.mesh.setMatrixAt(n++,temp.matrix)
    }
    this.mesh.count=n;this.mesh.visible=n>0;this.mesh.instanceMatrix.needsUpdate=true
  }
}
