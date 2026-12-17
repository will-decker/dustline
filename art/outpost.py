"""Hadley 06 relay, route infrastructure and worn basalt outcrops."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from mill import *
from export import export
from mathutils.noise import noise_vector,noise
black=material('Graphite','282931',.33,.63)
rubber=material('Seals','151619',.17,.68)
iron=material('Iron','74767a',.72,.48)
sheet=material('Porcelain','deded7',.17,.43)
signal=material('Safety','fa6018',.23,.45)
brass=material('Kapton','efa13b',.6,.34)
chrome=material('Titanium','bfbfc0',.79,.36)
cell=material('PV cell','293244',.56,.28)
beamL=material('Lamp','a9eeff',.1,.36,3.2)
tail=material('Beacon','ff2707',.08,.32,6.1)
online=material('Relay restoration','83d8ff',.0,.33,1.65)
interior=material('Habitat window','ffe9b3',.0,.43,1.65)
orange=material('Navigation','ff770d',.05,.42,2.1)
collection('Relay Six | truss')
root('Tower')
for z,outer,inner,h,m in [(.05,3.7,2.9,.72,black),(.48,3.4,2.85,.7,sheet),(.92,3.2,2.65,.21,signal),(1.38,3.1,2.51,.74,iron)]:
    ring('Foundation', (0,0,z),outer,inner,h,m,12,Z,.029)
for a in [-1,1]:
    for b in [-1,1]:
        rod('Gantry',(a*2,b*2,1.3),(a*.68,b*.68,9.7),.18,sheet,10)
        rod('Truss',(a*.68,b*.68,9.7),(a*.68,b*.68,33),.104,iron,8)
        rod('Guy',(a*.73,b*.73,21),(a*14,b*13,0),.03,iron,6)
        for j in range(13):
            z=9.65+j*1.79
            x=a*.687;y=b*.687
            mat=signal if j in [2,3,7,8,10,11] else chrome
            if b==1:rod('Lace',(-x,1*a*.687,z),(x,1*a*.687,z+1.8),.046,mat,6)
            else:rod('Lace',(a*.687,.687,z),(a*.687,-.687,z+1.8),.046,mat,6)
        block('Piling',(a*2.27,b*2.27,1.13),(.73,.73,1.92),signal,.083)
    for side in [-1,1]:
        rod('Service mast',(a*3.6,side*2.82,0),(a*3.6,side*2.82,3.8),.068,iron,8)
        block('Floodlight',(a*3.6,side*2.82,3.83),(.71,.35,.48),black,.042)
        block('Flood lens',(a*3.6,side*2.82-.173,3.83),(.593,.091,.317),online,.012)
    block('Power pack',(a*3.711,-.32,1.48),(1.31,2.82,2.86),sheet,.122)
    for j in range(6):
        block('Power pack vent',(a*3.71,-1.771,1.44-j*.13),(1.07,.104,.055),iron,.004)
        block('Online indicator',(a*3.71,-1.741,2.42-j*.102),(.787,.093,.04),online)
    rod('Cable tray',(a*1.97,-2.22,.77),(a*3.61,-1.75,1.77),.122,black)
    # Exposed access ladder.
    rod('Ladder rail',(a*.285,-.82,1.12),(a*.285,-.82,30.8),.052,iron,8)
for j in range(65):
    rod('Ladder rung',(-.28,-.84,1.39+j*.446),(.28,-.84,1.39+j*.446),.032,chrome,6)
for j in range(6):
    z=2+j*1.18
    w=2.0-.178*(z-1.6)
    ring('Tie',(0,0,z),w*1.46,w*1.33,.135,iron,4,Quaternion(Z,.785))
for z in [9.6,17,26,32.96]:
    block('Catwalk',(0,0,z),(2.81,2.81,.32),signal,.062)
    for i in range(12):
        t=TAU*i/12
        rod('Safety rail',(cos(t)*1.43,sin(t)*1.43,z),(cos(t)*1.43,sin(t)*1.43,z+.96),.026,iron,6)
    torus('Rail',(0,0,z+.95),1.43,.035,chrome,12,6)
    block('Mast light',(0,-1.436,z),(1.46,.081,.16),beamL,.008)
cyl('Aerial',(0,0,35.2),.18,5.,iron,12)
for i in range(4):
    cyl('Mast band',(0,0,33.45+i*.962),.218,.358,sheet,12)
cyl('Warning lamp',(0,0,37.88),.23,.59,tail,14)
# A shallow parabolic reflector mounted to an elevating gimbal.
def dish(center,axis,r):
    center=V(center);axis=V(axis).normalized()
    q=Z.rotation_difference(axis)
    rings=[(.08*r,-.026*r),(.38*r,.017*r),(.67*r,.113*r),(r,.28*r),
           (r,.311*r),(.69*r,.158*r),(.41*r,.064*r),(.081*r,.02*r)]
    lathe('High gain',center,rings,sheet,36,axis,True)
    torus('Baffle',center+axis*r*.287,r,.026*r,iron,36,5,axis)
    for k in range(18):
        p=V((cos(k*TAU/18),sin(k*TAU/18),0))
        tube('Spine',[center+q@(p*u+Z*v) for u,v in rings[:4]],.015*r,iron,6)
        if k%6==0:
            rod('Feed stay',center+q@(p*.83*r+Z*.225*r),center+axis*.94*r,.014*r,black,6)
    cyl('Feed',center+axis*.908*r,.087*r,.2*r,brass,10,axis)
    cyl('Mount',center-axis*.08*r,.27*r,.24*r,iron,12,axis)
    rod('Turntable',center-axis*.15*r,(0,0,center.z-.64*r),.19*r,black)
dish((-1.45,-.34,28.27),(-.71,-.65,.487),3.79)
dish((1.21,-.8,19.36),(.81,-.42,.36),2.51)
collection('Reception gate')
root('Post')
block('Foot',(0,0,.28),(1.34,1.87,.91),black,.107)
block('Post',(0,0,2.52),(.81,.87,4.46),sheet,.085)
block('Mark',(0,0,3.74),(.835,.899,1.14),signal,.046)
block('Reflector',(0,-.448,2.027),(.396,.066,2.019),black,.017)
block('Work light',(0,-.488,2.036),(.172,.051,1.82),beamL,.019)
for a in [-1,1]:
    rod('Guard',(a*.477,-.39,.47),(a*.477,-.39,4.88),.061,iron)
    block('Running light',(a*.49,-.163,3.66),(.089,.392,.513),beamL,.019)
    for j in range(4):
        block('Guide vane',(a*.476,.018,1.008+j*.393),(.166,.67,.127),iron,.022)
    if a==1:block('Head',(0,0,4.86),(1.15,1.18,.491),black,.045)
    cyl('Glass',(a*.261,-.606,4.835),.172,.102,beamL,16,Y)
cyl('Mast',(0,0,5.51),.071,1.,iron)
cyl('Pilot',(0,0,6.),.144,.32,orange)
stamp('Number',(0,-.465,3.87),'06',.417,black)
root('Beacon')
cyl('Stake',(0,0,.53),.037,1.49,iron,7)
cyl('Collar',(0,0,.15),.081,.52,black,8)
cyl('Paint',(0,0,.87),.051,.26,signal,8)
block('Reflector',(0,0,1.18),(.134,.086,.48),sheet,.004,seg=1)
block('Amber',(0,-.046,1.22),(.141,.025,.243),orange)
cyl('Cap',(0,0,1.43),.082,.057,black,8)
root('Wayfinder')
block('Blade',(0,0,1.073),(.61,.104,1.778),signal,.022)
for side in [-1,1]:
    rod('Stanchion',(side*.293,0,-.23),(side*.293,0,2.01),.037,iron,8)
for j in range(2):
    for d in [-1,1]:
        block('Guide',(0,-.064,1.015+j*.559+d*.097),(.427,.016,.127),black,0,(0,-d*.463,0))
block('Reflex',(0,-.059,.51),(.55,.019,.106),beamL)
collection('Base infrastructure')
root('Cabin')
hull('Pressure pod',[(-3.5,1.72,.53,3.87,.65),(-3.23,1.978,.34,4.126,.82),(3.23,1.978,.34,4.126,.82),(3.5,1.72,.53,3.87,.65)],sheet,.05)
for j in range(6):
    y=-2.96+j*1.18
    hull('Band',[(y,2.028,.273,4.17,.826),(y+.16,2.028,.273,4.17,.826)],iron if j not in [0,5] else signal,.018)
    for a in [-1,1]:
        block('Jack',(a*1.6,y,.275),(.244,.313,1.41),black,.03)
        cyl('Foot',(a*1.6,y,.01),.412,.117,iron,8)
for a in [-1,1]:
    cyl('Airlock',(0,a*3.58,2.1),1.284,.49,iron,16,Y,.037)
    cyl('Seal',(0,a*3.863,2.1),1.154,.117,black,16,Y)
    cyl('Hatch',(0,a*3.974,2.1),.945,.21,sheet,16,Y)
    for j in range(3):
        y=-1.89+j*1.8
        block('Radiator',(a*2.03,y,2.41),(.151,1.39,.723),black,.063)
        block('Window',(a*2.108,y,2.41),(.027,1.207,.543),interior,.013)
        for b in [-1,1]:
            block('Window rail',(a*2.14,y+b*.43,2.41),(.092,.044,.632),iron,.009)
        for n in range(5):
            block('Vent',(a*2.019,y,1.653-n*.099),(.107,.971,.054),iron,0,(0,.118*a,0))
        for b in [-1,1]:block('Hazard tab',(a*2.037,y+.105*b,3.021),(.084,.111,.227),signal,0,(.39,0,0))
    for j in range(11):
        rod('Ladder',(a*2.183,2.17,j*.326+.529),(a*2.183,2.73,j*.326+.529),.023,iron,8)
    for y in [2.17,2.73]:
        rod('Stile',(a*2.183,y,.45),(a*2.183,y,4.37),.04,iron,8)
        rod('Retainer',(a*2.183,y,4.37),(a*.88,y,4.131),.039,iron,8)
    rod('Conduit',(a*2.041,-3.421,1.023),(a*2.041,3.36,1.023),.073,black)
    for j in [-2.22,1.97]:
        cyl('Junction',(a*2.041,j,1.023),.123,.161,signal,12,Y)
    for z in [.84,1.09]:
        rod('Step',(a*1.255,-4.43,z),(a*1.255,-3.43,z),.049,iron,8)
    rod('Rail',(a*1.257,-4.404,1.03),(a*1.257,-4.404,1.971),.033,signal,8)
    for j in range(5 if a>0 else 0):
        block('Landing',(0,-4.317-j*.275,1.099-j*.212),(2.23,.274,.074),iron,.018)
    for j in range(10):
        q=j*TAU/10
        cyl('Latch',(1.086*cos(q),a*3.949,2.1+1.086*sin(q)),.087,.157,iron,8,Y)
    block('Utility cap',(a*.77,0,4.27),(.415,4.21,.311),iron,.072)
    for j in range(12):
        block('Fin',(a*.77,1.796-j*.331,4.456),(.353,.09,.103),black,.014)
    cyl('Sensor pole',(a*.86,-2.711,4.613),.068,1.66,iron,8)
    cyl('Lamp',(a*.86,-2.711,5.49),.11,.21,online,12)
    block('Roof edge',(a*1.38,-.21,3.919),(.281,5.63,.193),iron,.021,(0,a*.62,0))
    block('Edge light',(a*1.488,-.21,3.995),(.086,5.44,.051),online,.012,(0,a*.62,0))
stamp('Outpost ID',(0,-4.084,2.113),'06',.838,black)
root('Solar')
cyl('Pedestal',(0,0,1.39),.216,3.21,iron,8)
rod('Tracker',(-4.04,0,2.748),(4.04,0,2.748),.104,chrome,8)
a=1.113
for x in [-3.02,-1.005,1.005,3.02]:
    block('Array',(x,-.132,2.867),(1.97,3.83,.108),iron,.029,(a,0,0))
    for j in range(5):
        d=j*.747-1.494
        block('Photocell',(x,-.192+d*cos(a),2.912+d*sin(a)),(1.857,.704,.025),cell,0,(a,0,0))
# Distinct silhouettes at three scales, with angular cleavage and softened corners.
collection('Basalt')
rock=material('Basalt','827e79',.03,.89)
for index in range(9):
    root('Rock'+str(index))
    # Intersect broad tilted fracture planes first, then cut an off-axis fault
    # and chip its edges. Silhouettes stay distinctive in the far index buffer.
    rng=random.Random(501+index)
    big=index<6
    bm=bmesh.new()
    bmesh.ops.create_icosphere(bm,subdivisions=4 if big else 2,radius=1.)
    seed=V([rng.random()*137 for _ in range(3)])
    profile=[(1.17,.86,.94),(1.09,.99,1.16),(1.36,.82,.78),
             (.93,.95,1.26),(1.28,1.03,.86),(1.1,.891,1.01),
             (1.41,.74,.68),(1.25,.981,.85),(1.04,.85,1.21)][index]
    planes=[]
    for axis in [X,-X,Y,-Y,Z,-Z]:
        n=axis+V([rng.uniform(-.39,.39) for _ in range(3)])
        planes.append((n.normalized(),rng.uniform(.68,.905)))
    for k in range(10):
        planes.append((V([rng.uniform(-1,1) for _ in range(3)]).normalized(),rng.uniform(.795,1.111)))
    fault=V([1.,rng.uniform(-.5,.5),rng.uniform(-.44,.26)]).normalized()
    seam=V([rng.uniform(.15,.8),1,rng.uniform(-.36,.46)]).normalized()
    gap=rng.uniform(-.348,.316)
    def fb(p,f):
        return noise(p*f+seed,noise_basis='PERLIN_ORIGINAL')
    def falloff(x):return max(0.,1.-abs(x))
    for vert in bm.verts:
        ray=vert.co.normalized()
        depth=min([1.12]+[d/max(.001,ray.dot(n)) for n,d in planes])
        p=ray*depth
        p+=noise_vector(p*1.6+seed,noise_basis='PERLIN_ORIGINAL')*.068
        a=p.dot(fault)-gap+fb(p,4.8)*.08
        b=p.dot(seam)-.13+fb(p,5.)*.156
        shelf=min(1.,max(0.,a*7.))*[.33,-.17,.12,.226,.304,-.24,.28,.24,-.13][index]
        flake=falloff(a/.173)*(.17 if index%3 else .268)
        chip=falloff(b/.162)*.111
        height=.139*fb(p,2.61)+.091*fb(p,5.42)+.054*fb(p,11.)+.047*fb(p,17.4)
        if not big:height+=.194*fb(p,3.82)
        p*=1.+height-.72*flake-.61*chip
        p.z-=shelf*max(.12,min(1.,p.z+.75))+flake*.23
        for k,scale in enumerate(profile):p[k]*=scale
        vert.co=p
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.normal_update()
    for face in bm.faces:face.smooth=True
    for edge in bm.edges:
        if edge.calc_face_angle(0)>1.052:edge.smooth=False
    geo=bpy.data.meshes.new('Basalt');bm.to_mesh(geo);bm.free();geo.materials.append(rock)
    link('Ejecta',geo,(0,0,0))
export('outpost.glb',0,9,1.2,separate=True)
# Lay out a source scene for inspection after baking mesh assets at their origins.
for i in range(9):bpy.data.objects['Rock'+str(i)].location=(-8+i*2.03,-9,.38)
for name,loc in [('Cabin',(-8,1,0)),('Solar',(10,-1,0)),('Beacon',(1,-7,0)),('Wayfinder',(-2,-7,0)),('Post',(5,-7,0))]:
    bpy.data.objects[name].location=loc
studio();camera('Establishing',(32,-62,17),(0,0,16),36)
save('Hadley.blend')
if '--rocks' in sys.argv:
    for group in bpy.context.scene.collection.children:
        if group.name not in ('Basalt','Studio'): 
            for obj in group.objects:
                if obj.type in ('MESH','FONT','CURVE'):obj.hide_render=True
    scene.render.resolution_x=1520;scene.render.resolution_y=700
    scene.cycles.samples=8
    data=bpy.data.lights.new('Solar','SUN');data.energy=8.4;data.angle=.008
    link('Solar',data,(0,0,37),(-V((1,-.33,.267))).to_track_quat('-Z','Y'))
    camera('Scree inspection',(-2.2,-22,3.616),(-2,-9,.5),34)
    render('.cache/expansion/rocks.png')
