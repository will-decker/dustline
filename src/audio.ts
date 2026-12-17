import { clamp, randomSequence } from './simulation/course'
import type { Cue, Encounter, Signal } from './simulation/encounter'

export interface SoundFrame {
  t:number
  v:number
  slide:number
  ground:number
  load:number
  shock:number
  warning:number
  side:number
  near:number
  critical:boolean
  end:boolean
}
export interface SoundEvent {cue:Cue|'begin'|'cut'|'verdict'|'fade'; strength:number;side:number;t:number;win:boolean}
export type Score = (SoundFrame|SoundEvent)[]
export function hear(g:Encounter):SoundFrame {
  const car=g.player,r=g.rival
  const side=(r.x-car.x)*Math.cos(car.heading)+(car.s-r.s)*Math.sin(car.heading)
  return {t:g.elapsed,v:Math.abs(car.speed),slide:Math.abs(car.drift),ground:car.ground/4,load:car.compression,
    shock:car.shock,warning:g.warning,side:clamp(side*.071,-.74,.74),
    near:r.active&&!g.hidden?clamp(1-car.pos.distanceTo(r.pos)/42):0,critical:g.energy<=20,end:g.state!=='running'}
}
export function listen(g:Encounter,s:Signal):SoundEvent {
  const p=g.player,o=s.point??g.rival.pos
  const lateral=(o.x-p.x)*Math.cos(p.heading)+(o.z+p.s)*Math.sin(p.heading)
  return {t:g.elapsed,cue:s.cue,strength:s.actor===1?(s.strength??1)*.19:s.strength??1,
    side:clamp(lateral*.08,-.77,.77),win:g.state==='delivered'||g.state==='won'}
}
export const begin:SoundEvent={cue:'begin',strength:1,t:0,side:0,win:false}
interface Layer {gain:GainNode;frequency:AudioParam}
const EPS=.00001

/**
 * The driver's mix. Contact sound is conducted through the frame. Alerts and
 * other vehicles are heard over radio. All sources are oscillators or filtered
 * noise, scheduled against the Web Audio clock, including during offline review.
 */
class Suit {
  out:GainNode
  noise:AudioBuffer
  rand=randomSequence(14782)
  sources:AudioScheduledSourceNode[]=[]
  fan:Layer
  breath:Layer
  intake:Layer
  chassis:Layer
  tread:Layer
  buzz:Layer
  motor:Layer
  comm:Layer
  lastTick=0;lastBeep=0;lastHeart=0;lastShock=0;lastWarn=0
  constructor(readonly ctx:BaseAudioContext,dest:AudioNode,t:number,capture?:AudioNode){
    this.out=ctx.createGain()
    this.out.gain.value=1.26
    const limiter=ctx.createDynamicsCompressor()
    limiter.threshold.value=-10;limiter.knee.value=12;limiter.ratio.value=6
    limiter.attack.value=.003;limiter.release.value=.11
    const highpass=ctx.createBiquadFilter()
    highpass.type='highpass';highpass.frequency.value=32;highpass.Q.value=.61
    this.out.connect(highpass);highpass.connect(limiter);limiter.connect(dest)
    if(capture)limiter.connect(capture)
    const bed=ctx.createBuffer(1,Math.round(ctx.sampleRate*3.67),ctx.sampleRate)
    const samples=bed.getChannelData(0)
    for(let i=0;i<samples.length;i++)samples[i]=this.rand()*2-1
    this.noise=bed
    const loop=(frequency:number,type:OscillatorType|'lowpass'|'bandpass',q=1,pan=0)=>{
      const gain=ctx.createGain()
      gain.gain.value=0
      this.link(gain,pan)
      if(type==='lowpass'||type==='bandpass'){
        const source=this.noiseNode(),filter=ctx.createBiquadFilter()
        filter.type=type;filter.Q.value=q;filter.frequency.value=frequency
        source.connect(filter);filter.connect(gain)
        source.start(t,this.rand()*2.3);this.sources.push(source)
        return {gain,frequency:filter.frequency}
      }
      const osc=ctx.createOscillator()
      osc.type=type;osc.frequency.value=frequency
      osc.connect(gain);osc.start(t)
      this.sources.push(osc)
      return {gain,frequency:osc.frequency}
    }
    this.fan=loop(178,'lowpass',.21)
    this.breath=loop(572,'bandpass',1.32,-.1)
    this.intake=loop(2415,'bandpass',.69,.09)
    this.chassis=loop(134,'lowpass',4.4)
    this.tread=loop(583,'bandpass',1.63,-.08)
    this.buzz=loop(190,'triangle',1,.14)
    this.motor=loop(39,'sine')
    this.comm=loop(1910,'bandpass',2.4,.23)
  }
  private noiseNode(){
    const src=this.ctx.createBufferSource()
    src.buffer=this.noise;src.loop=true
    return src
  }
  private link(gain:GainNode,pan:number){
    if(pan!==0){
      const p=this.ctx.createStereoPanner();p.pan.value=clamp(pan,-1,1)
      gain.connect(p);p.connect(this.out)
    } else gain.connect(this.out)
  }
  private envelope(t:number,length:number,v:number,attack:number,pan:number){
    const a=this.ctx.createGain()
    a.gain.setValueAtTime(EPS,t)
    a.gain.linearRampToValueAtTime(v,t+attack)
    a.gain.exponentialRampToValueAtTime(EPS,t+length)
    this.link(a,pan)
    return a
  }
  private tone(t:number,a:number,b:number,dur:number,volume:number,pan=0,type:OscillatorType='sine',attack=.004){
    const o=this.ctx.createOscillator()
    o.type=type;o.frequency.setValueAtTime(a,t)
    o.frequency.exponentialRampToValueAtTime(b,t+dur*.68)
    o.connect(this.envelope(t,dur,Math.max(.0001,volume),attack,pan))
    o.start(t);o.stop(t+dur+.002)
  }
  private grit(t:number,f:number,length:number,volume:number,q=1,pan=0,attack=.003){
    const o=this.noiseNode()
    const filter=this.ctx.createBiquadFilter()
    filter.type='bandpass';filter.frequency.value=f;filter.Q.value=q
    o.connect(filter);filter.connect(this.envelope(t,length,Math.max(.0001,volume),attack,pan))
    o.start(t,this.rand()*2);o.stop(t+length+.002)
  }
  private radio(t:number,pan=0,level=1){
    this.grit(t,1137,.054,.41*level,1.2,pan)
    this.grit(t+.006,2450,.23,.098*level,1.06,pan)
    this.grit(t+.19,712,.074,.32*level,1.85,pan)
  }
  private bump(t:number,amp:number,pan:number){
    this.tone(t,114,42,.33,amp*.23,pan)
    this.grit(t,127,.32,amp*.89,1.27,pan)
    this.grit(t+.011,807,.133,amp*.24,1.53,-pan*.55)
    for(let j=0;j<6;j++){
      const s=t+.018+this.rand()*.19
      this.grit(s,410+this.rand()*1900,.04+this.rand()*.063,amp*(.049+.15*this.rand()),3.3,this.rand()-.5)
    }
  }
  frame(f:SoundFrame,t:number){
    const change=(layer:Layer,hz:number,level:number,decay=.043)=>{
      layer.frequency.setTargetAtTime(hz,t,decay)
      layer.gain.gain.setTargetAtTime(level,t,decay)
    }
    const speed=clamp(f.v/16.8),contact=f.end?0:f.ground*speed
    const stress=f.critical?1.24:1
    const phase=(f.t*.277+Math.sin(.83*f.t)*.022+.043)*Math.PI*2
    const inhale=Math.pow(Math.max(0,Math.sin(phase)),1.61)
    const exhale=Math.pow(Math.max(0,-Math.sin(phase)),1.27)
    const loud=(f.ground?1:1.25)*stress
    change(this.fan,164+.65*f.v,.19)
    change(this.breath,469+384*inhale+53*exhale,(.28*inhale+.232*exhale)*loud,.073)
    change(this.intake,1840+635*inhale,(.035*inhale+.019*exhale)*loud,.081)
    const texture=clamp(.39*f.load+.83*f.shock+.26*f.slide+.32,.14,1.7)
    change(this.chassis,76+63*speed+f.shock*29,contact*(.264+texture*.226),.021)
    change(this.tread,366+213*speed,contact*(.132*texture+.035*Math.cos(f.t*51)),.019)
    change(this.buzz,85+speed*182+Math.sin(f.t*12)*.66,contact*.019,.06)
    change(this.motor,35+33*speed,contact*(.047+.019*Math.cos(f.t*5.4)),.039)
    change(this.comm,1663+f.near*512,.0049+f.near*.008)
    if(f.end)return
    if(contact>.08&&f.t>this.lastTick){
      const pitch=306+this.rand()*2214,pan=(this.rand()-.5)*1.31
      this.grit(t,pitch,.04+.12*this.rand(),(.032+.21*this.rand()**3)*contact*texture,4.,pan)
      this.grit(t,190+this.rand()*110,.095,.18*contact*texture,1.73,pan)
      this.lastTick=f.t+.019+this.rand()*.063
    }
    if(contact>.08&&f.shock>.32&&f.t>this.lastShock){
      this.bump(t,.46*f.shock,(this.rand()-.5)*1.13);this.lastShock=f.t+.18
    }
    if(f.warning>0&&(this.lastWarn===0||f.t>this.lastBeep)){
      const rise=clamp(1-f.warning/1.16),n=695+rise*361
      this.tone(t,n,n*1.014,.179,.054+rise*.034,f.side,'triangle')
      this.tone(t,n*2,n*2.019,.082,.018,f.side)
      this.lastBeep=f.t+.4-.24*rise
    }
    this.lastWarn=f.warning
    if(f.critical&&f.t>this.lastHeart){
      this.tone(t,78,44,.28,.1)
      this.tone(t+.194,80,47,.28,.068)
      this.lastHeart=f.t+.89
    }
  }
  event(event:SoundEvent,t:number){
    const {cue,strength:a,side}=event
    switch(cue){
      case 'begin':
        this.radio(t,-.2)
        this.tone(t+.05,548,548,.23,.061)
        this.tone(t+.167,823,823,.36,.068)
        break
      case 'emerge':
        this.radio(t,.58,1.67)
        for(let j=0;j<2;j++)this.tone(t+.058+j*.214,877,657,.29,.087,.54,'triangle')
        break
      case 'bump':
      case 'land':
        this.bump(t,a,side*.92+.05)
        if(a>.44){
          this.tone(t,101,29,.69,.24*a)
          this.bump(t+.112,a*.53,-.19)
        }
        break
      case 'jump':
        if(a<.5)break
        this.tone(t,469,704,.28,.041)
        this.tone(t+.09,704,704,.45,.047)
        break
      case 'fire':
        this.grit(t,1955,.19,.34,1.8,-.37)
        this.tone(t,1245,198,.237,.158,-.16,'triangle')
        this.tone(t,218,42,.396,.264)
        this.grit(t,256,.26,.59,.74,.05)
        break
      case 'incoming':
        this.grit(t,1891,.147,.117,1.51,side)
        this.tone(t,712,293,.189,.071,side,'triangle')
        break
      case 'stagger':
        this.radio(t,side)
        this.tone(t,120,56,.318,.178,side)
        for(let i=0;i<(a>1?3:2);i++)this.tone(t+.041+i*.078,690+i*229,690+i*229,.27,.074,side)
        break
      case 'impact':
        this.grit(t,618,.315,.272*a,.83,side)
        for(let i=0;i<16;i++)this.grit(t+.12+this.rand()*.29,507+this.rand()*2903,.06,.119*a*this.rand(),4.,side+this.rand()-.5)
        break
      case 'hit':
        this.bump(t,1.34,.3)
        this.tone(t,178,38,.614,.32)
        this.tone(t+.04,393,197,.41,.102,-.25,'triangle')
        this.grit(t+.012,1637,.237,.425,2.1,-.36)
        break
      case 'sector':
        this.radio(t,-.3)
        this.tone(t,69,43,.94,.16)
        for(const [i,n] of [330,494,660].entries())this.tone(t+.075*i,n,n+.45,.62,.073)
        break
      case 'steal':
        this.bump(t,.54,-.08)
        this.radio(t,side,.61)
        this.tone(t+.047,a?440:554,a?330:830,.37,.102,side,'triangle')
        this.tone(t+.17,a?330:830,a?247:1108,.51,.078,side)
        break
      case 'drop':
        this.tone(t,93,47,.71,.178)
        for(let j=0;j<4;j++)this.grit(t+.065*j,413+305*j,.119,.27+j*.026,3.,side)
        this.tone(t+.12,950,237,.56,.063,side,'triangle')
        break
      case 'point':
        this.radio(t,.12);this.tone(t,137,43,.75,.146)
        for(const [i,n] of (a?[493,329,247]:[440,659,880]).entries()){
          this.tone(t+.117*i,n,n,.71,.094)
          this.tone(t+.117*i,n/2,n/2,.64,.041)
        }
        break
      case 'recover':this.radio(t,side,.8);break
      case 'gate':
      case 'clear':
        this.radio(t,-.29,.7)
        this.tone(t+.03,599,599,.16,.043)
        break
      case 'end':
      case 'verdict':
        if(cue==='end')this.stop(t+(event.win?2.33:1.54))
        this.radio(t)
        if(event.win){
          for(const [i,f] of [329.63,493.88,659.25,987.76].entries()){
            this.tone(t+.099+i*.135,f,f+.7,1.63,.109,.06*i,'sine',.019)
            this.tone(t+.11+i*.135,.5*f,f*.5,1.76,.086,-.06*i,'sine',.04)
          }
        }else{
          this.tone(t+.08,264,221,.59,.123,.08,'triangle')
          this.tone(t+.342,197,132,.85,.092,-.08,'triangle')
          this.tone(t,90,37,1.22,.19)
        }
        break
    }
  }
  stop(t:number){
    this.out.gain.cancelScheduledValues(t)
    this.out.gain.setTargetAtTime(0,t,.016)
    for(const s of this.sources)s.stop(t+.052)
  }
}

export class Radio {
  get playing(){return !!this.mix}
  private ctx?:AudioContext
  private mix?:Suit
  muted=false
  paused=false
  start(record=false,opening=true){
    if(this.muted||!window.AudioContext)return
    try {
      const ctx=this.ctx??=new AudioContext({latencyHint:'interactive'})
      if(ctx.state!=='running')void ctx.resume()
      this.paused=false
      this.mix?.stop(ctx.currentTime)
      const capture=record?ctx.createMediaStreamDestination():undefined
      this.mix=new Suit(ctx,ctx.destination,ctx.currentTime,capture)
      if(opening)this.mix.event(begin,ctx.currentTime+.012)
      return capture?.stream
    }catch {this.muted=true}
  }
  frame(f:SoundFrame){if(this.mix&&this.ctx&&!this.paused)this.mix.frame(f,this.ctx.currentTime+.004)}
  event(s:SoundEvent){if(this.mix&&this.ctx&&!this.paused)this.mix.event(s,this.ctx.currentTime+.004)}
  pause(on:boolean){
    this.paused=on
    const ctx=this.ctx
    if(!ctx)return
    if(on)void ctx.suspend()
    else if(!this.muted)void ctx.resume()
  }
  stop(){
    if(this.ctx)this.mix?.stop(this.ctx.currentTime)
    this.mix=undefined
    this.paused=false
  }
}
export async function mixdown(score:Score,duration:number) {
  const ctx=new OfflineAudioContext(2,Math.ceil(48000*duration),48000)
  let suit=new Suit(ctx,ctx.destination,0)
  for(const e of score){
    if('cue' in e&&e.cue==='cut'){
      suit.stop(e.t)
      suit=new Suit(ctx,ctx.destination,e.t)
    }
    else if('cue' in e&&e.cue==='fade')suit.stop(e.t)
    else if('cue' in e)suit.event(e,e.t)
    else suit.frame(e,e.t)
  }
  suit.stop(duration-.082)
  return ctx.startRendering()
}
