"""Batch by rigid assembly and bake vertex accessibility in the rest pose.
The output is ordinary glTF 2.0. Extra _SURFACE data packs metal/rough/emission/AO.
Repeated assemblies reference one mesh and retain their Blender pivot transforms."""
from pathlib import Path
import sys,json,struct,math
import bpy,numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from time import perf_counter

base=Path(__file__).resolve().parents[1]
C=Matrix.Rotation(-math.pi/2,4,'X');CI=C.inverted()
def to_array(items,prop,n,dtype='f'):
    a=np.empty(len(items)*n,dtype=dtype);items.foreach_get(prop,a)
    return a.reshape(-1,n)
def bake(points,normals,tree,nsamp,dist):
    if not tree or not nsamp:return np.full(len(points),255,dtype='B')
    factors=[]
    rays=[]
    for j in range(nsamp):
        phi=j*2.39996
        u=(j+.5)/nsamp; f=math.sqrt(u)
        rays.append(Vector((f*math.cos(phi),f*math.sin(phi),math.sqrt(1-u))))
    z=Vector((0,0,1))
    for co,no in zip(points,normals):
        no=Vector(no)
        q=z.rotation_difference(no); p=Vector(co)+no*.003
        oc=0
        for v in rays:
            hit=tree.ray_cast(p,q@v,dist)[3]
            if hit is not None:oc+=1-hit/dist
        factors.append(round(255*(1-.91*oc/nsamp)))
    return np.asarray(factors,dtype='B')
def export(path,ride=0,samples=12,reach=.54,separate=False):
    then=perf_counter()
    graph=bpy.context.evaluated_depsgraph_get()
    gltf={'asset':{'version':'2.0','generator':'DUSTLINE / Blender assembly bake'},'scene':0,
          'scenes':[{'nodes':[]}],'nodes':[],'meshes':[],'buffers':[],'bufferViews':[],'accessors':[],
          'materials':[{'name':'Meridian | baked color','pbrMetallicRoughness':{'metallicFactor':.18,'roughnessFactor':.54}}]}
    buf=bytearray()
    def attr(a,kind,typ,norm=False,bounds=False):
        buf.extend(bytes((-len(buf))%4))
        a=np.ascontiguousarray(a)
        v={'buffer':0,'byteOffset':len(buf),'byteLength':a.nbytes,'target':34963 if kind=='SCALAR' else 34962}
        info={'bufferView':len(gltf['bufferViews']),'type':kind,'componentType':typ,'count':len(a)}
        if norm:info['normalized']=True
        if bounds:
            info['min']=a.min(axis=0).tolist();info['max']=a.max(axis=0).tolist()
        gltf['bufferViews'].append(v);gltf['accessors'].append(info);buf.extend(a.tobytes())
        return len(gltf['accessors'])-1
    parts={};all_pos=[];all_tri=[];current=0
    for ob in bpy.context.scene.objects:
        if not ob.get('segment'):continue
        key=ob['instance']
        xform=C@ob.matrix_world@CI
        loc,rot,scale=xform.decompose()
        loc.y-=ride
        node={'name':ob.name,'translation':list(loc),'rotation':[rot.x,rot.y,rot.z,rot.w],'scale':list(scale)}
        gltf['scenes'][0]['nodes'].append(len(gltf['nodes']));gltf['nodes'].append(node)
        if key not in parts:
            pos=[];norm=[];col=[];surface=[];ix=[];count=0
            for child in ob.children:
                if child.type not in {'MESH','FONT','CURVE'}:continue
                obj=child.evaluated_get(graph)
                m=obj.to_mesh()
                if not len(m.polygons):obj.to_mesh_clear();continue
                m.calc_loop_triangles()
                x=C@ob.matrix_world.inverted()@obj.matrix_world
                transform=np.asarray(x,dtype='f')
                vertices=to_array(m.vertices,'co',3)@transform[:3,:3].T+transform[:3,3]
                normal=to_array(m.corner_normals,'vector',3)@np.asarray(x.to_3x3().inverted_safe(),dtype='f')
                normal/=np.maximum(np.linalg.norm(normal,axis=1,keepdims=True),1e-8)
                lookup=to_array(m.loops,'vertex_index',1,'i')[:,0]
                triangles=to_array(m.loop_triangles,'loops',3,'i')
                # Same face material per object. Keep bevel normals split.
                signature=np.column_stack((lookup,np.round(normal*1024).astype('i')))
                _,pick,index=np.unique(signature,axis=0,return_index=True,return_inverse=True)
                index=index.reshape(-1)
                pos.append(vertices[lookup[pick]]);norm.append(normal[pick])
                mat=child.data.materials[0]
                color=np.array(mat.diffuse_color[:3],dtype='f')
                col.append(np.tile(np.rint(255*color).clip(0,255).astype('B'),(len(pick),1)))
                # The first five nonzero emission bytes are surface tags.
                # A single material can shade these differently at eye level.
                lamp=mat.get('glow',0)/8
                if mat.name in {'Powdercoat • signal','Safety','Survey enamel'}:lamp=1/255
                elif key=='Wheel' and mat.name in {'Mesh shoe • oxide','Aramid • carbon'}:lamp=2/255
                elif mat.name in {'Silica weave','Pressure fabric','Thread'}:lamp=3/255
                elif mat.name=='Vacuum gold':lamp=4/255
                elif mat.name.startswith('Honed panel '):lamp=5/255
                surface.append(np.tile(np.rint(255*np.array([mat.metallic,mat.roughness,lamp,1])).astype('B'),(len(pick),1)))
                ix.append(index[triangles]+count);count+=len(pick)
                obj.to_mesh_clear()
            parts[key]=(len(parts),np.concatenate(pos),np.concatenate(norm),np.concatenate(col),np.concatenate(surface),np.concatenate(ix),np.asarray(xform,dtype='f'))
        idx,pp,nn,_,_,ii,_=parts[key]
        node['mesh']=idx
        t=np.asarray(xform,dtype='f')
        if samples and not separate:
            all_pos.append(pp@t[:3,:3].T+t[:3,3]);all_tri.append(current+ii); current+=len(pp)
    tree=BVHTree.FromPolygons(np.concatenate(all_pos).tolist(),np.concatenate(all_tri).tolist(),all_triangles=True) if samples and not separate else None
    for key,(i,pp,nn,cc,ss,ii,t) in parts.items():
        print(key, len(pp),'vertices,',len(ii),'triangles',flush=True)
        if separate:
            # Props occupy independent coordinate systems in the asset library.
            tree=BVHTree.FromPolygons((pp@t[:3,:3].T+t[:3,3]).tolist(),ii.tolist(),all_triangles=True)
        ss[:,3]=bake(pp@t[:3,:3].T+t[:3,3],nn@t[:3,:3].T,tree,samples,reach)
        # glTF alignment requires a four-byte stride for normalized bytes.
        rgba=np.column_stack((cc,np.full(len(pp),255,dtype='B')))
        attributes={'POSITION':attr(pp.astype('<f4'),'VEC3',5126,bounds=True),
            'NORMAL':attr(nn.astype('<f4'),'VEC3',5126),
            'COLOR_0':attr(rgba,'VEC4',5121,True),'_SURFACE':attr(ss,'VEC4',5121,True)}
        small=len(pp)<65536
        indices=attr(ii.reshape(-1).astype('<u2' if small else '<u4'),'SCALAR',5123 if small else 5125)
        gltf['meshes'].append({'name':key,'primitives':[{'attributes':attributes,'indices':indices,'material':0}]})
    buf.extend(bytes((-len(buf))%4))
    gltf['buffers'].append({'byteLength':len(buf)})
    desc=json.dumps(gltf,separators=(',',':')).encode();desc+=b' '*((-len(desc))%4)
    content=struct.pack('<4sIII4s',b'glTF',2,28+len(desc)+len(buf),len(desc),b'JSON')+desc
    content+=struct.pack('<I4s',len(buf),b'BIN\0')+buf
    (base/'public/geo'/path).write_bytes(content)
    print(path,len(content),'bytes,',round(perf_counter()-then,2),'s',flush=True)
if __name__=='__main__':
    bpy.ops.wm.open_mainfile(filepath=str(base/'art/Meridian.blend'))
    export('meridian.glb',.842,14)
