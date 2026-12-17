"""Displace distant ridges with LROC PDS observations. Local slopes and the course
are art directed, including the scale, curvature, relief and position of ridges."""
import cv2, tifffile
from course import *
from scipy.ndimage import zoom
cv2.setNumThreads(3)
def f32(v):return np.asarray(v,dtype=np.float32)
def hood(h,sigma):return cv2.GaussianBlur(h.astype('f'),(0,0),sigma)
def illum(h,step,albedo,sharp=.08):
    # Horizon propagation from the right in the direction of the key. The
    # fractional row shift projects light diagonally along the valley.
    h=f32(h);dy,dx=np.gradient(h,step)
    sun=np.zeros_like(h);state=h[:,-1].copy()
    for j in range(h.shape[1]-1,-1,-1):
        state=np.maximum(h[:,j],(.67*state+.33*np.roll(state,1))-.267*step)
        sun[:,j]=state-h[:,j]
    incidence=(.267-dx+.33*dy)/np.sqrt(1.18*(1+dx**2+dy**2))
    shadow=1-smooth(0,sharp,sun)
    slope=np.clip(incidence/.246,0,3.8)
    direct=shadow*np.power(slope,.72)
    cavity=1.
    for size in [2,7,21]:
        cavity*=np.clip(1.+(h-hood(h,size))/(size*step)*.74,.6,1.07)
    return f32(np.clip(.016+.985*direct*cavity,0,2.6)*albedo),f32(cavity*albedo)
def save(name,p,q=93):
    # Convert the linear relative irradiance to a compact square-root encoding.
    out=np.uint8(np.clip(np.sqrt(np.maximum(p,0))*159,0,255))
    cv2.imwrite(str(TARGET/(name+'.webp')),out,[cv2.IMWRITE_WEBP_QUALITY,q])
def valley():
    # The projected DEM is a narrow strip. Overlapping lobes sample different
    # pieces of the mountain face. This is a fictional site, not a geodetic map.
    dem=tifffile.memmap(CACHE/'hadley.tif')
    assert dem.shape==(14311,2555)
    N=3072
    grid=np.arange(N,dtype='f')*1.25-1920
    x,s=np.meshgrid(grid,grid+640)
    # Stretch the basin between two valleys, without stretching either
    # the large faces of the mountain or the fine light and shadow on them.
    shifted=s-640-np.clip((s-640)*.805,-496,496)
    d=np.hypot(x,shifted)
    phi=np.arctan2(x,shifted)
    hump=np.zeros_like(d)
    for a in [-3.07,-2.1,-1.17,-.49,.48,1.4,2.26,3.28]:
        v=np.arctan2(np.sin(phi-a),np.cos(phi-a))
        mask=(np.abs(v)<.94)&(d>310)
        vs=v[mask]; ds=d[mask]
        # Map elevation samples on the flanks of Hadley Delta to a much
        # smaller stage. The real ridge spans several kilometres.
        u=1264+(vs*920)*np.sign(a)+278*np.sin(a*16.52+vs*1.68)
        rows=8030+(ds-406-100*np.sin(vs*3.6+a*13)+68*np.sin(a*21+vs*6))*4.13
        sample=map_coordinates(dem,[np.clip(rows,7870,13500),np.clip(u,554,2207)],order=1,mode='nearest')
        mag=.151*(.84+.17*np.sin(29.4*a))
        h=np.maximum(0,(sample+1822)*mag)*smooth(.94,.21,np.abs(vs))*smooth(330,840,ds)
        hump[mask]=np.maximum(hump[mask],h)
    # A notch on the approach axis keeps the mast against black sky.
    hump*=1-.49*np.exp(-np.square((phi+.035)/.326))
    hump*=1-.31*np.exp(-np.square((phi-1.88)/.61))
    hump*=1-smooth(1670,1909,d)
    print('terrain relief',hump.max(),flush=True)
    hill=np.zeros_like(d)
    for j,(n,mag) in enumerate([(225,20.8),(100,11.7),(54,6.2),(22,2.2),(11,1.22),(6,.62),(3.2,.27),(1.45,.135)]):
        v=noise(x,s,n,260+j)
        hill+=mag*v
    # Eroded terraces and broad, shallow basin.
    base=hump+(hill*.83+18+.016*d)*(.18+.82*smooth(80,610,d))
    base*=smooth(23,176,np.sqrt(x*x+np.maximum(abs(s-640)-597,0)**2))
    # Impact bowls with brighter edges.
    rng=np.random.default_rng(32)
    for _ in range(2900):
        u,v=rng.integers(0,N,2); radius=2+rng.random()**5*62
        rad=int(radius*1.73); row=slice(max(0,u-rad),min(N,u+rad+1));col=slice(max(0,v-rad),min(N,v+rad+1))
        m=1.0/radius
        z=np.hypot((x[row,col]-x[u,v])*.8,(s[row,col]-s[u,v])*.8)*m
        base[row,col]+=(.29*np.exp(-((z-1.14)*4.7)**2)-np.maximum(1-z*z,0)**1.5)*radius*rng.uniform(.12,.34)
    # Extend the gameplay area continuously into the distance.
    near=np.fromfile(TARGET/'run.bin',dtype='<i2').reshape(1217,449)*.002
    ext=np.fromfile(TARGET/'extension.bin',dtype='<i2').reshape(-1,609)*.002
    f=smooth(0,101,np.maximum(abs(x)-np.where(s>=416,152,112),abs(s-640)-720))
    zone=f<1
    ex,es=x[zone],s[zone]
    edge=map_coordinates(near,[(es+80)*2,(ex+112)*2],mode='nearest',order=1)
    q=es>=416
    edge[q]=map_coordinates(ext,[(es[q]-416)*2,(ex[q]+152)*2],mode='nearest',order=1)
    base[zone]=edge*(1-f[zone])+base[zone]*f[zone]
    base[zone]+=np.minimum(1,f[zone]*4)*(1-f[zone])*noise(ex,es,10,71)*1.37
    print('height',base.min(),base.max(),flush=True)
    f32(base[::4,::4]).tofile(CACHE/'valley.f32')
    np.int16(np.round(base[::4,::4]*50)).tofile(TARGET/'valley.bin')
    albedo=1+.09*noise(x,s,35,62)+.049*noise(x,s,7,63)+.07*noise(x,s,1.7,64)
    light,ao=illum(base,1.25,albedo,.9)
    # Lift the far scars just enough to read against the sky, retaining black crevices.
    save('valley',light*.79+.028*ao,91)
def meadow():
    h=np.load(CACHE/'course.npy')
    x,s=np.meshgrid(np.linspace(-112,112,897,dtype='f'),np.linspace(-80,528,2433,dtype='f'))
    hh=map_coordinates(h,[(s+80)*2,(x+112)*2],mode='nearest',order=3)
    main,low,rival=routes(s)
    d=np.minimum(abs(main-x),abs(low-x))
    dl=np.minimum(d,abs(rival-x)+15*(1-smooth(65,95,s)*(1-smooth(368,409,s))))
    # An unpaved run swept by previous crossings. The center is smoother.
    rough=smooth(1.6,5,dl+noise(x,s,1.7,442)*.48)
    hh+=noise(x,s,1.2,8)*(.011+.034*rough)+noise(x,s,.46,7)*(.008+.024*rough)
    tint=1+noise(x,s,14,65)*.082+noise(x,s,4.1,66)*.064+noise(x,s,.52,67)*.034
    tide=np.zeros_like(x)
    for i,p in enumerate([main,low,rival]):
        w=1 if i==0 else (smooth(127,154,s)*(1-smooth(295,341,s)) if i==1 else smooth(62,89,s)*(1-smooth(322,370,s))*.52)
        m=x-p
        for j in range(5):
            tire=abs(m+np.sin(.056*s+j*4)*.56+np.cos(s*.11-j*2.3)*.18+.63*(j-2))-1.05
            tide+=w*(.098*np.exp(-(tire/.207)**2)-.029*np.exp(-((tire-.31)/.22)**2))
    tint=tint*(1.12-.143*rough)-tide
    light,ao=illum(hh,.25,tint,.12)
    save('floor',light+.019*ao,95)
if __name__=='__main__':
    import sys
    if '--outer' not in sys.argv:meadow()
    valley()
