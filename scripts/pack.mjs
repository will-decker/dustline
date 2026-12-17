// Offline compression for the application-specific GLBs exported from Blender.
// Vertex, color and pivot data stay bit-exact. A second, coarser index stream
// reuses the original vertices for boulders on the far side of the valley.
import {MeshoptEncoder as encoder,MeshoptDecoder as decoder,MeshoptSimplifier as simplify} from 'meshoptimizer'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {strict as check} from 'node:assert'
const ext='EXT_meshopt_compression'
const padded=v=>(v+3)&~3
await Promise.all([encoder.ready,decoder.ready,simplify.ready])
await mkdir('.cache/source',{recursive:true})
for(const name of ['outpost','meridian','interceptor','deepspace']){
  const file='public/geo/'+name+'.glb'
  const input=await readFile(file)
  const end=20+input.readUInt32LE(12)
  const doc=JSON.parse(input.toString('utf8',20,end))
  if(doc.extensionsRequired?.includes(ext)){
    console.log(name,'already packed');continue
  }
  check.equal(doc.asset.generator,'DUSTLINE / Blender assembly bake')
  await writeFile('.cache/source/'+name+'.glb',input)
  const buffers=doc.bufferViews.map(v=>input.subarray(end+8+v.byteOffset,end+8+v.byteOffset+v.byteLength))
  let uncompressed=doc.buffers[0].byteLength
  for(const mesh of doc.meshes.slice()){
    if(!/^Rock[0-5]$/.test(mesh.name))continue
    const prim=mesh.primitives[0]
    const pos=buffers[prim.attributes.POSITION],idx=buffers[prim.indices]
    const verts=new Float32Array(pos.buffer,pos.byteOffset,pos.byteLength/4)
    const indices=new Uint16Array(idx.buffer,idx.byteOffset,idx.byteLength/2)
    const [lod]=simplify.simplify(Uint32Array.from(indices),verts,3,495,.074,['Permissive'])
    const raw=Buffer.from(Uint16Array.from(lod).buffer)
    const k=doc.accessors.length
    buffers.push(raw)
    doc.bufferViews.push({buffer:0,byteOffset:uncompressed,byteLength:raw.byteLength,target:34963})
    uncompressed+=padded(raw.byteLength)
    doc.accessors.push({bufferView:k,type:'SCALAR',componentType:5123,count:lod.length})
    const proxy=mesh.name.replace('Rock','Scree')
    doc.scenes[0].nodes.push(doc.nodes.length)
    doc.nodes.push({name:proxy,mesh:doc.meshes.length})
    doc.meshes.push({name:proxy,primitives:[{...prim,indices:k}]})
    console.log(proxy,Math.round(lod.length/3),'triangles')
  }
  const blocks=[]
  let offset=0
  for(const accessor of doc.accessors){
    const view=doc.bufferViews[accessor.bufferView],raw=buffers[accessor.bufferView]
    check.equal(view.buffer,0)
    const {count}=accessor
    const stride=raw.byteLength/count
    const mode=accessor.type==='SCALAR'?'INDICES':'ATTRIBUTES'
    const data=encoder.encodeGltfBuffer(raw,count,stride,mode,0)
    const decoded=new Uint8Array(raw.byteLength)
    decoder.decodeGltfBuffer(decoded,count,stride,data,mode)
    check.ok(raw.equals(decoded),'Compression must be lossless')
    view.buffer=1
    view.extensions={[ext]:{buffer:0,byteOffset:offset,byteLength:data.byteLength,byteStride:stride,count,mode}}
    blocks.push(data,Buffer.alloc(padded(data.byteLength)-data.byteLength))
    offset+=padded(data.byteLength)
  }
  doc.buffers=[{byteLength:offset},{byteLength:uncompressed,extensions:{[ext]:{fallback:true}}}]
  doc.extensionsUsed=[ext];doc.extensionsRequired=[ext]
  const json=Buffer.from(JSON.stringify(doc))
  const size=padded(json.byteLength)
  const header=Buffer.alloc(20+size+8,32)
  for(const [i,n] of [0x46546c67,2,header.byteLength+offset,size,0x4e4f534a].entries())header.writeUInt32LE(n,i*4)
  json.copy(header,20)
  header.writeUInt32LE(offset,20+size)
  header.writeUInt32LE(0x004e4942,24+size)
  console.log(name,input.length,'→',header.byteLength+offset)
  await writeFile(file,Buffer.concat([header,...blocks]))
}
