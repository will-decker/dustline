"""DUSTLINE — Meridian 6, a single-seat battery tender. Blender X right, Y forward, Z up."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from mill import *
from mathutils import Vector
rubber=material('Aramid • carbon','272729',.07,.82)
cleat=material('Mesh shoe • oxide','58585a',.48,.64)
steel=material('Passivated steel','a8a8a6',.78,.31)
chrome=material('Titanium • turned','d7d7d4',.92,.21)
char=material('Cermet black','272830',.53,.44)
dark=material('Graphite • matte','1a1b1d',.17,.68)
ink=material('Stencil black','0f1316',.14,.65)
mag=material('Magnesium billet','71747a',.65,.38)
enamel=material('Porcelain • arctic','dddcd3',.18,.42)
chalk=material('Optical white','f4f3ea',.04,.38)
bronze=material('Phosphor bronze','ad7540',.83,.29)
foil=material('Amber kapton','eaa33a',.77,.3)
orange=material('Powdercoat • signal','f45d16',.18,.38)
yellow=material('Flight warning','ffaf14',.15,.35)
oxblood=material('Anodized copper','9b371d',.48,.35)
strap=material('Webbing • charcoal','272528',.01,.87)
hose=material('Flex hose','404248',.13,.62)
cyan=material('Arc • pilot','94eaff',0,.28,3.1)
tail=material('Arc • rear','ff3211',.12,.29,5.2)
beamL=material('Arc • work lights','e0f5ff',.05,.21,5.7)
mint=material('Cell status','a6ffeb',.06,.33,2.85)
visor=material('Vacuum gold','e69843',.92,.098)
cloth=material('Silica weave','d6d3c9',0,.93)
buff_thread=material('Thread','ab9e89',.11,.61)
knit=material('Pressure fabric','777777',.09,.79)
RIDE=.842
def bolts(axis,center,r,count,size=.012,m=chrome,offset=0):
    n=V(axis).normalized();a=n.orthogonal().normalized();b=n.cross(a)
    for i in range(count):
        phi=i*TAU/count+offset
        p=V(center)+(a*cos(phi)+b*sin(phi))*r
        cyl('Captive bolt',p,size,size*.79,m,6,n)
def wheel():
    # The tire is seated on a stepped forged rim, with discrete herringbone cleats.
    lathe('Toroidal carcass',(0,0,0),[(.292,-.125),(.334,-.162),(.414,-.168),(.462,-.153),(.5,-.123),(.51,-.079),
        (.51,.079),(.50,.126),(.47,.151),(.427,.169),(.372,.176),(.337,.166),(.306,.132),(.294,.109),(.29,-.096)],rubber,48,X,True)
    for i in range(38):
        phi=i*TAU/38
        q=Quaternion(X,phi)
        for a in [-1,1]:
            center=q@V((a*.083,0,.515))
            block('Grouser',center,(.184,.052,.04),cleat,.006,q@Quaternion(Z,-.36*a),1)
            block('Shoulder cleat',q@V((a*.153,-.019,.475)),(.062,.045,.076),rubber,.005,q@Quaternion(Y,-a*.26),1)
        if not i%2:
            block('Sidewall index',q@V((.17,0,.426)),(.012,.027,.059),cleat,.001,q@Quaternion(X,.062),1)
    ring('Wire belt',(0,0,0),.327,.282,.29,mag,40,X,.004)
    for sign in [1,-1]:
        k=sign
        torus('Lock bead',(k*.159,0,0),.337,.013,dark,42,6,X)
        torus('Cinch',(k*.157,0,0),.313,.016,steel,40,6,X)
        ring('Motor case',(k*.118,0,0),.277,.243,.042,char,32,X,.004)
        ring('Insulator',(k*.151,0,0),.292,.266,.023,orange,40,X)
    cyl('Induction drum',(0,0,0),.258,.214,dark,36,X,.012)
    for i in range(10):
        q=Quaternion(X,i*TAU/10)
        block('Cast spoke',q@V((.134,0,.202)),(.051,.05,.157),mag,.008,q@Quaternion(X,.27),2)
    lathe('Rotor cup',(0,0,0),[(.114,.102),(.161,.115),(.166,.139),(.15,.154),(.136,.156),(.12,.186),(.115,.195)],steel,32,X)
    ring('Packing',( .197,0,0),.105,.082,.012,rubber,26,X)
    cyl('Hub cap',(.207,0,0),.081,.055,char,12,X,.006)
    cyl('Drive socket',(.237,0,0),.046,.009,orange,8,X)
    cyl('Hex',(.242,0,0),.022,.005,dark,6,X)
    bolts(X,(.165,0,0),.141,10,.014)
    bolts(X,(.173,0,0),.308,20,.008,dark)
    for a in [-1,1]:
        block('Wear marker',(.181,a*.38,0),(.01,.039,.087),enamel,0,Quaternion(X,rad(9)))
        block('Wear marker',(.182,a*.38,.065*a),(.01,.035,.023),orange)
    # Split tyre bead, raised manufacturer marks and locking tabs.
    for i in range(3):
        torus('Tyre seam',(.169,0,0),.349+i*.031,.0027,rubber,44,4,X)
    for i in range(12):
        q=Quaternion(X,TAU*(i+.25)/12)
        block('Clincher tab',q@V((.176,0,.326)),(.012,.041,.023),steel,.002,q,1)
        cyl('Safety nut',q@V((.185,0,.326)),.008,.013,char,6,X)
    for a in (-1,1):
        stamp('Tyre stamp',(.174,0,.38*a),'MRD  •  06',.023,knit,X,a*Z,1.19)
    # Rear face, visible between shocks and rim.
    cyl('Drive boss',(-.128,0,0),.146,.076,steel,22,X,.012)
    ring('Stator gasket',(-.164,0,0),.174,.151,.032,bronze,26,X)
    bolts(-X,(-.172,0,0),.129,8,.015,char)
def build_running_gear():
    for i,(sign,y) in enumerate([(-1,1.38),(1,1.38),(-1,-1.38),(1,-1.38)]):
        collection('Corner %d | wheel and linkage'%(i+1))
        root('Wheel'+str(i),(sign*1.065,y,.54),None,(sign,1,1),'Wheel')
        wheel()
        root('Arm'+str(i),(sign*.406,y,.574),None,(sign,1,1),'Arm')
        for u in [-1,1]:
            beam('Lower arm',(.0,.248*u,0),(.57,.026*u,-.075),.059,.078,mag,.011)
            rod('Upper link',(.044,.203*u,.163),(.498,.038*u,.064),.024,steel,10)
            cyl('Pivot eye',(.0,.253*u,0),.057,.126,char,14,Y,.004)
            cyl('Pivot cap',(.0,.32*u,0),.035,.031,chrome,8,Y)
        rod('Control shaft',(.0,-.18,0),(.0,.18,0),.034,char)
        beam('Hub yoke',(.448,0,-.079),(.448,0,.115),.086,.136,char,.014)
        rod('Motor spindle',(.406,0,-.034),(.618,0,-.034),.09,steel,18)
        cyl('Hydraulic boot',(.343,0,-.034),.069,.17,dark,14,X)
        for j in range(6):cyl('Gaiter',(.262+.023*j,0,-.034),.084,.013,hose,12,X)
        rod('Half shaft',(.01,0,.006),(.31,0,-.034),.047,chrome)
        root('Spring'+str(i),(sign*.482,y,1.04),V((sign*.303,0,-.543)),(1,1,1),'Spring')
        # Telescoping cartridge aligned with local Z.
        cyl('Damper housing',(0,0,.155),.061,.31,char,18,Z,.012)
        cyl('Piston',(0,0,.459),.031,.315,chrome,14)
        for z in [.069,.104,.349,.514]:
            cyl('Locknut',(0,0,z),.079,.024,bronze if z==.104 else steel,16)
        tube('Progressive spring',[(.071*cos(k*TAU/10),.071*sin(k*TAU/10),.115+.392*(k/70)) for k in range(71)],.012,orange,6)
        cyl('Upper trunnion',(0,0,0),.053,.142,steel,14,Y)
        cyl('Lower trunnion',(0,0,.622),.043,.125,mag,14,Y)
def chassis():
    hull('Pressure tub',[(-1.81,.47,.511,.783,.082),(-1.61,.62,.465,.907,.08),(-.84,.63,.415,.933,.068),
        (.58,.61,.412,.977,.081),(1.4,.575,.473,.946,.1),(1.83,.492,.62,.861,.064)],char,.018)
    hull('Keel shield',[(-1.66,.436,.459,.505,.018),(-.75,.465,.394,.46,.022),(.87,.45,.391,.47,.021),(1.66,.418,.54,.633,.02)],mag,.007)
    hull('Nose',[ (.64,.64,.843,1.12,.09),(.99,.65,.84,1.094,.096),(1.77,.578,.752,.974,.064),(1.875,.54,.74,.934,.067)],enamel,.018)
    # Vehicle spine. The crossrails bear pairs of independent wishbones.
    for a in [-1,1]:
        x=a*.585
        rod('Longeron',(x,-1.72,.779),(x,1.76,.826),.044,steel,14)
        rod('Skid rail',(a*.463,-1.62,.477),(a*.463,1.44,.454),.038,steel)
        for y in [-1.38,1.38]:
            rod('Torque tube',(0,y,.708),(a*.688,y,.707),.068,mag)
            block('Suspension tower',(a*.478,y,.884),(.122,.226,.409),char,.018)
            rod('Web',(x,y-.276,.603),(a*.493,y,1.03),.031,steel)
            rod('Web',(x,y+.276,.603),(a*.493,y,1.03),.031,steel)
            for z in [.7,1.02]:cyl('Bearing cap',(a*.552,y,z),.044,.028,bronze,8,X)
        block('Service locker',(a*.64,.015,.761),(.255,1.297,.432),enamel,.06)
        block('Service cover',(a*.776,.027,.752),(.029,1.119,.326),char,.012)
        for j in range(14):
            block('Louver',(a*.8,.092-j*.04,.754),(.024,.024,.264),mag,.004,(.13,0,0),1)
        for y in [-.562,.56]:
            block('Overcentre catch',(a*.816,y,.74),(.051,.061,.143),steel,.011)
        rod('Nerf bar',(a*.923,-.625,.624),(a*.923,.679,.624),.027,steel)
        for y in [-.625,.679]:
            rod('Step return',(a*.627,y,.57),(a*.923,y,.624),.032,steel)
        block('Door badge',(a*.806,.342,.76),(.034,.337,.265),enamel,.009)
        stamp('Callsign',(a*.825,.342,.761),'06',.16,ink,a*X)
        block('Sill',(a*.586,0,1.02),(.164,1.16,.117),mag,.024)
        # Double roll hoop with steel feet and insulated grip sleeves.
        tube('Outer cage',[(a*.58,-.75,.885),(a*.661,-.616,1.61),(a*.603,-.424,2.016),
                (a*.51,-.329,2.146),(a*.392,-.278,2.19),(a*.377,.324,2.139),(a*.488,.554,2.014),
                (a*.609,.89,1.384),(a*.582,1.024,.885)],.035,steel,12)
        rod('B-pillar',(a*.563,-1.635,.872),(a*.623,-.575,1.808),.034,enamel,14)
        rod('Pillar sleeve',(a*.567,-1.526,.969),(a*.579,-1.264,1.199),.041,char,12)
        rod('Door link',(a*.651,-.588,1.553),(a*.661,.593,1.042),.029,enamel)
        rod('Cushioned grip',(a*.655,-.188,1.378),(a*.662,.277,1.176),.04,dark)
        # Heat shrink bands, winding and a wired mirror arm.
        rail0=V((a*.609,.89,1.384));rail1=V((a*.488,.554,2.014))
        axis=(rail1-rail0).normalized()
        rod('Insulator',rail0.lerp(rail1,.114),rail0.lerp(rail1,.694),.0435,rubber,24)
        for u,w,r,m in [(.104,.019,.045,steel),(.204,.041,.045,orange),(.312,.009,.044,orange),
                        (.529,.028,.045,knit),(.697,.017,.045,steel),(.741,.007,.037,mag)]:
            cyl('Heat shrink',rail0.lerp(rail1,u),r,w,m,24,axis,.001)
        for u in range(5):
            torus('Grip winding',rail0.lerp(rail1,.357+u*.029),.043,.0018,strap,16,5,axis)
        rod('Mirror bracket',rail0.lerp(rail1,.15),(a*.66,.84,1.49),.017,char)
        cyl('Mirror nut',(a*.61,.815,1.49),.018,.023,steel,6,Y)
        cable('Wiring',(a*.687,.824,1.472),(a*.686,.797,1.38),(a*.588,.717,1.427),(a*.493,.776,1.29),.009,ink,7,12)
        block('Mirror',(a*.72,.82,1.49),(.184,.073,.1),dark,.015)
        block('Mirror glass',(a*.72,.781,1.49),(.157,.009,.078),chrome,.003)
        for j in [-1,1]:
            cyl('Glass retainer',(a*.72+j*.085,.781,1.49),.004,.009,chrome,7,Y)
        # Headlights with inset optics.
        block('Lamp unit',(a*.408,1.877,.817),(.234,.081,.111),char,.02)
        for j in [-1,1]:
            cyl('Lamp bezel',(a*.408+j*.055,1.923,.817),.045,.035,mag,16,Y)
            cyl('Lamp lens',(a*.408+j*.055,1.945,.817),.033,.013,beamL,16,Y)
        rod('Tow bar',(a*.681,1.681,.63),(a*.471,2.004,.642),.042,steel)
        block('Rescue eye',(a*.34,1.97,.62),(.081,.154,.138),orange,.016)
        for y in [-1.38,1.38]:
            # Formed, cut-away fender follows the wheel arc with enough droop and bump clearance.
            lo=-.47 if y<0 else -.93
            hi=.84 if y<0 else .49
            points=[];faces=[]
            for i in range(13):
                t=lo+(hi-lo)*i/12
                for x2,r in [(.812,.778),(1.252,.778),(1.252,.795),(.812,.795)]:
                    points.append((a*x2,y+sin(t)*r,.54+cos(t)*r))
                if i:
                    for j in range(4):
                        k=i*4+j;l=i*4+(j+1)%4
                        faces.append((k-4,k,l,l-4))
            faces+=[(0,1,2,3),(48,49,50,51)]
            bevel(link('Thermal fender',mesh('Thermal fender',points,faces,enamel),(0,0,0)),.004,1)
            for t in [lo+.17,hi-.17]:
                rod('Fender stay',(a*.575,y,.921),(a*.851,y+.806*sin(t),.54+.804*cos(t)),.019,steel)
                rod('Fender rib',(a*.839,y+.804*sin(t),.54+.804*cos(t)),(a*1.259,y+.804*sin(t),.54+.804*cos(t)),.014,mag,8)
            t=lo
            rod('Fender lip',(a*.805,y+.789*sin(t),.54+.789*cos(t)),(a*1.256,y+.789*sin(t),.54+.789*cos(t)),.018,orange,8)
        # A small inspection compartment on the outer sill.
        for j in range(4):
            cyl('Quarter turn fastener',(a*.826,.342+(.135 if j%2 else -.135),.759+(.11 if j<2 else -.11)),.011,.016,steel,8,X)
        for y in [-1.38,1.38]:
            for x in [.892,1.197]:
                for t in [-.163,.28]:
                    cyl('Fender retainer',(a*x,y+.798*sin(t),.54+.798*cos(t)),.014,.008,mag,8,V((0,sin(t),cos(t))))
        for j in range(3):
            t=-.111+j*.066
            block('Inspection bars',(a*1.036,-1.38+.796*sin(t),.54+.796*cos(t)),(.25,.022,.004),char,0,(-t,0,.145*a))
        # Folded reinforcement and dust screens inside the trailing edges.
        for y,t in [(-1.38,-.47),(1.38,-.93)]:
            z=.54+.77*cos(t)
            e=y+.79*sin(t)
            rod('Return rail',(a*.838,e,z),(a*1.237,e,z),.015,ink,10)
            for x in [.846,1.209]:
                cyl('Fender stud',(a*x,e-.016,z+.021),.014,.041,chrome,6,Y)
            for x in [.827,1.236]:
                low=-.47 if y<0 else -.93
                tube('Fender piping',[(a*x,y+.782*sin(w),.54+.782*cos(w)) for w in [low+k*.069 for k in range(18)]],.009,char,6)
            for k in [0,1]:
                a0=t+.087+.023*k
                block('Caution dash',(a*1.03,y+.796*sin(a0),.54+.796*cos(a0)),(.386,.011,.005),mag,0,(-a0,0,0))
        # External wiring keeps clear of the corner modules.
        for disp,m in [(0,hose),(.024,orange)]:
            cable('Harness',(a*.72,-.749,.961+disp),(a*.965,-.26,1.104+disp),(a*.888,.635,.844+disp),(a*.59,.915,1.022+disp),.012,m,7,17)
        for k in [-.22,.235,.514]:
            block('Clip',(a*.79,k,.94),(.089,.038,.103),steel,.008)
    for y,z,w in [(-.284,2.19,.403),(.324,2.139,.393),(-.612,1.63,.664),(1.996,.638,.48)]:
        rod('Bridge',(-w,y,z),(w,y,z),.038,mag)
    instruments()
    block('Nose radiator',(0,1.879,.838),(.482,.055,.153),char,.012)
    for i in range(12):block('Heat sink',((i-5.5)*.036,1.912,.842),(.019,.039,.119),steel,.002,seg=1)
    block('Bonnet stripe',(0,1.375,1.044),(.289,.82,.008),orange,.002,(-.155,0,0),1)
    stamp('Nose ID',(0,1.41,1.047),'06',.167,ink,(0,.155,1),(0,-1,.155))
    for x in [-.365,.365]:
        block('Airlock',(x,1.445,1.042),(.254,.329,.064),mag,.013,(-.155,0,0))
        for j in range(6):block('Resistor',(x,1.323+j*.044,1.098-j*.0069),(.233,.024,.055),dark,.004,(-.155,0,0))
def instruments():
    # Mechanical cowl with replaceable, gasket-sealed instrument modules.
    # Cartesian origin and tilt shared with src/render/cockpit.ts.
    block('Dash',(0,.796,1.219),(1.064,.344,.209),char,.039)
    block('Coaming',(0,.786,1.295),(1.103,.324,.071),rubber,.031)
    a=.58
    n=V((0,-cos(a),sin(a)));up=V((0,sin(a),cos(a)))
    base=V((0,.697,1.397))
    def spot(x=0,v=0,f=0):
        return base+X*x+up*v+n*f
    def panel(name,x,v,f,w,h,d,m,r=0):
        return block(name,spot(x,v,f),(w,d,h),m,r,(-a,0,0))
    def fastener(x,v,f):
        cyl('Bezel screw',spot(x,v,f),.006,.005,chrome,8,n)
        cyl('Socket',spot(x,v,f+.0029),.0027,.0012,ink,6,n)
    panel('Instrument tray',0,-.028,-.074,1.02,.228,.145,mag,.024)
    panel('Light trap',0,0,-.024,.482,.183,.066,dark,.017)
    panel('Rubber seal',0,0,.009,.432,.148,.013,char,.006)
    panel('LCD backing',0,0,.015,.405,.132,.005,ink,.002)
    panel('Glare hood',0,.082,.006,.449,.014,.087,rubber,.005)
    for side in [-1,1]:
        for v in [-.061,.057]:
            fastener(side*.225,v,.011)
        panel('Rain rail',side*.217,0,.019,.011,.16,.033,ink,.004)
        panel('Aux frame',side*.374,-.006,-.031,.243,.157,.069,steel,.012)
        panel('Black laminate',side*.374,-.006,.005,.232,.142,.009,char,.004)
        for x in [.27,.475]:
            for t in [-.064,.051]:
                fastener(side*x,t,.011)
        panel('Panel edge',side*.372,.072,-.008,.22,.01,.062,dark,.002)
        # Braided looms leaving the coaming, retained by a metal saddle.
        for k,m in enumerate([ink,bronze,knit]):
            z=1.407-k*.024
            cable('Instrument loom',(side*.466,.756,z),(side*.539,.777,z+.063),
                  (side*.524,.687,z-.031),(side*.524,.715,1.282),.009,m,8,15)
        cyl('Saddle swivel',(side*.525,.702,1.348),.024,.069,steel,12,Z)
        torus('Loom seal',(side*.525,.702,1.376),.026,.005,knit,14,6)
    # Guarded toggles, two-piece shafts and separate telltales.
    for j,legend in enumerate(['AUX','BUS','NAV']):
        x=-.439+j*.066
        stamp('Legend',spot(x,.04,.0103),legend,.014,enamel,n,up)
        cyl('Toggle foot',spot(x,-.006,.014),.019,.011,ink,16,n)
        cyl('Lock nut',spot(x,-.006,.022),.015,.009,chrome,6,n)
        cyl('Seal',spot(x,-.006,.028),.009,.009,dark,12,n)
        dy=.012 if j else -.015
        rod('Toggle',spot(x,-.006,.03),spot(x,dy,.062),.005,chrome,10)
        rod('Switch cap',spot(x,dy*.6,.053),spot(x,dy,.067),.008,orange if j==1 else enamel,10)
        panel('Pilot bezel',x,-.052,.012,.034,.014,.007,ink,.002)
        panel('Telltale',x,-.052,.016,.025,.008,.004,cyan if j else oxblood,.001)
    for x in [-.47,-.408,-.34,-.279]:
        tube('Switch guard',[spot(x,-.036,.008),spot(x,-.025,.058),spot(x,.018,.058),spot(x,.027,.008)],.0056,steel,7)
    # Rotary selector with engraved detents, ribbed collar and ceramic index.
    x=.397
    for r,f,l,m in [(.054,.013,.008,steel),(.049,.019,.006,ink),(.039,.032,.023,mag),(.036,.045,.014,dark)]:
        cyl('Selector',spot(x,0,f),r,l,m,24,n,.002)
    for j in range(20):
        t=TAU*j/20
        cyl('Flute',spot(x+.038*sin(t),.038*cos(t),.036),.003,.014,steel,6,n)
        if 7<j<13:continue
        rod('Detent',spot(x+.056*sin(t),.056*cos(t),.011),spot(x+.062*sin(t),.062*cos(t),.011),.0018,enamel,5)
    panel('Pointer',x,.017,.053,.006,.031,.003,orange,.001)
    stamp('Mode',spot(.308,.041,.0104),'DRIVE',.012,enamel,n,up)
    for j in range(2):
        cyl('Push surround',spot(.307,.002-.042*j,.015),.018,.012,ink,16,n)
        cyl('Push cap',spot(.307,.002-.042*j,.024),.013,.009,enamel if j else orange,16,n,.002)
    # The lower shroud appears between the driver's hands.
    panel('Console plate',0,-.151,-.019,.384,.094,.106,knit,.01)
    panel('Identification',0,-.144,.037,.258,.051,.008,ink,.003)
    stamp('Nameplate',spot(0,-.145,.042),'M E R I D I A N    /   0 6',.016,enamel,n,up)
    for j in [-1,1]:
        fastener(j*.117,-.145,.042)
        panel('Caution mark',j*.147,-.145,.037,.013,.041,.006,orange)
def cargo(chassis):
    # Floating cradle and the one orange cylinder that must make it through.
    block('Saddle',(0,-1.284,.939),(1.446,.892,.14),mag,.04)
    block('Isolator',(0,-1.312,1.01),(1.271,.712,.12),dark,.026)
    y=-1.277;z=1.345
    pivot=(0,y,z)
    root('Cargo')
    lathe('Exchange cell',pivot,[(.237,-.763),(.31,-.718),(.321,-.656),(.321,.656),(.31,.718),(.237,.763)],orange,54,X)
    for a in [-1,1]:
        x=a*.457
        for dx in [-.055,.055]:
            cyl('Strap guide',(x+dx,y,z),.334,.019,oxblood,40,X,.003)
        cyl('Harness',(x,y,z),.336,.097,strap,48,X,.003)
        for xx in [-.038,.038]:
            cyl('Web selvedge',(x+xx,y,z),.338,.006,knit,48,X)
        block('Buckle',(x,-1.607,1.315),(.155,.062,.19),steel,.01)
        block('Latch',(x,-1.643,1.305),(.099,.03,.103),dark,.008)
        block('Lever',(x,-1.673,1.301),(.038,.014,.073),orange,.004,(-.16,0,0))
        for dx in [-.054,.054]:
            cyl('Harness rivet',(x+dx,-1.642,1.384),.008,.006,chrome,8,Y)
        for j in range(8):
            t=-.05+j*.14
            block('Webbing fold',(x,y-.337*cos(t),z+.337*sin(t)),(.065,.004,.006),knit,0,(-t,0,0))
        rod('Latch bar',(x-.073,-1.666,1.335),(x+.073,-1.666,1.335),.015,chrome)
        rod('Tie down',(x,-1.605,1.248),(x,-1.737,.991),.035,strap,8)
        block('Isolator foot',(x,-1.736,.94),(.155,.086,.105),bronze,.014)
        for dx in [-.041,.041]:cyl('Buckle bolt',(x+dx,-1.785,.944),.017,.027,chrome,6,Y)
        for r,t,shift,m in [(.328,.035,.663,enamel),(.323,.026,.692,char),(.316,.051,.727,steel),(.259,.029,.76,dark),(.187,.053,.779,bronze),(.144,.022,.816,ink)]:
            cyl('Seal',(a*shift,y,z),r,t,m,32,X,.005)
        bolts(X,(a*.754,y,z),.288,16,.012)
        torus('Hose ferrule',(a*.822,y,z),.111,.014,orange,24,6,X)
        for dy in [-.055,.055]:
            cyl('Valve',(a*.849,y+dy,z),.039,.085,steel,12,X)
            cable('Battery umbilical',(a*.878,y+dy,z),(a*1.084,y+dy,z+.136),(a*.727,-.7+dy,1.281),(a*.518,-.73+dy,1.03),.022,hose if dy<0 else oxblood,8)
    # Segmented service sleeve retained by fine steel stitches. The uneven
    # lower edge is folded under the stringer on the upper face of the cell.
    for side in (-1,1):
        for j in range(14):
            a=.119+j*.173
            for offset in [-.028,.028]:
                block('Strap stitch',(side*.457+offset,y-.34*cos(a),z+.34*sin(a)),(.003,.002,.018),buff_thread,0,(-a,0,0))
        for j in range(3):
            a=1.95+j*.064
            block('Interlock stripe',(side*.147,y-.322*cos(a),z+.322*sin(a)),(.224,.003,.01),char,0,(-a,0,0))
    # A raised metal ID plaque, warning flashes, status strip and thermal cutoff.
    block('Cell telemetry face',(0,-1.596,1.333),(.695,.053,.219),char,.017)
    block('Cell serial',( -.093,-1.624,1.334),(.469,.012,.175),enamel,.006)
    stamp('Serial',(-.146,-1.633,1.359),'CELL  /  06',.052,ink,-Y,Z,1.067)
    stamp('Cell info',(-.146,-1.633,1.296),'ISOLATE BEFORE RELEASE',.015,ink,-Y,Z,1.22)
    for i in range(4):block('Hazard strip',(.055+.021*i,-1.633,1.338),(.011,.006,.133),orange,0,(0,.27,0))
    for j in range(5):
        block('Charge',(.184+j*.028,-1.633,1.358),(.018,.013,.05),mint,.003)
    block('Power interlock',(.244,-1.632,1.292),(.143,.014,.024),rubber,.002)
    for side in [-1,1]:
        for zi in [-1,1]:cyl('Plaque fastener',(side*.319,-1.632,1.332+zi*.075),.008,.01,chrome,8,Y)
    for j in [-1,1]:
        block('Terminal label',(j*.206,-1.464,1.606),(.27,.104,.012),enamel,.003,(.61,0,0))
        stamp('Terminal marking',(j*.206,-1.47,1.616),'+     DC' if j>0 else 'DC     –',.049,ink,(0,-.573,.819),(0,.819,.573))
    setroot(chassis)
    # Rear transaxle and independent service lights.
    block('Tail alloy',(0,-1.765,.772),(1.32,.2,.354),mag,.035)
    block('Heat shield',(0,-1.866,.765),(.667,.08,.274),dark,.015)
    for j in range(13):
        block('Converter fin',((j-6)*.046,-1.918,.762),(.026,.069,.211),steel,.006,seg=1)
    for a in [-1,1]:
        x=a*.587
        block('Lamp cowl',(x,-1.823,.863),(.417,.257,.172),char,.032)
        block('Tail light',(x,-1.961,.875),(.346,.042,.065),tail,.014)
        for j in range(5):block('Grating',(x+(j-2)*.061,-1.985,.875),(.006,.009,.069),oxblood)
        block('Spare fuse',(x,-1.963,.814),(.176,.036,.024),yellow,.004)
        rod('Steel return',(a*.824,-1.971,.57),(a*.567,-1.62,.493),.036,steel)
        rod('Bumper bushing',(a*.687,-1.961,.587),(a*.687,-1.692,.836),.038,mag)
        ring('Recovery point',(a*.418,-1.967,.543),.08,.044,.064,orange,16,Y,.005)
        cable('Braid',(a*.512,-1.615,.608),(a*.582,-1.802,.337),(a*.26,-1.782,.333),(a*.165,-1.852,.636),.018,bronze)
        # Rear work bay. Hinged guards, captive bolts, braided coolant lines.
        for dz in [-.058,.058]:
            for dx in [-.181,.181]:
                cyl('Lamp captive',(x+dx,-1.954,.863+dz),.008,.015,chrome,8,Y)
        block('Lamp clamp',(a*.749,-1.829,.958),(.052,.211,.022),steel,.006)
        for j in range(3):
            block('Reflective patch',(a*(.47+.056*j),-1.956,.935),(.042,.008,.019),enamel)
        rod('Rear riser',(a*.787,-1.867,.743),(a*.711,-1.711,.884),.018,steel)
        cyl('Rear buffer',(a*.801,-1.97,.56),.055,.039,dark,16,X)
        cyl('Rear lock',(a*.823,-1.97,.56),.027,.015,mag,8,X)
        for u,m in enumerate([rubber,hose,orange]):
            h=.744-u*.026
            cable('Coolant line',(a*.464,-1.717,.901),(a*.568,-2.001,h+.026),
                (a*.379,-1.979,h-.013),(a*.348,-1.879,h),.01,m,8)
        block('Service tag',(a*.513,-1.735,.998),(.128,.059,.01),enamel,.002)
        block('Safety clip',(a*.448,-1.78,.956),(.016,.276,.021),orange,.003)
    rod('Push bar',(-.81,-1.97,.56),(.81,-1.97,.56),.046,char,16)
    for x in [-.26,.26]:
        for k in range(2):cyl('Buffer tape',(x+.027*k,-1.97,.56),.047,.012,enamel,16,X)
    block('Rear access rail',(0,-1.913,.961),(.728,.087,.04),mag,.006)
    for dx in [-.336,0,.336]:
        cyl('Rail lock',(dx,-1.958,.961),.011,.018,chrome,8,Y)
    for x in [-.7,.7]:rod('Sleeve',(x-.092,-1.97,.56),(x+.092,-1.97,.56),.052,steel)
    for side in (-1,1):
        # Harness clamps in the return line, split rings and shield hardware.
        for i in range(6):
            x=side*(.111+.037*i)
            cyl('Shield bolt',(x,-1.966,.959),.006,.009,ink,6,Y)
        for i in range(2):
            p=V((side*(.267+i*.032),-2.001,.56))
            cyl('Witness paint',p,.018,.007,yellow,8,Y)
        rod('Wiring guard',(side*.757,-1.839,.861),(side*.851,-1.592,1.297),.014,char,7)
    # Flexible radio whip with a safety tag.
    cyl('Antenna base',(.653,-.598,1.864),.063,.201,char,12)
    for j in range(6):cyl('Insulation',(.653,-.598,1.925+j*.026),.043,.014,rubber,12)
    rod('Whip',(.653,-.598,1.934),(.698,-.746,2.902),.008,mag,8)
    rod('Whip tip',(.694,-.729,2.796),(.699,-.747,2.915),.013,orange,8)
    rod('Aerial support',(.65,-.596,1.854),(.54,-.411,2.041),.023,steel)
    block('Comms pod',(-.443,-.458,2.049),(.176,.222,.109),char,.024)
    cyl('Optic',(-.446,-.58,2.049),.032,.057,cyan,14,Y)
    block('Light rack',(0,.363,2.177),(.601,.106,.096),char,.013)
    for j in range(7): block('Lamp',((j-3)*.076,.422,2.177),(.064,.013,.048),beamL,.004)
def sleeve(start,end,part,side,forearm):
    # Overlapping thermal cloth folds are compressed on the inside of each
    # bent arm. Vary the seams by azimuth to keep their silhouette irregular.
    pts=[];faces=[];n=28;h=47
    axis=(end-start).normalized();u=axis.orthogonal().normalized();v=axis.cross(u)
    for j in range(h+1):
        t=j/h
        mid=start.lerp(end,-.087+t*1.145)
        for i in range(n):
            a=TAU*i/n
            ray=cos(a)*u+sin(a)*v
            waist=.087 if forearm else .099
            radius=waist+.025*(sin(t*pi)**.63)+(.013*(1-t) if forearm else 0)
            fold=TAU*(6.7*t+.202*sin(a*2+t*3.7)+.153*cos(3*a+8*t))
            wrinkle=(.006*sin(fold)-.004*cos(fold*2.12)+.004*sin(3*a+17*t))*(.87+.35*sin(a))
            pt=mid+ray*(radius+wrinkle)
            pts.append(pt)
            if j:
                l=n*j+i;r=n*j+(i+1)%n
                faces.append((l-n,r-n,r,l))
    faces.append(tuple(reversed(range(n))));faces.append(tuple(range(n*h,(h+1)*n)))
    link(part+'Sleeve',mesh('Beta cloth',pts,faces,cloth,True),(0,0,0))
    for a in [1.08,4.87]:
        path=[]
        for j in range(3,h-2):
            path.append(pts[j*n+round(a*n/TAU)])
        tube(part+'Seam',path,.0033,enamel,5)
    if not forearm:
        p=start.lerp(end,.38)
        cyl('Suit piping',p,.135,.039,orange,24,axis,.004)
        cyl('Inset',p-.017*axis,.136,.007,knit,24,axis,.001)
        cyl('Inset',p+.018*axis,.135,.004,enamel,24,axis)
    else:
        cyl(part+'Inner cuff',start.lerp(end,.815),.107,.065,dark,22,axis,.006)
        cyl(part+'Outer cuff',start.lerp(end,.843),.109,.048,chrome,18,axis,.006)
        cyl(part+'Cuff lock',start.lerp(end,.816),.11,.019,bronze,18,axis,.002)
        for i in range(7):
            t=i*TAU/7
            pin=start.lerp(end,.852)+.113*(u*cos(t)+v*sin(t))
            cyl(part+'Cuff pin',pin,.009,.026,steel,6,axis)
        bulb(part+'Gauntlet',end,(.092,.085,.086),cloth,24,15)
        # Stitched metacarpal pads, glove serial tab and wrist latches.
        for j in range(3):
            dx=(j-1)*.033
            bulb(part+'Knuckle',end+V((dx,.021,.071-abs(dx)*.23)),(.016,.046,.017),enamel,13,8,(.04,.17*side,-.17*side))
        for j in [-1,1]:
            path=[end+V((j*.047,.076*sin(t),.075*cos(t))) for t in [-.7,-.3,0,.33,.66,1.1]]
            tube(part+'Binding',path,.0033,buff_thread,6)
        block(part+'ID',end+V((side*.019,-.031,.081)),(.066,.024,.006),knit,.002,(.31,0,side*.25))
        block(part+'Strap tab',end+V((side*.033,-.032,.085)),(.021,.018,.005),orange,.001,(.31,0,side*.25))
        for i in range(4):
            y=.548-.007*abs(2-i);z=1.302+i*.026
            bulb(part+'Finger',(side*.213,y,z),(.054,.039,.017),dark,13,7,(.025,0,-side*.17))
            bulb(part+'Grip pad',(side*.237,y+.006,z),(.034,.035,.013),knit,9,5)
        bulb(part+'Thumb',(side*.163,.496,1.347),(.042,.059,.032),enamel,15,8,(.37,0,.22*side))
        rod(part+'Grip guard',end+Z*.048,(side*.185,.49,1.206),.028,char)
        rod(part+'Steering linkage',(side*.185,.49,1.206),(0,.641,1.109),.023,mag)

def pilot():
    block('Bucket base',(0,-.042,.973),(.605,.633,.134),dark,.055)
    block('Bucket seat',(0,-.379,1.311),(.615,.141,.711),char,.066,(.16,0,0))
    for u in [-1,1]:
        block('Cushion',(u*.295,-.22,1.283),(.094,.29,.5),dark,.035,(.25,0,0))
    bulb('Pressure bladder',(0,-.032,1.306),(.295,.235,.371),cloth,22,14)
    cyl('Neck ring',(0,-.053,1.594),.216,.08,steel,28,Z,.011)
    torus('Helmet seal',(0,-.055,1.633),.192,.033,rubber)
    bulb('Helmet',(0,-.026,1.808),(.234,.25,.243),chalk,34,22)
    bulb('Gasket',(0,.065,1.806),(.239,.239,.207),dark,32,18)
    bulb('Sun visor',(0,.093,1.804),(.232,.229,.195),visor,36,22)
    block('Breathing manifold',(0,.208,1.663),(.248,.117,.084),enamel,.024)
    # Helmet fittings, arms and gauntlets seated on the yoke.
    for a in [-1,1]:
        for x,r,m in [(.224,.102,mag),(.246,.087,char),(.263,.057,enamel)]:
            cyl('Helmet ear',(x*a,.007,1.799),r,.023,m,20,X,.005)
        cyl('Light socket',(a*.199,.122,1.932),.044,.117,char,12,Y)
        cyl('Inspection lamp',(a*.199,.182,1.932),.034,.011,beamL,12,Y)
        tube('Harness',[(a*.193,-.08,1.553),(a*.193,.058,1.567),(a*.158,.152,1.455),(a*.122,.204,1.307),(a*.095,.189,1.198)],.036,char)
        cyl('Oxygen service',(a*.169,.159,1.447),.035,.044,chrome,12,Y)
        cyl('Ear lock',(a*.281,.01,1.802),.032,.018,bronze,8,X)
        for j in range(4):
            t=.46+j*.141
            block('Helmet band',(a*.106,-.026-.22*cos(t),1.808+.216*sin(t)),(.049,.018,.035),orange,.004,(-t,0,.43*a))
        for j in range(4):
            t=3.1416*.5*j
            cyl('Ear stud',(a*.279,.007-.042*cos(t),1.799+.042*sin(t)),.006,.012,ink,8,X)
        rod('Headset',(a*.196,-.008,1.9),(a*.196,.118,1.924),.028,mag)
        block('Buckle',(a*.158,.137,1.47),(.102,.054,.091),orange,.011)
        bulb('Knee',(a*.213,.35,1.146),(.145,.246,.137),cloth)
        rod('Shin',(a*.196,.337,1.152),(a*.18,.655,.827),.124,knit)
        shoulder=V((a*.273,.004,1.481));elbow=V((a*.392,.226,1.258));wrist=V((a*.233,.484,1.347))
        bulb('Shoulder',shoulder,(.141,.135,.142),cloth)
        bulb('Elbow cap',elbow,(.119,.12,.116),cloth,20,13)
        sleeve(shoulder,elbow,'Upper ',a,False)
        sleeve(elbow,wrist,'Starboard ' if a==1 else 'Port ',a,True)
        cable('Life support tube',(a*.195,-.116,1.678),(a*.416,-.111,1.592),(a*.379,-.501,1.489),(a*.228,-.508,1.311),.029,knit,10)
    block('PLSS',(0,-.452,1.427),(.588,.242,.552),enamel,.054)
    block('Pack panel',(0,-.579,1.472),(.47,.046,.326),mag,.02)
    for j in range(6):block('Pack vent',(0,-.609,1.401+.034*j),(.391,.031,.019),dark,.004,seg=1)
    for a in [-1,1]:
        block('Pack clip',(a*.222,-.58,1.584),(.041,.042,.167),steel,.01)
    for side in (-1,1):
        for j in range(6):
            phi=TAU*j/6
            cyl('Helmet screw',(side*.285,.01+.068*cos(phi),1.802+.068*sin(phi)),.0075,.011,chrome,8,X)
        rod('Helmet hinge',(side*.213,-.018,1.938),(side*.132,-.164,1.953),.011,steel,8)
    block('Helmet service plate',(0,-.277,1.827),(.205,.02,.093),steel,.008)
    stamp('Pilot ID',(0,-.291,1.825),'M   /   6',.039,char)
def joint(chassis):
    # Store the helmet and the flexing portion of the radio whip as authored
    # pivots so they can respond to the driver's inputs and chassis impacts.
    collection('04 | Live fittings')
    for name,loc,parts in [
        ('HelmetRig',(0,-.047,1.666),{'Helmet','Gasket','Sun visor','Breathing manifold','Helmet ear','Light socket',
        'Helmet screw','Helmet hinge','Inspection lamp','Ear lock','Helmet band','Headset','Ear stud','Helmet service plate','Pilot ID'}),
        ('AerialRig',(.653,-.598,1.939),{'Whip','Whip tip'})]:
        arm=root(name,loc)
        for ob in list(chassis.children):
            if ob.name.split('.')[0] in parts:
                ob.parent=arm
                ob.location-=V(loc)
    for side,part in [(-1,'Port '),(1,'Starboard ')]:
        loc=V((side*.392,.226,1.258))
        arm=root('GloveL' if side<0 else 'GloveR',loc)
        for ob in list(chassis.children):
            if ob.name.startswith(part) and not ob.name.startswith('Port electrode'):
                ob.parent=arm
                ob.location-=loc
    setroot(chassis)
if __name__=='__main__':
    collection('01 | Chassis and cockpit');main=root('Body')
    chassis()
    collection('02 | Cell and instruments');cargo(main)
    # The open trunk should also read well when the cell has been stolen.
    for j in range(9):
        block('Bed runner',((j-4)*.135,-1.314,1.044),(.056,.612,.088),steel,.011,seg=1)
    for a in (-1,1):
        rod('Receiver lock',(a*.641,-1.65,1.055),(a*.641,-.928,1.055),.042,bronze)
        for i in range(4):
            cyl('Port electrode',(a*(.149+i*.057),-.922,1.079),.017,.062,foil,10)
        for i in range(3):
            hose_y=-.884+i*.037
            cable('Axle loom',(a*.798,hose_y,.916),(a*.945,hose_y,.77),(a*.97,hose_y,.61),(a*.76,hose_y,.549),.016,hose if i else oxblood)
        # Bonded protective tape, dark securing strap, snap fasteners.
        block('Edge protector',(a*.995,-1.833,1.197),(.385,.037,.037),steel,.008)
        for k in (-1,1):
            cyl('Frame screw',(a*.995+k*.122,-1.856,1.197),.015,.022,char,6,Y)
    collection('03 | Operator');pilot()
    joint(main)
    build_running_gear()
    studio()
    save('Meridian.blend')
    if '--quick' not in sys.argv:
        render('.cache/rear.png')
        camera('Fore-quarter',(-4.96,5.44,2.76),(0,.075,1.139),48)
        render('.cache/front.png')

    from export import export
    export('meridian.glb',.842,14)
