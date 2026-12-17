"""The authored, repeatable 420 m run. +s is -Z in the game and +Y in Blender."""
from pathlib import Path
import json, numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter
from scipy.interpolate import PchipInterpolator
R=Path(__file__).resolve().parents[1]
CACHE=R/'.cache'
TARGET=R/'public/maps'
def smooth(a,b,x):
    f=np.clip((x-a)/(b-a),0,1)
    return f*f*(3-2*f)
def curve(points,t):
    return PchipInterpolator(*zip(*points))(np.clip(t,points[0][0],points[-1][0]))
def noise(x,s,freq,seed,order=3):
    field=np.random.default_rng(seed).normal(size=(256,256)).astype('f')
    return map_coordinates(field,[s/freq+84.9,x/freq+65.3],order=order,mode='grid-wrap')
def routes(s):
    main=curve([(-80,0),(0,0),(50,2.6),(115,-3),(154,-1),(202,5),(262,5),(310,0),(348,2),(411,-10),(470,-10)],s)
    low=main-curve([(-80,0),(125,0),(156,6),(197,22),(232,25),(264,21),(301,9),(340,0),(500,0)],s)
    side=main+curve([(-80,24),(33,19),(78,8),(118,8.7),(167,6.4),(196,8.7),(243,7.7),(282,8),(353,9),(420,12),(500,12)],s)
    return main,low,side
def lane_height(x,s):
    main,low,side=routes(s)
    # The profile has a tangent lead-in and a short, continuous lip. Both axles
    # must unload to begin free flight. A second grade receives the landing.
    base=curve([(-80,0),(-16,0),(0,0),(14,.045),(49,-.84),(76,-.47),(105,.47),(139,-.15),(174,-.18),
                (188,.02),(215,.04),(255,-.25),(287,-.89),(340,.59),(364,.72),(400,.05),(419,0),(495,0)],s)
    ramp=curve([(180,0),(189,.09),(199,.62),(207,1.39),(211,1.84),(213,2.07),(214,2.13),(219,1.42),(230,.46),
                (238,.58),(249,1.12),(256,1.19),(270,.65),(289,.05),(300,0)],s)
    path=base+ramp*(1-smooth(5.6,11.9,abs(x-main))) - 1.8*smooth(140,199,s)*(1-smooth(250,310,s))*(1-smooth(5,14,abs(x-low)))
    path+=.008*noise(x*0.56,s,2.6,12)+.021*noise(x*.55,s,6.6,13)+.005*noise(x,s,1.12,19)
    path+=.08*np.sin(x*.27+s*.095)*smooth(4,36,s)
    return path
def terrain(x,s):
    main,low,side=routes(s)
    dh=np.abs(x-main)
    dl=np.abs(x-low)
    dr=np.abs(x-side)
    d=np.minimum(dh,dl)
    rs=smooth(14,40,s)*(1-smooth(390,438,s))
    rough=smooth(3.8,13,np.minimum(d,dr+14*(1-rs)))
    ground=lane_height(x,s)
    n=0
    for i,(size,a) in enumerate([(48,1.85),(24,1.25),(11,.62),(5,.26),(2.1,.122),(.96,.076),(.58,.029)]):
        n+=noise(x,s,size,35+i)*a
    ground+=n*rough
    ground+=np.maximum(0,.17*abs(x)-3)*(.67+.43*noise(x,s,42,187))*rough
    # The bank shields the inside of the fork. Its skirt meets the run with a camber.
    rib=(main+low)*.5
    bank=np.exp(-((x-rib+.66*np.sin(s*.24))/4.55)**2)*smooth(158,194,s)*(1-smooth(262,296,s))
    ground+=bank*smooth(2.2,7.3,d)*(5.2+.74*noise(x,s,7,47)+.22*noise(x,s,2.2,43))
    # A break in the right rim reveals the pursuer. Shelves frame the relay.
    ground+=np.exp(-((x-(main+8.4))/3.45)**2)*smooth(-7,34,s)*(1-smooth(46,75,s))*3.9
    for cx,cs,rx,ry,h in [(-36,46,16,23,5),(37,120,17,29,4),(-47,270,15,26,5),(53,320,23,36,6),(-38,379,14,32,4.9)]:
        ground+=h*np.exp(-((x-cx)/rx)**2-((s-cs)/ry)**2)*rough
    # Soft rims, collapsed pits and fresh ejecta. Keep the two driving lines clear.
    rng=np.random.default_rng(402)
    craters=[(-15,65,10,1.9),(24,155,8,1.85),(-24,122,10,2.8),(5,365,7.9,1.7),(-26,341,17,4)]
    for i in range(710):
        r=1+rng.random()**3*12
        craters.append((rng.uniform(-140,140),rng.uniform(-95,537),r,r*rng.uniform(.075,.24)))
    for cx,cs,r,dep in craters:
        a=abs(s[:,0]-cs)<r*1.98
        b=abs(x[0,:]-cx)<r*1.98
        if not (a.any() and b.any()):continue
        reg=np.ix_(a,b)
        q=np.sqrt(((x[reg]-cx)/r)**2+((s[reg]-cs)/r)**2)
        ground[reg]+=dep*rough[reg]*(.265*np.exp(-((q-1.035)*4.8)**2)-np.maximum(1-q*q,0)**1.55)
    return ground
if __name__=='__main__':
    x,s=np.meshgrid(np.arange(-112,112.01,.5),np.arange(-80,528.01,.5))
    h=terrain(x,s)
    print(h.shape,h.min(),h.max())
    np.save(CACHE/'course.npy',h)
    np.round(h*500).astype('<i2').tofile(TARGET/'run.bin')
    paths=np.stack(routes(np.arange(-80,529))).round(4)
    (R/'src/simulation/lines.json').write_text(json.dumps(paths.tolist(),separators=(',',':'))+'\n')
