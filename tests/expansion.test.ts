import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Ray,Vector3} from 'three'
import {loadCourse} from '../scripts/harness'
import {Encounter} from '../src/simulation/encounter'
import {pursue} from '../src/simulation/buggy'
import {Navigator,neutral,GOAL_RADIUS} from '../src/simulation/arena'
import {Course,CRATER,GOAL,FINISH,GATES,line,receivers,STEP} from '../src/simulation/course'
import {present,sample,unpackEvents} from '../src/simulation/frame'
import {Recorder,Playback,SECONDS} from '../src/reel'
import {filmTime,plan} from '../src/director'
import type {Effects} from '../src/render/traces'

const course=loadCourse()
const throttle={throttle:1,steer:0,brake:false}
const fireAt=(g:Encounter,side=0)=>{
  const p=side?g.rival:g.player,r=side?g.player:g.rival
  const start=p.pos.clone();start.y+=1.04
  const d=new Vector3().subVectors(r.pos,start);d.y+=.51
  return new Ray(start,d.normalize())
}
function run(g:Encounter,route=0,shoot=false,at=(g:Encounter)=>{},end=FINISH+2){
  while(g.elapsed<125&&g.state==='running'&&g.player.s<end){
    g.step(pursue(g.player,route))
    if(shoot&&g.state==='running'&&g.rival.active&&g.stun<.01&&(g.warning>.05||g.player.air>.15)){
      const ray=fireAt(g)
      if(g.aimingAtRival(ray))g.fire(ray)
    }
    at(g)
    g.signals.length=0
  }
}
function arena(){
  const g=new Encounter(course,'private'),a=g.arena!
  return {g,a,p:g.player,r:g.rival}
}

test('the extension joins the original heightfield and paths continuously',()=>{
  for(let x=-100;x<=100;x+=1.25)
    assert.ok(Math.abs(course.h(x,416)-course.h(x,416-.001))<.009)
  for(const route of [0,1])assert.ok(Math.abs(line(GOAL,route)-line(GOAL+.001,route))<.05)
  assert.throws(()=>new Encounter(new Course(course.data),'chase'),/missing/)
})

test('long ridge run clears both checkpoints, lands four jumps, and finishes with an air hit',()=>{
  const g=new Encounter(course,'chase')
  try{
    const gates:number[]=[],landings:number[]=[],travel:number[]=[]
    let previous=0,crossing=false
    run(g,0,true,g=>{
      const r=g.rival
      if(r.active&&previous)assert.ok(Math.abs(r.s-previous)<1,'rival reappeared without driving')
      previous=r.active?r.s:0
      if(r.s>1110&&r.s<1155&&Math.abs(r.x-line(r.s))<.23&&r.air>1.4&&r.pos.y-g.course.h(r.x,r.s)>4.2)crossing=true
      for(const e of g.signals){
        if(e.cue==='sector')gates.push(g.sector)
        if(e.cue==='land'&&g.player.jumpDistance>18){landings.push(g.player.s);travel.push(g.player.jumpDistance)}
      }
    })
    assert.equal(g.state,'delivered')
    assert.ok(g.elapsed>73&&g.elapsed<86)
    assert.ok(g.player.s>=1260&&g.energy>0&&g.airborneHits>0)
    assert.deepEqual(gates,[1,2])
    for(const x of [256,541,773,1159])assert.ok(landings.some(s=>Math.abs(s-x)<16),String(landings))
    assert.ok(Math.max(...travel)>48)
    assert.ok(crossing,'the rival should fly over the final ridge')
  }finally{g.dispose()}
})

test('a short landing on the same crest opens the right turn into cover',()=>{
  const g=new Encounter(course,'chase'),p=g.player
  try{
    const trial=(limit:number)=>{
      g.reset()
      run(g,0,true,()=>{},655)
      let land=0,cover=0
      while(g.state==='running'&&p.s<835&&g.elapsed<75){
        const short=p.s>685&&p.s<743
        const input=pursue(p,land?1:0,short?limit:16.7)
        if(short&&p.speed>limit+.38){input.throttle=0;input.brake=true}
        g.step(input)
        if(!land&&p.s>740&&p.landing>.05&&p.lastFlight>1)land=p.s
        if(g.hidden&&p.s>742&&p.s<823)cover+=STEP
        g.signals.length=0
      }
      assert.ok(p.s>=835)
      return {land,cover}
    }
    const short=trial(12),full=trial(16.7)
    assert.ok(short.land>754&&short.land<764)
    assert.ok(full.land-short.land>14)
    assert.ok(short.cover>1.2&&full.cover<.12)
  }finally{g.dispose()}
})

test('the long low road permits a clean escape while the exposed route can cost the cell',()=>{
  const g=new Encounter(course,'chase')
  try{
    run(g,1,false)
    assert.equal(g.state,'delivered')
    assert.equal(g.shots,0)
    assert.ok(g.energy>0)
    g.reset()
    run(g,0,false)
    assert.equal(g.state,'discharged')
    assert.equal(g.energy,0)
  }finally{g.dispose()}
})

test('retry restores just the last checkpoint, clears effects and preserves recorded statistics',()=>{
  const g=new Encounter(course,'chase')
  try{
    for(const [at,sector,start] of [[422,1,433],[869,2,879]]){
      run(g,0,true,()=>{},at)
      assert.equal(g.sector,sector)
      const energy=g.energy,hits=g.hits,time=g.elapsed
      g.energy=0;g.hits=99;g.warning=.97;g.stun=1.2;g.end('discharged')
      g.reset(true)
      assert.equal(g.state,'running')
      assert.equal(g.energy,energy)
      assert.equal(g.hits,hits)
      assert.ok(g.elapsed<=time&&time-g.elapsed<.22)
      assert.ok(g.player.s===start)
      assert.equal(g.warning+g.stun+g.signals.length+g.pulses.length,0)
      assert.equal(g.rival.active,false)
    }
    run(g,0,true)
    assert.equal(g.state,'delivered')
    g.reset()
    assert.equal(g.sector+g.elapsed+g.hits+g.player.s,0)
    assert.equal(g.energy,100)
  }finally{g.dispose()}
})

test('a duel hit is a brief motor penalty, ejects cargo and leaves steering under driver control',()=>{
  const {g,a,p,r}=arena()
  try{
    p.reset(-9,CRATER-18,13,0);r.reset(-5,CRATER,15,0);a.carrier=1
    g.step(throttle,throttle)
    const view=fireAt(g)
    assert.ok(g.aimingAtRival(view))
    g.fire(view);g.fire(view)
    assert.equal(g.pulses.length,1)
    assert.equal(a.shots[0],1)
    for(let i=0;i<30;i++)g.step(throttle,throttle)
    assert.equal(a.carrier,-1);assert.equal(a.hits[0],1)
    assert.ok(a.drag[1]>.5&&a.shield[1]>1.8&&a.wait[1]>1.45)
    assert.equal(g.aimingAtRival(fireAt(g)),false)
    assert.ok(g.signals.some(e=>e.cue==='drop'&&e.strength===1))
    const speed=r.speed,heading=r.heading
    for(let i=0;i<66;i++)g.step(throttle,{...throttle,steer:1})
    assert.ok(r.speed<speed-1.3)
    assert.ok(r.heading>heading+.09)
    for(let i=0;i<48;i++)g.step(throttle,throttle)
    assert.equal(a.cooldown[0],0);assert.equal(a.drag[1],0)
    assert.ok(a.shield[1]>.57)
    g.fire(fireAt(g))
    assert.ok(!g.pulses.at(-1)?.hit,'a second shot must respect the shield')
    for(let i=0;i<164;i++)g.step(throttle,throttle)
    assert.equal(a.hits[0],1)
    assert.equal(a.shield[1],0)
  }finally{g.dispose()}
})

test('a receiver post can break visibility only in the arena',()=>{
  const {g,p,r}=arena()
  try{
    const o=receivers[0]
    p.reset(o.x-6,o.s);r.reset(o.x+6,o.s)
    g.step(neutral,neutral)
    assert.ok(g.hidden)
    assert.ok(!g.aimingAtRival(fireAt(g)))
    assert.ok(!course.occluded(p.x,p.pos.y+1,p.s,r.x,r.pos.y+1,r.s))
    p.reset(o.x-6,o.s+4);r.reset(o.x+6,o.s+4)
    g.step(neutral,neutral)
    assert.ok(g.aimingAtRival(fireAt(g)))
  }finally{g.dispose()}
})

test('a close steal knocks the cell sideways out of reach of both stopped rovers',()=>{
  const {g,a,p,r}=arena()
  try{
    p.reset(-4,CRATER-5,0,0);r.reset(-4,CRATER,0,0);a.carrier=1
    g.step(neutral,neutral)
    g.fire(fireAt(g))
    for(let i=0;i<33;i++)g.step(neutral,neutral)
    assert.equal(a.hits[0],1);assert.equal(a.carrier,-1)
    assert.ok(a.wait[0]>.3&&a.wait[1]>1.4)
    assert.ok(Math.abs(a.motion.x)>5)
    for(let i=0;i<140;i++)g.step(neutral,neutral)
    assert.equal(a.carrier,-1)
    assert.ok(Math.abs(a.cell.x-p.x)>7)
    assert.ok(a.wait[0]===0&&a.wait[1]>0)
  }finally{g.dispose()}
})

test('an airborne target keeps its trajectory until the wheels touch down, then feels motor drag',()=>{
  const {g,a,p,r}=arena()
  try{
    p.reset(-27,CRATER-14);r.reset(-14,CRATER,14)
    r.body.setTranslation({x:r.x,y:r.pos.y+3.52,z:r.pos.z},true);r.sync()
    g.step(neutral,throttle)
    assert.equal(r.ground,0)
    g.fire(fireAt(g))
    const initial=r.vel.clone()
    for(let i=0;i<136;i++)g.step(neutral,throttle)
    assert.equal(a.hits[0],1)
    assert.ok(r.air>1)
    assert.ok(Math.abs(r.vel.z-initial.z)<.004)
    assert.ok(a.drag[1]>.85)
    for(let i=0;i<480&&!r.ground;i++)g.step(neutral,throttle)
    assert.ok(r.ground>0&&a.drag[1]>.8&&a.shield[1]>1.46)
    for(let i=0;i<90;i++)g.step(neutral,throttle)
    assert.ok(r.speed<13)
  }finally{g.dispose()}
})

test('a dropped cell comes down, clears obstacles and cannot stay on the boundary',()=>{
  const {g,a}=arena()
  try{
    a.cell.y+=3.52
    for(let i=0;i<595;i++)g.step(neutral,neutral)
    assert.ok(Math.abs(a.cell.y-course.h(0,CRATER)-.48)<.02)
    const post=a.obstacles.at(-1)!
    a.cell.set(post.x,course.h(post.x,post.s)+.6,-post.s)
    g.step(neutral,neutral)
    assert.ok(Math.hypot(a.cell.x-post.x,a.cell.z+post.s)>post.r+2)
    a.cell.x=103;g.step(neutral,neutral)
    assert.equal(a.cell.x,0);assert.equal(a.cell.z,-CRATER)
  }finally{g.dispose()}
})

test('only the current gate counts, a new cell resets centrally and first to three ends the match',()=>{
  const {g,a,p}=arena()
  try{
    for(let point=1;point<4;point++){
      p.reset(0,CRATER);g.step(neutral,neutral)
      assert.equal(a.carrier,0);assert.ok(a.shield[0]>1)
      const target=a.gateIndex,other=GATES[1-target]
      p.reset(other.x,other.s);g.step(neutral,neutral)
      assert.equal(a.points[0],point-1)
      p.reset(a.gate.x,a.gate.s-GOAL_RADIUS-.3);g.step(neutral,neutral)
      assert.equal(a.points[0],point-1)
      p.reset(a.gate.x,a.gate.s);g.step(neutral,neutral)
      assert.equal(a.points[0],point);assert.equal(a.lastPoint,0)
      assert.equal(a.gateIndex,1-target);assert.equal(a.carrier,-1)
      if(point!==3){
        assert.equal(g.state,'running');assert.ok(a.respawning>2)
        for(let i=0;i<280;i++)g.step(neutral,neutral)
        assert.equal(a.respawning,0)
        assert.ok(Math.abs(a.cell.x)<.01&&Math.abs(a.cell.z+CRATER)<.01)
      }
    }
    assert.equal(g.state,'won')
    const at=g.elapsed
    g.step(throttle,throttle)
    assert.equal(g.elapsed,at)
    g.reset()
    assert.deepEqual(a.points,[0,0]);assert.deepEqual(a.drag,[0,0]);assert.equal(a.gateIndex,0)
    assert.equal(a.respawning+a.wait[0]+a.shots[0]+g.elapsed,0)
  }finally{g.dispose()}
})

test('recovery costs a cell and prevents repeated resets',()=>{
  const {g,a,p}=arena()
  try{
    p.reset(0,CRATER);g.step(throttle,neutral);assert.equal(a.carrier,0)
    a.recover(0)
    assert.equal(a.carrier,-1)
    assert.ok(a.wait[0]>1&&a.recovery[0]>4&&a.shield[0]>1)
    assert.ok(Math.hypot(p.x,p.s-CRATER)>70)
    const before=p.pos.clone()
    g.step(throttle,neutral);a.recover(0)
    assert.ok(before.distanceTo(p.pos)>0)
  }finally{g.dispose()}
})

test('an AI driver uses both gates, can win on its own and can be beaten by using the pulse',()=>{
  const g=new Encounter(course,'duel'),a=g.arena!
  try{
    for(let i=0;i<10240&&g.state==='running';i++)g.step(neutral)
    assert.equal(g.state,'lost');assert.deepEqual(a.points,[0,3])
    g.reset()
    const nav=new Navigator(a,0)
    // A contested five-point match can take several minutes of simulated time.
    for(let i=0;i<28800&&g.state==='running';i++){
      const drive=nav.preview()
      assert.deepEqual(nav.drive(),drive)
      g.step(drive)
      const view=fireAt(g)
      if(g.cooldown<=0&&Math.cos(g.player.heading-Math.atan2(view.direction.x,-view.direction.z))>0&&g.aimingAtRival(view))g.fire(view)
      g.signals.length=0
    }
    assert.equal(g.state,'won');assert.equal(a.points[0],3)
    assert.ok(a.hits[0]>0&&a.longest[0]>1)
  }finally{g.dispose()}
})

test('wire frames mirror ownership, events, pose, statistics and verdict without blending respawns',()=>{
  const {g,a,p,r}=arena(),other=new Encounter(course,'private')
  try{
    a.carrier=0;a.points[0]=3;a.points[1]=1;a.shots[1]=4;a.hits[1]=2
    a.shield[0]=1.27;a.drag[1]=.76
    g.cue('drop',p.pos,0);g.cue('hit',r.pos,2);g.cue('land',r.pos,.8,1)
    g.end('won')
    const f=JSON.parse(JSON.stringify(sample(g,1)))
    present(other,f)
    const b=other.arena!
    assert.equal(other.state,'lost')
    assert.deepEqual(b.points,[1,3]);assert.equal(b.carrier,1)
    assert.equal(other.hits,2);assert.equal(other.shots,4)
    assert.equal(b.drag[0],.76);assert.equal(b.shield[1],1.27)
    assert.ok(other.player.pos.equals(r.pos)&&other.rival.pos.equals(p.pos))
    const [drop,pulse,land]=unpackEvents(f)
    assert.equal(drop.strength,1);assert.equal(pulse.cue,'stagger');assert.equal(land.actor,0)
    g.reset();const start=sample(g)
    for(let i=0;i<4;i++)g.step(throttle,throttle)
    const end=sample(g)
    present(other,start,end,end.t*.5)
    assert.ok(other.player.x>start.actor[0][0]&&other.player.x<end.actor[0][0])
    const last=p.x
    p.reset(0,CRATER);g.elapsed+=STEP
    present(other,end,sample(g),end.t+STEP*.5)
    assert.equal(other.player.x,last)
  }finally{g.dispose();other.dispose()}
})

test('the recorder produces a six-second air hit and restores the exact finish and suspension',()=>{
  const g=new Encounter(course,'chase')
  const recorder=new Recorder()
  try{
    run(g,0,true,g=>recorder.record(g))
    assert.equal(g.state,'delivered')
    const take=recorder.finish()
    assert.ok(take);assert.equal(take.action,'Air hit')
    assert.equal(SECONDS,6)
    assert.ok(take.frames.length>190&&take.frames.length<320)
    assert.ok(take.end-take.start>4)
    const end=sample(g,0,[])
    const vfx={clear(){},tick(){},event(){}} as unknown as Effects
    const replay=new Playback(g,take,vfx)
    assert.equal(g.state,'running')
    let hits=0,last=0
    for(let i=0;i<360;i++){
      const cues=replay.advance(1/60)
      hits+=cues.filter(s=>s.cue==='stagger').length
      assert.ok(g.elapsed>=last);last=g.elapsed
    }
    assert.ok(hits>0&&replay.complete)
    replay.restore()
    const restored=sample(g,0,[])
    assert.deepEqual(restored.status,end.status)
    assert.equal(restored.state,end.state)
    for(const [j,pose] of restored.actor.entries())for(let i=0;i<pose.length;i++)
      assert.ok(Math.abs(pose[i]-end.actor[j][i])<.00001)
    recorder.reset();assert.equal(recorder.finish(),undefined)
  }finally{g.dispose()}
})

test('choosing a still can rewind, revisit the impact and restore the recorded finish',()=>{
  const g=new Encounter(course,'chase')
  try{
    const recorder=new Recorder()
    run(g,0,true,g=>recorder.record(g))
    const take=recorder.finish()!
    assert.ok(take.peak>=take.start&&take.peak<=take.end)
    const end=sample(g,0,[])
    let passes=0,ticks=0
    const effects={event(){},tick(_:Encounter,advance:boolean){if(advance)ticks++},clear(){passes++}} as unknown as Effects
    const film=new Playback(g,take,effects)
    film.angle.still={yaw:1,lift:.15,zoom:.9,follow:true}
    film.seek(181)
    const frame=sample(g,0,[])
    film.seek(360);assert.ok(film.complete)
    film.seek(0);assert.equal(film.elapsed,0)
    film.seek(181)
    assert.ok(passes===2&&ticks>640)
    const second=sample(g,0,[])
    assert.deepEqual(second.actor,frame.actor)
    assert.deepEqual(second.pulses,frame.pulses)
    assert.equal(second.t,frame.t)
    film.restore()
    assert.deepEqual(sample(g,0,[]).status,end.status)
  }finally{g.dispose()}
})

test('a shot from either side can be composed without a camera flip at the moment of impact',()=>{
  const {g,p,r}=arena()
  try{
    for(const side of [-1,1]){
      p.reset(0,CRATER,14,0);r.reset(side*11,CRATER+3,13,.02)
      const f=sample(g)
      const lens=plan([f],0,4,2,1)
      assert.ok(Number.isFinite(lens.heading)&&Math.abs(lens.offset)<1.42)
      assert.ok(Math.abs(lens.forward)>2.19)
      const gap=Math.abs(Math.cos(lens.offset)*11*side+Math.sin(lens.offset)*3)
      assert.ok(gap>6.77)
    }
    let prev=-1
    for(let i=0;i<=360;i++){const u=filmTime(1,5,i/360);assert.ok(u>prev);prev=u}
  }finally{g.dispose()}
})

test('a run of turnovers extends the shield for either driver, caps at 5.75 s and resets after scoring',()=>{
  const {g,a,p,r}=arena()
  try{
    const expected=[1.62,1.62,1.62,1.83,2.04,2.25,2.75,3.25,3.75,4.25,4.75,5.25,5.75,5.75,5.75]
    for(let n=1;n<=expected.length;n++){
      p.reset(n%2?0:-38,CRATER)
      r.reset(n%2?38:0,CRATER)
      a.carrier=-1;a.wait.fill(0);a.shield.fill(0)
      a.cell.set(0,course.h(0,CRATER)+.48,-CRATER)
      g.step(neutral,neutral)
      const side=n%2?0:1
      assert.equal(a.carrier,side)
      assert.ok(Math.abs(a.shield[side]-expected[n-1])<1e-6)
    }
    p.reset(a.gate.x,a.gate.s);g.step(neutral,neutral)
    assert.equal(a.points[0],1)
    for(let i=0;i<300;i++)g.step(neutral,neutral)
    p.reset(0,CRATER);g.step(neutral,neutral)
    assert.equal(a.shield[0],1.62)
  }finally{g.dispose()}
})

test('a rover landing on the other frame slides free under lunar gravity',()=>{
  const {g,p,r,a}=arena()
  try{
    r.reset(-14,CRATER);p.reset(-13.96,CRATER)
    p.body.setTranslation({x:p.x,y:r.pos.y+1.9,z:r.pos.z},true)
    p.sync(0)
    let worst=0
    for(let i=0;i<840;i++){
      g.step(neutral,neutral);worst=Math.max(worst,p.air)
    }
    assert.ok(worst<5,'top rover never returned to the surface')
    assert.ok(Math.hypot(p.x-r.x,p.s-r.s)>2)
    assert.ok(p.ground>0&&r.ground>0)
    assert.deepEqual(a.recovery,[0,0])
  }finally{g.dispose()}
})

test('the crater divider no longer launches a sideways approach over the entire arena',()=>{
  const {g,p,r}=arena()
  try{
    for(const [dir,b,a] of [[-1,824,-.245],[1,805,.21],[-1,796,.245],[1,820,-.245]]){
      g.reset()
      r.reset(-81,713)
      const heading=Math.PI*.5*dir+a
      p.reset(3-24*dir,b-24*Math.cos(heading),16.67,heading)
      let height=0,flight=0
      for(let i=0;i<1360;i++){
        g.step(i<282?{throttle:p.speed<16.67?1:0,brake:false,steer:0}:neutral,neutral)
        height=Math.max(height,p.pos.y-course.h(p.x,p.s));flight=Math.max(flight,p.air)
      }
      assert.ok(height<8&&flight<6.2)
    }
  }finally{g.dispose()}
})

test('parking by the truss is allowed, sustained throttle into solid cover recovers the driver',()=>{
  const {g,p,a}=arena()
  try{
    p.reset(.1,814,0,Math.PI*.5)
    for(let i=0;i<720;i++)g.step(neutral,neutral)
    assert.equal(a.recovery[0],0)
    let recovered=false
    for(let i=0;i<990&&!recovered;i++){
      g.step({throttle:1,steer:0,brake:false},neutral)
      recovered=a.recovery[0]>0
    }
    assert.ok(recovered)
    assert.ok(Math.hypot(p.x,p.s-CRATER)>72)
  }finally{g.dispose()}
})
