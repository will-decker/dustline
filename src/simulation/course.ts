import RAPIER from '@dimforge/rapier3d-compat'
import lines from './lines.json'
import roads from './roads.json'
export const clamp = (v:number, a=0, b=1) => Math.max(a, Math.min(v,b))
export const mix = (a:number,b:number,u:number)=>a+(b-a)*u
export const damp = (a:number,b:number,hz:number,dt:number)=>mix(a,b,1-Math.exp(-hz*dt))
export const smooth = (a:number,b:number,x:number)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
export const GRAVITY=1.62, STEP=1/120
export const GOAL=420, FINISH=1260, GATE_X=-10, GATE_HALF=7.6
export const CRATER=758, RIM=110, DISH={x:42,s:792}
export const POST_DISTANCE=9.36
export const GATES=[{x:-5,s:CRATER+82},{x:5,s:CRATER-82}]
export const receivers=GATES.flatMap(g=>[-1,1].map(sign=>({x:g.x+POST_DISTANCE*sign,s:g.s,r:.76,height:5.85})))
export const NX=449, NS=1217, EX=609, ES=1889
export type Mode='quick'|'chase'|'duel'|'private'
export const isArena=(m:Mode)=>m==='duel'||m==='private'
export function randomSequence(seed:number){
  return ()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296}
}
// s measures distance along the valley, opposite to the world Z axis.
export function line(s:number,route=0) {
  const ext=s>420, path=ext?roads[route]:lines[route]
  const t=clamp(s+(ext?-416:80),0,path.length-1.001),i=Math.floor(t)
  return mix(path[i],path[i+1],t-i)
}
export function separation(x:number,s:number) {
  return Math.min(Math.abs(x-line(s)),Math.abs(x-line(s,1)),s>24?Math.abs(x-line(s,2)):99)
}
export interface Boulder {x:number;s:number;r:number;angle:number;sizeY:number;kind:number;spine?:boolean}
export interface Solid {x:number;s:number;r:number;height:number}
export const wrecks:Solid[]=[
  {x:36,s:785,r:3.15,height:4.5},{x:48,s:799,r:3.1,height:4.6},
  {x:-43,s:794,r:5.6,height:4.8},{x:-49,s:798,r:3,height:3.4},
  {x:37,s:697,r:4.6,height:4.5},{x:-66,s:733,r:2.7,height:3.1},
  {x:45.9,s:783.7,r:3.93,height:4.93}
]
export const relics:Solid[]=[
  {...DISH,r:8.4,height:15},...wrecks,
  // Trace the edge buried in the regolith, matching the tilted reflector.
  ...[[21,771,2.9],[25,772,3.7],[30,774,4.1],[36,776,3.8],[41,778,4.4],
    [47,776,4.4],[52,773,3.8],[57,771,3.4],[61,768,2.7]].map(([x,s,r])=>({x,s,r,height:4.45}))
]
export const spans=[606,868]
function readGrid(d:Int16Array,w:number,h:number,u:number,v:number){
  const tx=clamp(u,0,w-1.0001),ty=clamp(v,0,h-1.0001)
  const i=tx|0,j=ty|0,k=j*w+i,a=tx-i,b=ty-j
  return (a+b<1 ? d[k]+(d[k+1]-d[k])*a+(d[k+w]-d[k])*b :
    d[k+w+1]+(d[k+w]-d[k+w+1])*(1-a)+(d[k+1]-d[k+w+1])*(1-b))*.002
}
export class Course {
  readonly boulders:Boulder[]=[]
  readonly obstacles:Solid[]=[]
  constructor(readonly data:Int16Array,readonly extension?:Int16Array) {
    if(data.length!==NX*NS||extension&&extension.length!==EX*ES)throw new Error('Course elevation grid is incomplete.')
    const rand=randomSequence(13431)
    for(let i=0;i<560;i++) {
      const s=rand()*514-39, x=rand()*146-73, r=.48+Math.pow(rand(),3)*3.8
      if(separation(x,s)<5.7+r*1.22 || (s<20&&Math.abs(x)<14) || s>390&&Math.abs(x+10)<25) continue
      this.boulders.push({x,s,r,angle:rand()*Math.PI*2,sizeY:.46+rand()*.91,kind:i%6})
    }
    if(!extension)return
    for(let i=0;i<1970;i++){
      const x=rand()*265-132.5,s=471+rand()*854,r=.53+rand()**2.65*5.1
      const radius=Math.hypot(x,(s-CRATER)*1.045)
      if(radius<112||separation(x,s)<7.5+r*1.33||s>1231&&Math.abs(x+10)<40)continue
      this.boulders.push({x,s,r,angle:rand()*6.283,sizeY:.49+rand()*.78,kind:i%6})
    }
    // Deliberately leave open braking zones behind each crest and under the dish.
    for(const [x,z,r] of [[-40,44,4.7],[-35,42,3.6],[-36,47,2.6],[55,35,3.7],[58,31,2.2],
      [-68,-30,2.7],[-65,-27,1.8],[30,-57,3.8],[33,-59,2.1],[-49,-65,3.1],
      [58,-14,2.9],[61,-17,2.2],[68,51,1.7],[-10,101,2.5],[80,49,2.3],[-86,37,3.3]]){
      const s=CRATER+z
      this.boulders.push({x,s,r,angle:rand()*6.283,sizeY:.82+rand()*.39,kind:this.boulders.length%6})
    }
    // The pocket behind the ridge is a line of exposed basalt. Keep the
    // racing lanes clear, and give the two side approaches a solid edge.
    for(const [x,s,r,sizeY] of [[3.37,799.7,1.35,1.55],[3.4,801.63,1.57,1.46],[3.22,803.6,1.35,1.48],[3.31,805.5,1.73,1.34],[3.28,807.7,1.54,1.27],
        [3.16,810.1,1.56,1.41],[3.39,812.4,1.67,1.28],[3.29,814.6,1.41,1.38],
        [3.18,816.68,1.61,1.48],[3.4,819.2,1.68,1.41],[3.17,821.3,1.46,1.29],[3.12,823.21,1.12,1.12]]){
      this.boulders.push({x,s,r,sizeY,angle:rand()*6.283,kind:this.boulders.length%6,spine:true})
    }
    this.obstacles.push(...relics,...this.boulders.filter(b=>Math.abs(b.s-CRATER)<123&&Math.abs(b.x)<122)
      .map(b=>({x:b.x,s:b.s,r:b.r*.86,height:b.r*b.sizeY})))
  }
  h(x:number,s:number) {
    return this.extension&&s>=416?readGrid(this.extension,EX,ES,(x+152)*2,(s-416)*2):
      readGrid(this.data,NX,NS,(x+112)*2,(s+80)*2)
  }
  install(world:RAPIER.World,mode:Mode='quick') {
    const arena=isArena(mode)
    if(mode!=='quick'&&!this.extension)throw new Error('Dish Crater elevation grid is missing.')
    // Rapier stores the samples by column. Only instantiate the portion of
    // the terrain played in this mode. Render geometry is shared across modes.
    const field=(radius:number,start:number,end:number)=>{
      const width=4*radius,depth=(end-start)*2,hs=new Float32Array((width+1)*(depth+1))
      for(let i=0;i<=width;i++) for(let j=0;j<=depth;j++) hs[i*(depth+1)+j]=this.h(i*.5-radius,end-j*.5)
      world.createCollider(RAPIER.ColliderDesc.heightfield(depth,width,hs,{x:radius*2,y:1,z:end-start})
        .setTranslation(0,0,-(start+end)*.5).setFriction(.48))
    }
    if(mode==='quick')field(68,-56,488)
    if(mode==='chase'){field(76,-56,615);field(134,615,904);field(76,904,1340)}
    if(arena)field(126,632,884)
    // A fixed rock outside both drivers' reach need not participate in the
    // broad phase. Activate whole 32 m blocks in a halo around each vehicle.
    const rolling=new Map<number,{x:number,s:number,rocks:Boulder[],live:RAPIER.Collider[]}>()
    const rock=(b:Boulder)=>world.createCollider(RAPIER.ColliderDesc.ball(b.r*.83)
      .setTranslation(b.x,this.h(b.x,b.s)+b.r*(b.sizeY*.64-.72),-b.s).setRestitution(.2))
    for(const b of this.boulders){
      if(b.spine)continue
      if(mode==='quick'?(Math.abs(b.x)>64||b.s>488):arena?Math.hypot(b.x,b.s-CRATER)>125:Math.abs(b.x)>124)continue
      if(mode!=='chase'){rock(b);continue}
      const x=Math.floor(b.x/32),s=Math.floor(b.s/32),id=s*16+x
      if(!rolling.has(id))rolling.set(id,{x:x*32+16,s:s*32+16,rocks:[],live:[]})
      rolling.get(id)!.rocks.push(b)
    }
    // One bevelled surface lets a late turn slide along this edge.
    if(mode!=='quick')world.createCollider(RAPIER.ColliderDesc.roundCuboid(.89,.92,12.1,.47)
      .setTranslation(3.28,1.28,-811.42).setFriction(.035).setRestitution(.117))
    if(mode!=='quick')for(const o of relics){
      world.createCollider(RAPIER.ColliderDesc.cylinder(o.height*.5,o.r)
        .setTranslation(o.x,this.h(o.x,o.s)+o.height*.5-.33,-o.s).setRestitution(.22))
    }
    if(arena)for(const o of receivers){
      const box=RAPIER.ColliderDesc.cylinder(3.05,o.r).setTranslation(o.x,this.h(o.x,o.s)+2.84,-o.s)
      world.createCollider(box.setRestitution(.23))
    }
    if(mode==='chase')for(const s of spans)for(const side of [-1,1]){
      const x=line(s)+side*20
      world.createCollider(RAPIER.ColliderDesc.cuboid(1.64,5.8,1.86).setTranslation(x,this.h(x,s)+4,-s))
    }
    if(!arena)for(const side of [-1,1])for(const s of mode==='quick'?[GOAL]:[GOAL,FINISH]){
      const x=GATE_X+side*(GATE_HALF+.5)
      world.createCollider(RAPIER.ColliderDesc.cuboid(.48,3,.68).setTranslation(x,this.h(x,s)+2,-s))
    }
    const blocks=[...rolling.values()]
    let lx=Infinity,ls=Infinity,rx=Infinity,rs=Infinity
    if(blocks.length)return (p:{x:number,s:number},r:{x:number,s:number,active:boolean})=>{
      if(Math.abs(p.x-lx)+Math.abs(p.s-ls)<5&&(!r.active||Math.abs(r.x-rx)+Math.abs(r.s-rs)<5))return
      lx=p.x;ls=p.s;rx=r.active?r.x:Infinity;rs=r.active?r.s:Infinity
      for(const b of blocks){
        const dist=Math.min(Math.max(Math.abs(b.x-lx),Math.abs(b.s-ls)),Math.max(Math.abs(b.x-rx),Math.abs(b.s-rs)))
        if(dist<43&&!b.live.length)b.live=b.rocks.map(rock)
        if(dist>60&&b.live.length){
          for(const item of b.live)world.removeCollider(item,false)
          b.live.length=0
        }
      }
    }
  }
  occluded(x:number,y:number,s:number,tx:number,ty:number,ts:number,obstacles=this.obstacles){
    const n=Math.ceil(Math.hypot(tx-x,ts-s)*1.35)
    for(let i=1;i<n;i++){
      const t=i/n
      if(this.h(mix(x,tx,t),mix(s,ts,t))>mix(y,ty,t))return true
    }
    if((s>610||ts>610)&&(s<913||ts<913)){
      const a=tx-x,b=ts-s,len=a*a+b*b+.0001
      for(const o of obstacles){
        const u=clamp(((o.x-x)*a+(o.s-s)*b)/len)
        if((x+u*a-o.x)**2+(s+u*b-o.s)**2 < o.r**2&&this.h(o.x,o.s)+o.height>mix(y,ty,u))return true
      }
    }
    return false
  }
}
