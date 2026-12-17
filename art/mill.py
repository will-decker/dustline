"""Hard surface drafting helpers in metres for the DUSTLINE Blender source files.
All meshes are editable. Repeated fasteners, tires and lamps use linked data."""
import bpy, bmesh, math, os, sys, random
from pathlib import Path
from mathutils import Vector, Matrix, Quaternion, Euler
from math import pi, sin, cos, radians as rad
ROOT=Path(__file__).resolve().parents[1]
TAU=2*pi; V=Vector
X=V((1,0,0));Y=V((0,1,0));Z=V((0,0,1))
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.unit_settings.system='METRIC'
scene.render.engine='CYCLES'
scene.cycles.samples=12
scene.cycles.use_denoising=True
scene.cycles.max_bounces=4
scene.cycles.diffuse_bounces=2
scene.cycles.glossy_bounces=2
scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.render.image_settings.file_format='PNG'
scene.render.film_transparent=False
scene.world=bpy.data.worlds.new('Vacuum')
scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs['Color'].default_value=(.009,.014,.021,1)
scene.world.node_tree.nodes.get('Background').inputs['Strength'].default_value=.44
scene.render.resolution_x=1440;scene.render.resolution_y=936
scene.render.threads_mode='FIXED';scene.render.threads=6
bpy.context.preferences.edit.use_global_undo=False
bpy.context.preferences.filepaths.save_version=0
group=scene.collection
pivot=None
mat_cache={}; lib={}
def linear(c):
    return c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4
def material(name,col,metal=0,rough=.49,emission=0):
    key=(name,col,metal,rough,emission)
    if key in mat_cache:return mat_cache[key]
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    c=tuple(linear(int(col[k:k+2],16)/255.) for k in [0,2,4])+(1.,)
    m.diffuse_color=c
    m.metallic=metal; m.roughness=rough
    shader=m.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value=c
    shader.inputs['Roughness'].default_value=rough
    shader.inputs['Metallic'].default_value=metal
    if emission:
        shader.inputs['Emission Color'].default_value=c
        shader.inputs['Emission Strength'].default_value=emission
    m['glow']=emission
    mat_cache[key]=m
    return m
def collection(name):
    global group
    group=bpy.data.collections.new(name)
    scene.collection.children.link(group)
    return group
def link(name,data,p,rot=None,parent=None):
    ob=bpy.data.objects.new(name,data)
    group.objects.link(ob)
    ob.parent=parent or pivot
    ob.location=V(p)
    if rot is not None:
        if isinstance(rot,(Vector,Quaternion)):
            ob.rotation_mode='QUATERNION'
            ob.rotation_quaternion=rot if isinstance(rot,Quaternion) else Z.rotation_difference(rot.normalized())
        else: ob.rotation_euler=rot
    return ob
def root(name,loc=(0,0,0),rot=None,scale=(1,1,1),instance=None):
    global pivot
    pivot=None
    ob=link(name,None,loc,rot);ob.scale=scale
    ob.empty_display_type='PLAIN_AXES';ob.empty_display_size=.12
    ob['segment']=name;ob['instance']=instance or name
    pivot=ob
    return ob
def setroot(node):
    global pivot
    pivot=node
def mesh(name,pts,faces,m,smooth=False,fix=True):
    geo=bpy.data.meshes.new(name)
    geo.from_pydata(pts,[],faces);geo.materials.append(m)
    if fix:
        bm=bmesh.new();bm.from_mesh(geo)
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
        bm.to_mesh(geo);bm.free()
    if smooth:
        for f in geo.polygons:f.use_smooth=True
    geo.update()
    return geo
def bevel(ob,width,segments=2,limit=.47):
    if width>0:
        mod=ob.modifiers.new('Rolled edge','BEVEL')
        mod.width=width;mod.segments=segments;mod.limit_method='ANGLE';mod.angle_limit=limit;mod.harden_normals=True
        mod.use_clamp_overlap=True
        if width>.002:
            w=ob.modifiers.new('Formed normals','WEIGHTED_NORMAL')
            w.keep_sharp=True;w.weight=65
    return ob
def block(name,p,d,m,b=.0,rot=None,seg=2):
    key=('case',tuple(d),m)
    if key not in lib:
        pts=[(d[0]*x*.5,d[1]*y*.5,d[2]*z*.5) for z in (-1,1) for y in (-1,1) for x in (-1,1)]
        faces=[(0,2,3,1),(4,5,7,6),(0,1,5,4),(1,3,7,5),(3,2,6,7),(2,0,4,6)]
        lib[key]=mesh(name,pts,faces,m,False,False)
    return bevel(link(name,lib[key],p,rot),b,seg)
def beam(name,a,b,width,thick,m,r=.0):
    a=V(a);b=V(b)
    return block(name,(a+b)*.5,(width,thick,(b-a).length),m,r,(b-a))
def lathe(name,p,profile,m,n=32,axis=Z,closed=False,smooth=True,rotation=0):
    """A profile is (radius, local Z)."""
    key=('lathe',tuple(profile),m,n,closed,smooth,rotation)
    if key not in lib:
        pts=[];faces=[]
        for r,z in profile:
            for j in range(n):
                a=TAU*j/n+rotation
                pts.append((r*cos(a),r*sin(a),z))
        N=len(profile)
        for k in range(N if closed else N-1):
            for j in range(n):
                a=k*n+j;b=k*n+(j+1)%n; c=((k+1)%N)*n+j;d=((k+1)%N)*n+(j+1)%n
                faces.append((a,b,d,c))
        if not closed:
            faces.append(tuple(reversed(range(n))))
            faces.append(tuple(range((N-1)*n,N*n)))
        geo=mesh(name,pts,faces,m,smooth)
        if not closed:
            for f in list(geo.polygons)[-2:]:f.use_smooth=False
        lib[key]=geo
    return link(name,lib[key],p,axis)
def cyl(name,p,r,l,m,n=16,axis=Z,b=0):
    return bevel(lathe(name,p,[(r,-l/2),(r,l/2)],m,n,axis,smooth=n>8),b)
def rod(name,a,b,r,m,n=12,edge=0):
    a=V(a);b=V(b)
    return cyl(name,(a+b)*.5,r,(b-a).length,m,n,b-a,edge)
def ring(name,p,outer,inner,l,m,n=32,axis=Z,edge=0):
    return bevel(lathe(name,p,[(outer,-l*.5),(outer,l*.5),(inner,l*.5),(inner,-l*.5)],m,n,axis,True,False),edge)
def torus(name,p,r,t,m,n=32,k=8,axis=Z):
    return lathe(name,p,[(r+cos(i*TAU/k)*t,sin(i*TAU/k)*t) for i in range(k)],m,n,axis,True)
def bulb(name,p,radii,m,n=18,k=9,rot=None):
    key=('bulb',tuple(radii),m,n,k)
    if key not in lib:
        bm=bmesh.new()
        bmesh.ops.create_uvsphere(bm,u_segments=n,v_segments=k,radius=1.)
        for v in bm.verts:
            for i in range(3):v.co[i]*=radii[i]
        geo=bpy.data.meshes.new(name);bm.to_mesh(geo);bm.free();geo.materials.append(m)
        for f in geo.polygons:f.use_smooth=True
        lib[key]=geo
    return link(name,lib[key],(p),rot)
def tube(name,coords,r,m,n=8,loop=False):
    pts=[];faces=[];coords=list(map(V,coords))
    normal=None
    for i,pt in enumerate(coords):
        vec=(coords[(i+1)%len(coords)] if i+1<len(coords) or loop else pt)-(coords[i-1] if i>0 or loop else pt)
        vec.normalize()
        if normal is None:normal=vec.orthogonal().normalized()
        side=vec.cross(normal).normalized();normal=side.cross(vec).normalized()
        for j in range(n):
            a=j*TAU/n;pts.append(pt+(normal*cos(a)+side*sin(a))*r)
    for i in range(len(coords) if loop else len(coords)-1):
        for j in range(n):
            a=i*n+j;b=i*n+(j+1)%n
            faces.append((a,b,(b+n)%len(pts),(a+n)%len(pts)))
    if not loop:
        faces.append(tuple(reversed(range(n))));faces.append(tuple(range(len(pts)-n,len(pts))))
    return link(name,mesh(name,pts,faces,m,True),(0,0,0))
def cable(name,a,b,c,d,r,m,n=6,steps=10):
    a,b,c,d=map(V,(a,b,c,d))
    return tube(name,[a*(1-t)**3+b*3*t*(1-t)**2+c*3*t*t*(1-t)+d*t**3 for t in [j/steps for j in range(steps+1)]],r,m,n)
def hull(name,stations,m,edge=.012):
    # Transverse octagonal stations, listed fore/aft, width, bottom, top, chamfer.
    pts=[];faces=[]
    for i,(y,w,lo,hi,ch) in enumerate(stations):
        for x,z in [(-w+ch,lo),(w-ch,lo),(w,lo+ch),(w,hi-ch),(w-ch,hi),(-w+ch,hi),(-w,hi-ch),(-w,lo+ch)]:pts.append((x,y,z))
        if i:
            for j in range(8):
                a=(i-1)*8+j;b=(i-1)*8+(j+1)%8
                faces.append((a,b,b+8,a+8))
    faces.append(tuple(range(8)));faces.append(tuple(range(len(pts)-8,len(pts))))
    return bevel(link(name,mesh(name,pts,faces,m),(0,0,0)),edge)
def stamp(name,p,text,height,m,norm=-Y,up=Z,space=1.0):
    data=bpy.data.curves.new(name,'FONT'); data.body=text;data.align_x='CENTER';data.align_y='CENTER'
    data.size=height*1.37;data.resolution_u=3;data.space_character=space;data.materials.append(m)
    normal=V(norm).normalized();u=V(up).cross(normal).normalized();v=normal.cross(u)
    return link(name,data,p,Matrix((u,v,normal)).transposed().to_quaternion())
def area(name,loc,power,size,target,tint=(1.,.94,.85),h=None):
    data=bpy.data.lights.new(name,'AREA');data.energy=power;data.color=tint;data.shape='RECTANGLE';data.size=size;data.size_y=h or size
    return link(name,data,loc,(V(target)-V(loc)).to_track_quat('-Z','Y'))
def camera(name,loc,target,lens):
    data=bpy.data.cameras.new(name);data.lens=lens;data.clip_start=.01;data.clip_end=1200
    ob=link(name,data,loc,(V(target)-V(loc)).to_track_quat('-Z','Y'));scene.camera=ob
    return ob
def studio():
    setroot(None);collection('Studio | inspection only')
    area('Sun card',(4,-2.5,5.3),720,3.1,(0,0,.92),h=1.7)
    area('Edge strip',(-3,4,3.7),1050,4,(0,0,.79),(.76,.83,1.),.92)
    area('Soft fill',(-3.5,-3,1.9),138,3,(0,0,.76),(.88,.95,1.))
    area('Overhead',(0,1,6.2),270,3,(0,0,.92))
    block('Studio sweep',(0,0,-.052),(75,75,.1),material('Floor','363a3e',.18,.8))
    camera('Three quarter',(4.45,-6.72,3.05),(0,-.03,1.17),49)
def save(name):
    for area_ in bpy.context.screen.areas:
        if area_.type=='VIEW_3D':
            sp=area_.spaces.active
            sp.region_3d.view_perspective='CAMERA'
            sp.overlay.show_overlays=False
            sp.shading.color_type='MATERIAL';sp.shading.light='STUDIO';sp.shading.show_cavity=True
    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art'/name),compress=True)
def render(path):
    scene.render.filepath=str(ROOT/path)
    bpy.ops.render.render(write_still=True)
