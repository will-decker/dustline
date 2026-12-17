import * as T from 'three'
import { type Course, GRAVITY, randomSequence, smooth } from '../simulation/course'
import { distantShadow, type SunAtlas } from './sun'

const temp=new T.Object3D(), normal=new T.Vector3()
const count=512

// The rig (including the driver's head) and the camera are posed *after*
// Effects.update. Use their render-time transforms, also in replay and photos.
export const pilotClearance=`
  uniform mat4 helmetFrame;
  float clearPilot(vec3 eye,mat4 lens){
    vec3 head=(lens*(helmetFrame*vec4(0.,.145,-.025,1.))).xyz;
    if(head.z>-.65||eye.z<head.z-.38)return 1.;
    vec2 offset=eye.xy*(-head.z/max(.1,-eye.z))-head.xy;
    return smoothstep(.46,.73,length(offset));
  }`

// Shrink around the instance centre, never about the origin of the scene.
// An angular cap limits larger clods before they reach the near fade. Use
// the same viewing transform in the depth pass so their shadows follow.
const clearance=`
  #include <begin_vertex>
  vec3 eye=(lensView*instanceMatrix[3]).xyz;
  float depth=-eye.z;
  float radius=max(length(instanceMatrix[0].xyz),max(length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz)));
  float centre=1.-smoothstep(.09,.32,length(eye.xy)/max(.1,depth));
  float visible=smoothstep(2.6+centre,4.6+1.6*centre,depth);
  transformed*=visible*clearPilot(eye,lensView)*clamp(.014*depth/max(.001,radius),0.,1.);
`

// The ground asset is a low, partly buried slab. Recentre it on its mass
// and restore volume before tumbling it. Keep the fracture planes, but
// soften their normals towards the edges and expose paler mineral faces.
function basalt(kit:T.Group){
  const source=(kit.getObjectByName('Rock7') as T.Mesh).geometry
  const geo=source.toNonIndexed().center().scale(.83,1.37,.94)
  geo.computeVertexNormals()
  const p=geo.getAttribute('position'),n=geo.getAttribute('normal')
  const color=new T.BufferAttribute(new Float32Array(p.count*3),3)
  const facet=new T.Vector3(),rand=randomSequence(32063)
  for(let i=0;i<p.count;i+=3){
    const shade=.78+.49*rand()
    for(let j=i;j<i+3;j++){
      normal.fromBufferAttribute(p,j).normalize()
      facet.fromBufferAttribute(n,j).lerp(normal,.51).normalize()
      n.setXYZ(j,facet.x,facet.y,facet.z)
      color.setXYZ(j,shade,shade*.99,shade*.97)
    }
  }
  geo.setAttribute('color',color)
  return geo
}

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
  readonly helmetFrame:{value:T.Matrix4}
  constructor(scene:T.Scene,kit:T.Group,private course:Course,
              private onBounce:(p:T.Vector3,v:T.Vector3,size:number,impact:number,slope:T.Vector3)=>void,
              atlas:SunAtlas,gravel:T.Texture){
    const geo=basalt(kit)
    const mat=new T.MeshStandardMaterial({color:0x858486,roughness:.92,vertexColors:true})
    const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
    const lensView={value:new T.Matrix4()}
    const helmetFrame=this.helmetFrame={value:scene.getObjectByName('HelmetRig')!.matrixWorld}
    const guard=pilotClearance+'\nuniform mat4 lensView;\n'
    depth.onBeforeCompile=s=>{
      Object.assign(s.uniforms,{lensView,helmetFrame})
      s.vertexShader=guard+s.vertexShader.replace('#include <begin_vertex>',clearance)
    }
    mat.onBeforeCompile=s=>{
      // The local directional pass already shadows the moving instances.
      // Keep a clod in the distant dish's umbra outside that camera too.
      Object.assign(s.uniforms,atlas.uniform,{lensView,helmetFrame,gravel:{value:gravel}})
      const pos='varying vec3 clodPosition,chip;\n'
      s.vertexShader=guard+pos+s.vertexShader.replace('#include <begin_vertex>',clearance).replace('#include <project_vertex>',`
        #include <project_vertex>
        clodPosition=(instanceMatrix*vec4(transformed,1.)).xyz;
        chip=position;
      `)
      s.fragmentShader=distantShadow+pos+'uniform sampler2D gravel;\n'+s.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 grainUV=chip.xy+chip.z*vec2(.43,-.65);
        float grain=texture2D(gravel,grainUV*.034).r;
        float band=dot(chip,vec3(.53,.81,-.27))+.33*(grain-.6);
        float seam=1.-smoothstep(.012,.048+fwidth(band),abs(band-.21));
        diffuseColor.rgb*=clamp(1.+2.1*(grain-.6)-.31*seam,.42,1.47);
      `).replace('#include <aomap_fragment>',`
        #include <aomap_fragment>
        float key=occludedLight(clodPosition+vec3(0.,.083,0.));
        reflectedLight.directDiffuse*=key;
        reflectedLight.directSpecular*=key*.13;
        reflectedLight.indirectSpecular*=.12;
      `)
    }
    const mesh=this.mesh=new T.InstancedMesh(geo,mat,count)
    mesh.customDepthMaterial=depth
    mesh.onBeforeRender=mesh.onBeforeShadow=(_renderer,_object,camera)=>{lensView.value=camera.matrixWorldInverse}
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
    b.p.copy(p);b.p.y+=size*.78
    b.shape.set(.82+rand()*.38,.76+rand()*.34,.79+rand()*.35)
    const shade=.42+rand()*.47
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
  touchdown(p:T.Vector3,t:number,carry:T.Vector3,fan:T.Vector3,across:T.Vector3,up:T.Vector3,power:number,force:number){
    const rand=this.rng,n=Math.floor(force*(.92+rand()*1.7)+rand())
    for(let i=0;i<n;i++){
      // A few stones caught in a grouser leave the rotating shoulder with
      // more forward momentum. Most of the loose gravel skips low behind it.
      const lifted=force>.56&&rand()<.34
      const mass=lifted?.28+.72*rand()**1.6:rand()**2.4
      const b=this.spawn(p,t,.019+Math.min(.071,.029+.026*force)*mass)
      b.p.addScaledVector(across,(rand()-.5)*.19).addScaledVector(fan,(lifted?.23:.14)+.11*rand())
      b.p.y=this.course.h(b.p.x,-b.p.z)+.018+b.size*.78
      const reach=power*(.68+rand()*.57)*(1.-mass*.42)
      b.v.copy(carry).multiplyScalar(lifted?.81+.17*rand():.26+.41*rand())
        .addScaledVector(fan,reach).addScaledVector(across,reach*(rand()-.5)*.53)
        .addScaledVector(up,(lifted?1.32:.23)+reach*(.16+.44*rand()))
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
      const {x,z}=b.p, floor=this.course.h(x,-z)+.73*b.size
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
      if(b.size>.031&&impact>.48)this.onBounce(b.p,b.v,b.size,impact,normal)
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
