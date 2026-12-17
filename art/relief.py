"""A 5.72 m periodic patch of regolith with millimetre-scale relief.
Height, key irradiance and sky visibility share a compact material map.
This is an original procedural surface, independent of photographic assets."""
from valley import *

def relief(N=1792):
    rng=np.random.default_rng(409216)
    size=5.72
    step=size/N
    y,x=np.indices((N,N),dtype='f')
    def octave(n):
        return f32(map_coordinates(f32(rng.normal(size=(n,n))),[y*(n/N),x*(n/N)],order=3,mode='grid-wrap'))
    rough=.79+.33*octave(7)-.24*octave(16)
    h=f32(0.0009*octave(21)+0.00063*octave(56)+0.00034*octave(140))
    a=f32(1+.037*octave(167)+.034*octave(623)+.052*rng.normal(size=(N,N)))
    h+=octave(510)*.00021+f32(rng.normal(size=(N,N)))*.000091
    h*=np.clip(rough,.35,1.08)
    cracked=octave(315)
    # Cleave small fragments along random intersecting planes. Leave a
    # shallow depression at their base and embed a few exceptionally sharp
    # edges in the fine dust between them.
    for k in range(19300):
        i,j=rng.integers(0,N,2)
        if rng.uniform(.08,1.02)>rough[i,j]:continue
        r=1.04+10.8*rng.random()**5
        if k%64==0:r*=1.79
        size_px=int(np.ceil(r*1.83))
        d=np.arange(-size_px,size_px+1)
        ix=np.ix_((i+d)%N,(j+d)%N)
        theta=rng.uniform(0,np.pi)
        X=d[None,:]/r;Y=d[:,None]/r
        u=np.cos(theta)*X+np.sin(theta)*Y
        v=(np.cos(theta)*Y-np.sin(theta)*X)*rng.uniform(1.,2.18)
        rho=np.maximum(0.,np.hypot(u,v)+cracked[ix]*.043)
        if k%9==0:
            height=.16*np.exp(-((rho-1.09)*3.74)**2)-.5*np.maximum(0,1-rho**2)**1.6
            h[ix]+=height*step*r*rng.uniform(.25,.8)
            continue
        cut=np.minimum(.98-abs(u+.21*v),.87-abs(v-.38*u))
        cut=np.minimum(cut,1.09-rho+.089*cracked[ix])
        top=rng.uniform(.33,.69)+rng.uniform(-.27,.27)*u+rng.uniform(-.27,.27)*v+.038*cracked[ix]
        height=np.maximum(0,np.minimum(cut*2.,top))
        h[ix]+=step*r*rng.uniform(.39,1.34)*(height-.045*np.exp(-((rho-1.11)*4.2)**2))
        a[ix]+=np.clip(height*6,0,1)*rng.uniform(-.39,.08)
    h=np.clip(h,-.0098,.029)
    pad=90
    a=np.clip(a,.16,1.44)
    lux,ao=illum(np.pad(h,pad,mode='wrap'),step,np.pad(a,pad,mode='wrap'),.00065)
    lux=lux[pad:-pad,pad:-pad];ao=ao[pad:-pad,pad:-pad]
    rgb=np.stack([(h+.01)/.04,np.sqrt(lux+.017)*.618,ao*.72],axis=-1)
    # Store height in the alpha channel, bypassing chroma subsampling.
    albedo=np.clip(rgb[:,:,1],0,1)
    rgba=np.dstack([albedo*.67+rgb[:,:,2]*.33,albedo,albedo,np.round(rgb[:,:,0]*63)/63])
    assert np.isfinite(rgba).all()
    img=np.uint8(np.clip(rgba*255,1,255))
    cv2.imwrite(str(TARGET/'relief.webp'),img,[cv2.IMWRITE_WEBP_QUALITY,90])
    print('metres per texel',step,'height range',h.min(),h.max())
if __name__=='__main__':relief()
