"""Generate periodic 3D soil relief and integrate the fixed sun over the grains."""
from valley import *
def tile(N,seed,coarse):
    rng=np.random.default_rng(seed)
    Y,X=np.indices((N,N),dtype=np.float32)
    def layer(c):
        n=rng.normal(size=(c,c)).astype('f')
        return map_coordinates(n,[Y*(c/N),X*(c/N)],order=3,mode='grid-wrap')
    h=np.zeros_like(X);color=np.ones_like(X)
    weather=layer(8)*.7+layer(24)*.4
    for i,(c,m) in enumerate([(9,3.4),(19,1.7),(41,.78),(86,.39),(190,.188),(385,.128),(820,.066),(N,.037)]):
        if c>N:continue
        f=layer(c)
        h+=f*m*(.42 if not coarse else .62)*(.96-.22*weather)
        color+=f*.019
    texture=layer(170)*.6+layer(730)*.26
    # Stamp angular chips, pits and fallen dust into the heightfield.
    for k in range(12500 if coarse else 5300):
        i,j=rng.integers(0,N,2)
        r=(1.05+rng.random()**4*9.5)*(2.18 if k%33==0 else 1)
        if k%21==1 and coarse:r*=2.65
        if weather[i,j]>.38 and rng.random()>.14:continue
        patch=int(r*1.8)+2
        a=np.arange(-patch,patch+1); index=np.ix_((i+a)%N,(j+a)%N)
        y=a[:,None]/r; x=a[None,:]/r
        angle=rng.random()*6.28; c=np.cos(angle);s=np.sin(angle)
        u=x*c-y*s;v=(x*s+y*c)*rng.uniform(.87,1.75)
        f=texture[index]
        d=np.maximum(0,np.hypot(u,v)+.041*f+.04*np.cos(np.arctan2(u,v)*5+angle))
        if k%6==1:
            h[index]+=(.18*np.exp(-((d-1)*3.1)**2)-.75*np.maximum(1-d*d,0)**1.5)*r*rng.uniform(.06,.29)
        else:
            w=np.clip((1-d)*4.,0,1)
            mask=np.minimum(np.maximum((1.-d*d)*.9,.0),np.clip(.58+.1*f+.25*u+.07*v,.0,1))
            h[index]+=r*rng.uniform(.2,.84)*mask
            color[index]+=w*rng.uniform(-.32,.16)
            color[index]-=.05*np.exp(-((d-1.03)*5.1)**2)
    h+=rng.normal(0,.037 if coarse else .064,h.shape)
    color*=rng.normal(1.,.05 if coarse else .12,h.shape)
    borders=96
    big=np.pad(h,borders,mode='wrap')
    p,q=illum(big,1,np.pad(color,borders,mode='wrap'),.21)
    res=(p+.023*q)[borders:-borders,borders:-borders]
    print('mean',res.mean(),np.percentile(res,[1,5,25,50,75,95,99]))
    save('gravel' if coarse else 'powder',res,95)
if __name__=='__main__':
    tile(2048,925,True)
    tile(1024,584,False)
