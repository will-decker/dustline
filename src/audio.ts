import { clamp, randomSequence, smooth } from './simulation/course'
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
  steer?:number
  boost?:boolean
  wheels?:number
  rivalSpeed?:number
  bearing?:number
}
export interface SoundEvent {
  cue:Cue|'begin'|'cut'|'verdict'|'fade'
  strength:number
  side:number
  t:number
  win:boolean
  actor?:number
  hitLevel?:number
  wheels?:number
}
export type Score = (SoundFrame|SoundEvent)[]
// Keep the 42 m score/telemetry scale for previous replays. Only the last
// 24 m can excite the other vehicle's motor and chassis.
const RIVAL_RANGE=42,PASS_RANGE=24,SIDE_SCALE=.071
const ALL_WHEELS=0b1111 // Front left/right, rear left/right in Buggy.corners order.
const distanceToRival=(f:SoundFrame)=>(1-f.near)*RIVAL_RANGE
const closeRange=(f:SoundFrame)=>smooth(PASS_RANGE,5,distanceToRival(f))
const contacts=(car:Encounter['player'])=>car.corners.reduce((bits,c,i)=>bits|(+c.touching<<i),0)
export function hear(g:Encounter):SoundFrame {
  const car=g.player,r=g.rival
  const side=(r.x-car.x)*Math.cos(car.heading)+(car.s-r.s)*Math.sin(car.heading)
  const distance=r.active&&!g.hidden?car.pos.distanceTo(r.pos):Infinity
  return {t:g.elapsed,v:Math.abs(car.speed),slide:Math.abs(car.drift),ground:car.ground/4,load:car.compression,elevation:car.pos.y,
    steer:car.steer,boost:g.boosting,wheels:contacts(car),rivalSpeed:Math.abs(r.speed),bearing:side/Math.max(distance,.5),
    shock:car.shock,warning:g.warning,side:clamp(side*SIDE_SCALE,-.74,.74),
    near:clamp(1-distance/RIVAL_RANGE),critical:g.energy<=20,end:g.state!=='running'}
}
export function listen(g:Encounter,s:Signal):SoundEvent {
  const p=g.player,o=s.point??g.rival.pos
  const lateral=(o.x-p.x)*Math.cos(p.heading)+(o.z+p.s)*Math.sin(p.heading)
  const event:SoundEvent={t:g.elapsed,cue:s.cue,actor:s.actor,strength:s.actor===1?(s.strength??1)*.19:s.strength??1,
    side:clamp(lateral*.08,-.77,.77),win:g.state==='delivered'||g.state==='won'}
  // Match physical damage even if playback starts partway through a run.
  if(s.cue==='stagger')event.hitLevel=g.airborneHits?3:clamp(g.hits,1,3)
  if(s.cue==='land'&&s.actor!==1)event.wheels=contacts(p)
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
  // A soft knee leading to -4.4 dBFS leaves room for both the source AAC
  // encode and a second, lower-bitrate encode of overlapping discharges.
  const knee=.445,margin=.155
  const safety=ctx.createWaveShaper(),curve=new Float32Array(4097)
  for(let i=0;i<curve.length;i++){
    const x=2*i/(curve.length-1)-1
    curve[i]=Math.abs(x)<knee?x:Math.sign(x)*(knee+margin*Math.tanh((Math.abs(x)-knee)/margin))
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

// Round the leading edge of each lug. Even at full wheel speed, the
// rubber rolling onto the contact patch shouldn't click.
function tread(ctx:BaseAudioContext){
  const rate=ctx.sampleRate,rand=randomSequence(81723)
  const texture=ctx.createBuffer(2,Math.round(rate*2.4),rate)
  for(let ch=0;ch<2;ch++){
    const a=texture.getChannelData(ch),lugs=12*13
    for(let i=0;i<lugs;i++){
      const start=Math.floor(a.length*(i+.37*ch+.12*rand())/lugs)
      const level=.17+.15*rand(),hz=128+rand()*111,len=Math.round(rate*(.028+.017*rand()))
      for(let j=0;j<len;j++){
        a[(start+j)%a.length]+=level*smooth(0,.004*rate,j)*(1-j/len)**2*Math.sin(j*hz*Math.PI*2/rate)
      }
    }
    // Loose regolith crushes in irregular patches, sliding between
    // tread blocks. Band-limit each grain before changing playback rate.
    const fast=1-Math.exp(-2*Math.PI*1660/rate),slow=1-Math.exp(-2*Math.PI*347/rate)
    for(let i=0;i<94;i++){
      const start=Math.floor(rand()*a.length),len=Math.round(rate*(.056+.096*rand()))
      const amount=.11+.48*rand()**2
      let grit=0,body=0,edge=0
      for(let j=0;j<len;j++){
        grit+=fast*(2*rand()-1-grit)
        edge+=fast*(grit-edge)
        body+=slow*(edge-body)
        a[(start+j)%a.length]+=amount*(edge-body)*smooth(0,.012*rate,j)*(1-j/len)**2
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
  private readonly struts:BiquadFilterNode
  private readonly contactFX:GainNode
  private readonly room:GainNode
  private readonly pulse:BiquadFilterNode
  private readonly rival:StereoPannerNode
  private readonly vibration:StereoPannerNode
  private readonly rivalPower:GainNode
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
  private hubHz=0
  private acceleration=0
  private nextKnock=0
  private breathAt:number
  private breathPhase=.08
  private stoppedAt=Infinity
  private beat=-1
  private lastLand=-1
  private landForce=0
  private landed=0
  private nextWheel=0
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
    this.struts=ctx.createBiquadFilter()
    this.struts.type='highpass';this.struts.frequency.value=90;this.struts.Q.value=0
    const damper=ctx.createBiquadFilter()
    damper.type='lowpass';damper.frequency.value=420;damper.Q.value=0
    this.struts.connect(damper).connect(this.contactFX)
    this.room=ctx.createGain();this.room.connect(this.eventBus)
    const reverb=ctx.createConvolver()
    reverb.normalize=false;reverb.buffer=data.ir
    this.room.connect(reverb).connect(this.eventBus)
    this.pulse=ctx.createBiquadFilter();this.pulse.type='lowpass'
    this.pulse.frequency.value=225;this.pulse.Q.value=1.3
    this.pulse.connect(this.hull)
    this.rival=ctx.createStereoPanner();this.rivalPower=ctx.createGain()
    this.rival.connect(this.rivalPower).connect(this.hull)
    this.vibration=ctx.createStereoPanner();this.vibration.connect(this.rivalPower)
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
      // The same rotors keep turning as the road coupling falls away.
      torque:loop(34,'motor',0,1,this.bedGain),
      driveL:loop(102,'motor',-.86,1,this.bedGain),driveR:loop(104,'triangle',.86,1,this.bedGain),
      inverter:loop(51,'sine',.13,1,this.bedGain),gear:loop(204,'sine',-.24,1,this.bedGain),
      mesh:loop(565,'bandpass',.41,4.8,this.bedGain),
      seat:loop(39,'sine',0,1,this.hull),
      pedal:loop(D/2,'motor',0,1,this.hull),
      fifth:loop(D*1.5,'strings',-.75,1,this.hull),octave:loop(D*2,'strings',.75,1,this.hull),
      glassL:loop(216,'sine',-.76,1,this.room),glassR:loop(327,'sine',.76,1,this.room),
      vent:loop(750,'bandpass',-.72,2.6),gyro:loop(118,'motor'),
      rotor:loop(184,'motor',0,1,this.rival),coil:loop(640,'bandpass',0,3.1,this.rival),
      sub:loop(184/3,'sine',0,1,this.vibration),rumble:loop(102,'lowpass',0,5.2,this.rival)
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
  // setTarget starts from the gain already reached, including on retrigger.
  // Cancel just the pending release, never the contact gate or event tails.
  private duck(t:number,release=.3){
    const g=this.bedGain.gain
    g.cancelScheduledValues(t)
    g.setTargetAtTime(.34,t,.0022)
    g.setTargetAtTime(1,t+.036,release/4.6)
  }

  // Gate the entire contact path, including any ringing lugs and stones.
  // A land signal can precede the first grounded display frame by one tick.
  private contact(t:number,air:boolean){
    if(air===this.airborne)return
    this.airborne=air
    if(air)this.lift=t
    // Tyres and road let go fast. Rotor inertia and the pressure suit
    // are independent of this gate.
    this.hull.gain.setTargetAtTime(air?0:1,t,air?.014:.028)
    this.contactFX.gain.setTargetAtTime(air?0:1,t,air?.012:.002)
  }

  // Piston pressure, a damped chassis mode, then play in the linkage.
  // Keep the whole assembly in the 90–420 Hz structural passband.
  private knock(t:number,pan:number,a:number){
    const hz=125+64*this.foley(),decay=.16+.16*this.foley(),bus=this.struts
    this.grit(t,hz*1.73,decay,.92*a,pan,bus,1.26,hz*.78,.009)
    this.tone(t+.002,hz,91+22*this.foley(),decay,.154*a,pan,bus,'sine',.012)
    this.tone(t+.011,hz*2.15,hz*1.63,decay*.76,.047*a,pan*.8,bus,'sine',.017)
    if(this.foley()<.66){
      const settle=t+.037+.054*this.foley()
      this.grit(settle,hz*2.1,decay*.7,.45*a,-pan*.34,bus,2.8,hz,.014)
    }
  }
  private unload(t:number){
    // The last loaded corner extends against its stop. The opposite
    // spring unwinds a little later, audible through the body in flight.
    const wheels=this.previous?.wheels??ALL_WHEELS
    const pan=this.wheelSide(wheels)
    const pitch=.93+.14*this.foley(),a=.4+.6*clamp((this.previous?.v??0)/18)
    this.grit(t,350*pitch,.26,.54*a,pan,this.room,1.4,128,.011)
    this.tone(t+.008,234*pitch,103,.31,.112*a,pan,this.room,'motor',.012)
    this.tone(t+.042,174*pitch,286,.38,.048*a,-pan,this.room,'triangle',.038)
    this.grit(t+.046,652,.35,.24*a,-pan,this.room,2.6,249,.044)
  }

  private helmet(f:SoundFrame,t:number){
    const s=this.layers,air=this.airborne&&!f.end
    // Integrate on the audio clock so changes in effort never skip a breath.
    const stress=f.critical||f.warning>0?1:clamp(1-(t-Math.max(this.lastFire,this.lastHit))/2.3)
    const rate=.196+.053*clamp(f.v/22)+.032*stress+.008*Math.sin(t*1.31)
    this.breathPhase=(this.breathPhase+Math.max(0,t-this.breathAt)*rate)%1
    this.breathAt=t
    const phase=this.breathPhase,inhale=phase<.42,u=inhale?phase/.42:(phase-.42)/.58
    const x=u*(inhale?6.9:5.6),flow=x*Math.exp(1-x)*(1-u*u)
    const isolation=air?smooth(0,.31,t-this.lift):0
    const depth=flow*(.32+1.06*isolation)*(1+.05*stress+.094*Math.sin(t*19.1)+.063*Math.sin(t*14))
    // The intake valve opens first. Slower, lower throat and mask modes
    // follow it, with a warmer, longer exhalation close to the microphone.
    change(s.mask,t,392-84*flow,(inhale?.159:.244)*depth,.076)
    change(s.breath,t,567+(inhale?236:-94)*flow,(inhale?.185:.288)*depth,.048)
    change(s.intake,t,1120+(inhale?283:77)*flow+26*Math.sin(t*11),(inhale?.336:.21)*depth,.026)
    const near=closeRange(f)
    change(s.comm,t,1827+near*389,.013+near*.003)
    change(s.vent,t,719+85*flow+36*Math.sin(t*2.3),(air?.072:.026)+.012*flow,.11)
    change(s.gyro,t,117+2.7*Math.sin(t*.91)+1.5*flow,air?.021:.005,.14)
    const glass=air?1.16-.48*flow:0
    change(s.glassL,t,216+.91*Math.sin(t*.81),glass*.0065,air?.13:.08)
    change(s.glassR,t,327-1.3*Math.sin(t*.68),glass*.0049,air?.21:.09)
  }

  private proximity(f:SoundFrame,t:number,dt:number){
    const previous=this.previous,distance=distanceToRival(f)
    if(distance>=PASS_RANGE&&(!previous||distanceToRival(previous)>=PASS_RANGE))return
    // Don't mistake a spawn or an occlusion for a huge radial velocity.
    const radial=previous?.near&&f.near&&dt?(distanceToRival(previous)-distance)/dt:0
    const closing=clamp(radial/11,-1,1)
    const bearing=f.bearing??f.side/Math.max(.18,distance*SIDE_SCALE)
    const rivalSpeed=f.rivalSpeed??f.v,speed=clamp(rivalSpeed/24)
    const hz=(86+98*speed+2.7*Math.sin(t*5.1))*(1+.14*closing)
    const alongside=smooth(.78,.995,Math.abs(bearing))
    const level=closeRange(f)**3*(.32+.68*speed)*(.56+.44*alongside)
    // The higher motor arrives first. Couple deep vibration across the
    // seat only on a close approach, peaking as a faster rival draws level.
    const weight=level*smooth(12.5,7,distance)*(.92+.08*Math.sin(t*19.7))
    const passing=alongside*smooth(1,5,rivalSpeed-f.v)
    const decay=level?.074:.012
    this.rival.pan.setTargetAtTime(clamp(bearing,-.94,.94),t,.037)
    this.vibration.pan.setTargetAtTime(bearing*.38,t,.049)
    change(this.layers.rotor,t,hz,.169*level,decay)
    change(this.layers.coil,t,hz*3.62,.66*level,decay)
    // Lock the three-lobe rotor to the chassis fundamental. Independent
    // pitches here can beat into a large peak just as the rail fires.
    change(this.layers.sub,t,hz/3,(.238+.42*passing)*weight,decay)
    change(this.layers.rumble,t,hz*.64,(.88+.4*passing)*weight,decay)
  }

  private drive(f:SoundFrame,t:number,speed:number,dt:number){
    const s=this.layers,prev=this.previous,air=this.airborne
    const changeInSpeed=prev&&dt?clamp((f.v-prev.v)/dt/6,-1,1):0
    this.acceleration+=(changeInSpeed-this.acceleration)*(1-Math.exp(-dt*14))
    const pull=Math.max(0,this.acceleration),brake=Math.max(0,-this.acceleration)
    const load=clamp(f.load*.55),slip=clamp(f.slide*.54),shock=clamp(f.shock)
    const steer=f.steer??0,corner=clamp(Math.abs(steer)*1.5+slip*.48)
    const roll=Math.sqrt(f.ground*speed)*(.72+.28*clamp(f.load))*(.48+.52*clamp((t-this.lastLand)/.39))
    const surge=(f.boost?.48:0)+clamp((f.v-16.8)/5.5)*(f.boost?.52:.62)
    const strain=Math.sin(t*8.1)*.43+Math.sin(t*3.7)*.57
    if(!air||!this.hubHz)this.hubHz=34+3.16*Math.min(f.v,28)+4*pull-5*brake+load*1.9+slip*2.4+strain*.54
    // Coast from the last driven speed, even if the airborne chassis
    // rotates. Keep the same oscillators and phase through reconnection.
    const spin=air?1-smooth(0,1.2,t-this.lift):1
    const hub=this.hubHz*(.58+.42*spin)
    const running=Math.sqrt(speed)
    const torque=.033+.057*pull+.035*load+.053*surge+.024*corner
    const gear=air?.009+.013*spin:running*(.019+.017*load+.022*pull+.027*surge+.009*slip)
    const decay=air?.034:.059
    change(s.torque,t,hub,air?.016+.009*spin:running*torque,decay)
    change(s.driveL,t,hub*(2.982+.019*steer+.012*load),gear,decay)
    change(s.driveR,t,hub*(3.021-.018*steer+.036*slip),gear,decay)
    // Low inverter under current, rising gear mesh on acceleration,
    // and a higher, narrow regenerative whine under braking.
    change(s.inverter,t,hub*1.502+strain,air?.006:running*(.022+.028*pull+.028*surge+.046*brake),decay)
    change(s.gear,t,hub*(6.02+2*brake)+strain*3,air?.002+.003*spin:running*(.005+.012*pull+.016*surge+.024*brake),decay)
    change(s.mesh,t,hub*(5.97+.27*load)+33*strain,air?.041:running*(.095+.12*load+.15*surge+.09*brake),decay)
    if(air)return

    const drum=roll*(.39+.61*load+.61*shock+.28*slip+.22*corner)
    change(s.seat,t,hub*.508,roll*(.026+.092*surge+.025*pull),.071)
    change(s.chassis,t,87+61*speed+46*load+31*shock,drum*.39,.026)
    change(s.tread,t,.21+.79*speed+.25*surge+.11*slip,drum*(.26+.12*slip+.083*load),.028)
    change(s.treadL,t,193+184*speed+78*load,drum*.237,.023)
    change(s.treadR,t,232+231*speed+93*load,drum*.214,.023)
    const skid=roll*(slip**1.45+.51*brake)
    change(s.skidL,t,640+375*speed+171*strain,skid*.162,.032)
    change(s.skidR,t,900+733*speed-216*strain,skid*.132,.031)
    if(!prev||!dt||roll<.14||t-this.lastLand<.36)return

    // Favour the loaded outside strut, or the corner that just caught
    // the ground. Integrate the probability over the display interval.
    const caught=(f.wheels??0)&~(prev.wheels??ALL_WHEELS)
    const flex=clamp((f.load-prev.load)/dt/13)*clamp(f.load-.47)
    const force=Math.max(shock,flex*.71,caught?.22:0)
    if(t>this.lastShock&&(shock>.32||flex>.54)){
      this.bump(t,.74*force,this.wheelSide(caught,steer))
      this.nextKnock=this.lastShock=t+.17+.18*this.foley()
    }else if(t>this.nextKnock){
      const activity=roll*(.17+load*.29+corner*.62+slip*.35+force*2.3)
      if(caught||this.foley()<1-Math.exp(-2.3*activity*dt)){
        this.knock(t,this.wheelSide(caught,steer),roll*(.32+.32*this.foley()+.48*force+.28*corner))
        this.nextKnock=t+.105+.18*this.foley()
      }
    }
  }

  private wheelSide(mask:number,steer=0){
    const left=mask&0b0101,right=mask&0b1010
    if(left&&!right)return -.79
    if(right&&!left)return .79
    return (this.foley()<.5+steer*.4?-1:1)*(.48+.39*this.foley())
  }

  private music(f:SoundFrame,t:number,speed:number,dt:number){
    const s=this.layers,air=this.airborne
    const tide=Math.sin(t*.81+.18*Math.sin(t*1.32))
    const height=clamp((f.elevation??0)*.14,-1,1)
    const target=clamp(closeRange(f)*.97+(f.warning>0?.56:0))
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
    if(f.end){
      this.bedGain.gain.setTargetAtTime(0,t,.075)
      return
    }
    const speed=clamp(f.v/16.8),dt=this.previous?clamp(f.t-this.previous.t,0,.1):0
    // Replays and remote frames may cross touchdown without a land event.
    if(!air&&flight>.18&&t-this.lastLand>.25)this.land(t,clamp(flight*.49,.2,1.4),0,f.wheels)
    if(!air&&this.landed!==ALL_WHEELS&&t-this.lastLand<.32)this.wheels(t,f.wheels??ALL_WHEELS)
    this.proximity(f,t,dt)
    this.drive(f,t,speed,dt)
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
    this.grit(t,903,.11,.217*level,pan,this.room,1.4,1650,.016)
    this.grit(t+.009,2148,.26,.101*level,pan,this.room,1.45,1137,.027)
    this.grit(t+.148,777,.119,.14*level,pan,this.room,1.9,541,.022)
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
    const pitch=.86+.29*this.foley()
    this.knock(t,pan,a)
    this.tone(t,112*pitch,53,.35,a*.21,pan,this.contactFX,'sine',.011)
    this.grit(t+.008,153*pitch,.36,a*.79,pan,this.contactFX,1.25,88,.012)
  }
  private spray(t:number,a:number,pan:number,bus:AudioNode){
    // A scattering of overlapping, soft-edged grains, without the bright
    // pitched attacks reserved for the electrical faults.
    const n=4+Math.floor(4*this.rand())
    for(let i=0;i<n;i++){
      const u=this.rand(),hz=342+684*this.rand()
      this.grit(t+.33*u*u,hz,.11+.16*this.rand(),a*(1-.8*u)*.37,pan+(this.rand()-.5)*1.71,bus,2,hz*.48,.012)
    }
  }
  private wheels(t:number,mask:number){
    // Separate simultaneous contacts slightly but let a delayed axle
    // land on its own frame.
    for(const i of [0,1,3,2]){
      const bit=1<<i
      if(!(mask&bit)||(this.landed&bit))continue
      const at=Math.max(this.nextWheel,t),pan=(i&1) ? .82 : -.82,rear=i>=2
      const a=this.landForce*(rear?.79:1)*(.88+.22*this.foley())
      const hz=(rear?79:96)+13*this.foley(),bus=this.contactFX
      this.tone(at,hz,42+9*this.foley(),.44,.272*a,pan,bus,'sine',.009)
      this.grit(at,304+136*this.foley(),.31,1.31*a,pan,bus,1.26,95,.008)
      this.knock(at+.009,pan,.81*a)
      this.landed|=bit
      this.nextWheel=at+.041+.024*this.foley()
    }
  }
  private land(t:number,force:number,pan:number,wheels=ALL_WHEELS){
    if(t-this.lastLand<.12)return
    this.lastLand=t
    this.contact(t,false)
    this.duck(t,.42)
    const a=force>1?1+(force-1)*.5:force,bus=this.contactFX
    this.tone(t,68,36,.96,.41*a,0,bus,'sine',.012)
    this.landForce=a;this.landed=0;this.nextWheel=t
    this.wheels(t,wheels)
    // The return valve bleeds pressure after compression. Let the hiss
    // travel across the cabin, followed by a softer upward rebound.
    const side=this.wheelSide(wheels)
    this.tone(t+.073,184,96,.58,.132*a,side,bus,'motor',.042)
    this.grit(t+.134,1790,.64,.73*a,side,bus,1.8,573,.072)
    this.grit(t+.201,1046,.69,.62*a,-side,bus,2.4,309,.103)
    this.tone(t+.237,108,163,.54,.093*a,-side,bus,'triangle',.068)
    this.knock(t+.29,-side,.51*a)
    this.spray(t+.122,a,pan*.33,bus)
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
    // Cut drive current separately from the short full-bed duck. The
    // opposing motor stumbles in place, on its existing bearing.
    const power=this.rivalPower.gain
    power.cancelScheduledValues(t)
    power.setTargetAtTime(.08,t,.009)
    if(this.hitLevel===1){
      power.setTargetAtTime(1,t+.104,.082)
      // A plasma snap, followed by a few short-lived branches of the arc.
      this.tone(t,184*pitch,81,.29,.45,side*.7,this.eventBus)
      this.grit(t,3370*pitch,.102,1.03,side,this.room,1.43,677,.0018)
      this.tone(t+.004,2110*pitch,412,.124,.191,side,this.room,'triangle',.001)
      this.grit(t+.013,663,.18,.83,-side*.48,this.room,1.25,177)
      for(let i=0;i<5;i++){
        const at=t+.033+.009*i*i+.013*this.rand()
        this.grit(at,3140+2480*this.rand(),.069,.75/(1+i*.26),side,this.room,1.7,1310,.001)
      }
      return
    }
    if(this.hitLevel===2){
      // A double hull blow, the relay trying to reclose, and the winding
      // losing speed underneath. Two loose metal fragments ring out last.
      this.tone(t,102*pitch,42,.72,.58,side*.53,this.eventBus,'sine',.007)
      this.grit(t,683*pitch,.28,1.43,side,this.room,1.42,154,.005)
      this.tone(t+.052,158,64,.49,.34,-side,this.room,'motor',.012)
      this.grit(t+.048,401,.36,1.23,-side,this.room,1.67,125,.019)
      this.tone(t+.049,349*pitch,58,1.54,.26,side,this.room,'motor',.106)
      this.tone(t+.054,722*pitch,143,1.41,.063,side,this.room,'triangle',.111)
      for(const offset of [.09,.17,.286]){
        const at=t+offset
        power.setTargetAtTime(.68,at,.007)
        power.setTargetAtTime(.08,at+.033,.007)
        this.grit(at,2130*pitch,.084,.69,side,this.room,1.45,418,.002)
        this.tone(at,262*pitch,151,.125,.124,side,this.room,'motor')
      }
      power.setTargetAtTime(1,t+.47,.19)
      for(const [i,hz] of [1693,1221].entries()){
        const at=t+.344+i*.091
        this.grit(at,2964,.082,.34,-side,this.room,2.6,1710)
        this.tone(at,hz*pitch,hz,.32,.032,-side,this.room,'sine',.003)
        this.tone(at,hz*1.47,hz*1.43,.23,.019,-side,this.room,'sine',.003)
      }
      return
    }
    // Resonant overload. An aerial strike has a wider, longer corona and
    // a higher charged tail, with the same one-shot Quindar confirmation.
    const aerial=event.strength>1,spread=aerial?.93:Math.max(.46,Math.abs(side))
    const p=side<0?-spread:spread
    power.setTargetAtTime(1,t+.66,.31)
    this.tone(t,88*pitch,34,1.13,.61,side*.4,this.eventBus,'sine',.008)
    this.grit(t,1894*pitch,.34,1.19,p,this.room,1.38,158,.0035)
    this.tone(t+.016,399*pitch,101,.49,.319,-p,this.room,'motor',.019)
    this.grit(t+.047,579*pitch,.49,1.34,-p,this.room,1.29,106,.031)
    this.tone(t+.066,66,37,.88,.34,-p,this.eventBus,'triangle',.023)
    const top=aerial?1950:1470
    this.tone(t+.012,486*pitch,top,.56,.104,p,this.room,'triangle',.125)
    this.tone(t+.043,809*pitch,top*1.012,.59,.082,-p,this.room,'sine',.135)
    this.grit(t+.075,1030,aerial?.92:.61,.97,-p,this.room,2.9,277,.056)
    if(aerial){
      this.tone(t+.157,top,413,1.19,.085,-p,this.room,'sine',.089)
      this.grit(t+.196,3720,.81,.52,p,this.room,3.1,724,.068)
    }
    this.pip(t+(aerial?.392:.204),side*.42,.084,2525,aerial?.12:.095)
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
        this.radio(t,side,.54)
        this.grit(t+.012,1386,.33,.19,side,this.eventBus,2.1,627,.044)
        break
      case 'bump':
        // The tyre contact mask already carries the delayed axle.
        if(event.actor===0&&t-this.lastLand<.22&&a<=.7)break
        this.bump(t,a,side)
        if(a>.44)this.spray(t+.033,a*.63,side,this.contactFX)
        break
      case 'land':
        if(event.actor===1)this.bump(t,a,side)
        else this.land(t,a,side,event.wheels)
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
        if(t-this.lastHit>.2)this.pip(t+.104,.14,.012,a%2?2525:2475)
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
        this.pip(t+.03,-.29,.012,1238,.074)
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
