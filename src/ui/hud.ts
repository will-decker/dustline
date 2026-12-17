import { Vector2,Vector3 } from 'three'
import type { Stage } from '../render/stage'
import { COOLDOWN, WARN, type Encounter, type Signal } from '../simulation/encounter'
import { accent as orange } from '../palette'
import { ARENA_COOLDOWN, SHOOT_RANGE } from '../simulation/arena'
import { clamp, CRATER, DISH, RIM, wrecks, smooth } from '../simulation/course'
const paper='#fffefa',mist='#e0e5e9',ice='#8bf3ff',amber='#ffb153',red='#ff6344'
const mono='"IBM Plex Mono",monospace'
const speedFont='"Barlow Condensed",sans-serif'
const object=new Vector3()
const TAU=2*Math.PI
const shieldTime=(seconds:number)=>(Math.ceil(seconds*10)/10).toFixed(1)
export function chrono(t:number) {
  const ms=Math.round(t*100)
  return String(Math.floor(ms/6000)).padStart(2,'0')+':'+((ms%6000)*.01).toFixed(2).padStart(5,'0')
}
export function stabilize(g:Encounter,cursor:Vector2,out:Vector2,aspect:number){
  const car=g.player,t=g.elapsed
  const jitter=(1-smooth(.006,.095,car.air))*(clamp(Math.abs(car.speed)/16)*.006+clamp(car.shock+.065*Math.abs(car.drift))*.02)
  out.set(cursor.x+jitter*(Math.sin(t*24.21)+.5*Math.sin(t*9.5))/aspect,cursor.y+jitter*(.76*Math.sin(t*27.2)+.58*Math.sin(t*16.1))+.014*g.fireFlash)
  return out
}
export class Hud{
  ctx:CanvasRenderingContext2D
  w=0;h=0;scale=1
  private flash=''
  private until=0
  private color=paper
  private wash!:CanvasGradient
  private lens!:CanvasGradient
  private contactAt=-1
  private contactForce=0
  private skill=''
  private skillUntil=0
  private comboAt=-1
  private split=''
  private splitUntil=0
  private splitColor=ice
  private best:number[]=[]
  private retreat=false
  private controlsTop=0
  countdown=0
  ping=0
  constructor(readonly canvas:HTMLCanvasElement,readonly touch:boolean){
    this.ctx=canvas.getContext('2d')!
    this.resize()
  }
  resize(){
    this.controlsTop=0
    const dpr=Math.min(2,devicePixelRatio,Math.sqrt(2600000/(innerWidth*innerHeight)))
    const width=this.canvas.width=Math.round(innerWidth*dpr),height=this.canvas.height=Math.round(innerHeight*dpr)
    this.scale=dpr*clamp(Math.min(innerWidth/1240,innerHeight/810),.78,1.92)
    this.w=width/this.scale;this.h=height/this.scale
    const c=this.ctx;c.setTransform(this.scale,0,0,this.scale,0,0)
    const g=this.wash=c.createLinearGradient(0,0,0,this.h)
    g.addColorStop(0,'rgba(2,4,6,.57)');g.addColorStop(.168,'rgba(2,4,6,0)')
    g.addColorStop(.753,'rgba(2,4,6,0)');g.addColorStop(1,'rgba(1,2,5,.72)')
    const lens=this.lens=c.createRadialGradient(.5,.5,.36,.5,.5,.71)
    lens.addColorStop(0,'#b57e3200');lens.addColorStop(.37,'#ba852709')
    lens.addColorStop(.65,'#83521720');lens.addColorStop(1,'#100b07a8')
  }
  clear(g:Encounter){
    this.until=this.skillUntil=this.splitUntil=this.contactForce=0
    this.flash=this.skill=this.split='';this.retreat=false
    this.contactAt=this.comboAt=-1
    // split() has already updated the record by the time its event arrives.
    // Keep the previous cumulative marks, including across a trip to the menu.
    if(g.mode==='chase')g.bestSplits.forEach((v,i)=>this.best[i]=Math.min(this.best[i]??Infinity,v))
  }
  event(e:Signal,g:Encounter){
    const show=(s:string,duration:number,tint=paper)=>{this.flash=s;this.until=g.elapsed+duration;this.color=tint}
    const skill=(s:string,duration=1.6)=>{this.skill=s;this.skillUntil=g.elapsed+duration}
    if(e.actor===1)return
    switch(e.cue){
      case 'sector':{
        const i=g.sector-1,stamp=g.sectorSplits[i],prior=this.best[i]
        const delta=stamp-(prior??stamp)
        const record=prior===undefined?chrono(stamp):(delta<0?'−':'+')+Math.abs(delta).toFixed(2)+'s'
        this.split='SPLIT 0'+g.sector+'  '+record
        this.splitUntil=g.elapsed+3.2;this.splitColor=delta>0?amber:ice
        this.best[i]=Math.min(prior??Infinity,g.bestSplits[i])
        show('Checkpoint   /   '+g.energy+'% charge',1.86,ice);break
      }
      case 'boost':if(this.skillUntil<=g.elapsed)skill('OVERDRIVE',.78);break
      case 'perfect_land':skill(g.mode==='private'?'CLEAN LANDING':'CLEAN LANDING · SURGE',2.05);break
      case 'near_miss':skill(g.mode==='private'?'NEAR MISS':'NEAR MISS · +BOOST');break
      case 'combo':this.comboAt=g.elapsed;break
      case 'steal':show(e.strength?'Rival has the cell':'Cell secured',1.33,e.strength?'#ff805c':ice);break
      case 'drop':show(e.strength?'Cell loose  /  Go!':'Cell lost',1.27,e.strength?ice:'#ff805c');break
      case 'recover':if(!e.strength)show('Rover recovered',1.25);break
      case 'point':show(e.strength?'Rival scores':'Delivered',1.82,e.strength?'#ff805c':ice);break
      case 'emerge':show(g.sector?'Interceptor rejoining':'Interceptor on the right',1.81,orange);break
      case 'stagger':
        if((e.strength??0)>1)skill(g.mode==='private'?'AIR HIT':'AIR HIT · +BOOST',1.85)
        else show('Rival slowed',1.15,ice)
        break
      case 'clear':show('Contact lost',1.49,ice);break
      case 'hit':show(g.arena?'Motor slowed':g.energy<=20?'Cell critical':'Cell hit   −20%',1.16,orange);break
      case 'land':
        this.contactAt=g.elapsed;this.contactForce=clamp((e.strength??0)-.46)
        if(g.player.lastFlight>.76&&g.player.jumpDistance>7&&g.player.landing>.15)
          show(Math.round(g.player.jumpDistance)+' m jump    /    '+g.player.lastFlight.toFixed(2)+' s',1.45)
        break
    }
  }
  private visor(t:number,reduced:boolean){
    const {ctx:c,w,h}=this
    c.save();c.scale(w,h)
    c.fillStyle=this.lens;c.fillRect(0,0,1,1)
    // An open, shallow helmet aperture. Keep the central field untinted,
    // and draw instruments and navigation marks on top of the optics.
    for(let i=0;i<2;i++){
      if(i){c.translate(0,1);c.scale(1,-1)}
      c.beginPath();c.moveTo(0,.093)
      c.bezierCurveTo(.045,.006,.219,.006,.5,.006)
      c.bezierCurveTo(.781,.006,.955,.006,1,.093)
      c.strokeStyle='#ecb96354';c.lineWidth=1.3/h;c.stroke()
      c.lineTo(1,0);c.lineTo(0,0);c.closePath();c.fillStyle='#040508e3';c.fill()
    }
    c.restore()
    const age=t-this.contactAt
    if(reduced||!this.contactForce||age<0||age>.46)return
    c.save()
    for(let i=0;i<28;i++){
      const x=w*(.012+(i*47%99)*.00176),y=h*(.11+(i*73%89)*.0086)
      c.globalAlpha=this.contactForce*(1-age/.46)*(.42+.36*Math.sin(i*17+age*23))
      c.fillStyle=i%3?'#ffe5bb':'#fffcf6'
      c.beginPath();c.arc(i%2?x:w-x,y-8*age,.6+i%5*.24,0,TAU);c.fill()
    }
    c.restore()
  }
  private speedLines(t:number,speed:number){
    const {ctx:c,w,h}=this
    c.save();c.lineWidth=1.17;c.strokeStyle='#d6f9ff'
    for(const side of [-1,1])for(let i=0;i<10;i++){
      const u=(t*(1.78+i%3*.32)+i*.618+side*.21+1)%1
      const x=side*w*(.407+.10*u),y=h*((i+.32)/10-.5)*(.87+u*.16)
      const reach=.022+(i%4)*.011
      c.globalAlpha=(.085+.17*speed)*Math.sin(u*Math.PI)
      c.beginPath();c.moveTo(w*.5+x,h*.45+y)
      c.lineTo(w*.5+x*(1+reach),h*.45+y*(1+reach));c.stroke()
    }
    c.restore()
  }
  draw(g:Encounter,st:Stage,aim:Vector2,locked:boolean,freeAim:boolean){
    const {w,h,ctx:c}=this
    const p=g.player,r=g.rival,t=g.elapsed
    // Leave the reticle, attack bearing and driving instruments at full
    // contrast. Ease the timing and route furniture back after contact.
    const focus=Math.max(smooth(.09,.48,p.air),this.contactForce*(1-smooth(.12,.69,t-this.contactAt)),
      smooth(0,.23,g.hitFlash),smooth(.12,.33,g.hitMark),.65*g.boostSurge)
    const peripheral=1-.44*focus
    const compact=w<850,margin=compact?22:39,y=compact?34:46
    const text=(s:string,x:number,y:number,size=13,fill=paper,align:CanvasTextAlign='left',font=mono,weight=500)=>{
      c.font=weight+' '+size+'px '+font
      c.fillStyle=fill;c.textAlign=align;c.textBaseline='middle'
      c.fillText(s,x,y)
    }
    const path=(pts:number[],color:string,line=1.7,fill=false)=>{
      c.beginPath();c.moveTo(pts[0],pts[1])
      for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1])
      if(fill){c.fillStyle=color;c.fill()}
      else {c.strokeStyle=color;c.lineWidth=line;c.stroke()}
    }
    const meter=(x:number,y:number,radius:number,tint:string,weight:number,fraction=1,start=-Math.PI*.5)=>{
      c.beginPath();c.arc(x,y,radius,start,start+fraction*TAU);c.lineWidth=weight;c.strokeStyle=tint;c.stroke()
    }
    c.clearRect(0,0,w,h)
    c.globalAlpha=1-.28*focus
    c.fillStyle=this.wash;c.fillRect(0,0,w,h);c.globalAlpha=1
    if(st.seated)this.visor(t,st.film.reduced)
    if(g.boosting&&!st.film.reduced)this.speedLines(t,smooth(9,22,p.speed))
    c.shadowColor='#000c';c.shadowBlur=3.7*this.scale;c.shadowOffsetY=this.scale
    const arena=g.arena,xRight=w-margin-(compact?50:62)
    const dest=st.set.gate
    const d=Math.max(0,Math.ceil(-dest.z-p.s))
    if(!arena){
    const remaining=g.energy/20,alarm=g.energy<=20
    if(alarm)c.globalAlpha=.86+.14*Math.sin(t*9)
    const tint=alarm?'#ff4530':orange
    path([margin+7,y-12,margin-1,y+1,margin+5,y+1,margin+3,y+10,margin+14,y-4,margin+8,y-4,margin+12,y-12],tint,1,true)
    text('CELL',margin+22,y-1,13,paper)
    text(g.energy+'%',margin+137,y-1,14,alarm?tint:paper,'right')
    for(let i=0;i<5;i++){
      c.fillStyle=i<remaining?tint:'#ffffff35'
      const x=margin+i*28
      c.fillRect(x,y+17,24,5)
    }
    c.globalAlpha=peripheral
    const dx=dest.x-p.x
    text(g.mode==='quick'?'RELAY 06':['CHECKPOINT  01','DISH CRATER','RELAY 06'][g.sector],xRight,y-3,12,mist,'right')
    if(g.mode==='chase'&&!compact){
      const len=Math.min(221,w*.166),start=w/2-len/2
      c.fillStyle='#ffffff55';c.fillRect(start,y+3,len,1.6)
      c.fillStyle=orange;c.fillRect(start,y+3,len*clamp(p.s/g.goal),2)
      for(const at of [0,420,868,g.goal]){
        c.fillStyle=p.s>=at?orange:paper;c.fillRect(start+at*len/g.goal-1,y,2,8)
      }
    }
    text(d+' m',xRight,y+17,18,paper,'right')
    c.globalAlpha=1
    // Point at the actual gate on the last bend. Out of frame the marker
    // remains on the matching edge, indicating which way to recover.
    object.copy(st.set.gate)
    object.y+=4.19
    object.project(st.camera)
    const bx=(.5+.5*object.x)*w,by=(.5-.5*object.y)*h
    const side=dx*Math.cos(p.heading)-(-dest.z-p.s)*Math.sin(p.heading)
    const offscreen=object.z>1||bx<48||bx>w-48
    this.retreat=offscreen
    if(!st.rear&&(d<102||offscreen)&&d>6){
      const x=offscreen?(side>0?w-54:54):bx,y=offscreen?h*.39:clamp(by,101,h*.61)
      c.save();c.translate(x,y)
      if(offscreen)c.rotate(side>0?-Math.PI/2:Math.PI/2)
      path([-12,-6,0,2,12,-6],ice,3.3)
      path([-8,-14,0,-9,8,-14],paper,1.7)
      c.restore()
    }
    }else{
      const red='#ff745b',carrier=arena.carrier
      for(let j=0;j<2;j++){
        const x=margin+j*(compact?69:94)
        text(j?'RIVAL':'YOU',x,y-3,compact?11:13,j?red:paper)
        for(let n=0;n<3;n++){
          c.fillStyle=arena.points[j]>n?(j?red:ice):'#ffffff45'
          c.fillRect(x+n*(compact?17:23),y+13,compact?14:20,5)
        }
      }
      const ring=arena.gate
      const goal=carrier===0
      const waiting=arena.respawning>0
      if(goal)object.set(ring.x,g.course.h(ring.x,ring.s)+5.6,-ring.s)
      else if(carrier===1){object.copy(r.pos);object.y+=3.2}
      else {object.copy(arena.cell);object.y+=1.97}
      const target=goal?'DELIVER':waiting?'NEXT CELL':carrier===1?'INTERCEPT':'TAKE CELL'
      const radarColor=goal?ice:carrier===1?red:orange
      const range=Math.hypot(object.x-p.x,object.z+p.s)
      text(target,xRight,y-4,12,radarColor,'right')
      text(waiting?arena.respawning.toFixed(1)+' s':Math.ceil(range)+' m',xRight,y+16,17,paper,'right')
      const tx=object.x,tz=object.z
      const yaw=st.heading+(st.rear?Math.PI:0)
      const bearing=Math.atan2(tx-p.x,-tz-p.s)-yaw
      object.project(st.camera)
      const px=(1+object.x)*w*.5,py=(1-object.y)*h*.5
      const onscreen=object.z<1&&px>52&&px<w-52&&py>55&&py<h-66
      if(!waiting&&!this.countdown){
        if(onscreen&&(carrier!==1||g.hidden)&&range>3){
          const dy=clamp(py-16,67,h*.66)
          c.save();c.translate(px,dy)
          if(goal){
            path([-15,-8,0,2,15,-8],ice,3.4);path([-9,-16,0,-10,9,-16],paper,1.9)
          }else{
            path([0,-10,9,0,0,10,-9,0,0,-10],radarColor,2.7)
            path([-3,0,3,0],paper,2.5)
          }
          if(range>15)text(goal?'GATE '+(arena.gateIndex?'B':'A'):carrier===1?'RIVAL':'CELL',0,-25,12,paper,'center')
          c.restore()
        }else if(!onscreen){
          const right=Math.sin(bearing)>0
          const x=right?w-38:38,yy=h*.445
          c.save();c.translate(x,yy);if(!right)c.scale(-1,1)
          path([-3,-9,7,0,-3,9],radarColor,3)
          path([-10,-6,-4,0,-10,6],paper,1.5)
          c.restore()
          if(Math.cos(bearing)<-.2)text('BEHIND',x,yy+23,10,paper,'center')
        }
      }
      // Rotating, rover-oriented overview of the entire crater. The arrow
      // points forward. Wrecks, the active goal and the cell share one scale.
      if(!compact||!this.touch){
        const radius=compact?49:72
        const cx=w-margin-radius,cy=h-radius-(this.touch?123:34)
        c.save();c.shadowBlur=0;c.globalAlpha=peripheral
        c.beginPath();c.arc(cx,cy,radius,0,TAU);c.fillStyle='rgba(2,6,9,.56)';c.fill()
        meter(cx,cy,radius,'#ffffff68',1.25);meter(cx,cy,radius*.53,'#ffffff21',1)
        c.translate(cx,cy);c.rotate(-p.heading)
        const pt=(x:number,s:number):[number,number]=>[x*radius/RIM,(CRATER-s)*radius/RIM]
        for(const b of [DISH,...wrecks]){
          c.beginPath();c.arc(...pt(b.x,b.s),b===DISH?6:2.8,0,TAU)
          c.fillStyle='#ffffff43';c.fill()
        }
        const [gx,gy]=pt(ring.x,ring.s)
        path([gx-6,gy-2,gx-6,gy+2,gx+6,gy+2,gx+6,gy-2],ice,2)
        // Keep the active gate's letter upright on the rotating overview.
        if(!compact){
          c.save();c.translate(gx,gy+Math.sign(gy)*9.7);c.rotate(p.heading)
          text(arena.gateIndex?'B':'A',0,0,10,ice,'center')
          c.restore()
        }
        const [rx,ry]=pt(r.x,r.s),[mx,my]=pt(p.x,p.s)
        c.beginPath();c.arc(rx,ry,3.7,0,TAU);c.fillStyle=red;c.fill()
        if(carrier!==-1)meter(carrier?rx:mx,carrier?ry:my,7,orange,1.7)
        else if(!waiting){
          const [x,z]=pt(arena.cell.x,-arena.cell.z)
          path([x,z-4,x+4,z,x,z+4,x-4,z],orange,2,true)
        }
        c.translate(mx,my);c.rotate(p.heading)
        path([0,-6,4.8,5,0,3,-4.8,5],paper,2,true)
        c.restore()
        if(this.ping>0&&!compact)text(this.ping+' MS',cx,cy+radius+15,10,mist,'center')
      }
    }
    const speed=Math.round(Math.hypot(p.vel.x,p.vel.z)*3.6)
    // Read the actual control row once after layout. In portrait, the
    // extra buttons sit above a separate strip reserved for guidance.
    if(this.touch&&!this.controlsTop)this.controlsTop=document.getElementById('touch')!.getBoundingClientRect().top*h/innerHeight
    const y0=this.touch?this.controlsTop-(w<=h?51:33):h-44
    if(!st.seated||compact){
      const small=compact||this.touch&&h<550
      const hasBoost=g.mode!=='private'
      const v=(p.speed<-.37?'−':'')+String(speed).padStart(2,'0')
      const baseline=y0-(hasBoost?small?36:44:4)
      text(v,margin-1,baseline,small?36:54,paper,'left',speedFont,700)
      text('KM/H',margin+8+c.measureText(v).width,baseline+(small?6:10),small?10:12,mist)
      if(hasBoost){
        const ready=g.boostCharge>.05,active=g.boosting
        const tint=active?paper:ready?ice:mist
        const width=small?105:170,bar=y0-9
        c.save()
        c.fillStyle='#071117ae';c.fillRect(margin-1,bar-1,width+2,7)
        c.fillStyle='#bbd1db47';c.fillRect(margin,bar,width,5)
        if(ready){c.shadowColor=active?'#affbff':'#51eaff88';c.shadowBlur=(active?9:4)*this.scale}
        c.shadowOffsetY=0;c.fillStyle=tint;c.fillRect(margin,bar,width*g.boostCharge,5)
        c.shadowBlur=0;c.fillStyle='#071723c2'
        for(let i=1;i<5;i++)c.fillRect(margin+width*i/5,bar,1.6,5)
        c.restore()
        const legend=this.touch?'BOOST':active||!ready?'OVERDRIVE':'[SHIFT] OVERDRIVE'
        text(legend,margin,y0+11,small?10:12,tint)
        if(!small||this.touch)text(Math.round(g.boostCharge*100)+'%',margin+width,y0+11,small?10:12,tint,'right')
      }
    }
    if(!arena&&(!this.touch||!compact)){
      c.globalAlpha=peripheral
      text(chrono(t),w-margin,y0+2,16,paper,'right')
      c.globalAlpha=1
    }
    const screenR=object.copy(r.pos)
    screenR.y+=.56;screenR.project(st.camera)
    const ex=(screenR.x+.0)*w*.5+w*.5,ey=(1-screenR.y)*h*.5
    const range=p.pos.distanceTo(r.pos)
    const visible=r.active&&!g.hidden&&range<(arena?SHOOT_RANGE:62)&&screenR.z<1&&ex>0&&ex<w&&ey>0&&ey<h
    if(visible){
      const size=clamp(h/(range+7)*1.34,17,81)
      const warning=g.warning>0
      const markY=ey-size-9
      const shield=arena?.shield[1]??0
      const status=g.stun>0||shield>0?ice:warning||arena?'#ff7252':orange
      if(warning){
        const urgency=1-g.warning/WARN
        c.globalAlpha=.44+.22*Math.sin(t*31)+.32*urgency
        const gap=size+12+26*(1-urgency)
        for(const sign of [-1,1]){
          const x=ex+sign*gap
          path([x-sign*8,ey-14,x,ey-14,x,ey+14,x-sign*8,ey+14],status,2.3)
        }
        c.globalAlpha=1
      }
      if(markY>26){
        if(g.stun>.1){
          path([ex-4,markY-7,ex-4,markY+2,ex-9,markY-3],ice,2)
          path([ex+4,markY-7,ex+4,markY+2,ex+9,markY-3],ice,2)
        }else{
          path([ex-8,markY-5,ex,markY+2,ex+8,markY-5],status,2.4)
        }
        // Give both drivers the same countdown, including an extended
        // pickup window after a long exchange. It follows the rival.
        if(shield>.02)text('SHIELD '+shieldTime(shield),clamp(ex,44,w-44),Math.max(14,markY-20),11,ice,'center')
        else if(warning)text('PULSE',clamp(ex,29,w-29),Math.max(14,markY-20),12,paper,'center')
      }
    }
    // The angle is measured in the live camera basis, including glances,
    // reverse view and hazards behind the driver. It is independent of aim.
    if(r.active&&(g.warning>0||g.hitFlash>0||g.pulses.some(pulse=>pulse.incoming))){
      object.subVectors(r.pos,p.pos).transformDirection(st.camera.matrixWorldInverse)
      const bearing=Math.atan2(object.x,-object.z)
      const hit=g.hitFlash>0,urgent=1-clamp(g.warning/WARN)
      const radius=clamp(Math.min(w,h)*.097,44,84),color=hit||urgent>.72?red:amber
      c.save();c.translate(w*.5,h*.5);c.rotate(bearing)
      if(hit)c.globalAlpha=smooth(0,.25,g.hitFlash)
      const spread=.044+urgent*.039
      meter(0,0,radius,'#09090799',6,spread,-Math.PI*(.5+spread))
      meter(0,0,radius,color,hit?4:2.9,spread,-Math.PI*(.5+spread))
      path([-7,-radius-5,0,-radius-13,7,-radius-5],color,1,true)
      if(hit)path([-7,-radius+8,0,-radius+4,7,-radius+8],paper,2)
      c.restore()
    }
    const mid=w*.5,base=this.touch?this.controlsTop-18:st.seated&&h>500?h*.938:h-47
    const steadiest=p.air>.112
    const cue=(label:string,x:number,y:number,color:string,size=14)=>{
      c.shadowColor='#000';c.shadowBlur=6*this.scale
      text(label.toUpperCase(),x,y,size,color,'center')
    }
    if(this.countdown>0){
      text(String(Math.ceil(this.countdown)),mid,h*.32,81,paper,'center',speedFont,700)
      cue('First to three deliveries',mid,h*.32+56,ice,14)
    }else if(st.rear){
      cue('Rear view',mid,base,paper)
    }else if(arena){
      const carrier=arena.carrier
      if(g.blockedFor>.72)cue(this.touch?'Reverse or recover':'S   Reverse     /     R   Recover',mid,base,orange,compact?12:14)
      else if(g.hidden&&carrier===1)cue('Rival in cover',mid,base,paper)
      else if(steadiest&&carrier!==0)cue('Steady aim   /   '+p.air.toFixed(1)+' s',mid,base,ice)
      else if(arena.respawning>0)cue('Return to centre',mid,base,ice)
      else if(carrier===0)cue('Deliver to the blue gate',mid,base,ice,compact?12:14)
      else if(carrier===1)cue(arena.shield[1]>.35?'Cut them off at gate '+(arena.gateIndex?'B':'A'):this.touch?'Tap the rival to drop the cell':'Pulse the rival to drop the cell',mid,base,paper,compact?12:14)
      else if(t<.01)cue(this.touch?'Hold drive to start':'Hold W to start the duel',mid,base,paper,14)
      else if(t<5)cue('Drive through the cell',mid,base,paper,14)
      else if(arena.wait[0]>.01)cue('Pickup in '+arena.wait[0].toFixed(1)+' s',mid,base,paper)
      else if(!this.touch&&t<17)cue('Space   Slide     /     Q   Rear view',mid,base,paper,12)
    }else if(g.blockedFor>.85){
      cue(this.touch?'Release Drive and hold Brake to reverse':'Blocked     /     S   Reverse     R   Restart',mid,base,orange,compact?12:14)
    }else if(p.s<25&&st.now>.98&&Math.abs(p.speed)<2.1){
      cue(this.touch?'Hold DRIVE to accelerate':'Hold W to accelerate',mid,base,paper)
    }else if(p.s>=112&&p.s<171||p.s>=909&&p.s<966){
      const span=compact?86:114
      cue('←  Low cover',mid-span,base,paper,15)
      cue('Ridge jump  →',mid+span,base,orange,15)
      path([mid,base-9,mid,base+9],'#ffffff88',1)
    }else if(p.s>=626&&p.s<692){
      const span=compact?86:115
      cue('←  Dish jump',mid-span,base,orange,14)
      cue('Trench  →',mid+span,base,paper,14)
    }else if(p.s>=692&&p.s<732&&p.x< -1){
      cue('45 km/h    /    Short landing',mid,base,ice,compact?12:14)
    }else if(p.s>=732&&p.s<782&&p.x<2&&speed<50&&p.air>.14){
      cue('At touchdown    /    Trench  →',mid,base,ice,compact?12:14)
    }else if(steadiest){
      c.globalAlpha=peripheral
      cue(st.seated?'Steady aim':'Steady aim   /   '+p.air.toFixed(1)+' s',mid,base,ice)
      c.globalAlpha=1
    }else if(g.hidden&&g.route==='basin'){
      cue('In cover',mid,base,ice)
    }else if(d<93&&d>8){
      cue(g.sector===1?'Pass under the gantry':this.retreat?'Return to the gate':'Pass between the blue lights',mid,base,ice,compact?12:14)
    }else if(p.s>65&&p.s<111&&g.shots===0&&g.rival.active){
      cue(this.touch?'Tap the interceptor':'Click to pulse',mid,base,paper)
    }else if(p.s>175&&p.s<210&&g.route==='ridge'){
      cue('Aim steadies in flight',mid,base,paper)
    }else if(p.s<55&&p.speed>2.1&&!this.touch){
      cue('WASD   Drive     /     Space   Brake',mid,base,paper,13)
    }
    // Give skill awards their own row. A combo is often signalled on the
    // very same step and must not replace the skill that earned it.
    let row=y+44
    const badge=(title:string,tint:string,alpha:number,rule=0)=>{
      c.save();c.globalAlpha=alpha
      const size=compact||h<515?11.5:13
      c.font='500 '+size+'px '+mono
      const width=c.measureText(title).width+23
      c.shadowBlur=0;c.shadowOffsetY=0
      c.fillStyle='#050d13bc';c.fillRect(margin,row-11,width,22)
      c.fillStyle=tint;c.fillRect(margin,row-11,2.5,22)
      if(rule>0)c.fillRect(margin,row+9.5,width*clamp(rule),1.5)
      text(title,margin+11,row,size,tint)
      c.restore();row+=26
    }
    if(this.splitUntil>t)badge(this.split,this.splitColor,peripheral*smooth(0,.25,this.splitUntil-t))
    if(this.skillUntil>t)badge(this.skill,ice,(1-.24*focus)*smooth(0,.18,this.skillUntil-t))
    if(g.combo>1){
      const hot=t-this.comboAt<.32&&!st.film.reduced&&focus<.4
      // Scoring caps the multiplier at eight even on longer chains.
      badge('COMBO ×'+Math.min(8,g.combo)+'  /  '+g.styleScore,hot?paper:ice,peripheral*smooth(0,.3,g.comboTimer),g.comboTimer/5.5)
    }
    if(this.until>t)badge(this.flash.toUpperCase(),this.color,(g.hitFlash>0?1:peripheral)*smooth(0,.22,this.until-t))
    if(arena&&arena.shield[0]>.02)badge('SHIELD  '+shieldTime(arena.shield[0])+' S',ice,1)
    if(freeAim||!this.touch){
      const x=(aim.x+1)*w*.5,y=(1-aim.y)*h*.5
      const tint=locked||steadiest?ice:paper
      const steady=smooth(.005,.115,p.air)
      const gap=11-5.6*steady+g.fireFlash*(st.film.reduced?0:41)
      c.shadowBlur=2.7*this.scale;c.shadowOffsetY=0
      c.globalAlpha=g.cooldown>0?.75:1
      if(locked){
        c.save();c.shadowColor='#50d8ffb8';c.shadowBlur=5*this.scale
        meter(x,y,gap+4,ice,1.35)
        for(const sign of [-1,1]){
          const edge=x+sign*(gap+11)
          path([edge+5*sign,y-6,edge,y,edge+5*sign,y+6],ice,2)
        }
        c.restore()
      }
      for(let j=0;j<4;j++){
        const dx=Math.cos(j*1.571),dy=Math.sin(j*1.571)
        path([x+dx*gap,y+dy*gap,x+dx*(gap+6),y+dy*(gap+6)],tint,1.9)
        if(g.hitMark>0){
          const a=dx-dy,b=dx+dy
          const f=st.film.reduced?0:smooth(.18,.34,g.hitMark)
          const inset=6+5*f,outset=inset+7+4*f
          c.save();c.globalAlpha=smooth(0,.13,g.hitMark)
          path([x+a*inset,y+b*inset,x+a*outset,y+b*outset],'#061318',5.1)
          path([x+a*inset,y+b*inset,x+a*outset,y+b*outset],f>.3?paper:ice,2.85)
          c.restore()
        }
      }
      c.fillStyle=tint;c.beginPath();c.arc(x,y,1.75,0,TAU);c.fill()
      if(g.cooldown>0)meter(x,y,gap+10,ice,1.65,clamp(1-g.cooldown/(arena?ARENA_COOLDOWN:COOLDOWN)))
      c.globalAlpha=1
    }
    c.shadowBlur=0;c.shadowOffsetY=0
  }
}
