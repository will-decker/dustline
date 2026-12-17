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
// A broad patch of ground reflects sunlight into the chassis. Sample the
// static field away from the contact patch, never the moving car's shadow.
// The footprint widens as the suspension lifts. Use the same four taps
// for both the open area and the direction of the lit shoulder. This
// keeps the return on a rolling wheel attached to the ground, not the eye.
float groundVisibility(vec3 world,vec3 n,float floorY){
  float span=1.+.21*clamp(world.y-floorY,0.,5.);
  vec3 p=vec3(world.x,floorY+.31,world.z);
  p.xz+=n.xz*span;
  vec3 a=vec3(2.06,0.,.88)*span,b=vec3(1.48,0.,-3.39)*span;
  vec2 facing=.5+.31*vec2(dot(n.xz,vec2(.92,.393)),dot(n.xz,vec2(.4,-.916)));
  return .5*(mix(occludedLight(p-a),occludedLight(p+a),facing.x)+
             mix(occludedLight(p-b),occludedLight(p+b),facing.y));
}
// Receiver-plane PCF. The rotation is a continuous function of atlas
// coordinates, so a moving camera or an export tile never reseeds the disk.
float filteredShade(vec3 world,vec2 slope){
  if (geologicalReady < .5) return 1.;
  vec3 pt=(geologicalVP*vec4(world,1.)).xyz*.5+.5;
  if (any(lessThan(pt,vec3(.0)))||any(greaterThan(pt,vec3(1.))))return 1.;
  vec2 resolution=vec2(textureSize(geologicalDepth,0));
  vec2 cell=pt.xy*resolution,texel=1./resolution;
  // Only compensate for the uphill part of the offset to the nearest
  // texel centre. A constant large depth push detaches contact shadows.
  vec2 residual=(cell-floor(cell)-.5)*texel;
  pt.z-=.000004+min(.000025,.19*max(0.,dot(residual,slope)));
  float farField=smoothstep(16.,83.,distance(world,cameraPosition));
  vec2 radius=texel*mix(vec2(.42,.35),vec2(.93,1.08),farField);
  float phi=dot(cell,vec2(.3696,.2871));
  vec2 basis=vec2(cos(phi),sin(phi));
  float total=texture(geologicalDepth,pt);
  for(int i=0;i<6;i++){
    vec2 o=basis*radius*sqrt((float(i)+.5)/6.);
    total+=texture(geologicalDepth,pt+vec3(o,dot(slope,o)));
    basis=mat2(-.737369,.675490,-.675490,-.737369)*basis;
  }
  return total/7.;
}
float filteredShade(vec3 world){
  // Ground plane projected into the 1478 x 232 m orthographic field.
  return filteredShade(world,vec2(0.,.639));
}
float filteredShade(vec3 world,vec3 normalWS){
  // Project a panel's plane into the same field, limiting the correction
  // on surfaces nearly parallel to the light.
  vec3 n=(geologicalVP*vec4(normalWS,0.)).xyz*vec3(739.,116.,715.);
  vec2 slope=clamp(n.xy*vec2(1478.,232.)/(1430.*max(.23,-n.z)),vec2(-1.8,-.7),vec2(1.8,.7));
  return filteredShade(world,slope);
}`
export class SunAtlas {
  view=new T.OrthographicCamera(-739,739,136,-96,10,1440)
  target:T.WebGLRenderTarget
  uniform:{geologicalReady:{value:number},geologicalVP:{value:T.Matrix4},geologicalDepth:{value:T.DepthTexture}}
  constructor(renderer:T.WebGLRenderer){
    const w=Math.min(8192,renderer.capabilities.maxTextureSize),h=Math.round(w/4)
    const depth=new T.DepthTexture(w,h)
    depth.compareFunction=T.LessEqualCompare;depth.magFilter=depth.minFilter=T.LinearFilter
    // Eight bits would quantize the blocker estimate in 5.6 metre steps.
    const type=renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType
    this.target=new T.WebGLRenderTarget(w,h,{depthTexture:depth,format:T.RedFormat,type})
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
