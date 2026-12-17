import * as T from 'three'
export const SUN=new T.Vector3(1,.267,.33).normalize()
// A cached sun-space depth field for the entire static set. Only the high
// resolution local shadow camera follows the buggies each frame.
export const distantShadow=`
uniform highp sampler2DShadow geologicalDepth;
uniform mat4 geologicalVP;
uniform float geologicalReady;
float occludedLight(vec3 world){
  if (geologicalReady < .5) return 1.;
  vec3 pt=(geologicalVP*vec4(world,1.)).xyz*.5+.5;
  if (any(lessThan(pt,vec3(.0)))||any(greaterThan(pt,vec3(1.))))return 1.;
  return texture(geologicalDepth,pt);
}
float filteredShade(vec3 world){
  if (geologicalReady < .5) return 1.;
  vec3 pt=(geologicalVP*vec4(world,1.)).xyz*.5+.5;
  if (any(lessThan(pt,vec3(.0)))||any(greaterThan(pt,vec3(1.))))return 1.;
  vec2 texel=1./vec2(textureSize(geologicalDepth,0));
  vec3 u=vec3(texel*vec2(.484,.238),0.);
  vec3 v=vec3(texel*vec2(-.238,.484),0.);
  return .25*(texture(geologicalDepth,pt+u)+texture(geologicalDepth,pt-u)+
             texture(geologicalDepth,pt+v)+texture(geologicalDepth,pt-v));
}`
export class SunAtlas {
  view=new T.OrthographicCamera(-739,739,136,-96,10,1440)
  target:T.WebGLRenderTarget
  uniform:{geologicalReady:{value:number},geologicalVP:{value:T.Matrix4},geologicalDepth:{value:T.DepthTexture}}
  constructor(renderer:T.WebGLRenderer){
    const w=Math.min(8192,renderer.capabilities.maxTextureSize),h=Math.round(w/4)
    const depth=new T.DepthTexture(w,h)
    depth.compareFunction=T.LessEqualCompare;depth.magFilter=depth.minFilter=T.LinearFilter
    this.target=new T.WebGLRenderTarget(w,h,{depthTexture:depth,format:T.RedFormat})
    // The comparison texture stays sharp. The colour plane stores inverse
    // depth too. One coarser mip estimates distance to a wide sun blocker.
    this.target.texture.generateMipmaps=true
    this.target.texture.minFilter=T.LinearMipMapLinearFilter
    this.uniform={geologicalDepth:{value:depth},geologicalVP:{value:new T.Matrix4()},geologicalReady:{value:0}}
    this.view.position.copy(SUN).multiplyScalar(711).add(new T.Vector3(0,0,-640))
    this.view.lookAt(0,0,-640);this.view.updateMatrixWorld()
    this.uniform.geologicalVP.value.multiplyMatrices(this.view.projectionMatrix,this.view.matrixWorldInverse)
  }
  bake(renderer:T.WebGLRenderer,scene:T.Scene) {
    const cast=new T.Scene(),mat=new T.MeshDepthMaterial({side:T.DoubleSide,depthPacking:T.BasicDepthPacking})
    scene.traverse(obj=>{
      if(!(obj instanceof T.Mesh)||!obj.castShadow || obj.userData.mobile)return
      const mesh=obj instanceof T.InstancedMesh?new T.InstancedMesh(obj.geometry,mat,obj.count):new T.Mesh(obj.geometry,mat)
      if(mesh instanceof T.InstancedMesh && obj instanceof T.InstancedMesh)mesh.instanceMatrix=obj.instanceMatrix
      obj.updateWorldMatrix(true,false)
      mesh.matrix.copy(obj.matrixWorld);mesh.matrixAutoUpdate=false
      cast.add(mesh)
    })
    renderer.setRenderTarget(this.target);renderer.render(cast,this.view);renderer.setRenderTarget(null)
    mat.dispose()
    this.uniform.geologicalReady.value=1
  }
}
