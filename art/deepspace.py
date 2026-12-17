"""GDS-4, a stricken deep-space receiving array. Local +Y is up the course.
Each mesh group has one draw call in the game. All setbacks are in metres."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from mill import *
from export import export

white=material('Baked ceramic','cdcac0',.28,.53)
cream=material('Zircon','e1dfd6',.16,.4)
black=material('Pitch','24252a',.48,.55)
soot=material('Flex','15161a',.07,.76)
mag=material('AlMg plate','888984',.65,.48)
alum=material('Drawn aluminium','b8b9b8',.72,.4)
steel=material('Cold rolled steel','63656a',.79,.42)
gun=material('Titanium oxide','484949',.41,.64)
amber=material('Survey enamel','f45d16',.24,.48)
gold=material('Foil','cd9342',.74,.41)
tail=material('Hold light','ff320a',.1,.25,3.4)
lamp=material('Working lamp','a5ecff',.04,.31,3.5)
tiles=[material('Honed panel '+str(i),rgb,.22,.51-.023*i) for i,rgb in enumerate(['d5d3cf','aaa9a9','bcb9b2','cfcec9','a6a5a0','e0dbcf'])]
rng=random.Random(481913)
D=34;N=40
center=V((0,0,14))
normal=V((-.39,-.648,.654)).normalized()
u=V((.857,-.515,0)).normalized()
v=normal.cross(u).normalized()
def disc(a,r,h=0):
    return center+(u*cos(a)+v*sin(a))*r+normal*(r*r*.0077+h)
def dish():
    collection('Deep Space 04 | segmented collecting surface')
    root('Dish')
    # A torn porcelain skin. Adjacent panels have visible expansion joints,
    # leaving openings where the nested tension frame has failed.
    reject={5:5,6:3,7:4,8:6,13:8,21:4,22:3,23:5,24:4,31:7,32:6,33:7,38:8}
    rings=[3.1,5.6,8.2,11.6,15.4,19.,22.3,25.8,29.59,34.]
    for k in range(N):
        a=k*TAU/N;b=(k+1)*TAU/N
        lim=reject.get(k,9)
        for j,(r1,r2) in enumerate(zip(rings,rings[1:])):
            if j>=lim or (k,j) in {(2,5),(3,4),(11,7),(17,7),(26,5),(27,5),(12,2),(28,8),(36,7)}:continue
            l=r1+.041;h=r2-.041;t=rng.uniform(-.046,.046)
            z=rng.uniform(-.114,.088)
            if lim==j+1 and lim<9:z+=rng.uniform(-1.15,1.66)
            pts=[]
            for y in (0,1):
                for x in range(3):
                    angle=a+.026/l+(b-a-.052/l)*x*.5
                    pts.append(disc(angle,l if not y else h,t+z*y*(.31+.69*x*.5)))
            pts+=[p-normal*.074 for p in pts]
            cells=[(0,1,4,3),(1,2,5,4),(6,9,10,7),(7,10,11,8),(0,6,7,1),(1,7,8,2),
                   (3,4,10,9),(4,5,11,10),(0,3,9,6),(2,8,11,5)]
            mat=tiles[rng.randrange(len(tiles))]
            if k in (5,8,21,22,33,31) and j==lim-1:mat=steel
            if k in (3,4,18,19,27) and j==8:mat=amber
            link('Petal %02d . %02d'%(k,j),mesh('Pressed segment',pts,cells,mat),(0,0,0))
            # The array code occupies two separate curved petals. Stencil
            # normals follow each face. Offset the ink past the centre crown.
            if k==19 and j in (6,7):
                n=(pts[3]-pts[0]).cross(pts[2]-pts[0]).normalized()
                stamp('Array number',pts[1].lerp(pts[4],.51)+.081*n,'4' if j==6 else '0',2.58,black,n,v)
            if k in (19,20,21) and j in (4,5,6,7):
                for corner in [0,2]:
                    p=pts[corner].lerp(pts[1],.13).lerp(pts[4],.057)
                    cyl('Catch plate',p,.073,.074,mag,6,normal)
            if k in (16,18,20,24,25,35) and j in (3,6):
                rod('Bridged expansion joint',pts[1]+normal*.055,pts[4]+normal*.044,.035,steel,6)
    salvage(rings,reject)
    collection('04 | Tension trusses and split rim')
    for k in range(N):
        a=k*TAU/N;b=(k+1)*TAU/N
        count=7 if k in (7,22,23) else 9
        rail=[disc(a,r,-.14) for r in rings[:count+1]]
        tube('Radial T',rail,.125,steel,6)
        keel=[disc(a,r,-.9-.86*sin(r*.088)) for r in rings[:count+1]]
        tube('Radial longeron',keel,.11,alum,6)
        for j in range(count):
            rod('Web',rail[j] if j%2 else keel[j],keel[j+1] if j%2 else rail[j+1],.062,mag,5)
            if j in [2,5,8]:rod('Radial strut',rail[j],keel[j],.073,alum,5)
        for j,r in enumerate([8.22,15.5,22.32,29.62,34]):
            if k in (6,7,21,22,23) and j>2:continue
            rr=.28 if r==34 else .078
            rod('Ring frame',disc(a,r,-.33),disc(b,r,-.33),rr,mag if r<34 else white,8)
            if r>29:
                rod('Truss stay',disc(a,r,-.31),disc(b,r-3.5,-1.42),.064,steel,5)
        if k%5==0:
            rod('Lamp base',disc(a,34,-.3),disc(a,34,.81),.124,black)
            cyl('Lamp cap',disc(a,34,.88),.143,.264,tail,8,normal)
        if k in (5,7,21,22,31,33):
            p=disc(a,27,-.76);e=p+V((rng.uniform(-4,4),rng.uniform(-2,2),-rng.uniform(5,13)))
            cable('Ruptured harness',p,p-Z*3+u*1.7,e+u*.78+Z*2.3,e,.069,soot)
    # Feed carriage and cantilevered support rods.
    collection('04 | Focal carriage')
    feed=center+normal*29.53+u*1.31-v*.57
    for i in range(4):
        angle=TAU*(i+.2)/4
        cr=disc(angle,27,.18)
        rod('Conduit',cr,feed,.077,steel,7)
        for j in (-1,1):
            t=disc(angle+.063*j,27,.026)
            rod('Feed leg',t,feed+u*.54*j,.156,white,8)
            rod('Cross member',t.lerp(feed,.22),cr.lerp(feed,.33),.061,steel,6)
            rod('Stabilizer',disc(angle+j*.213,31),feed-normal*.56,.051,black,6)
        for j in range(3):
            p=cr.lerp(feed,.21+j*.23)
            cyl('Red band',p,.19,.62,amber,10,feed-cr)
    for z,r,h,m in [(0,1.41,2.42,black),(.15,1.48,.92,gold),(1.14,1.59,.164,alum),
          (1.6,1.12,.94,amber),(2.21,.42,.44,alum),(-1.67,.83,.82,steel),(-2.13,1.126,.096,black)]:
        cyl('Feed hub',feed+normal*z,r,h,m,20,normal,.037)
    for j in range(7):
        ring('Polarizer',feed+normal*(-1.45-j*.087),.94,.65,.038,alum,18,normal)
    for j in range(12):
        a=j*TAU/12
        shaft=u*cos(a)+v*sin(a)
        rod('Fitting',feed-normal*1.11+shaft*1.417,feed+normal*1.13+shaft*1.417,.063,mag,6)
        rod('Hub stay',disc(a,3,-.23),disc(a,7.98,-2.12),.197,steel,7)
    cyl('Antenna head',center-normal*.81,3.456,2.18,black,32,normal)
    ring('Azimuth shell',center+normal*.5,3.62,2.8,.57,white,48,normal)
    # Corrugated inner throat, reflectors, roller tracks and EVA tie-downs.
    for r1,r2,h,w,m in [(3.83,3.54,.47,.15,black),(3.36,3.22,.782,.047,steel),
                         (2.81,2.59,.692,.27,alum),(2.45,2.32,.489,.287,gold),
                         (1.94,1.82,.322,.211,steel),(1.58,1.26,.326,.082,soot)]:
        ring('Feed collar',center+normal*h,r1,r2,w,m,40,normal)
    cyl('Waveguide throat',center+normal*.37,1.15,.369,steel,24,normal)
    for j in range(4):
        ring('Feed lip',center+normal*(.51+j*.09),1.14-j*.09,.874-j*.083,.048,alum,24,normal)
    for j in range(32):
        a=j*TAU/32
        t=u*cos(a)+v*sin(a)
        cyl('Captive fastener',center+normal*.81+t*3.023,.081,.095,gun,6,normal)
        if j%2==0:
            rod('Radial lock',center+normal*.448+t*1.21,center+normal*.708+t*2.58,.063,mag,6)
            rod('Limits',center+normal*.791+t*3.33,center+normal*.659+t*3.71,.052,amber if j%8==0 else gun,6)
    for side in [-1,1]:
        p=center+u*side*3.28+normal*.85
        cable('Service arc',p,p+normal*1.12,p-u*side*2.42+normal*1.04,p-u*side*2.41,.088,soot,7,14)
    # Fixed torn-off plinth with bearings, service ladder, and damaged yoke.
    collection('04 | Slewing ring and carriage')
    for z,r,h,m in [(-.3,8.,1.8,gun),(1.39,7.6,2.26,white),(2.48,7.83,.315,amber),
                    (2.92,7.13,.61,black),(3.23,6.3,.36,alum),(4.2,4.3,1.34,mag)]:
        cyl('Bearing',(0,0,z),r,h,m,32,Z,.078)
    for k in range(22):
        a=TAU*k/22
        cyl('Tie bar',(7.55*cos(a),7.55*sin(a),1.6),.176,2.38,steel,8)
        cyl('Bearing lock',(7.16*cos(a),7.16*sin(a),2.79),.197,.36,black,6)
    for sign in (-1,1):
        p=sign*u*4.99+Z*4
        t=center+sign*u*4.88-normal*4.34
        for j in (-1,1):
            foot=p+V((0,j*2.228,0))
            beam('Yoke',foot,t,1.735,1.346,cream,.107)
            rod('Drive rod',foot+u*.99*sign,t+u*.99*sign,.167,steel)
            rod('Drum',foot+u*.99*sign,foot.lerp(t,.47)+u*.99*sign,.31,amber)
        cyl('Elevation axis',t,1.884,2.84,mag,20,u,.09)
        cyl('Bearing cap',t+u*1.48*sign,1.327,.179,black,16,u)
        rod('Elevation shaft',t,t-sign*u*4.9,1.26,steel)
        rod('Ladder stile',(sign*.334,-7.81,.16),(sign*.334,-7.81,3.9),.04,alum,6)
    for j in range(10):rod('Tread',(-.35,-7.81,.26+j*.332),(.35,-7.81,.26+j*.332),.04,steel,6)
    for j in range(5):
        cable('Feed cable bundle',(-.7+j*.195,-6.4,3.2),(-1+j*.3,-7.36,7),(-.2+j*.244,3.11,7.45),(1.3+j*.21,1.77,10.71),.097,black)
    block('Identifier',(3.22,-6.881,1.447),(3.01,.19,1.25),black,.067,(0,0,.447))
    stamp('Asset ID',(3.278,-7.015,1.45),'DS   04',.49,white,(.433,-.899,0))


def salvage(rings,reject):
    # Torn thermal screens hung between broken rib ends. Preserve the open
    # silhouette against the sky. Each exposed edge is a separate bent strip.
    collection('04 | Sheared reflector edges')
    damage=random.Random(941)
    for k,ratio in [(5,.61),(6,.48),(8,.75),(21,.32),(22,.81),(23,.41),(24,.68),(32,.43),(33,.33)]:
        a=k*TAU/N
        start=rings[reject[k]]-.24
        reach=min(11.,34-start)*ratio
        n=13;last=None;h=damage.uniform(.73,1.8)
        for j in range(n+1):
            f=j/n
            end=reach*(.92-.25*f+.12*sin(j*1.7)+damage.uniform(-.21,.21))
            b=a+TAU/N*(.018+.964*f)
            row=[disc(b,start+t*end,.06+h*(t**2)*(.44+f*.79)+.13*t*sin(31*f)) for t in [0,.36,.86,1]]
            if last and j not in (3,11):
                pts=last+row
                pts+=[p-.039*normal for p in pts]
                faces=[(0,4,12,8),(3,7,15,11)]
                for d in range(3):
                    faces.extend([(d,d+1,d+5,d+4),(d+8,d+12,d+13,d+9),(d,d+8,d+9,d+1),(d+4,d+5,d+13,d+12)])
                layer=gold if k in (6,23) and j%4 else tiles[2] if j%4 else mag
                link('Buckled foil',mesh('Fracture',pts,faces,layer),(0,0,0))
            last=row
        # Exposed woven metal backing across a subset of failed sectors.
        if k in (5,8,21,22,24,32):
            for j in range(12):
                r=start+reach*.58+(j+1)*.187
                if r>33:break
                rod('Mesh thread',disc(a,r,-.28),disc(a+TAU/N,r,-.58+.16*sin(j*.44)),.021,alum,4)
            for j in range(1,11):
                b=a+TAU/N*j/11.
                rod('Mesh warp',disc(b,start,-.19),disc(b,min(33.,start+reach+.94),-.67),.02,gun,4)
    # A narrow access ladder runs up the broken array from the low rim.
    collection('04 | Service spine')
    a=TAU*25.35/N
    axis=(v*cos(a)-u*sin(a)).normalized()
    def ladder(r,side=0,height=0):
        return disc(a,r,.233+height)+axis*side
    for s in [-1,1]:
        tube('Spine rail',[ladder(t,s*.53) for t in range(4,34)],.065,steel,7)
        tube('Hand rail',[ladder(t,s*.54,.784) for t in range(5,32)],.038,gold if s>0 else white,6)
        for j in range(10):
            x=5+j*2.85
            rod('Upright',ladder(x,s*.54,-.26),ladder(x,s*.54,.8),.049,steel,6)
        for j in range(3):
            tube('Waveguide',[ladder(r,s*(.661+.164*j),-.12) for r in range(4,30)],.073,soot if j%2 else mag,6)
    for j in range(58):
        x=4+j*.49
        rod('Cross step',ladder(x,-.54),ladder(x,.54),.053,amber if j%10==1 else alum,6)
    for k in (16,19,20,23,24,31):
        a=k*TAU/N
        p=disc(a,28,.04);t=disc(a+.021*(k%4+1),20,.34)
        cable('Slack line',p,p+normal*2.75-Z*2.4,t+normal*2.02-Z*2.4,t,.056,soot,6,16)

def buildings():
    collection('Transmission galleries')
    root('Gantry',(80,-46,0))
    for y in (-1.36,1.36):
        for z in (9.19,12.65):
            beam('Box truss',(-24,y,z),(24,y,z),.342,.352,steel,.021)
        for k in range(20):
            x=-24+k*2.4
            beam('Lattice',(x,y,9.23+3.39*(k%2)),(x+2.4,y,12.62-3.39*(k%2)),.168,.162,white if k%4 else amber)
            beam('Stay',(x,y,9.23),(x,y,12.62),.094,.102,steel)
        for sign in (-1,1):
            x=sign*20
            beam('Compression column',(x,y,-4),(x,y,13.34),.69,.674,white,.031)
            beam('Brace',(x,y,4.2),(x-sign*5,y,9.22),.413,.417,steel,.026)
            block('Safety band',(x,y,4),(.74,.708,1.72),amber)
            for j in (1,2,3):
                block('Edge band',(x,y,5+j*.33),(.728,.702,.16),black)
            for z in (3,6,8,13):
                block('Joint cover',(x,y,z),(.94,.88,.28),mag)
            block('Cap lamp housing',(x,y,13.54),(.927,.831,.499),black,.069)
            cyl('Cap lens',(x,y,13.963),.231,.36,tail,10)
    for i in range(4):
        y=(i-1.5)*.532
        rod('Hot feed',(-24,y,10.72),(24,y,10.72),.236,steel if i%2 else gold)
        for k in range(10):
            cyl('Brace',(-22+4.8*k,y,10.72),.284,.204,black,10,X)
    for x in (-20,20):
        block('Leg',(x,0,.071),(3.3,4.4,3.25),gun,.19)
        for j in range(7):
            beam('Lace',(x,-1.36,1+j*1.6),(x,1.36,2.6+j*1.6),.188,.182,steel)
        block('Switchgear',(x,0,10.887),(6.5,3.55,3.142),white,.163)
        for i in range(8):block('Vent',(x,-1.829,10.52+i*.144),(3.7,.135,.074),black)
    cable('Slack line',(-20,-1.2,9.1),(-11,-1.1,6.4),(9,-1.1,7.7),(20,-1.2,9.1),.047,soot,steps=24)
    for x in (-17,-10,10,17):
        block('Lamp shade',(x,-1.21,8.94),(1.6,.645,.482),black,.077)
        block('Lamp',(x,-1.556,8.91),(1.238,.055,.172),lamp)
    block('Crossing sign',(0,-1.62,10.92),(10.16,.23,2.719),black,.06)
    block('Mark',(-3.736,-1.744,10.878),(2.54,.029,2.534),amber)
    stamp('Station code',(-3.73,-1.77,10.944),'04',1.033,black)
    stamp('Clearance',(.855,-1.782,11.241),'H A D L E Y',.746,white)
    stamp('Symbol',(.656,-1.782,10.262),'TRANSFER   /   07 M',.338,white)
    root('Wreck',(72,-10,0))
    # Dust-covered storage modules from the failed elevation drive.
    for i,(r,l,y,m) in enumerate([(2.58,5.22,0,white),(2.323,6.46,0,mag),(1.842,6.97,0,black),(1.547,7.54,0,steel)]):
        cyl('Accumulator',(0,y,1.24),r,l,m,26,Y,.057)
    for j in (-1,1):
        for k in (0,1,2):
            ring('Retainer',(0,j*(1.82+k*.316),1.24),2.724,2.51,.207 if k!=2 else .4,amber if k==0 else mag if k==2 else steel,24,Y)
        for k in range(12):
            b=k*TAU/12
            rod('Duct',(cos(b)*1.17,j*3.806,1.24+sin(b)*1.17),(cos(b)*1.41,j*3.822,1.24+sin(b)*1.41),.094,gun,6)
        cyl('Drum',(0,j*3.872,1.24),.83,.44,black,18,Y,.038)
        # Exposed drive sockets, the sheared rotor and thermal folds.
        def end(x,z,depth):
            return V((x,j*depth,1.24+z))
        for outer,inner,y,m in [(2.258,2.148,3.246,gun),(1.884,1.8,3.48,steel),(1.614,1.47,3.75,gold),
                                  (1.041,.97,3.803,gun),(.837,.7,4.088,alum),(.529,.417,4.102,mag)]:
            ring('Drive flange',end(0,0,y),outer,inner,.126,m,24,Y)
        cyl('Socket key',end(0,0,4.108),.268,.17,gun,6,Y)
        for k in range(18):
            a=k*TAU/18;x=cos(a);z=sin(a)
            cyl('Barrel lock',end(x*2.05,z*2.05,3.26),.079,.138,black,6,Y)
            if k%3!=1:
                rod('Foil pad',end(x*1.57,z*1.57,3.47),end(x*1.77,z*1.77,3.467),.128,steel if k%3 else black,5)
            if k%3==0:
                p=end(x*2.49,z*2.49,2.62);e=end(x*1.48,z*1.48,3.76)
                cable('Valve seat',p,p+Y*j*.839,e+Y*j*.158+Z*.56,e,.06,soot,6,8)
                cyl('Valve',e,.138,.267,gun,7,Y)
            if k<10:
                rod('Stress pin',end(x*2.62,z*2.62,1.86),end(x*2.62,z*2.62,2.768),.102,steel,6)
                cyl('Pin nut',end(x*2.62,z*2.62,2.775),.123,.142,black,6,Y)
        for k in range(3):
            p=end(-.28+k*.27,2.4,1.67)
            cable('Broken cooler',p,p+V((-.39,j*1.17,.87)),p+V((.65,j*2.21,.33)),p+V((.72,j*2.389,-.667)),.077,gold if k==0 else soot,6,10)
        stamp('Pod ID',end(0,1.207,3.898),'E     4',.22,white,-Y if j<0 else Y,Z)
        for k in range(-4,5):
            block('Radiator fin',(k*.234,j*.845,3.903-.068*abs(k)),(.132,1.622,.17),gun,.015,(0,k*.092,0),1)
        rod('Runner',(2.52*j,-3,.121),(2.52*j,3,.121),.157,gun,8)
        for k in range(6):
            y=-1.62+k*.633
            block('Grille',(j*2.42,y,2.16),(.851,.346,1.553),steel,.041,(0,.239*j,0))
    cable('Tail',(.9,-3.2,1.28),(2.61,-5.9,.74),(4.5,-1.45,.28),(6,-3,-.3),.124,soot)
    root('Launch',(68,-13,0))
    # Segmented metal fins give a clear silhouette on both sides of a takeoff.
    block('Post',(0,0,1.1),(.112,.118,3.54),steel,.011)
    block('Shoe',(0,0,.083),(.36,.36,.68),black,.034)
    block('Sign',(0,0,1.849),(.58,.149,1.947),black,.02)
    for z in [1.24,1.77,2.3]:
        for sign in (-1,1):
            block('Chevron',(sign*.121,-.083,z),(.306,.027,.131),amber,0,(0,sign*.528,0))
    block('Lumen',(0,-.08,2.692),(.465,.038,.086),lamp)
    for sign in [-1,1]:
        block('Bezel',(sign*.273,-.028,1.858),(.034,.135,1.846),mag,.005)
        for h in (1.035,1.594,2.091,2.717):
            cyl('Captive',(sign*.27,-.098,h),.021,.012,steel,6,Y)
    root('Pad',(83,12,0))
    for z,r,l,m in [(0,4.31,.61,gun),(.37,4.09,.21,steel),(.465,3.692,.1,black)]:
        cyl('Transceiver deck',(0,0,z),r,l,m,24,Z)
    ring('Identification',(0,0,.524),3.7,3.25,.035,white,24)
    for j in range(12):
        q=Quaternion(Z,TAU*j/12)
        block('Petal',q@V((3.89,0,.524)),(.31,.612,.054),amber,.015,q)
        block('Grate',q@V((2.56,0,.54)),(.42,.416,.081),mag,0,q)
def receivers():
    # Inlaid lamps are switched by the active receiver, independent of the paint.
    live=material('Ready | paired ice lens','49d4ff',.03,.24,1.65)
    ceramic=material('Transfer ceramic','d7d5c6',.18,.39)
    amberGlass=material('Standby lamp','ff822c',.16,.52,.9)
    collection('Competition | two-sided inductive posts')
    for j,code in enumerate(['A','B']):
        root('Receiver'+code,(64+9*j,15,0))
        cyl('Screw anchor',(0,0,.19),.97,1.15,gun,8,Z,.054)
        cyl('Switch ring',(0,0,.77),.773,.227,black,12,Z,.024)
        cyl('Vibration damper',(0,0,.92),.683,.191,mag,12,Z,.018)
        for n in range(10):
            q=Quaternion(Z,TAU*n/10)
            cyl('Stud',q@V((.82,0,.78)),.061,.087,alum,6)
        block('Induction column',(0,0,2.77),(.747,.984,3.786),white,.097)
        block('Receiver label',(0,0,4.26),(1.229,1.112,1.21),black,.063)
        block('Canopy',(0,0,4.97),(1.38,1.276,.28),mag,.04)
        cyl('Scanner',(0,0,5.44),.411,.72,live,16,Z,.034)
        cyl('Cowl',(0,0,5.886),.566,.21,black,12,Z,.025)
        cyl('Aerial',(0,0,6.273),.037,.65,steel,8)
        cyl('Standby',(0,0,6.61),.082,.117,amberGlass,8)
        for face in (-1,1):
            block('Heat sink',(face*.413,0,2.407),(.152,.8,2.016),gun,.03)
            rod('Return',(face*.587,0,1.072),(face*.587,0,3.716),.079,steel,8)
            for k in range(6):
                block('Fin',(face*.556,0,1.47+.333*k),(.31,.68,.114),alum,.01)
            block('Amplifier',(0,face*.512,2.337),(.544,.102,2.377),black,.027)
            for k in range(5):
                block('Cell reader',(0,face*.571,1.454+.425*k),(.287,.025,.351),live,.007)
            stamp('Receiver ID',(0,face*.562,4.302),code,.837,ceramic,Y*face)
            for side in (-1,1):
                rod('Guide rail',(side*.439,face*.439,1.075),(side*.439,face*.439,3.696),.06,steel,8)
                block('Fiducial',(side*.608,face*.36,4.26),(.091,.31,.926),live,.022)
            block('Head strip',(0,face*.64,4.971),(1.21,.088,.128),live,.015)
        cable('Terminal',(-.1,.31,.85),(-.9,1.5,.47),(.42,1.5,.25),(.69,1.95,-.34),.064,soot)
def inspect():
    setroot(None);collection('Inspection')
    scene.render.resolution_x=1400;scene.render.resolution_y=864
    scene.cycles.samples=8
    data=bpy.data.lights.new('Sun','SUN');data.energy=6.6;data.angle=.0098
    link('Sun',data,(0,0,77),(-V((1,-.33,.267))).to_track_quat('-Z','Y'))
    area('Bounce',(-50,-33,10),18440,33,(0,0,12))
    block('Floor',(0,0,-1.86),(338,288,.51),material('Floor','57595d',.04,.91))
    camera('Dish | approach',(-77,-103,23),(0,0,18),38)
    save('DeepSpace.blend')
    if '--inspect' in sys.argv:
        render('.cache/expansion/dish.png')
        camera('Dish | structure',(85,72,31),(0,0,17),36)
        render('.cache/expansion/dish-back.png')
    if '--gates' in sys.argv:
        camera('Receiver | fitted',(68,2.5,4.1),(68,15,3.4),30)
        render('.cache/expansion/gates.png')
if __name__=='__main__':
    dish()
    buildings()
    receivers()
    export('deepspace.glb',0,9,2.6,True)
    inspect()
