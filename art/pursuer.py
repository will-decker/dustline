"""Hermes 09 salvage crawler. The running gear is shared with Meridian.
The red enamel is a material code. Only the small optical markers emit light."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from rover import *
from export import export
rng=random.Random(316)
collection('09 | Autonomous salvage carrier')
root('Body')
scar=material('Burnt vermilion • enamel','b53f2a',.29,.445)
red=material('Oxide • primer','783428',.27,.59)
siren=material('Optic','ff2010',.11,.32,3.14)
copper=material('Vacuum bronze','b68855',.74,.36)
buff=material('Stained canvas','a29479',.15,.78)
ceramic=material('Fibreglass','b9b9b0',.18,.52)
# Low monocoque, a shadow gap and shallow rear tray.
hull('Graphite keel',[(-2,.59,.502,.756,.062),(-1.726,.74,.395,.94,.089),(.744,.685,.413,.92,.105),(1.696,.592,.455,.906,.044),(2.09,.48,.591,.76,.049)],char,.027)
hull('Cast backbone',[(-1.857,.674,.721,.946,.072),(-.82,.75,.74,1.13,.084),(.694,.768,.801,1.116,.098),(1.814,.633,.758,.94,.066)],mag,.016)
hull('Recovery shell',[(-.86,.65,.94,1.264,.114),(-.641,.74,.819,1.71,.149),(-.265,.75,.811,1.776,.163),(.528,.741,.854,1.65,.114),(1.213,.622,.86,1.192,.076),(1.971,.477,.682,1.069,.113)],scar,.029)
hull('Sealed cassette',[(-.747,.691,1.14,1.54,.07),(-.362,.783,1.258,1.65,.092),(.353,.765,1.264,1.56,.085),(.739,.712,1.231,1.367,.058)],ink,.018)
# Crinkled thermal wrapping over twin exchanger boxes.
def blanket(p,w,h,mat):
    pts=[];idx=[]
    for j in range(12):
        for i in range(17):
            u=i/16;v=j/11
            x=(u-.5)*w;z=(v-.5)*h
            fold=(.006*sin(i*2.8+j*.29)+.012*sin(j*.7-i*1.5)+rng.uniform(-.016,.016))
            pts.append((x,fold-.023*sin(pi*u)*sin(pi*v),z))
            k=len(pts)-1
            if i and j:idx.extend([(k-18,k-17,k),(k-18,k,k-1)])
    return link('Wrinkled multilayer blanket',mesh('Kapton skin',pts,idx,mat,False,False),p)
for a in [-1,1]:
    # Structural cage and crush boxes.
    tube('Perimeter rail',[(a*.69,-1.95,.52),(a*.884,-1.69,.614),(a*.882,1.61,.677),(a*.69,1.961,.832)],.047,steel)
    tube('Protective bow',[(a*.69,-1.742,.944),(a*.817,-.79,1.166),(a*.799,-.414,1.82),(a*.769,.467,1.787),(a*.618,1.598,1.212)],.033,steel)
    block('Ablative side pod',(a*.789,.019,.981),(.294,1.427,.381),red,.045)
    block('Service lid',(a*.951,.002,.989),(.049,1.212,.29),mag,.016)
    for j in range(7):
        block('Cooling fin',(a*.992,.474-j*.151,.996),(.052,.078,.196),char,.006,(.29,0,0),1)
    block('Bay rail',(a*.838,-1.202,1.022),(.111,1.32,.069),scar,.016)
    for y in [-1.38,1.38]:
        angle=-.095 if y>0 else .105
        rod('Axle strut',(a*.674,y,.58),(a*.533,y,1.094),.071,steel)
        block('Skirt',(a*.973,y,1.237),(.57,1.132,.042),char,.014,(angle,0,0),1)
        block('Formed fairing',(a*.928,y,1.289),(.624,1.124,.091),scar,.025,(angle,0,0))
        for j in [-1,1]:
            rod('Cover strut',(a*.669,y+j*.481,.88),(a*.88,y+j*.424,1.297),.026,mag)
            block('Ridge',(a*.989,y+j*.37,1.338+j*angle*.37),(.396,.037,.029),red,.007,(angle,0,0),1)
        block('Edge protector',(a*1.245,y,1.273),(.025,1.011,.106),char,.006,(angle,0,0),1)
        block('Retroreflector',(a*1.263,y-.201,1.284-.201*angle),(.015,.272,.067),ceramic,.003,(angle,0,0),1)
        block('Marker',(a*1.255,y+.41,1.278+.41*angle),(.015,.123,.047),siren)
    # Folded foil, clips, matrix of thermal ports.
    block('Charging bay',(a*.426,-1.394,1.014),(.604,.736,.336),char,.032)
    blanket((a*.437,-1.779,1.033),.541,.236,foil)
    for j in range(7):
        block('Exchanger',(a*.428,-1.602+j*.079,1.196),(.505,.046,.065),steel,.006,(.36,0,0),1)
    for z in (.93,1.145):
        rod('Foil retainer',(a*.181,-1.796,z),(a*.688,-1.796,z),.011,steel)
    # Vibration damped antennas and a small marker high enough to see over the bank.
    rod('Standpipe',(a*.694,-.615,1.183),(a*.702,-.621,1.968),.049,char,10)
    for j in range(6):cyl('Boot',(a*.702,-.621,1.844+j*.042),.06,.023,rubber,10)
    cyl('Mast',(a*.702,-.621,2.11),.042,.114,copper)
    rod('Whip',(a*.702,-.621,2.152),(a*.73,-.775,2.873 if a>0 else 2.512),.011,ink,6)
    block('Rear optics',(a*.614,-1.95,.83),(.397,.133,.219),ink,.036)
    for j in range(3):
        cyl('Taillight',(a*.612+(j-1)*.104,-2.019,.842),.043,.033,siren,10,Y,.003)
    block('Work light housing',(a*.393,2.021,.861),(.315,.137,.22),char,.04)
    for k in [-1,1]:cyl('Lamp',(a*(.389+.061*k),2.092,.874),.054,.043,beamL,12,Y,.005)
    rod('Recovery bar',(a*.675,-1.95,.565),(a*.737,-1.733,.928),.057,steel)
    stamp('Asset plate',(a*.787,-.21,1.439),'09',.158,ceramic,a*X)
    for k in range(3):
        cable('Flexible service line',(a*(.32+k*.065),-1.92,.772),(a*(.36+k*.085),-2.044,.551),
          (a*.811,-1.73,.415+k*.038),(a*.776,-1.39,.721),.024,hose if k else red)
    for i in range(4):block('Check plate',(a*(.43+i*.048),-.791,1.455),(.028,.012,.119),ceramic,0,(.12,.31,0))
rod('Rear guard',(-.884,-1.997,.558),(.884,-1.997,.558),.064,mag)
rod('Crash bar',(-.682,2.102,.702),(.682,2.102,.702),.05,steel)
for j in range(9):
    block('Radiator',((j-4)*.074,-1.973,.787),(.039,.084,.218),mag,.006,seg=1)
block('Bus',(0,-.14,1.733),(1.13,.827,.171),char,.061)
for z,r,h,m in [(1.81,.471,.093,steel),(1.918,.416,.16,mag),(2.042,.431,.156,ink),(2.134,.442,.043,red),(2.173,.408,.056,ceramic),(2.224,.279,.062,steel)]:
    cyl('Optical tracking station',(0,-.198,z),r,h,m,24,Z,.012)
for i in range(16):
    q=Quaternion(Z,TAU*i/16)
    p=V((0,-.198,2.061))+q@V((0,.433,0))
    block('Inspection window',p,(.09,.029,.044),siren if i%4==0 else ink,.007,q,1)
block('Amber housing',(0,-.569,2.187),(.529,.114,.104),char,.02)
block('Status strip',(0,-.637,2.188),(.428,.024,.049),siren,.009)
collection('09 | service panels and sensor harness')
face=Quaternion(X,-.589)
base=V((0,.862,1.442))
block('Plate gasket',base,(.87,.666,.036),ink,.013,face)
block('Access panel',base+face@Z*.023,(.795,.599,.033),mag,.009,face)
for i in range(9):
    block('Radiator vane',base+face@V((.114,(i-4)*.051,.058)),(.411,.028,.035),char,.004,face@Quaternion(X,.25),1)
for sign in [-1,1]:
    for side in [-1,1]:
        p=base+face@V((sign*.363,side*.245,.049))
        cyl('Quarter turn',p,.019,.014,steel,8,face@Z)
    block('Door cleat',(sign*.466,.938,1.416),(.073,.133,.067),steel,.014,face)
    for y in [-1.38,1.38]:
        for k in [-1,1]:
            for j in [-1,1]:
                z=1.344+j*(-1 if y>0 else 1)*.043
                cyl('Edge screw',(sign*.949+k*.178,y+j*.446,z),.016,.012,steel,8,Z)
        p=(sign*1.042,y-.096,1.342+(.009 if y>0 else -.009))
        block('Safety stripe',p,(.355,.154,.016),ceramic,.002,(-.095 if y>0 else .105,0,0),1)
    block('Feed fuse',(sign*.535,-.787,1.29),(.187,.098,.118),char,.009)
    for i in range(3):
        cable('Coolant return',(sign*(.492+.038*i),-.853,1.29),(sign*(.516+.039*i),-1.139,1.455),
              (sign*(.806+.042*i),-.837,1.362),(sign*.749,-1.202,.938),.013,chrome if i==1 else hose)
    for i in range(7):
        block('Shroud clip',(sign*.69,-.786,1.464-i*.035),(.051,.034,.016),steel)
    cyl('Hood port',(sign*.325,1.506,1.17),.107,.082,char,16,V((0,.159,1)),.008)
    ring('Charging lock',(sign*.325,1.519,1.207),.097,.06,.039,steel,12,V((0,.159,1)))
    rod('Recovery coupling',(sign*.437,2.056,.509),(sign*.437,2.102,.638),.052,red)
    torus('Tow eye',(sign*.437,2.102,.51),.064,.023,bronze,12,6,Y)
for j in range(6):
    block('HV warning stripe',(-.24+j*.095,1.649,1.132),(.037,.201,.012),ceramic,0,(-.16,0,.32))
stamp('Maintenance label',base+face@V((-.204,.134,.05)),'09',.133,enamel,face@Z,face@(-Y))
block('Warning badge',base+face@V((-.198,-.147,.05)),(.243,.089,.009),foil,.003,face)
for j in range(7):
    block('Warning hatched strip',base+face@V((-.292+j*.03,-.147,.057)),(.013,.089,.005),ink,0,face@Quaternion(Z,.29))

stamp('Serial',(0,-.771,1.467),'ASR   /   09',.089,enamel,(0,-1,.25))
export('interceptor.glb',.842,14)
build_running_gear()
studio()
save('Interceptor.blend')
if '--inspect' in sys.argv:
    scene.cycles.samples=9
    render('.cache/expansion/rig-rear.png')
    camera('Lead',(-5.11,5.539,2.496),(0,-.016,1.164),49)
    render('.cache/expansion/rig-front.png')
