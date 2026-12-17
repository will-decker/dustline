import type {Encounter,Signal} from './simulation/encounter'
import {type Sample, sample, present,unpackEvents} from './simulation/frame'
import {clamp,CRATER} from './simulation/course'
import {plan,filmTime,type Angle} from './director'
import type {Effects} from './render/traces'

export const SECONDS=6
const ROLL=4.16,LEAD=.64,RUNUP=.4,SETTLE=1.35
// Skills belong to the local replay. Keep the shared room packet unchanged.
function telemetry(g:Encounter){
  return {
    motor:{boostCharge:g.boostCharge,boosting:g.boosting,boostSurge:g.boostSurge},
    rivalMotor:{boostCharge:g.rival.boostCharge,boosting:g.rival.boosting,boostSurge:g.rival.boostSurge},
    skills:{...g.skills[0].snapshot(),hitstop:g.hitstop,cleanLandFlash:g.cleanLandFlash,nearMissFlash:g.nearMissFlash}
  }
}
type Recorded=Sample&{telemetry?:ReturnType<typeof telemetry>}
function capture(g:Encounter,events:Signal[]):Recorded{
  return {...sample(g,0,events),telemetry:telemetry(g)}
}
function show(g:Encounter,lo:Recorded,hi?:Recorded,t=lo.t){
  present(g,lo,hi,t)
  const state=(hi&&t>=hi.t?hi:lo).telemetry
  if(state){
    Object.assign(g.player,state.motor)
    Object.assign(g.rival,state.rivalMotor)
    Object.assign(g.skills[0],state.skills)
  }
}
export interface Take {
  frames:Recorded[]
  start:number
  end:number
  heading:number
  offset:number
  forward:number
  focus:number
  action:string
  peak:number
}
interface Moment{
  at:number;score:number;action:string;focus:number;recovery:number
  launch?:number;landing?:number
}
// Keep the selected impact or apex at the centre of the speed ramp. An
// early air hit needs more roll after it, a late one needs more before it.
function halfSpan(m:Moment){
  return Math.max(ROLL*.5,m.recovery,m.at-(m.launch??m.at)+RUNUP,(m.landing??m.at)-m.at+SETTLE)
}
export class Recorder {
  private live:Recorded[]=[]
  private kept:Recorded[]=[]
  private pending:Signal[]=[]
  private selected?:Moment
  private last=-1
  private rivalDropped=false
  reset(){
    this.live=[];this.kept=[];this.pending=[];this.selected=undefined;this.last=-1
    this.rivalDropped=false
  }
  record(g:Encounter){
    this.pending.push(...g.signals)
    if(g.elapsed-this.last<1/60-.00005&&g.state==='running')return
    this.last=g.elapsed
    const frame=capture(g,this.pending)
    this.pending=[]
    this.live.push(frame)
    while(this.live.length>2&&frame.t-this.live[0].t>ROLL+LEAD+.16)this.live.shift()
    const p=g.player,r=g.rival
    const distance=p.pos.distanceTo(r.pos)
    const close=r.active&&distance<27
    const choose=(score:number,action:string,at=g.elapsed,focus=0)=>{
      if(score<=(this.selected?.score??0)||at<1.6)return
      const recovery=action==='Air hit'||action==='Pulse hit'?g.stun+.2:0
      this.selected={at,score,action,focus,recovery}
      this.kept=this.live.slice()
    }
    const chain=clamp(g.combo-1,0,5)
    for(const [cue,power=0,actor,point] of frame.events){
      if(cue==='stagger'){
        const midair=power>1
        const height=clamp(p.pos.y-g.course.h(p.x,p.s)-1,0,3)
        const dish=Math.abs(p.s-CRATER)<32&&height>1
        // Prefer a clear airborne exchange to a later hit just above the
        // ground, even if the latter added another link to the combo.
        const quality=(close?2.5:0)+height*1.7+Math.min(1.6,p.air)+(dish?5:0)-(distance<4.5?4:0)
        choose((midair?40+chain*1.5:14)+quality,midair?'Air hit':'Pulse hit',g.elapsed,1)
      }
      if(cue==='drop'){
        this.rivalDropped=power===1
        if(this.rivalDropped)choose(close?38:31,'Turnover',g.elapsed,1)
      }
      if(cue==='steal'){
        if(!power)choose(this.rivalDropped?41+chain:close?22:10,this.rivalDropped?'Steal':'Pickup',g.elapsed,close?.8:0)
        this.rivalDropped=false
      }
      if(cue==='point'&&!power)choose((close?40:29)+chain,'Delivery',g.elapsed-.45,close?.6:0)
      if(cue==='near_miss'&&!actor&&point){
        // The cue waits for a clean exit. Rewind to the closest approach.
        let nearest=Infinity,at=g.elapsed
        for(let j=this.live.length-1;j>=0;j--){
          const f=this.live[j],a=f.actor[0]
          const d=(a[0]-point[0])**2+(a[1]-point[1])**2+(a[2]-point[2])**2
          if(d<nearest){nearest=d;at=f.t}
        }
        choose(23+clamp(power-12,0,11)+chain*.5,'Near miss',at,close?.8:0)
      }
      if(cue==='land'&&!actor&&p.lastFlight>.42&&p.jumpDistance>6){
        const launch=g.elapsed-p.lastFlight
        let height=-Infinity,apex=g.elapsed-p.lastFlight*.5,paired=false
        for(let j=this.live.length-1;j>=0;j--){
          const f=this.live[j],a=f.actor[0]
          if(f.t<launch)break
          const clear=a[1]-g.course.h(a[0],-a[2])
          if(!a[11]&&clear>height){
            height=clear;apex=f.t
            const b=f.actor[1]
            paired=!!b[10]&&Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])<27
          }
        }
        const quality=Math.min(p.jumpDistance*.16,10)+(g.sector===1?3:0)+(paired?1.7:0)
        choose((p.jumpDistance>40?23:9)+quality,'Lunar jump',apex,paired?.78:0)
        const m=this.selected
        if(m&&m.at>=launch-1/60&&(m.action==='Air hit'||m.action==='Lunar jump')){
          m.launch=launch;m.landing=g.elapsed
        }
      }
    }
    if(r.active&&!g.hidden&&distance<15&&p.speed>5)choose(4,'Close pass',g.elapsed,.8)
    if(g.elapsed>3&&p.speed>8)choose(1,'On the move',g.elapsed,.1)
    const m=this.selected
    if(m&&this.kept.at(-1)!==frame){
      const flying=m.action==='Air hit'&&p.air>0&&frame.t-p.air<=m.at
      // The first touchdown can be followed by a long one-sided skip.
      // Leave room to see the unloaded wheels return to the road.
      const settling=m.landing!==undefined&&frame.t-m.landing<2.25
      if(settling&&p.ground<4)m.recovery=Math.max(m.recovery,frame.t-m.at+.18)
      if(flying||settling||frame.t<=m.at+halfSpan(m)+.05)this.kept.push(frame)
    }
  }
  finish():Take|undefined{
    if(!this.selected||this.kept.length<2)return
    const {at,action,focus,launch,landing}=this.selected
    const a=this.kept
    const half=halfSpan(this.selected)
    const end=Math.min(a.at(-1)!.t,Math.max(a[0].t+ROLL,at+half))
    const start=Math.max(a[0].t,Math.min(at-half,end-ROLL))
    if(end-start<2.5)return
    // Keep launches, strikes and landings at 60 Hz. Between those beats
    // interpolation from 30 Hz bounds the cost of a longer flight.
    const frames=a.filter((f,i)=>{
      if(f.t<=start-LEAD-.05||f.t>end+1/60)return false
      return launch===undefined||landing===undefined||i%2===0||f.events.length>0||
        Math.abs(f.t-at)<.26||Math.abs(f.t-launch)<.16||Math.abs(f.t-landing)<.32||f.t>=end-1/60
    })
    return {frames,start,end,...plan(frames,start,end,at,focus),focus,action,peak:at}
  }
}

export class Playback {
  elapsed=0
  private index=0
  private original:Recorded
  private last=0
  private location=0
  readonly angle:Angle
  constructor(private game:Encounter,readonly take:Take,private effects:Effects){
    this.original=capture(game,[])
    this.angle={heading:take.heading,progress:0,offset:take.offset,forward:take.forward,focus:take.focus,action:take.action}
    effects.clear()
    this.location=take.frames[0].t
    this.advance(0)
  }
  seek(frame:number){
    const target=clamp(frame/60,0,SECONDS)
    if(target<this.elapsed){
      this.effects.clear()
      this.location=this.take.frames[0].t
      this.last=this.index=this.elapsed=0
    }
    this.advance(target-this.elapsed)
  }
  get complete(){return this.elapsed>=SECONDS}
  advance(dt:number){
    this.elapsed=Math.min(SECONDS,this.elapsed+dt)
    if(SECONDS-this.elapsed<.00001)this.elapsed=SECONDS
    const {take,game:g,effects}=this,frames=take.frames
    const u=this.angle.progress=clamp(this.elapsed/SECONDS)
    const at=filmTime(take.start,take.end,u,take.peak)
    const sounds:Signal[]=[]
    // Subsample independently of display rate so the particle emission rate
    // depends only on distance travelled during this clip.
    const target=Math.min(at,frames.at(-1)!.t)
    while(this.location<=target+.000001){
      while(this.index<frames.length-1&&frames[this.index+1].t<=this.location)this.index++
      const f=frames[this.index]
      show(g,f,frames[this.index+1],this.location)
      while(this.last<=this.index){
        for(const s of unpackEvents(frames[this.last++])){
          effects.event(s,g)
          if(this.location>=take.start&&s.cue!=='end')sounds.push(s)
        }
      }
      // A still or the pre-roll has no display frames in which to fade
      // short flashes. Step those lights on the recorded clock instead.
      effects.tick(g,!!this.angle.still||this.location<take.start)
      this.location+=1/120
    }
    while(this.index<frames.length-1&&frames[this.index+1].t<=target)this.index++
    show(g,frames[this.index],frames[this.index+1],target)
    return sounds
  }
  restore(){show(this.game,this.original);this.effects.clear()}
}

// The clip comes directly from the graded WebGL canvas, before the UI
// overlay. No screenshots, third-party encoders or uploads are involved.
export class Clip {
  private recorder:MediaRecorder
  private stream:MediaStream
  private chunks:Blob[]=[]
  private result:Promise<Blob>
  constructor(canvas:HTMLCanvasElement,sound?:MediaStream){
    this.stream=canvas.captureStream(60)
    for(const track of sound?.getAudioTracks()??[])this.stream.addTrack(track)
    const preferred=[
      'video/mp4;codecs=avc1.42002a,mp4a.40.2','video/mp4;codecs=avc1.42002a','video/mp4',
      'video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'
    ]
    const mimeType=preferred.find(v=>MediaRecorder.isTypeSupported(v))
    this.recorder=new MediaRecorder(this.stream,{mimeType,videoBitsPerSecond:16500000,audioBitsPerSecond:192000})
    this.result=new Promise((resolve,reject)=>{
      this.recorder.ondataavailable=e=>{if(e.data.size)this.chunks.push(e.data)}
      this.recorder.onerror=()=>reject(Error('Clip encoding failed.'))
      this.recorder.onstop=()=>{
        for(const t of this.stream.getTracks())t.stop()
        const blob=new Blob(this.chunks,{type:this.recorder.mimeType})
        if(blob.size<1024)reject(Error('No video recorded.'))
        else resolve(blob)
      }
    })
    // A device encoder can fail asynchronously before recording is stopped.
    this.result.catch(()=>{})
    this.recorder.start()
  }
  end(){
    if(this.recorder.state!=='inactive')this.recorder.stop()
    return this.result
  }
}
