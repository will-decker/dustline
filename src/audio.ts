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
  elevation?:number
}
export interface SoundEvent {cue:Cue|'begin'|'cut'|'verdict'|'fade'; strength:number;side:number;t:number;win:boolean;actor?:number}
export type Score = (SoundFrame|SoundEvent)[]
export function hear(g:Encounter):SoundFrame {
  const car=g.player,r=g.rival
  const side=(r.x-car.x)*Math.cos(car.heading)+(car.s-r.s)*Math.sin(car.heading)
  return {t:g.elapsed,v:Math.abs(car.speed),slide:Math.abs(car.drift),ground:car.ground/4,load:car.compression,elevation:car.pos.y,
    shock:car.shock,warning:g.warning,side:clamp(side*.071,-.74,.74),
    near:r.active&&!g.hidden?clamp(1-car.pos.distanceTo(r.pos)/42):0,critical:g.energy<=20,end:g.state!=='running'}
}
export function listen(g:Encounter,s:Signal):SoundEvent {
  const p=g.player,o=s.point??g.rival.pos
  const lateral=(o.x-p.x)*Math.cos(p.heading)+(o.z+p.s)*Math.sin(p.heading)
  return {t:g.elapsed,cue:s.cue,actor:s.actor,strength:s.actor===1?(s.strength??1)*.19:s.strength??1,
    side:clamp(lateral*.08,-.77,.77),win:g.state==='delivered'||g.state==='won'}
}
export const begin:SoundEvent={cue:'begin',strength:1,t:0,side:0,win:false}
interface Layer {gain:AudioParam;frequency:AudioParam}
type Voice = 'sine'|'triangle'|'motor'|'strings'
const EPS=.00001, D=73.4162 // D2
const note=(steps:number)=>D*2**(steps/12)
const pattern=[0,12,7,null,0,15,12,7,0,12,7,14,0,null,9,7]

// All suits, including overlapping tails at a replay cut, share one final
// ceiling. Keep the centre of the transfer curve linear and leave AAC headroom.
function master(ctx:BaseAudioContext){
  const input=ctx.createBiquadFilter()
  input.type='highpass';input.frequency.value=26;input.Q.value=.1
  const comp=ctx.createDynamicsCompressor()
  comp.threshold.value=-13;comp.knee.value=8;comp.ratio.value=4
  comp.attack.value=.004;comp.release.value=.145
  const safety=ctx.createWaveShaper(),curve=new Float32Array(4097)
  for(let i=0;i<curve.length;i++){
    const x=2*i/(curve.length-1)-1
    curve[i]=Math.abs(x)<.57?x:Math.sign(x)*(.57+.25*Math.tanh((Math.abs(x)-.57)/.25))
  }
  safety.curve=curve
  input.connect(comp).connect(safety).connect(ctx.destination)
  return {input,output:safety}
}

// Close, asymmetric reflections in the helmet, then a darker stereo tail.
// Energy normalization keeps the send consistent across hardware sample rates.
function cabin(ctx:BaseAudioContext){
  const rate=ctx.sampleRate,rand=randomSequence(3671)
  const ir=ctx.createBuffer(2,Math.round(rate*.73),rate)
  for(let ch=0;ch<2;ch++){
    const a=ir.getChannelData(ch)
    let low=0,energy=0
    for(let i=Math.ceil(.014*rate);i<a.length;i++){
      const t=i/rate
      low+=(rand()*2-1-low)*(.42*Math.exp(-4*t)+.065)
      a[i]=low*Math.exp(-8.7*t)
      energy+=a[i]*a[i]
    }
    const scale=.27/Math.sqrt(energy)
    for(let i=0;i<a.length;i++)a[i]*=scale
    for(const t of [.003,.007,.013,.022,.036]){
      a[Math.round((t+rand()*.002)*rate)]+=(rand()<.5?-1:1)*.19*Math.exp(-41*t)
    }
  }
  return ir
}

// Modal plate strikes are reused at different rates. A single source per
// stone keeps a long replay from scheduling thousands of oscillator triplets.
function pebble(ctx:BaseAudioContext,hz:number){
  const a=ctx.createBuffer(1,Math.round(ctx.sampleRate*.122),ctx.sampleRate)
  const out=a.getChannelData(0),rand=randomSequence(Math.round(hz))
  for(let i=0;i<out.length;i++){
    const t=i/ctx.sampleRate,p=t*hz*Math.PI*2
    out[i]=.37*Math.sin(p)*Math.exp(-71*t)+.29*Math.sin(p*2.37)*Math.exp(-106*t)
      +.19*Math.sin(p*4.16)*Math.exp(-151*t)+(rand()-.5)*1.38*Math.exp(-371*t)
  }
  return a
}

// Twelve revolutions at cruising speed. Each contact patch has its own
// repeating row of lugs and a much denser, irregular scatter of fine grains.
function tread(ctx:BaseAudioContext){
  const rate=ctx.sampleRate,rand=randomSequence(81723)
  const texture=ctx.createBuffer(2,Math.round(rate*2.4),rate)
  const grains=Array.from({length:36},(_,i)=>{
    const lug=i<12
    const hz=lug?148+rand()*131:1550+rand()*2870
    const out=new Float32Array(Math.round(rate*(lug?.023:.002+.006*rand())))
    for(let j=0;j<out.length;j++){
      const ring=Math.sin(j*hz*Math.PI*2/rate),envelope=1-j/out.length
      out[j]=envelope**3*(ring*(lug?1:.18)+(rand()-.5)*(lug?.52:1.62))
    }
    return out
  })
  for(let ch=0;ch<2;ch++){
    const a=texture.getChannelData(ch),lugs=12*13
    for(let i=0;i<lugs+1270;i++){
      const lug=i<lugs
      const start=Math.floor(a.length*(lug?(i+.37*ch+.1*rand())/lugs:rand()))
      const grain=grains[Math.floor(lug?12*rand():12+24*rand())]
      const level=lug?.17+.15*rand():.058+.21*rand()**3
      for(let j=0;j<grain.length;j++)a[(start+j)%a.length]+=level*grain[j]
    }
  }
  return texture
}

// Replay starts and retries reuse immutable PCM. Web Audio nodes and their
// automation are always new, and the cache expires with the context.
function synthesize(ctx:BaseAudioContext){
  const noise=ctx.createBuffer(1,Math.round(ctx.sampleRate*3.67),ctx.sampleRate)
  const samples=noise.getChannelData(0),rand=randomSequence(14782)
  for(let i=0;i<samples.length;i++)samples[i]=rand()*2-1
  const stones=[527,764,1103,1523,2187].map(f=>pebble(ctx,f))
  return {noise,stones,road:tread(ctx),ir:cabin(ctx)}
}
const buffers=new WeakMap<BaseAudioContext,ReturnType<typeof synthesize>>()

function change(layer:Layer,t:number,hz:number,level:number,decay=.045){
  layer.frequency.setTargetAtTime(hz,t,decay)
  layer.gain.setTargetAtTime(level,t,decay)
}

/** One clock and one signal graph for the driver, saved clips and offline film. */
class Suit {
  private readonly out:GainNode
  private readonly hull:GainNode
  private readonly room:GainNode
  private readonly pulse:BiquadFilterNode
  private readonly noise:AudioBuffer
  private readonly stones:AudioBuffer[]
  private readonly motor:PeriodicWave
  private readonly strings:PeriodicWave
  private readonly layers
  private readonly rand=randomSequence(59342)
  private readonly sources:AudioScheduledSourceNode[]=[]
  private lastTick=0;private lastBeep=0;private lastHeart=0;private lastShock=0;private lastWarn=0
  private previous?:SoundFrame
  private airborne=false
  private lift=0
  private stoppedAt=Infinity
  private beat=-1
  private lastLand=-1
  private tension=0
  private lastFire=-1

  constructor(private readonly ctx:BaseAudioContext,dest:AudioNode,t:number){
    const data=buffers.get(ctx)??synthesize(ctx)
    buffers.set(ctx,data)
    this.noise=data.noise
    this.stones=data.stones
    this.out=ctx.createGain();this.out.connect(dest)
    this.hull=ctx.createGain();this.hull.connect(this.out)
    this.room=ctx.createGain();this.room.connect(this.out)
    const reverb=ctx.createConvolver()
    reverb.normalize=false;reverb.buffer=data.ir
    this.room.connect(reverb).connect(this.out)
    this.pulse=ctx.createBiquadFilter();this.pulse.type='lowpass'
    this.pulse.frequency.value=225;this.pulse.Q.value=1.3
    this.pulse.connect(this.hull)
    const wave=(partials:number[])=>ctx.createPeriodicWave(new Float32Array(partials.length),new Float32Array(partials))
    this.motor=wave([0,1,.49,.22,.11,.036,.079,.024,.04])
    this.strings=wave([0,1,.38,.27,.14,.09,.065,.037,.022,.015])
    const loop=(hz:number,type:Voice|'lowpass'|'bandpass',pan=0,q=1,bus:AudioNode=this.out):Layer=>{
      const gain=ctx.createGain()
      gain.gain.value=0
      this.link(gain,pan,bus)
      if(type==='lowpass'||type==='bandpass'){
        const src=this.noiseNode(),filter=ctx.createBiquadFilter()
        filter.type=type;filter.Q.value=q;filter.frequency.value=hz
        src.connect(filter).connect(gain)
        src.start(t,this.rand()*3);this.sources.push(src)
        return {gain:gain.gain,frequency:filter.frequency}
      }
      const osc=this.oscillator(type)
      osc.frequency.value=hz;osc.connect(gain);osc.start(t)
      this.sources.push(osc)
      return {gain:gain.gain,frequency:osc.frequency}
    }
    const road=ctx.createBufferSource(),level=ctx.createGain()
    road.buffer=data.road;road.loop=true;level.gain.value=0
    road.connect(level).connect(this.hull);road.start(t);this.sources.push(road)
    this.layers={
      tread:{gain:level.gain,frequency:road.playbackRate},
      fan:loop(184,'lowpass',0,.1),breath:loop(541,'bandpass',-.09,2.1),
      intake:loop(1820,'bandpass',.12,1.1),comm:loop(2020,'bandpass',.29,4),
      chassis:loop(115,'lowpass',0,6.8,this.hull),
      treadL:loop(366,'bandpass',-.85,1.6,this.hull),treadR:loop(441,'bandpass',.85,1.9,this.hull),
      skidL:loop(852,'bandpass',-.91,2.2,this.hull),skidR:loop(1350,'bandpass',.91,1.8,this.hull),
      torque:loop(34,'motor',0,1,this.hull),
      driveL:loop(136,'motor',-.52,1,this.hull),driveR:loop(138,'triangle',.52,1,this.hull),
      inverter:loop(370,'sine',.13,1,this.hull),
      pedal:loop(D/2,'motor'),fifth:loop(D*1.5,'strings',-.61),octave:loop(D*2,'strings',.61),
      glassL:loop(D*4,'sine',-.72,1,this.room),glassR:loop(D*6,'sine',.72,1,this.room)
    }
  }

  private noiseNode(){
    const src=this.ctx.createBufferSource()
    src.buffer=this.noise;src.loop=true
    return src
  }
  private oscillator(voice:Voice){
    const o=this.ctx.createOscillator()
    if(voice==='strings'||voice==='motor')o.setPeriodicWave(this[voice])
    else o.type=voice
    return o
  }
  private link(source:AudioNode,pan:number,bus:AudioNode){
    if(!pan){source.connect(bus);return}
    const p=this.ctx.createStereoPanner()
    p.pan.value=clamp(pan,-1,1)
    source.connect(p).connect(bus)
  }
  private envelope(t:number,dur:number,level:number,attack:number,pan:number,bus:AudioNode){
    const gain=this.ctx.createGain()
    const env=gain.gain
    env.setValueAtTime(0,t)
    env.linearRampToValueAtTime(Math.max(EPS,level),t+attack)
    env.exponentialRampToValueAtTime(Math.max(EPS,level*.003),t+dur)
    env.linearRampToValueAtTime(0,t+dur+.005)
    this.link(gain,pan,bus)
    return gain
  }
  private tone(t:number,hz:number,end:number,dur:number,level:number,pan=0,bus:AudioNode=this.room,voice:Voice='sine',attack=.004){
    const o=this.oscillator(voice)
    o.frequency.setValueAtTime(hz,t)
    if(end!==hz)o.frequency.exponentialRampToValueAtTime(end,t+dur*.31)
    o.connect(this.envelope(t,dur,level,attack,pan,bus))
    o.start(t);o.stop(t+dur+.006)
  }
  private grit(t:number,hz:number,dur:number,level:number,pan=0,bus:AudioNode=this.room,q=1,end=hz,attack=.002){
    const src=this.noiseNode(),filter=this.ctx.createBiquadFilter()
    filter.type='bandpass';filter.Q.value=q
    filter.frequency.setValueAtTime(hz,t)
    if(hz!==end)filter.frequency.exponentialRampToValueAtTime(end,t+dur*.46)
    src.connect(filter).connect(this.envelope(t,dur,level,attack,pan,bus))
    src.start(t,this.rand()*2.9);src.stop(t+dur+.006)
  }
  private ping(t:number,level:number,pan:number,bus:AudioNode=this.hull){
    const src=this.ctx.createBufferSource(),volume=this.ctx.createGain()
    src.buffer=this.stones[Math.floor(this.rand()*this.stones.length)]
    src.playbackRate.value=.89+this.rand()*.24
    volume.gain.value=level
    this.link(src.connect(volume),pan,bus)
    src.start(t)
  }

  // Gate the entire contact path, including any ringing lugs and stones.
  // A land signal can precede the first grounded display frame by one tick.
  private contact(t:number,air:boolean){
    if(air===this.airborne)return
    this.airborne=air
    if(air)this.lift=t
    this.hull.gain.setTargetAtTime(air?0:1,t,air?.003:.0015)
  }

  private helmet(f:SoundFrame,t:number){
    const s=this.layers,stress=f.critical?1.25:1
    const phase=(t*.257+Math.sin(t*.79)*.028+.04)*Math.PI*2
    const inhale=Math.max(0,Math.sin(phase))**1.46
    const exhale=Math.max(0,-Math.sin(phase))**1.14
    const depth=stress*(this.airborne?1.21:1)*(1+.047*Math.sin(t*19.1)+.035*Math.sin(t*14))
    change(s.fan,t,167+f.v*.57,.086)
    change(s.breath,t,382+363*inhale+54*exhale,(.142*inhale+.105*exhale)*depth,.068)
    change(s.intake,t,1481+583*inhale,(.027*inhale+.011*exhale)*depth,.092)
    change(s.comm,t,1827+f.near*389,.006+f.near*.006)
  }

  private drive(f:SoundFrame,t:number,speed:number){
    const s=this.layers,prev=this.previous
    const accel=prev&&f.t>prev.t?clamp((f.v-prev.v)/(f.t-prev.t)/6,-1,1):0
    const load=clamp(f.load*.58),slip=clamp(f.slide*.57),shock=clamp(f.shock)
    const roll=Math.sqrt(f.ground*speed)*(.52+.48*clamp((t-this.lastLand)/.32))
    const rough=.37+.68*load+.55*shock+.28*slip
    const torque=.61+.39*load+.23*Math.abs(accel)
    const strain=Math.sin(t*8.1)*.43+Math.sin(t*3.7)*.57
    const hub=33+56*speed+load*1.3+accel*1.2+2.2*slip+strain*.43
    const whine=roll*(.011+.014*torque+.024*Math.abs(accel))
    change(s.torque,t,hub,roll*.078*torque,.054)
    change(s.driveL,t,hub*3.99,whine,.048)
    change(s.driveR,t,hub*(4.013+.069*slip),whine,.048)
    change(s.inverter,t,hub*11.98+strain*2.8,roll*(.005+.007*load+.019*Math.max(0,accel)),.042)
    const drum=roll*rough
    change(s.chassis,t,72+52*speed+39*load+31*shock,drum*.66,.021)
    change(s.tread,t,.21+.79*speed+.11*slip,drum*(.29+.27*slip),.024)
    change(s.treadL,t,223+304*speed+78*load,drum*(.39+.067*Math.sin(t*31)),.017)
    change(s.treadR,t,268+361*speed+93*load,drum*(.37+.063*Math.sin(t*27)),.017)
    const skid=roll*slip**1.45
    change(s.skidL,t,640+375*speed+171*strain,skid*.39,.024)
    change(s.skidR,t,900+733*speed-216*strain,skid*.31,.023)
    if(roll>.16&&t>=this.lastTick){
      const pan=(this.rand()-.5)*1.73
      this.ping(t,(.018+.077*this.rand()**3)*drum+.067*skid,pan)
      if(slip>.35||this.rand()<.32){
        this.grit(t,192+this.rand()*156,.091,.33*drum+.58*skid,pan,this.hull,2.1)
      }
      this.lastTick=t+(.035+.105*this.rand())/(.5+.63*speed+1.45*slip)
    }
    if(shock>.32&&t>this.lastShock&&t-this.lastLand>.26){
      this.bump(t,.68*shock,this.rand()-.5)
      this.lastShock=t+.18
    }
  }

  private music(f:SoundFrame,t:number,speed:number){
    const s=this.layers,air=this.airborne
    const tide=Math.sin(t*.81+.18*Math.sin(t*1.32))
    const height=clamp((f.elevation??0)*.14,-1,1)
    const target=clamp(f.near*.97+(f.warning>0?.56:0))
    const dt=this.previous?clamp(f.t-this.previous.t,0,.1):.033
    this.tension+=(target-this.tension)*(1-Math.exp(-dt*(f.warning>0?9:target>this.tension?3:1.4)))
    const pedal=.053+.044*speed+.013*tide+.009*height
    change(s.pedal,t,D*.5+tide*.043,pedal*(air?.32:1),air?.045:.35)
    change(s.fifth,t,D*1.5-.17+.14*tide,(.028+.016*speed+.011*height)*(air?.23:1),air?.091:.34)
    change(s.octave,t,D*2+.24-.19*tide,(.022+.013*speed+.015*this.tension)*(air?.23:1),air?.097:.31)
    change(s.glassL,t,D*4-.36+tide*.23,air?.021:0,air?.41:.18)
    change(s.glassR,t,D*6+.67-tide*.36,air?.016:0,air?.58:.21)
    // Eighth notes at 84 bpm, with a softer, slightly detuned octave.
    // Both voices follow the audio clock, even during offline export.
    this.pulse.frequency.setTargetAtTime(285+881*this.tension,t,.19)
    const beat=Math.floor(t*2.8)
    if(beat===this.beat)return
    this.beat=beat
    if(air||this.tension<.035)return
    const step=pattern[beat%pattern.length]
    if(step===null)return
    const hz=note(step),accent=this.tension*(beat%4===0?1:beat%2===0?.79:.62)
    this.tone(t,hz,hz,.55,.292*accent,beat%2?.38:-.38,this.pulse,'strings',.021)
    this.tone(t+.012,hz*2.004,hz*2.004,.53,.098*accent,beat%2?-.63:.63,this.pulse,'triangle',.016)
    // Slow counterline above the ostinato. Dorian sixth over the pedal,
    // then a suspended ninth. The same contact gate cuts both on takeoff.
    if(beat%4===0){
      const top=note([15,19,21,26,24,19,15,14][(beat/4)%8])
      for(const side of [-1,1]){
        const pitch=top*(1+side*.0022)
        this.tone(t,pitch,pitch,4.07,.077*this.tension,side*.77,this.pulse,'strings',.76)
        this.tone(t+.11,pitch*2,pitch*2,3.14,.042*this.tension,-side*.59,this.pulse,'sine',.68)
      }
    }
  }

  frame(f:SoundFrame,t:number){
    if(this.stoppedAt!==Infinity)return
    const air=f.ground===0,flight=this.airborne?t-this.lift:0
    this.contact(t,air||f.end)
    this.helmet(f,t)
    if(f.end)return
    const speed=clamp(f.v/16.8)
    // Replays and remote frames may cross touchdown without a land event.
    if(!air&&flight>.18&&t-this.lastLand>.25)this.land(t,clamp(flight*.49,.2,1.4),0)
    if(!air)this.drive(f,t,speed)
    this.music(f,t,speed)
    this.previous=f
    if(f.warning>0&&(!this.lastWarn||t>this.lastBeep)){
      const rise=clamp(1-f.warning/1.16),hz=664+rise*331
      this.tone(t,hz,hz*1.014,.164,.041+rise*.024,f.side,this.room,'triangle')
      this.tone(t,hz*2,hz*2.019,.076,.012,f.side)
      this.lastBeep=t+.4-.24*rise
    }
    this.lastWarn=f.warning
    if(f.critical&&t>this.lastHeart){
      this.tone(t,78,44,.31,.139,0,this.out)
      this.tone(t+.194,80,47,.27,.086,0,this.out)
      this.lastHeart=t+.89
    }
  }

  private radio(t:number,pan=0,level=1){
    this.grit(t,1230,.039,.34*level,pan,this.room,1.1,2180)
    this.grit(t+.005,2360,.21,.086*level,pan,this.room,1.45,1312)
    this.grit(t+.168,777,.06,.19*level,pan,this.room,1.9)
  }
  private quindar(t:number,pan:number,level:number){
    this.radio(t,pan,level)
    for(const [delay,hz] of [[.012,2525],[.207,2475]]){
      const pip=this.oscillator('sine'),amp=this.ctx.createGain(),start=t+delay
      pip.frequency.value=hz
      amp.gain.setValueAtTime(0,start)
      amp.gain.linearRampToValueAtTime(.025*level,start+.005)
      amp.gain.setValueAtTime(.025*level,start+.049)
      amp.gain.linearRampToValueAtTime(0,start+.062)
      this.link(pip.connect(amp),pan,this.room)
      pip.start(start);pip.stop(start+.063)
    }
  }
  private bump(t:number,a:number,pan:number){
    this.tone(t,123,49,.34,a*.24,pan,this.hull)
    this.grit(t,157,.34,a*.96,pan,this.hull,1.22,85)
    this.grit(t+.009,916,.14,a*.33,-pan*.55,this.hull,1.7,410)
  }
  private spray(t:number,a:number,pan:number,bus:AudioNode){
    for(let i=0;i<16;i++){
      const u=(i+this.rand())/16
      this.ping(t+.48*u*u,a*(1-u)*(.064+.17*this.rand()),pan+(this.rand()-.5)*1.71,bus)
    }
  }
  private land(t:number,a:number,pan:number){
    if(t-this.lastLand<.12)return
    this.lastLand=t
    this.contact(t,false)
    this.tone(t,84,42,.71,.32*a,0,this.hull)
    for(const [dt,p,k] of [[0,-.51,1],[.023,.49,.72],[.068,.57,.89],[.103,-.56,.65]]){
      this.bump(t+dt,a*k*.69,p+pan*.3)
    }
    this.grit(t+.002,2830,.12,.39*a,.44,this.hull,1.6,875)
    this.grit(t+.041,1750,.42,.47*a,-.31,this.hull,2.4,382)
    this.tone(t+.072,197,113,.56,.095*a,.32,this.hull,'strings',.024)
    this.tone(t+.131,278,341,.46,.043*a,-.44,this.hull,'triangle',.029)
    this.spray(t+.034,a,pan*.33,this.hull)
  }
  private fire(t:number){
    const pitch=.87+.26*this.rand(),rapid=t-this.lastFire<.9
    const a=(this.airborne?.64:1)*(rapid?.83:1)
    this.lastFire=t
    this.grit(t,4320,.071,.52*a,-.47,this.room,1.17,1980)
    this.tone(t,1710*pitch,2790,.049,.082*a,-.26,this.room,'triangle',.001)
    this.grit(t+.008,1520*pitch,.184,.86*a,-.22,this.room,.84,396)
    this.grit(t+.013,2780*pitch,.24,.49*a,.67,this.room,1.57,417)
    this.tone(t+.009,953*pitch,124,.144,.17*a,.1,this.room,'triangle')
    this.tone(t+.012,96*pitch,55,.443,.39*a,0,this.out)
    this.grit(t+.021,228,.34,1.12*a,.13,this.room,1.08,89)
    this.grit(t+.078,2560*pitch,.35,.22*a,.42,this.room,4.7,781)
    this.grit(t+.037,816*pitch,.57,.34*a,-.61,this.room,3.1,182,.049)
    this.ping(t+.076+.048*this.rand(),.102*a,-.37,this.room)
  }
  private pass(t:number,side:number){
    // Pan the suit's synthesized threat cue across the helmet.
    const p=this.ctx.createStereoPanner()
    const start=Math.abs(side)<.09?.61:side
    p.pan.setValueAtTime(start,t);p.pan.linearRampToValueAtTime(-start,t+.211)
    p.connect(this.room)
    this.grit(t,3180,.44,.35,0,p,1.6,324,.053)
    this.tone(t,1344,186,.47,.102,0,p,'triangle',.039)
    this.tone(t+.029,331,65,.36,.152,0,p,'sine',.018)
  }
  private confirm(t:number,a:number,side:number){
    const air=a>1
    this.tone(t,121,49,.44,air?.31:.224,side*.47,this.out)
    this.grit(t,384,.23,.62,side,this.room,.99,103)
    if(air)this.quindar(t+.062,side*.36,.88)
    else this.radio(t+.022,side,.53)
    for(const [i,n] of (air?[24,31,38]:[12,19]).entries()){
      const hz=note(n)
      const at=t+(air?.104+i*.095:.048+i*.077)
      this.tone(at,hz,hz,air?1.31:.44,air?.072:.05,side*.54,this.room,'sine',air?.035:.012)
      this.tone(at+.012,hz*2.003,hz*2.003,air?.92:.34,air?.021:.015,-side*.62)
    }
  }
  private resolve(t:number,win:boolean){
    this.radio(t,0,.78)
    if(!win){
      this.tone(t+.08,264,221,.59,.096,.08,this.room,'triangle')
      this.tone(t+.342,197,132,.85,.086,-.08,this.room,'triangle')
      this.tone(t,90,37,1.22,.21,0,this.out)
      return
    }
    // The low open fifth blooms into a D minor add9, then the high D.
    this.tone(t,67,D*.5,1.64,.245,0,this.out,'sine',.054)
    for(const [i,step] of [0,7,12,15,19,26,36].entries()){
      const hz=note(step),start=t+i*.069
      for(const side of [-1,1]){
        const o=this.oscillator('strings'),amp=this.ctx.createGain()
        o.frequency.value=hz*2**((side*(2.8+.36*i))/1200)
        const level=.079/(1+i*.19)
        amp.gain.setValueAtTime(0,start)
        amp.gain.linearRampToValueAtTime(level,start+.46+.033*i)
        amp.gain.exponentialRampToValueAtTime(level*.73,t+1.34)
        amp.gain.exponentialRampToValueAtTime(EPS,t+3.06)
        this.link(o.connect(amp),side*(.22+.103*i),this.room)
        o.start(start);o.stop(t+3.07)
      }
    }
  }

  event(event:SoundEvent,t:number){
    const {strength:a,side}=event
    // Accept optional skill signals without changing the simulation's Cue union.
    const cue:string=event.cue
    switch(cue){
      case 'begin':
        this.quindar(t,-.16,.77)
        this.tone(t+.014,96,51,.49,.157,0,this.out)
        this.grit(t+.018,274,.39,.71,.32,this.room,2.2,1092,.036)
        this.tone(t+.046,D*3,D*3,.55,.077,-.25)
        this.tone(t+.143,D*4,D*4,.83,.061,.25)
        break
      case 'emerge':
        this.radio(t,side,1.25)
        this.grit(t,413,.63,.45,side,this.room,2.5,1361,.12)
        for(let j=0;j<2;j++)this.tone(t+.058+j*.201,877,657,.28,.058,side,this.room,'triangle')
        break
      case 'bump':
        this.bump(t,a,side)
        if(a>.44)this.spray(t+.033,a*.63,side,this.hull)
        break
      case 'land':
        if(event.actor===1)this.bump(t,a,side)
        else this.land(t,a,side)
        break
      case 'fire':this.fire(t);break
      case 'incoming':this.pass(t,side);break
      case 'stagger':this.confirm(t,a,side);break
      case 'impact':{
        const level=a*(a>=1?1:this.airborne?.31:.54)
        this.grit(t,624,.39,.79*level,side,this.room,.83,129)
        this.tone(t,108,41,.58,.29*level,side*.65,this.out)
        this.spray(t+.062,level,side*.61,this.room)
        break
      }
      case 'hit':
        this.bump(t,1.12,.3)
        this.tone(t,160,38,.66,.38,0,this.out)
        this.tone(t+.04,393,197,.41,.102,-.25,this.room,'triangle')
        this.grit(t+.012,1637,.237,.425,-.36,this.room,2.1,530)
        break
      case 'boost':
        this.grit(t,193,.87,.61,-.18,this.room,1.4,1446,.112)
        this.tone(t,48,117,.98,.241,0,this.out,'strings',.096)
        this.tone(t+.06,148,471,.82,.083,.26,this.room,'triangle',.105)
        break
      case 'perfect_land':
        this.grit(t,1160,.178,.351,-.23,this.room,2.2,294)
        this.tone(t+.043,D*4,D*4,.54,.068,-.28)
        this.tone(t+.138,D*6,D*6,.78,.077,.28)
        break
      case 'near_miss':
        this.pass(t,side);this.quindar(t+.21,-side,.73)
        break
      case 'combo':
        for(const [i,step] of [19,24,31].entries()){
          const hz=note(step+clamp(Math.round(a)-1,0,3)*2)
          this.tone(t+i*.062,hz,hz,.52,.073,(i-1)*.32)
        }
        break
      case 'sector':
        this.radio(t,-.3)
        this.tone(t,69,43,.94,.16,0,this.out)
        for(const [i,n] of [D*3,D*4,D*6].entries())this.tone(t+.075*i,n,n+.45,.77,.072)
        break
      case 'steal':
        this.bump(t,.54,-.08)
        this.radio(t,side,.61)
        this.tone(t+.047,a?440:554,a?330:830,.37,.102,side,this.room,'triangle')
        this.tone(t+.17,a?330:830,a?247:1108,.51,.078,side)
        break
      case 'drop':
        this.tone(t,93,47,.71,.178)
        for(let j=0;j<4;j++)this.grit(t+.065*j,413+305*j,.119,.27+j*.026,side,this.room,3)
        this.tone(t+.12,950,237,.56,.063,side,this.room,'triangle')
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
        this.tone(t+.03,587,587,.21,.041)
        break
      case 'end':
      case 'verdict':
        this.resolve(t,event.win)
        if(cue==='end'){
          this.hull.gain.setTargetAtTime(0,t,.13)
          for(const layer of Object.values(this.layers))layer.gain.setTargetAtTime(0,t,.27)
          this.stop(t+(event.win?3.11:1.54))
        }
        break
    }
  }
  stop(t:number){
    if(t>=this.stoppedAt)return
    this.stoppedAt=t
    this.out.gain.cancelScheduledValues(t)
    this.out.gain.setTargetAtTime(0,t,.012)
    for(const s of this.sources)s.stop(t+.065)
  }
}

export class Radio {
  get playing(){return !!this.mix}
  private ctx?:AudioContext
  private bus?:ReturnType<typeof master>
  private capture?:MediaStreamAudioDestinationNode
  private mix?:Suit
  muted=false
  paused=false
  start(record=false,opening=true){
    if(this.muted||!window.AudioContext)return
    try {
      const ctx=this.ctx??=new AudioContext({latencyHint:'interactive'})
      if(ctx.state!=='running')void ctx.resume()
      this.stop()
      const bus=this.bus??=master(ctx)
      if(record){
        this.capture=ctx.createMediaStreamDestination()
        bus.output.connect(this.capture)
      }
      this.mix=new Suit(ctx,bus.input,ctx.currentTime)
      if(opening)this.mix.event(begin,ctx.currentTime+.012)
      return this.capture?.stream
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
    if(this.capture)this.bus?.output.disconnect(this.capture)
    this.capture=undefined
    this.mix=undefined
    this.paused=false
  }
}
export async function mixdown(score:Score,duration:number) {
  const ctx=new OfflineAudioContext(2,Math.max(1,Math.ceil(48000*duration)),48000)
  const bus=master(ctx)
  // A seek advances physics (and queues cues) without recording any frames.
  // Align a full window of late frames to the requested clip, leaving ordinary
  // scores, intentional lead-ins and event-only renders on their original clock.
  const first=score.find(e=>!('cue' in e))
  const excess=(score.at(-1)?.t??0)-duration
  const origin=first&&excess>.1&&Math.abs(first.t-excess)<.1?excess:0
  // Some engines process every scheduled voice on every audio block, even
  // before it starts. Queue four seconds at a time on chronological scores.
  // Keep a short lead so a cut or the final fade can start before the next cue.
  const windowed=typeof ctx.suspend==='function'&&typeof ctx.resume==='function'
    &&score.every((e,i)=>!i||e.t>=score[i-1].t)
  let rendering:Promise<AudioBuffer>|undefined
  let horizon=4
  let suit=new Suit(ctx,bus.input,0)
  for(const e of score){
    const t=Math.round((e.t-origin)*ctx.sampleRate)/ctx.sampleRate
    if(t<0||t>duration)continue
    if(windowed&&t>=horizon){
      const ready=ctx.suspend(t-.2)
      if(rendering)await ctx.resume()
      else rendering=ctx.startRendering()
      await ready
      horizon=t+4
    }
    if('cue' in e&&e.cue==='cut'){
      suit.stop(t)
      suit=new Suit(ctx,bus.input,t)
    }
    else if('cue' in e&&e.cue==='fade')suit.stop(t)
    else if('cue' in e)suit.event(e,t)
    else suit.frame(e,t)
  }
  suit.stop(Math.max(0,duration-.082))
  if(!rendering)return ctx.startRendering()
  await ctx.resume()
  return rendering
}
