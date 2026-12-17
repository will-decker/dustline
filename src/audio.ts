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
export interface SoundEvent {cue:Cue|'begin'|'cut'|'verdict'|'fade'; strength:number;side:number;t:number;win:boolean;actor?:number;hitLevel?:number}
export type Score = (SoundFrame|SoundEvent)[]
const RIVAL_RANGE=42,SIDE_SCALE=.071
export function hear(g:Encounter):SoundFrame {
  const car=g.player,r=g.rival
  const side=(r.x-car.x)*Math.cos(car.heading)+(car.s-r.s)*Math.sin(car.heading)
  return {t:g.elapsed,v:Math.abs(car.speed),slide:Math.abs(car.drift),ground:car.ground/4,load:car.compression,elevation:car.pos.y,
    shock:car.shock,warning:g.warning,side:clamp(side*SIDE_SCALE,-.74,.74),
    near:r.active&&!g.hidden?clamp(1-car.pos.distanceTo(r.pos)/RIVAL_RANGE):0,critical:g.energy<=20,end:g.state!=='running'}
}
export function listen(g:Encounter,s:Signal):SoundEvent {
  const p=g.player,o=s.point??g.rival.pos
  const lateral=(o.x-p.x)*Math.cos(p.heading)+(o.z+p.s)*Math.sin(p.heading)
  const event:SoundEvent={t:g.elapsed,cue:s.cue,actor:s.actor,strength:s.actor===1?(s.strength??1)*.19:s.strength??1,
    side:clamp(lateral*.08,-.77,.77),win:g.state==='delivered'||g.state==='won'}
  // Match physical damage even if playback starts partway through a run.
  if(s.cue==='stagger')event.hitLevel=g.airborneHits?3:clamp(g.hits,1,3)
  return event
}
export const begin:SoundEvent={cue:'begin',strength:1,t:0,side:0,win:false}
interface Layer {gain:AudioParam;frequency:AudioParam}
type Voice = 'sine'|'triangle'|'motor'|'strings'
const EPS=.00001, D=73.4162 // D2
const CHAIN=5.5 // Vary discharges within the skill combo window.
const note=(steps:number)=>D*2**(steps/12)
const pattern=[0,12,7,null,0,15,12,7,0,12,7,14,0,null,9,7]

// All suits, including overlapping tails at a replay cut, share one final
// ceiling. Keep the centre of the transfer curve linear and leave AAC headroom.
function master(ctx:BaseAudioContext){
  const input=ctx.createBiquadFilter()
  input.type='highpass';input.frequency.value=26;input.Q.value=.1
  const comp=ctx.createDynamicsCompressor()
  // Only catch overlapping impacts. A low threshold also adds automatic
  // make-up gain to the helmet and tread in Web Audio.
  comp.threshold.value=-6;comp.knee.value=4;comp.ratio.value=3
  comp.attack.value=.002;comp.release.value=.11
  const safety=ctx.createWaveShaper(),curve=new Float32Array(4097)
  for(let i=0;i<curve.length;i++){
    const x=2*i/(curve.length-1)-1
    curve[i]=Math.abs(x)<.56?x:Math.sign(x)*(.56+.22*Math.tanh((Math.abs(x)-.56)/.22))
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

// Only the flex of the tyre repeats with wheel rotation. Stones are
// individual impulses, triggered by suspension and slip in drive().
function tread(ctx:BaseAudioContext){
  const rate=ctx.sampleRate,rand=randomSequence(81723)
  const texture=ctx.createBuffer(2,Math.round(rate*2.4),rate)
  for(let ch=0;ch<2;ch++){
    const a=texture.getChannelData(ch),lugs=12*13
    for(let i=0;i<lugs;i++){
      const start=Math.floor(a.length*(i+.37*ch+.12*rand())/lugs)
      const level=.17+.15*rand(),hz=148+rand()*131,len=Math.round(rate*.023)
      for(let j=0;j<len;j++){
        a[(start+j)%a.length]+=level*(1-j/len)**3*Math.sin(j*hz*Math.PI*2/rate)
      }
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
  return {noise,road:tread(ctx),ir:cabin(ctx)}
}
const buffers=new WeakMap<BaseAudioContext,ReturnType<typeof synthesize>>()

function change(layer:Layer,t:number,hz:number,level:number,decay=.045){
  layer.frequency.setTargetAtTime(hz,t,decay)
  layer.gain.setTargetAtTime(level,t,decay)
}

/** One clock and one signal graph for the driver, saved clips and offline film. */
class Suit {
  private readonly out:GainNode
  private readonly bedGain:GainNode
  private readonly eventBus:GainNode
  private readonly hull:GainNode
  private readonly contactFX:GainNode
  private readonly room:GainNode
  private readonly pulse:BiquadFilterNode
  private readonly rival:StereoPannerNode
  private readonly noise:AudioBuffer
  private readonly motor:PeriodicWave
  private readonly strings:PeriodicWave
  private readonly layers
  private readonly rand=randomSequence(59342)
  private readonly foley=randomSequence(74183)
  private readonly sources:AudioScheduledSourceNode[]=[]
  private lastBeep=0;private lastHeart=0;private lastShock=0;private lastWarn=0
  private previous?:SoundFrame
  private airborne=false
  private lift=0
  private nextTick=Infinity
  private nextCreak=0
  private breathAt:number
  private breathPhase=.08
  private stoppedAt=Infinity
  private beat=-1
  private lastLand=-1
  private tension=0
  private lastFire=-Infinity;private shots=0;private shotMode=0
  private lastHit=-Infinity;private hitLevel=0
  private lastPip=-Infinity

  constructor(private readonly ctx:BaseAudioContext,dest:AudioNode,t:number){
    this.breathAt=t
    const data=buffers.get(ctx)??synthesize(ctx)
    buffers.set(ctx,data)
    this.noise=data.noise
    this.out=ctx.createGain();this.out.connect(dest)
    // Contact and ducking are independent: a landing can open the contact
    // path while still making space for the suspension on the event bus.
    this.bedGain=ctx.createGain();this.bedGain.connect(this.out)
    this.hull=ctx.createGain();this.hull.connect(this.bedGain)
    this.eventBus=ctx.createGain();this.eventBus.connect(this.out)
    this.contactFX=ctx.createGain();this.contactFX.connect(this.eventBus)
    this.room=ctx.createGain();this.room.connect(this.eventBus)
    const reverb=ctx.createConvolver()
    reverb.normalize=false;reverb.buffer=data.ir
    this.room.connect(reverb).connect(this.eventBus)
    this.pulse=ctx.createBiquadFilter();this.pulse.type='lowpass'
    this.pulse.frequency.value=225;this.pulse.Q.value=1.3
    this.pulse.connect(this.hull)
    this.rival=ctx.createStereoPanner();this.rival.connect(this.hull)
    const wave=(partials:number[])=>ctx.createPeriodicWave(new Float32Array(partials.length),new Float32Array(partials))
    this.motor=wave([0,1,.49,.22,.11,.036,.079,.024,.04])
    this.strings=wave([0,1,.38,.27,.14,.09,.065,.037,.022,.015])
    const mic=ctx.createBiquadFilter()
    mic.type='lowpass';mic.frequency.value=2210;mic.Q.value=.08;mic.connect(this.out)
    const loop=(hz:number,type:Voice|'lowpass'|'bandpass',pan=0,q=1,bus:AudioNode=mic):Layer=>{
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
      mask:loop(343,'bandpass',-.24,3.2),breath:loop(641,'bandpass',-.12,2.1),
      intake:loop(1210,'bandpass',.21,5.3),comm:loop(2020,'bandpass',.69,4,this.out),
      chassis:loop(115,'lowpass',0,6.8,this.hull),
      treadL:loop(366,'bandpass',-.85,3.2,this.hull),treadR:loop(441,'bandpass',.85,3.6,this.hull),
      skidL:loop(852,'bandpass',-.91,2.2,this.hull),skidR:loop(1350,'bandpass',.91,1.8,this.hull),
      torque:loop(34,'motor',0,1,this.hull),
      driveL:loop(136,'motor',-.90,1,this.hull),driveR:loop(138,'triangle',.90,1,this.hull),
      inverter:loop(370,'sine',.13,1,this.hull),
      seat:loop(39,'sine',0,1,this.hull),
      pedal:loop(D/2,'motor',0,1,this.hull),
      fifth:loop(D*1.5,'strings',-.75,1,this.hull),octave:loop(D*2,'strings',.75,1,this.hull),
      glassL:loop(216,'sine',-.76,1,this.room),glassR:loop(327,'sine',.76,1,this.room),
      vent:loop(750,'bandpass',-.72,2.6),
      rotor:loop(184,'motor',0,1,this.rival),coil:loop(640,'bandpass',0,4,this.rival)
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
    const hz=250*15.2**this.rand(),dur=.031+.107*this.rand()**2,q=1.1+this.rand()*6.8
    this.grit(t,hz,dur,level*2.1,pan,bus,q,hz*.81,.0007)
    this.tone(t,hz,hz*.98,dur*.83,level*(.18+.28*this.rand()),pan,bus,'sine',.0009)
  }

  // setTarget starts from the gain already reached, including on retrigger.
  // Cancel just the pending release, never the contact gate or event tails.
  private duck(t:number,release=.3){
    const g=this.bedGain.gain
    g.cancelScheduledValues(t)
    g.setTargetAtTime(.3,t,.0022)
    g.setTargetAtTime(1,t+.036,release/4.6)
  }

  // Gate the entire contact path, including any ringing lugs and stones.
  // A land signal can precede the first grounded display frame by one tick.
  private contact(t:number,air:boolean){
    if(air===this.airborne)return
    this.airborne=air
    if(air){
      this.lift=t
      this.nextTick=t+.31+.43*this.foley()
    }
    // About -26 dB after 9 ms, then silence. The helmet stays live.
    this.hull.gain.setTargetAtTime(air?0:1,t,air?.003:.021)
    this.contactFX.gain.setTargetAtTime(air?0:1,t,air?.003:.0015)
  }

  // A dry plate mode and a tiny, brighter contact. The skid plate goes
  // through the contact gate, but the unloaded strut can ring into flight.
  private tick(t:number,pan:number,a:number,bus:AudioNode){
    const hz=1420+2580*this.foley()
    this.grit(t,hz*1.7,.024,.27*a,pan,bus,1.4,hz,.0005)
    this.tone(t,hz,hz*.984,.073,.046*a,pan,bus,'sine',.0007)
    this.tone(t+.002,hz*.48,hz*.47,.052,.029*a,pan,bus,'sine',.001)
  }
  private unload(t:number){
    const pan=this.foley()<.5?-.71:.71
    this.tone(t+.009,258,129,.145,.093,pan,this.eventBus,'motor',.003)
    this.grit(t+.011,815,.071,.26,pan,this.eventBus,1.6,302)
    this.tick(t+.035+.035*this.foley(),-pan,.9,this.eventBus)
  }

  private helmet(f:SoundFrame,t:number){
    const s=this.layers,air=this.airborne&&!f.end
    // Integrate on the audio clock so changes in effort never skip a breath.
    const stress=f.critical||f.warning>0?1:clamp(1-(t-Math.max(this.lastFire,this.lastHit))/2.3)
    const rate=.196+.053*clamp(f.v/22)+.032*stress+.008*Math.sin(t*1.31)
    this.breathPhase=(this.breathPhase+Math.max(0,t-this.breathAt)*rate)%1
    this.breathAt=t
    const phase=this.breathPhase,inhale=phase<.42,u=inhale?phase/.42:(phase-.42)/.58
    const x=u*(inhale?11.5:10.5),flow=x*Math.exp(1-x)*(1-u*u)
    const depth=flow*(air?1.06:.24)*(1+.05*stress+.094*Math.sin(t*19.1)+.063*Math.sin(t*14))
    // The intake valve opens first. Slower, lower throat and mask modes
    // follow it, with a warmer, longer exhalation close to the microphone.
    change(s.mask,t,392-84*flow,(inhale?.159:.244)*depth,.076)
    change(s.breath,t,567+(inhale?236:-94)*flow,(inhale?.185:.288)*depth,.048)
    change(s.intake,t,1120+(inhale?283:77)*flow+26*Math.sin(t*11),(inhale?.336:.21)*depth,.026)
    change(s.comm,t,1827+f.near*389,.013+f.near*.003)
    change(s.vent,t,719+85*flow+36*Math.sin(t*2.3),.026+.006*flow,.11)
    const glass=air?1.16-.48*flow:0
    change(s.glassL,t,216+.91*Math.sin(t*.81),glass*.0036,air?.13:.08)
    change(s.glassR,t,327-1.3*Math.sin(t*.68),glass*.0027,air?.21:.09)
    if(air&&t>=this.nextTick){
      this.tick(t,(this.foley()<.5?-1:1)*(.46+.44*this.foley()),.29+.32*this.foley(),this.eventBus)
      this.nextTick=t+.54+.93*this.foley()
    }
  }

  private proximity(f:SoundFrame,t:number,dt:number){
    // Range controls level, lateral separation controls bearing. Suppress
    // the false Doppler jump when the rival spawns or clears an occluder.
    const near=f.near,prev=this.previous?.near
    if(!near&&!prev)return
    const closing=prev&&near&&dt?clamp((near-prev)*4.2/dt,-1,1):0
    const hz=148+49*near+23*closing+2.7*Math.sin(t*5.1)
    const level=near**4*(1+.092*Math.sin(t*23.4))
    // Estimate the sine of the bearing from lateral and radial distance.
    // A close pass can be hard to one side even at two metres of separation.
    const bearing=f.side/Math.max(.18,RIVAL_RANGE*SIDE_SCALE*(1-near))
    this.rival.pan.setTargetAtTime(clamp(bearing,-.95,.95),t,.046)
    change(this.layers.rotor,t,hz,.081*level,.1)
    change(this.layers.coil,t,hz*3.18,.192*level,.077)
  }

  private drive(f:SoundFrame,t:number,speed:number,dt:number){
    const s=this.layers,prev=this.previous
    const accel=prev&&dt?clamp((f.v-prev.v)/dt/6,-1,1):0
    const load=clamp(f.load*.58),slip=clamp(f.slide*.57),shock=clamp(f.shock)
    const support=.73+.27*clamp(f.load)
    const roll=Math.sqrt(f.ground*speed)*support*(.48+.52*clamp((t-this.lastLand)/.39))
    const overdrive=clamp((f.v-16.8)/5.5)
    const rough=.26+.73*load+.63*shock+.31*slip
    const torque=.46+.59*load+.36*Math.abs(accel)
    const strain=Math.sin(t*8.1)*.43+Math.sin(t*3.7)*.57
    const hub=33+55*speed+19*overdrive+load*1.3+accel*3.6+2.2*slip+strain*.43
    const whine=roll*(.004+.014*torque+.008*load+.009*Math.abs(accel)+.024*overdrive)
    change(s.seat,t,39+overdrive*13,roll*.081*overdrive,.085)
    change(s.torque,t,hub,roll*.051*torque,.054)
    change(s.driveL,t,hub*(2.97+.025*load),whine,.048)
    change(s.driveR,t,hub*(3.035+.055*slip-.023*load),whine,.048)
    change(s.inverter,t,hub*9.98+strain*2.8,roll*(.003+.003*load+.009*Math.max(0,accel)),.042)
    const drum=roll*rough
    change(s.chassis,t,72+52*speed+39*load+31*shock,drum*.17,.021)
    change(s.tread,t,.21+.79*speed+.25*overdrive+.11*slip,drum*(.072+.064*slip),.024)
    change(s.treadL,t,193+184*speed+78*load,drum*.099,.019)
    change(s.treadR,t,232+231*speed+93*load,drum*.094,.019)
    const skid=roll*slip**1.45
    change(s.skidL,t,640+375*speed+171*strain,skid*.118,.024)
    change(s.skidR,t,900+733*speed-216*strain,skid*.097,.023)
    // Probability of a cluster in this frame. No fixed-rate emitter on
    // smooth ground, and a slow display doesn't multiply the event rate.
    const activity=.12*roll+clamp(f.load-1.14)+slip**1.4+shock*1.5
    if(roll>.16&&activity>0&&dt>0&&this.rand()<1-Math.exp(-5.4*activity*dt)){
      const pan=(this.foley()<.5?-1:1)*(.51+.43*this.foley())
      const count=1+Math.floor(this.rand()**2*(2+activity))
      this.tick(t,pan,roll*(.41+.61*this.foley()),this.hull)
      for(let i=0;i<count;i++){
        this.ping(t+i*(.009+.03*this.rand()),(.041+.106*this.rand()**2)*drum/(1+i*.39),pan+.43*(this.rand()-.5))
      }
    }
    const flex=prev&&dt?clamp(((f.load-prev.load)/dt-5)/5)*clamp(f.load-1):0
    if((shock>.32||flex>.24)&&t>this.lastShock&&t-this.lastLand>.36){
      this.bump(t,Math.max(.68*shock,.51*flex),this.rand()*1.7-.85)
      this.lastShock=t+.16+.25*this.rand()
    }else if(dt>0&&roll>.24&&t>this.nextCreak&&t-this.lastLand>.43&&(f.load>1.56||slip>.62)){
      const pan=this.foley()<.5?-.68:.68,hz=264+117*this.foley()
      const a=roll*clamp((f.load-1)*.6+slip,.42,1)
      this.grit(t,hz,.29,.34*a,pan,this.hull,7.5,hz*.62,.034)
      this.tone(t+.018,hz*1.07,hz*.68,.22,.037*a,pan,this.hull,'strings',.046)
      this.nextCreak=t+.43+.67*this.foley()
    }
  }

  private music(f:SoundFrame,t:number,speed:number,dt:number){
    const s=this.layers,air=this.airborne
    const tide=Math.sin(t*.81+.18*Math.sin(t*1.32))
    const height=clamp((f.elevation??0)*.14,-1,1)
    const target=clamp(f.near*.97+(f.warning>0?.56:0))
    this.tension+=(target-this.tension)*(1-Math.exp(-dt*(f.warning>0?9:target>this.tension?3:1.4)))
    const pedal=.01+.011*speed+.005*tide+.004*height
    change(s.pedal,t,D*.5+tide*.043,pedal,.35)
    change(s.fifth,t,D*1.5-.17+.14*tide,.006+.006*speed+.004*height,.34)
    change(s.octave,t,D*2+.24-.19*tide,.005+.004*speed+.006*this.tension,.31)
    // Eighth notes at 84 bpm, with a softer, slightly detuned octave.
    // Both voices follow the audio clock, even during offline export.
    this.pulse.frequency.setTargetAtTime(202+413*this.tension,t,.19)
    const beat=Math.floor(t*2.8)
    if(beat===this.beat)return
    this.beat=beat
    if(air||this.tension<.035)return
    const step=pattern[beat%pattern.length]
    if(step===null)return
    const hz=note(step),accent=this.tension*(beat%4===0?1:beat%2===0?.79:.62)
    this.tone(t,hz,hz,.55,.097*accent,beat%2?.53:-.53,this.pulse,'strings',.038)
    this.tone(t+.012,hz*2.004,hz*2.004,.53,.031*accent,beat%2?-.71:.71,this.pulse,'triangle',.032)
    // Slow counterline above the ostinato. Dorian sixth over the pedal,
    // then a suspended ninth. The same contact gate cuts both on takeoff.
    if(beat%4===0){
      const top=note([15,19,21,26,24,19,15,14][(beat/4)%8])
      for(const side of [-1,1]){
        const pitch=top*(1+side*.0022)
        this.tone(t,pitch,pitch,4.07,.024*this.tension,side*.77,this.pulse,'strings',.76)
        this.tone(t+.11,pitch*2,pitch*2,3.14,.011*this.tension,-side*.59,this.pulse,'sine',.68)
      }
    }
  }

  frame(f:SoundFrame,t:number){
    if(this.stoppedAt!==Infinity)return
    const air=f.ground===0,flight=this.airborne?t-this.lift:0
    if(air&&!f.end&&!this.airborne&&this.previous?.ground&&t-this.lastLand>.32)this.unload(t)
    this.contact(t,air||f.end)
    this.helmet(f,t)
    if(f.end)return
    const speed=clamp(f.v/16.8),dt=this.previous?clamp(f.t-this.previous.t,0,.1):0
    // Replays and remote frames may cross touchdown without a land event.
    if(!air&&flight>.18&&t-this.lastLand>.25)this.land(t,clamp(flight*.49,.2,1.4),0)
    this.proximity(f,t,dt)
    if(!air)this.drive(f,t,speed,dt)
    this.music(f,t,speed,this.previous?dt:.033)
    this.previous=f
    if(f.warning>0&&(!this.lastWarn||t>this.lastBeep)){
      const rise=clamp(1-f.warning/1.16),hz=664+rise*331
      this.tone(t,hz,hz*1.014,.142,.023+rise*.012,f.side,this.room,'triangle')
      this.lastBeep=t+.4-.24*rise
    }
    this.lastWarn=f.warning
    if(f.critical&&!air&&t>this.lastHeart){
      this.tone(t,78,44,.31,.11,0,this.hull)
      this.tone(t+.194,80,47,.27,.07,0,this.hull)
      this.lastHeart=t+.89
    }
  }

  private radio(t:number,pan=0,level=1){
    this.grit(t,1230,.039,.34*level,pan,this.room,1.1,2180)
    this.grit(t+.005,2360,.21,.086*level,pan,this.room,1.45,1312)
    this.grit(t+.168,777,.06,.19*level,pan,this.room,1.9)
  }
  private pip(t:number,pan:number,level:number,hz=2475,hold=0){
    // Several skill signals can describe the same hit. Key the radio once.
    if(t-this.lastPip<.18)return
    this.lastPip=t
    const key=this.oscillator('sine')
    const amp=this.envelope(t,.078+hold,level,.006,pan,this.eventBus)
    if(hold)amp.gain.setValueAtTime(level,t+.006+hold)
    key.frequency.value=hz
    key.connect(amp);key.start(t);key.stop(t+.084+hold)
  }
  private bump(t:number,a:number,pan:number){
    const pitch=.82+.35*this.rand()
    this.tone(t,123*pitch,49,.34,a*.24,pan,this.contactFX)
    this.grit(t,157*pitch,.34,a*.96,pan,this.contactFX,1.22,85)
    this.grit(t+.009,916*pitch,.14,a*.33,-pan*.55,this.contactFX,1.7,410)
  }
  private spray(t:number,a:number,pan:number,bus:AudioNode){
    const n=5+Math.floor(7*this.rand())
    for(let i=0;i<n;i++){
      const u=this.rand()
      this.ping(t+.43*u*u,a*(1-.88*u)*(.092+.22*this.rand()),pan+(this.rand()-.5)*1.71,bus)
    }
  }
  private land(t:number,force:number,pan:number){
    if(t-this.lastLand<.12)return
    this.lastLand=t
    this.contact(t,false)
    this.duck(t,.38)
    // Leave room for a simultaneous hydraulic lock on hard landings.
    const a=force>1?1+(force-1)*.5:force
    const lead=this.rand()<.5?-1:1,bus=this.contactFX
    this.tone(t,68,36,.89,.375*a,0,bus,'sine',.012)
    // One wheel takes the load first. Over the next 75–225 ms the
    // other dampers compress, then the sprung frame unwinds.
    let at=t
    for(const [i,p] of [-.83,.78,.91,-.87].entries()){
      if(i)at+=.025+.05*this.rand()
      const k=a*(1-i*.112)*(.84+.24*this.rand()),side=p*lead+pan*.27
      this.tone(at,70-8*this.rand(),39+8*this.rand(),.43,.32*k,side,bus)
      this.grit(at,295+168*this.rand(),.28,1.42*k,side,bus,1.45,88)
      this.grit(at+.004,1580+1050*this.rand(),.088,.71*k,-side*.91,bus,2,526)
    }
    this.tone(t+.067,198,112,.63,.183*a,.81*lead,bus,'strings',.035)
    this.tone(at+.035,259,327,.42,.085*a,-.84*lead,bus,'triangle',.025)
    this.grit(at,823,.38,.76*a,.79*lead,bus,3.6,294)
    this.spray(t+.149,a*1.34,pan*.33,bus)
  }
  private fire(t:number){
    this.duck(t,.25)
    const rapid=t-this.lastFire<.9
    this.shots=t-this.lastFire<CHAIN?this.shots+1:1
    this.lastFire=t
    // The mount carries the initial recoil. Successive discharges pass
    // through a different resonant mode, with less slam when unweighted.
    const step=Math.min(2,this.shots-1)
    // Build through the three modes, then choose either of the other
    // two on held fire so the cooldown doesn't become a three-beat loop.
    const mode=this.shots<=3?step:(this.shotMode+1+Math.floor(2*this.rand()))%3
    this.shotMode=mode
    const pitch=(1.12-.1*step)*(.87+.26*this.rand())
    const side=(mode===1?1:-1)*(.48+.39*this.rand())
    const tail=.21+step*.098+this.rand()*.19
    const a=(.87+.115*step)*(this.airborne?(rapid?.068:.104):rapid?.73:1)
    // In free fall the frame can't carry a rolling bass tail. Alternate
    // a short latch, a double discharge and a longer winding resonance.
    const recoil=this.airborne?[.19,.071,.39][mode]:.48
    const body=mode===0?.135:mode===1?.211:.292
    this.grit(t,(3910-970*mode)*pitch,.037+.034*this.rand(),.82*a,side,this.room,1.35,1240)
    this.tone(t+.003,97*pitch,56-step*6,.36+.102*mode,recoil*a,side*.49,this.eventBus)
    this.grit(t+.009,729*pitch,body,(mode===1?.78:1.18)*a,-side,this.room,1.24,163)
    if(mode===0){
      this.tone(t+.004,1530*pitch,326,.087,.138*a,-side,this.room,'triangle',.001)
      this.grit(t+.088,2510*pitch,.068,.53*a,-side,this.room,3.1,522)
    }else if(mode===1){
      this.grit(t+.042,1824*pitch,.128,.86*a,-side,this.room,2.18,473)
      this.tone(t+.049,326*pitch,144,.211,.26*a,side,this.room,'motor')
    }else{
      this.tone(t+.014,491*pitch,108,.27,.28*a,side,this.room,'strings',.013)
      this.grit(t+.084,1140*pitch,.198,.65*a,-side,this.room,3.1,248)
    }
    const at=t+.025+.058*this.rand()
    this.grit(at,1273*pitch,tail,.62*a,side,this.room,2.2+3*this.rand(),181,.037)
    this.tone(at+.011,234*pitch,mode===1?384:87,tail,.143*a,-side,this.room,'motor',.029)
  }
  private pass(t:number,side:number){
    // Pan the suit's synthesized threat cue across the helmet.
    const p=this.ctx.createStereoPanner()
    const start=Math.abs(side)<.09?.61:side
    p.pan.setValueAtTime(start,t);p.pan.linearRampToValueAtTime(-start,t+.174)
    // Keep the dry sweep ahead of the reflections in the opposite ear.
    const send=this.ctx.createGain();send.gain.value=.23
    p.connect(send).connect(this.room)
    p.connect(this.eventBus)
    this.grit(t,3180,.48,.285,0,p,1.6,324,.053)
    this.tone(t,1344,186,.54,.083,0,p,'triangle',.039)
    this.tone(t+.029,331,65,.48,.117,0,p,'sine',.09)
  }
  private hit(t:number,event:SoundEvent){
    this.duck(t,.34)
    this.lastHit=t
    const {side}=event,pitch=.94+.12*this.rand()
    if(event.cue==='hit'){
      // A blow inside our own hull must never advance the rival's damage.
      this.tone(t,158*pitch,48,.51,.56,side,this.eventBus)
      this.grit(t,1640*pitch,.18,1.04,.56,this.room,1.7,214)
      this.grit(t+.007,2415*pitch,.17,.55,-.47,this.room,2.8,438)
      this.tone(t+.016,354*pitch,121,.33,.29,-.61,this.room,'motor',.014)
      this.grit(t+.031,426*pitch,.35,1.32,.62,this.room,1.18,99,.025)
      return
    }
    // Older scores only carry strength. Count confirmed strikes across
    // quiet stretches just as the physical stagger does, even after a miss.
    this.hitLevel=event.strength>1?3:(event.hitLevel??Math.min(3,this.hitLevel+1))
    if(this.hitLevel===1){
      // Rail crack and a very short, localized electrical double snap.
      this.tone(t,169*pitch,76,.31,.45,side*.7,this.eventBus)
      this.grit(t,2340*pitch,.099,.94,side,this.room,1.6,436,.001)
      this.tone(t+.006,1453*pitch,318,.107,.176,side,this.room,'triangle',.001)
      this.grit(t+.017,641,.178,.81,-side*.48,this.room,1.25,177)
      this.grit(t+.044,4721*pitch,.051,.72,side,this.eventBus,2.4,1550,.0007)
      return
    }
    const overload=this.hitLevel>=3
    // The chassis folds in two stages. The sparks spread across the
    // helmet at widening intervals as the arc dies out.
    this.tone(t,(overload?89:119)*pitch,overload?34:48,overload?.91:.59,overload?.61:.52,side*.58,this.eventBus)
    this.grit(t,1096*pitch,.27,1.12,side,this.room,1.43,196)
    this.tone(t+.018,364*pitch,128,.37,.273,-side,this.room,'motor',.014)
    this.grit(t+.042,494*pitch,.34,1.29,-side,this.room,1.37,121,.019)
    this.tone(t+.067,overload?68:166,overload?39:84,overload?.77:.47,.32,-side,this.eventBus,'triangle',.018)
    for(let i=0;i<7;i++){
      const at=t+.067+.009*i*i+.012*this.rand(),pan=side*(i%3===1?-.83:1.17)
      this.grit(at,2480+2740*this.rand(),.044+.026*this.rand(),.54/(1+i*.29),pan,this.room,2.1,859,.0008)
    }
    if(overload){
      // The two inverter tones converge over the sub decay. Key the
      // Quindar confirmation once, clear of the initial transient.
      this.tone(t+.022,1320*pitch,1580,.61,.056,side,this.room,'triangle',.111)
      this.tone(t+.056,1883*pitch,1596,.53,.039,-side,this.room,'sine',.095)
      this.grit(t+.084,1360,.54,.83,-side,this.room,3.6,238,.048)
      this.pip(t+.218,side*.42,.028,2525,.084)
    }
  }
  private resolve(t:number,win:boolean){
    this.radio(t,0,.78)
    if(!win){
      this.tone(t+.08,264,221,.59,.096,.08,this.room,'triangle')
      this.tone(t+.342,197,132,.85,.086,-.08,this.room,'triangle')
      this.tone(t,90,37,1.22,.21,0,this.eventBus)
      return
    }
    // The low open fifth blooms into a D minor add9, then the high D.
    this.tone(t,67,D*.5,1.64,.245,0,this.eventBus,'sine',.054)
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
    const {strength:a,side,cue}=event
    // Rival skill signals carry the other driver's suit feedback.
    if(event.actor===1&&(cue==='perfect_land'||cue==='near_miss'||cue==='combo'||cue==='boost'))return
    switch(cue){
      case 'begin':
        this.radio(t,-.16,.56)
        this.pip(t+.012,-.16,.022,2525)
        this.pip(t+.207,-.16,.022)
        this.tone(t+.014,96,51,.49,.157,0,this.eventBus)
        this.grit(t+.018,274,.39,.71,.32,this.room,2.2,1092,.036)
        this.tone(t+.046,D*3,D*3,.55,.077,-.25)
        this.tone(t+.143,D*4,D*4,.83,.061,.25)
        break
      case 'emerge':
        // Receiver opens before line of sight. Only the tracked rover
        // contributes the approaching motor, never a timed bass swell.
        this.radio(t,side,.82)
        this.grit(t+.019,2694,.129,.29,side,this.eventBus,2.1,918,.008)
        this.tone(t+.092,977,713,.094,.026,side,this.eventBus,'triangle')
        break
      case 'bump':
        this.bump(t,a,side)
        if(a>.44)this.spray(t+.033,a*.63,side,this.contactFX)
        break
      case 'land':
        if(event.actor===1)this.bump(t,a,side)
        else this.land(t,a,side)
        break
      case 'fire':this.fire(t);break
      case 'incoming':this.pass(t,side);break
      case 'stagger':
      case 'hit':this.hit(t,event);break
      case 'impact':{
        this.duck(t,.23)
        const level=a*(a>=1?1:this.airborne?.051:.57)
        const pitch=.74+.48*this.rand()
        this.grit(t,624*pitch,.21+.21*this.rand(),.98*level,side,this.room,1.44,129)
        this.tone(t,108*pitch,41,.4+.23*this.rand(),.34*level,side*.65,this.eventBus)
        if(!this.airborne)this.spray(t+.036,level,side*.61,this.contactFX)
        break
      }
      case 'boost':
        this.duck(t,.32)
        this.grit(t,129,.71,.79,-.38,this.contactFX,2.1,978,.085)
        this.tone(t,39,67,1.22,.32,0,this.contactFX,'sine',.091)
        this.tone(t+.024,91,293,1.12,.156,-.53,this.contactFX,'motor',.121)
        this.tone(t+.052,142,439,1.16,.093,.63,this.contactFX,'triangle',.143)
        this.tone(t+.089,293,869,1.24,.037,-.74,this.contactFX,'sine',.26)
        break
      case 'perfect_land':
        this.tone(t+.113,93,46,.51,.304,.3,this.contactFX,'motor')
        this.grit(t+.109,1680,.15,.69,-.44,this.contactFX,2.2,294)
        this.grit(t+.138,773,.19,.84,.51,this.contactFX,1.71,212)
        this.pip(t+.23,.25,.022,2525)
        break
      case 'near_miss':{
        const p=side<0?-.83:.83
        this.duck(t,.23)
        this.tone(t,83,42,.45,.37,p*.46,this.eventBus,'sine',.012)
        for(let i=0;i<4;i++){
          const at=t+i*.039,pan=i%2?-p:p
          this.tone(at,306-i*36,117,.163,.144-i*.02,pan,this.room,'motor')
          this.grit(at,640-i*73,.114,.55-i*.07,pan,this.room,1.7,246)
        }
        this.radio(t+.114,-p,.53)
        break
      }
      case 'combo':
        this.pip(t+.104,.14,.012,a%2?2525:2475)
        break
      case 'sector':
        this.radio(t,-.3,.72)
        this.tone(t,69,43,.94,.16,0,this.eventBus)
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
        this.radio(t,-.29,.26)
        this.pip(t+.03,-.29,.015)
        break
      case 'end':
      case 'verdict':
        this.resolve(t,event.win)
        if(cue==='end'){
          this.hull.gain.setTargetAtTime(0,t,.13)
          this.contactFX.gain.setTargetAtTime(0,t,.13)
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
