"""Dish Crater and the Last Light extension. The vehicle samples the very same
half-metre lattice the renderer uses. X is right, S increases toward the relay."""
from valley import *
import sys
S0,S1,RX,CTR=416,1360,152,758
def roads(s):
    main=curve([(416,-10),(454,-10),(504,3),(556,9),(638,-8),(670,-8),(715,-6),
                (774,-6),(832,-5),(858,-5),(924,13),(1002,-8),(1022,-8),
                (1083,7),(1166,7),(1233,-10),(1260,-10),(1360,-10)],s)
    trench=main+curve([(416,0),(628,0),(699,6.2),(737,8.9),(763,12.5),(793,15.2),(814,15.7),(864,0),(963,0),
                        (1030,-18),(1075,-22),(1120,-23),(1190,0),(1360,0)],s)
    pursuit=main-curve([(416,-12),(483,-10),(572,-9),(594,-8),(678,9.5),(715,11),(769,10),
                        (823,15),(881,10),(935,-10),(1010,-9.3),(1050,-9.4),(1100,-9.5),
                        (1148,-9.5),(1210,-10),(1360,-12)],s)
    # The interceptor's higher takeoff cuts across the last crest. The
    # tangent before the crest determines its whole flight, including X.
    attack=curve([(970,14),(994,3),(1009,2.3),(1033,10.5),(1057,21.2),
                  (1073,24.4),(1087,20.76),(1100,17.25),(1120,11.85),
                  (1176,-3.27),(1218,-17),(1244,-21),(1360,-22)],s)
    k=smooth(963,1005,s)
    pursuit=pursuit*(1-k)+attack*k
    return main,trench,pursuit
def band(d,l,r):
    return 1-smooth(l,r,abs(d))
def arc(t,f=1.):
    # Shallow launch table with room to catch both fast and short landings.
    return curve([(-48,0),(-34,.095),(-23,.55),(-12,1.4),(-5,2.19),(-1,2.63),(0,2.68),
                  (5,1.97),(14,.84),(22,.48),(39,1.03),(49,1.12),(62,.54),(78,0)],t)*f
def dims(x,s):
    r=np.hypot(x,(s-CTR)*1.045)
    main,trench,bot=roads(s)
    m,d,b=abs(x-main),abs(x-trench),abs(x-bot)
    return r,main,trench,bot,m,d,b
def terrain2(x,s):
    r,m,d,b,dx,dl,dr=dims(x,s)
    rng=np.random.default_rng(74329)
    valley=np.minimum(np.minimum(dx,dl),dr)
    rough=smooth(4.3,12.5,valley)
    # Room to catch a slide where both exits merge. A high shoulder on
    # either outside edge used to launch the rover across the final corner.
    rough*=1-smooth(1145,1172,s)*band(valley,9.3,16.4)
    rim=smooth(94,133,r)
    ring=band(s-CTR,104,157)
    grounds=curve([(416,0),(444,0),(487,1.6),(510,1.71),(560,1.24),(606,.22),
            (650,1.03),(696,0),(821,0),(893,.8),(965,-.72),(992,-.76),
            (1057,.19),(1110,.07),(1152,-1.7),(1220,.45),(1256,0),(1360,0)],s)
    # Flanking slopes, craters and the banked return line.
    n=0
    for i,(sz,amp) in enumerate([(61,2.88),(25,1.48),(13,.7),(6,.32),(2.8,.139),(1.2,.069),(.64,.032)]):
        n+=noise(x,s,sz,134+i)*amp
    fill=rough*((1-ring)+ring*(.024+rim*.976))
    h=grounds+n*fill+np.maximum(0,abs(x)*.17-4)*(1-.995*ring)*rough
    h+=rough*ring*(.00236*np.clip(r-74,0,47)**2+8*smooth(106,139,r))
    for i in range(1270):
        cx,cs=rng.uniform(-173,173),rng.uniform(393,1376)
        radius=.8+rng.random()**4*14
        u=np.where(abs(s[:,0]-cs)<radius*2)[0];v=np.where(abs(x[0]-cx)<radius*2)[0]
        if not u.size or not v.size:continue
        reg=np.ix_(u,v)
        k=np.hypot(x[reg]-cx,s[reg]-cs)/radius
        h[reg]+=fill[reg]*radius*rng.uniform(.11,.34)*(.215*np.exp(-((k-1.044)*4.8)**2)-np.maximum(0,1-k*k)**1.43)
    for cx,cs,rx,ry,a in [(-41,495,20,40,8),(47,549,29,48,9),(-41,635,12,42,9.5),
         (-57,920,33,29,9),(42,968,18,52,9),(-62,1059,24,54,10),(53,1131,23,37,9),(-58,1212,32,58,12)]:
        h+=a*np.exp(-((x-cx)/rx)**2-((s-cs)/ry)**2)*fill
    # A shorter hop through the saddle and a steep rim in the final sector.
    h+=arc(s-516,.45)*band(dx,11,21)
    # A north/south spine, two crossing lips, and the sheltered inner line.
    # The short landing rejoins the floor on a shallow gradient. For a
    # short jump stay right of the fin, for a long one keep the left rail.
    receiver=curve([(747,.661),(756,.76),(766,.92),(776,1.026),(785,.95),
                    (800,.472),(829,0)],s)
    long=smooth(748,756,s)
    h+=(arc(s-731,.94)*(1-long)+receiver*long)*band(x+6,5,17)
    h-=.59*band(x-11,5,12)*band(s-812,8,26)
    # Basalt fragments on this shallow plinth retain cover for the lower
    # exit without a steep sideways launch across the whole duel arena.
    h+=.59*band(s-812,8,21)*np.exp(-((x-3.04)/4.42)**2)*smooth(1.6,5.6,valley)
    for sign in (-1,1):
        # A diagonal approach to the central catch and reverse kickers at the perimeter.
        X=sign*x; a=(55-X)*.89+(s-728)*.46; w=(55-X)*.46-(s-728)*.89
        h+=arc(a-17,.73)*band(w,7,17)*smooth(10,24,X)
        h+=arc((s-CTR)*sign-9,.7)*band(X-75,7,22)
    for cx,cs,rx,ry,a in [(-40,795,12,18,3.3),(43,789,13,18,3.45),
            (-46,721,9,14,1.9),(38,698,16,9,2.1),(-49,681,13,12,1.68),
            (65,809,16,19,.89)]:
        h+=a*np.exp(-((x-cx)/rx)**2-((s-cs)/ry)**2)*smooth(3.6,9.5,valley)
    # Force the lumpy ramp to one side of the final fork. The far side hides
    # the rover until both lines rejoin in sight of the tower.
    h+=arc(s-1099,1.04)*band(dx,11,19.1)
    shoulder=curve([(1047,0),(1061,.36),(1073,1.05),(1088,2.84),(1095,4.04),
                    (1099,4.72),(1100,4.8),(1110,2.9),(1125,.35),(1145,0)],s)
    cut=smooth(1047,1060,s)*(1-smooth(1110,1131,s))*band(x-np.maximum(16.78,b),3.6,7.86)
    h=h*(1-cut)+(grounds+shoulder)*cut
    h-=1.58*band(s-1082,38,102)*band(dl,6,13)
    h+=4.55*band(s-1088,27,78)*np.exp(-((x-(m+d)*.5)/5.1)**2)*smooth(3.9,9,np.minimum(dx,dl))
    h+=.06*np.sin(x*.37+s*.092)+.015*noise(x,s,5.6,772)+.007*noise(x,s,2.1,773)+.005*noise(x,s,1.23,774)
    # Seam with the original, including both axles at the first relay.
    prev=np.fromfile(TARGET/'run.bin',dtype='<i2').reshape(1217,449)*.002
    t=np.maximum(smooth(427,467,s),smooth(418,429,s)*band(dr,5,14))
    keep=s<468
    h[keep]=h[keep]*t[keep]+map_coordinates(prev,[(s[keep]+80)*2,(x[keep]+112)*2],order=1,mode='nearest')*(1-t[keep])
    return h
def bake_floor(h):
    x,s=np.meshgrid(np.linspace(-RX,RX,RX*8+1,dtype='f'),np.linspace(S0,S1,(S1-S0)*4+1,dtype='f'))
    hh=map_coordinates(h,[(s-S0)*2,(x+RX)*2],order=3)
    r,m,d,b,dx,dl,dr=dims(x,s)
    rough=smooth(1.18,6,np.minimum(np.minimum(dx,dl),np.minimum(dr,abs(r-89)))+.64*noise(x,s,1.66,14))
    hh+=noise(x,s,1.12,13)*(.013+.025*rough)+noise(x,s,.51,818)*(.006+.016*rough)
    # Fine irregular scour follows the central routes and the racing banks.
    tint=1+noise(x,s,18,716)*.077+noise(x,s,5.4,65)*.049+noise(x,s,.71,779)*.043
    tracks=np.zeros_like(x)
    for j,ax in enumerate([x-m,x-d,x-b,r-89,r-74]):
        for i in range(4):
            tire=abs(ax+np.sin(.064*s+i*4+j)*.616+np.cos(x*.08-s*.095+i)*.24+.83*(i-1.5))-1.065
            amt=(.105 if j==0 else .07)
            tracks+=amt*(np.exp(-(tire/.192)**2)-.4*np.exp(-((tire-.28)/.19)**2))
    light,ao=illum(hh,.25,tint*(1.13-.15*rough)-tracks,.073)
    save('basin',light+.009*ao,94)
if __name__=='__main__':
    p=TARGET/'extension.bin'
    if '--floor' in sys.argv:
        h=np.fromfile(p,dtype='<i2').reshape(-1,609)*.002
    else:
        x,s=np.meshgrid(np.arange(-RX,RX+.01,.5,dtype='f'),np.arange(S0,S1+.01,.5,dtype='f'))
        h=terrain2(x,s)
        print(h.shape,h.min(),h.max(),flush=True)
        np.round(np.clip(h,-65,65)*500).astype('<i2').tofile(p)
        paths=np.stack(roads(np.arange(S0,S1+1))).round(4)
        (R/'src/simulation/roads.json').write_text(json.dumps(paths.tolist(),separators=(',',':'))+'\n')
    if '--grid' not in sys.argv:bake_floor(h)
