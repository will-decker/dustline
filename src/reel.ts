import type {Encounter,Signal} from './simulation/encounter'
import {type Sample, sample, present,unpackEvents} from './simulation/frame'
import {clamp} from './simulation/course'
import {plan,filmTime,type Angle} from './director'
import type {Effects} from './render/traces'

export const SECONDS=6
const ROLL=4.16,LEAD=.64
export interface Take {
  frames:Sample[]
  start:number
  end:number
  heading:number
  offset:number
  forward:number
  focus:number
  action:string
  peak:number
}
interface Moment{at:number;score:number;action:string;focus:number}
export class Recorder {
  private live:Sample[]=[]
  private kept:Sample[]=[]
  private pending:Signal[]=[]
  private selected?:Moment
  private last=-1
  reset(){
    this.live=[];this.kept=[];this.pending=[];this.selected=undefined;this.last=-1
  }
  record(g:Encounter){
    this.pending.push(...g.signals)
    if(g.elapsed-this.last<1/60-.00005&&g.state==='running')return
    this.last=g.elapsed
    const frame=sample(g,0,this.pending)
    this.pending=[]
    this.live.push(frame)
    while(this.live.length>2&&frame.t-this.live[0].t>ROLL+LEAD+.16)this.live.shift()
    const p=g.player,r=g.rival
    const distance=p.pos.distanceTo(r.pos)
    const close=r.active&&distance<27
    const choose=(score:number,action:string,at=g.elapsed,focus=0)=>{
      if(score<=(this.selected?.score??0)||at<1.6)return
      this.selected={at,score,action,focus}
      this.kept=this.live.slice()
    }
    for(const [cue,power=0,actor] of frame.events){
      if(cue==='stagger'){
        const midair=power>1
        const quality=(close?2.5:0)+Math.min(1.6,p.air)+(g.sector===1?2:0)-(distance<4.5?4:0)
        choose((midair?30:14)+quality,midair?'Air hit':'Pulse hit',g.elapsed,1)
      }
      if(cue==='drop'&&power===1)choose(close?32:26,'Turnover',g.elapsed,1)
      if(cue==='steal'&&!power)choose(close?21:9,'Pickup',g.elapsed,close?.8:0)
      if(cue==='point'&&!power)choose(close?20:10,'Delivery',g.elapsed-.55,close?.6:0)
      if(cue==='land'&&!actor&&p.lastFlight>.42&&p.jumpDistance>6){
        const quality=Math.min(p.jumpDistance*.16,9)+(g.sector===1?2.4:0)+(close?1.7:0)
        choose(9+quality,'Lunar jump',g.elapsed-p.lastFlight*.48,close?.41:0)
      }
    }
    if(r.active&&!g.hidden&&distance<15&&p.speed>5)choose(4,'Close pass',g.elapsed,.8)
    if(g.elapsed>3&&p.speed>8)choose(1,'On the move',g.elapsed,.1)
    if(this.selected&&this.kept.at(-1)!==frame&&frame.t<=this.selected.at+ROLL*.51+.05)this.kept.push(frame)
  }
  finish():Take|undefined{
    if(!this.selected||this.kept.length<2)return
    const {at,action,focus}=this.selected
    const a=this.kept
    const end=Math.min(a.at(-1)!.t,Math.max(a[0].t+ROLL,at+ROLL*.5))
    const start=Math.max(a[0].t,end-ROLL)
    if(end-start<2.5)return
    const frames=a.filter(f=>f.t>start-LEAD-.05&&f.t<=end+.01)
    return {frames,start,end,...plan(frames,start,end,at,focus),focus,action,peak:at}
  }
}

export class Playback {
  elapsed=0
  private index=0
  private original:Sample
  private last=0
  private location=0
  readonly angle:Angle
  constructor(private game:Encounter,readonly take:Take,private effects:Effects){
    this.original=sample(game,0,[])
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
    const at=filmTime(take.start,take.end,u)
    const sounds:Signal[]=[]
    // Subsample independently of display rate so the particle emission rate
    // depends only on distance travelled during this clip.
    const target=Math.min(at,frames.at(-1)!.t)
    while(this.location<=target+.000001){
      while(this.index<frames.length-1&&frames[this.index+1].t<=this.location)this.index++
      const f=frames[this.index]
      present(g,f,frames[this.index+1],this.location)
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
    present(g,frames[this.index],frames[this.index+1],target)
    return sounds
  }
  restore(){present(this.game,this.original);this.effects.clear()}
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
