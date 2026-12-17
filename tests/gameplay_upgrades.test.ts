import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Ray} from 'three'
import {loadCourse} from '../scripts/harness'
import {bearing,CUT,filmTime} from '../src/director'
import {Recorder,Playback} from '../src/reel'
import type {Effects} from '../src/render/traces'
import {neutral} from '../src/simulation/arena'
import {pursue,RADIUS,RIDE} from '../src/simulation/buggy'
import {CRATER,DISH,GOAL,GATE_X,line,STEP,type Mode} from '../src/simulation/course'
import {Encounter} from '../src/simulation/encounter'
import {sample} from '../src/simulation/frame'

const course=loadCourse()
const gas={...neutral,throttle:1}
const boost={...gas,boost:true}
const effects={clear(){},tick(){},event(){}} as unknown as Effects
function drive(mode:Mode,run:(g:Encounter)=>void){
  const g=new Encounter(course,mode)
  try{run(g)}finally{g.dispose()}
}
function aim(g:Encounter){
  const origin=g.player.pos.clone()
  origin.y+=1
  const direction=g.rival.pos.clone().sub(origin)
  direction.y+=.51
  return new Ray(origin,direction.normalize())
}
function close(actual:number,expected:number,tolerance=1e-7){
  assert.ok(Math.abs(actual-expected)<tolerance,`${actual} should be within ${tolerance} of ${expected}`)
}

test('Overdrive builds speed through the tyres, ignites once, and respects the cutoff, brake and reverse',()=>{
  drive('quick',g=>{
    assert.equal(g.boostCharge,.5)
    g.step(gas)
    const stock=g.player.speed
    g.reset();g.boostCharge=1
    g.step(boost)
    close(g.player.speed/stock,1.35,.012)
    assert.ok(g.boosting&&g.boostSurge===1)
    for(let i=1;i<540;i++){
      const before=g.player.speed
      g.step({...pursue(g.player,0,22.5),boost:true})
      assert.ok(Math.abs(g.player.speed-before)<.14)
    }
    close(g.player.speed,22.5,.18)
    close(g.boostCharge,1-.15*540*STEP)
    assert.equal(g.signals.filter(e=>e.cue==='boost').length,1)
    g.step(gas)
    assert.equal(g.boosting,false)
    for(const input of [{...boost,brake:true},{...boost,throttle:-1}]){
      const before=g.boostCharge
      g.step(input)
      assert.equal(g.boosting,false)
      assert.equal(g.boostCharge,before)
    }
    g.boostCharge=.05;g.step(boost)
    assert.equal(g.boosting,false)
    g.boostCharge=.051;g.step(boost);g.step(boost)
    assert.ok(!g.boosting&&g.boostCharge>=0&&g.boostCharge<=.05)
  })
})

test('false and absent boost preserve the same unpowered run down to every wheel and rival pose',()=>{
  drive('chase',g=>drive('chase',other=>{
    for(let i=0;i<3350;i++){
      g.step(pursue(g.player,0))
      other.step({...pursue(other.player,0),boost:false})
      if(i%60===0)assert.deepEqual(sample(g),sample(other))
      g.signals.length=other.signals.length=0
    }
    assert.equal(g.perfectLandings,1)
    close(g.player.jumpDistance,43.4103,.03)
  }))
})

test('both powered Chase routes can clear the dish bend and deliver with earned charge',()=>{
  for(const route of [0,1])drive('chase',g=>{
    let topSpeed=0
    for(let i=0;i<11000&&g.state==='running';i++){
      g.step({...pursue(g.player,route,22.5),boost:true})
      if(g.rival.active&&!g.stun&&(g.warning>.05||g.player.air>.15)){
        const ray=aim(g)
        if(g.aimingAtRival(ray))g.fire(ray)
      }
      topSpeed=Math.max(topSpeed,g.player.speed)
      assert.ok(g.boostCharge>=0&&g.boostCharge<=1)
      if(!g.player.ground)assert.ok(!g.boosting)
      g.signals.length=0
    }
    assert.equal(g.state,'delivered')
    assert.ok(topSpeed>22&&topSpeed<23)
    assert.ok(g.elapsed<73&&g.airborneHits>0)
    assert.equal(g.sectorTimes.length,3)
  })
})

test('boost cannot redirect a flight, charge for it, or ignite on the first unsupported step',()=>{
  drive('quick',g=>{
    const leap=(powered:boolean)=>{
      g.reset()
      const p=g.player
      p.reset(line(179),179,16.7)
      for(let i=0;i<450&&!p.air;i++)g.step(pursue(p,0))
      assert.equal(p.ground,0)
      const before=g.boostCharge
      const path=[]
      for(let i=0;i<210;i++){
        g.step({...gas,boost:powered,steer:powered?1:-1})
        assert.equal(p.ground,0)
        assert.equal(g.boosting,false)
        if(p.air<=.25)assert.equal(g.boostCharge,before)
        path.push([...p.pos.toArray(),...p.vel.toArray(),...p.q.toArray(),g.boostCharge])
      }
      assert.ok(g.boostCharge>before+.13)
      assert.ok(!g.signals.some(e=>e.cue==='boost'))
      return path
    }
    assert.deepEqual(leap(true),leap(false))
    g.reset()
    const p=g.player
    p.body.setTranslation({x:0,y:p.pos.y+3,z:0},true);p.sync(0)
    assert.equal(p.ground,4)
    g.step(boost)
    assert.equal(p.ground,0)
    assert.equal(g.boostCharge,.5)
    assert.equal(g.boosting,false)
    close(p.speed,0)
  })
})

test('grounded drift earns charge, Overdrive recovers grip faster and the two Duel capacitors stay independent',()=>{
  drive('private',g=>{
    const slide=(powered:boolean)=>{
      g.reset()
      const p=g.player
      p.reset(-44,726,15)
      p.body.setLinvel({x:5,y:0,z:-15},true);p.sync(0)
      for(let i=0;i<12;i++)g.step(powered?boost:gas,neutral)
      assert.equal(g.rival.boostCharge,.5)
      assert.equal(g.rival.boosting,false)
      assert.ok(p.ground>0&&p.drift>2.2)
      return p.drift
    }
    const free=slide(false)
    assert.ok(g.boostCharge>.5)
    assert.ok(slide(true)<free)
    g.reset()
    g.step(neutral,boost)
    assert.ok(!g.boosting&&g.rival.boosting)
    assert.equal(g.boostCharge,.5)
    assert.ok(g.rival.boostCharge<.5)
    assert.ok(g.signals.some(e=>e.cue==='boost'&&e.actor===1))
    const remaining=g.rival.boostCharge
    g.arena!.recover(1)
    assert.equal(g.rival.boostCharge,remaining)
    assert.ok(!g.rival.boosting)
  })
})

test('an empty capacitor cannot stutter through ignition while a slide trickle-charges it',()=>{
  drive('private',g=>{
    const p=g.player
    p.reset(-44,726,15)
    p.body.setLinvel({x:6,y:0,z:-15},true);p.sync(0)
    g.boostCharge=.051
    for(let i=0;i<12;i++)g.step(boost,neutral)
    assert.ok(p.ground>0&&p.drift>2.2&&g.boostCharge>.05)
    assert.equal(g.boosting,false)
    assert.equal(g.signals.filter(e=>e.cue==='boost').length,1)
    g.step(gas,neutral);g.step(boost,neutral)
    assert.equal(g.boosting,true)
    assert.equal(g.signals.filter(e=>e.cue==='boost').length,2)
  })
})

test('a clean landing waits for all four wheels, banks 30% once, and releases a powered surge',()=>{
  drive('quick',g=>{
    const land=(powered:boolean)=>{
      g.reset()
      const p=g.player
      p.reset(line(179),179,16.7);g.boostCharge=0
      let firstContact=false
      for(let i=0;i<820;i++){
        const previous=g.boostCharge
        g.step({...pursue(p,0),boost:powered&&p.s>250})
        if(p.landing){
          assert.ok(p.ground<4&&p.lastFlight>.65)
          assert.equal(g.perfectLandings,0)
          firstContact=true
        }
        if(g.perfectLandings){
          assert.ok(firstContact&&p.ground===4&&p.up.y>.92)
          close(g.boostCharge-previous,.30-(powered?.15*STEP:0))
          assert.ok(g.cleanLandFlash>0&&g.boostSurge===1)
          assert.equal(g.combo,1)
          assert.equal(g.styleScore,300)
          const speed=p.speed
          for(let j=0;j<105;j++)g.step(gas)
          assert.equal(g.signals.filter(e=>e.cue==='perfect_land').length,1)
          assert.equal(g.cleanLandFlash+g.boostSurge,0)
          return speed
        }
      }
      throw Error('Missed the ridge landing')
    }
    assert.ok(land(true)-land(false)>1)
  })
})

test('ground and air hits recharge on impact, build style, wear the rival and expire on the simulation clock',()=>{
  drive('private',g=>{
    const p=g.player,r=g.rival
    p.reset(-20,CRATER-20);r.reset(-20,CRATER)
    g.boostCharge=0
    g.fire(aim(g))
    assert.equal(g.boostCharge+g.combo,0)
    for(let i=0;i<60&&!g.hits;i++)g.step(neutral,neutral)
    assert.equal(g.hits,1);close(g.boostCharge,.25)
    assert.equal(g.combo,1);assert.equal(g.hitstop,0)
    const damage=g.rivalDamage
    assert.ok(damage>0&&damage<1)
    for(let i=0;i<270;i++)g.step(neutral,neutral)
    p.body.setTranslation({x:p.x,y:p.pos.y+2.3,z:p.pos.z},true);p.sync(0)
    for(let i=0;i<11;i++)g.step(neutral,neutral)
    g.fire(aim(g))
    for(let i=0;i<60&&g.airborneHits===0;i++)g.step(neutral,neutral)
    assert.equal(g.airborneHits,1);close(g.boostCharge,.70)
    assert.equal(g.combo,2);assert.equal(g.styleScore,100+450*2)
    assert.ok(g.signals.some(e=>e.cue==='combo'&&e.strength===2))
    assert.ok(g.rivalDamage>damage);close(g.rivalDamage+g.rivalHealth,1)
    close(g.hitstop,.06);close(g.comboTimer,5.5)
    const now=g.elapsed
    for(let i=0;i<8;i++)g.step(neutral,neutral)
    assert.equal(g.hitstop,0);close(g.elapsed-now,8*STEP)
    // Avoid another skill event during the timeout check.
    p.reset(-20,CRATER-20)
    for(let i=8;i<659;i++)g.step(neutral,neutral)
    assert.equal(g.combo,2)
    g.step(neutral,neutral)
    assert.equal(g.combo+g.comboTimer,0)
    assert.equal(g.styleScore,1000)
  })
})

test('the ambush closes fast, then three strikes brake on contact and throw the rival progressively farther off line',()=>{
  drive('chase',g=>{
    const p=g.player,r=g.rival
    let closing=0,passed=0
    const impacts:{time:number;cut:number;yaw:number;roll:number;slide:number;duration:number}[]=[]
    for(let i=0;i<2100&&passed<3;i++){
      const fire=i%4===0&&p.s>95&&g.warning>.1&&!g.hidden&&g.hits<3
      const speed=r.speed,w=r.body.angvel()
      g.step(pursue(p,0))
      if(fire)g.fire(aim(g))
      if(r.active&&r.s<p.s&&!g.hits)closing=Math.max(closing,r.speed-p.speed)
      if(g.hits>impacts.length){
        assert.ok(r.s>p.s&&r.speed<p.speed)
        const after=r.body.angvel()
        impacts.push({time:g.elapsed,cut:1-r.speed/speed,yaw:Math.abs(after.y-w.y),
          roll:Math.abs(after.z-w.z),slide:0,duration:g.stun})
      }
      const hit=impacts[passed]
      if(!hit)continue
      if(g.elapsed-hit.time<.85)hit.slide=Math.max(hit.slide,Math.abs(r.drift))
      if(g.elapsed-hit.time>1.4){
        assert.ok(r.s<p.s-.5&&g.stun>0,'the player must overtake before the rival recovers')
        passed++
      }
    }
    assert.ok(closing>8)
    assert.equal(passed,3)
    const [first,second,third]=impacts
    assert.ok(first.cut>.25&&first.cut<.30&&first.yaw>.5&&first.roll>.7)
    assert.ok(second.slide>2&&third.slide>3)
    for(const key of ['cut','yaw','roll','slide','duration'] as const){
      assert.ok(first[key]<second[key]&&second[key]<third[key],key+' should escalate')
    }
  })
})

test('an opening air hit repeatedly slows the loaded rear wheel, then releases it',()=>{
  drive('chase',g=>{
    const p=g.player,r=g.rival,tyre=r.corners[3]
    p.reset(line(110),110,16.7);r.reset(line(120,2),120,19)
    p.body.setTranslation({x:p.x,y:p.pos.y+2.3,z:p.pos.z},true);p.sync(0)
    for(let i=0;i<12;i++)g.step(pursue(p,0))
    g.fire(aim(g))
    for(let i=0;i<60&&!g.hits;i++)g.step(pursue(p,0))
    assert.equal(g.airborneHits,1)
    assert.ok(g.stun>2.4&&r.speed<12)
    let locked=false,cycles=0
    for(let i=0;i<390;i++){
      const rotation=tyre.rotation
      g.step(pursue(p,0))
      if(!tyre.touching||!g.stun)continue
      const rollingSpeed=Math.abs(tyre.rotation-rotation)*RADIUS/STEP
      if(rollingSpeed<r.speed*.4)locked=true
      if(locked&&rollingSpeed>r.speed*.7){cycles++;locked=false}
    }
    assert.ok(cycles>=3)
    assert.equal(g.stun,0)
    assert.ok(r.speed>16&&r.corners.every(c=>!c.lock))
  })
})

test('a grounded Duel strike brakes either driver immediately without steering for them',()=>{
  for(const side of [0,1] as const)drive('private',g=>{
    const a=g.arena!,p=a.cars[side],r=a.cars[1-side]
    p.reset(-20,CRATER-18,14);r.reset(-20,CRATER,16)
    const origin=p.pos.clone();origin.y+=1
    const direction=r.pos.clone().sub(origin);direction.y+=.51
    a.fire(side,new Ray(origin,direction.normalize()))
    for(let i=0;i<40;i++){
      const speed=r.speed,yaw=r.yaw
      g.step(gas,gas)
      if(!a.hits[side])continue
      assert.ok(r.ground>0)
      close(r.speed/speed,.71,.01)
      close(r.yaw,yaw,.01)
      return
    }
    assert.fail('Duel strike never arrived')
  })
})

test('the 43 m dish jump unloads every wheel, pitches over, strikes front first and rebounds through ride height',()=>{
  drive('chase',g=>{
    const p=g.player,hub=RADIUS-RIDE
    g.sector=1;p.reset(line(675),675,16.7)
    let peakPitch=0,extended=0
    for(let i=0;i<900&&!p.landing;i++){
      g.step(pursue(p,0))
      if(!p.ground){
        peakPitch=Math.max(peakPitch,p.up.z)
        if(p.corners.every(c=>!c.touching&&c.y<hub-.17))extended+=STEP
      }
    }
    assert.equal(Math.round(p.jumpDistance),43)
    assert.ok(extended>2&&peakPitch>.13&&p.up.z<-.07)
    assert.ok(p.landing>2&&p.shock>.9&&p.ground===1)
    const contact=[-1,-1,-1,-1],squash=[0,0,0,0],rebound=[0,0,0,0]
    for(let i=0;i<240;i++){
      p.corners.forEach((c,j)=>{
        if(c.impact>2&&contact[j]<0)contact[j]=i*STEP
        if(i*STEP<.4)squash[j]=Math.max(squash[j],c.y-hub)
        if(i*STEP>.5)rebound[j]=Math.max(rebound[j],hub-c.y)
      })
      g.step(pursue(p,0))
    }
    assert.ok(contact.every(t=>t>=0&&t<.2))
    assert.ok(Math.min(...contact.slice(2))-Math.max(...contact.slice(0,2))>.06)
    assert.ok(squash.every(s=>s>.22)&&rebound.every(s=>s>.07))
    assert.ok(p.corners.every(c=>c.touching&&Math.abs(c.y-hub)<.035))
    assert.deepEqual(g.signals.filter(e=>e.cue==='land'||e.cue==='bump'||e.cue==='perfect_land')
      .map(e=>e.cue),['land','bump','perfect_land'])
  })
})

test('the low replay shot separates both axles through staggered contact and the first rebound',()=>{
  drive('chase',g=>{
    const p=g.player,recorder=new Recorder()
    g.sector=1;p.reset(line(675),675,16.7)
    for(let i=0;i<984;i++){
      g.step(pursue(p,0))
      recorder.record(g);g.signals.length=0
    }
    const take=recorder.finish()!,playback=new Playback(g,take,effects)
    assert.equal(take.action,'Lunar jump')
    let partial=0,packed=0
    for(let frame=Math.ceil(CUT*360);frame<=360;frame++){
      playback.seek(frame)
      if(p.ground>0&&p.ground<4){
        const view=Math.abs(bearing(take.forward,frame/360,true))
        assert.ok(view>Math.PI/2&&view<2.3)
        partial++
      }
      if(p.corners.every(c=>c.y>RADIUS-RIDE+.17))packed++
    }
    assert.ok(partial>=6&&packed>=5)
    assert.ok(p.corners.every(c=>c.y<RADIUS-RIDE+.14))
    playback.restore()
  })
})

test('evading a predicted pulse earns style, the scripted opening miss does not',()=>{
  drive('quick',g=>{
    let incoming=0
    for(let i=0;i<1850&&!g.dodges;i++){
      const input=pursue(g.player,1)
      if(g.warning>.03&&g.player.s>140)input.brake=true
      g.step(input)
      for(const e of g.signals)if(e.cue==='incoming'){
        incoming++
        if(incoming===1)assert.equal(g.dodges+g.combo+g.styleScore,0)
      }
      g.signals.length=0
    }
    assert.equal(incoming,2)
    assert.equal(g.dodges,1)
    assert.equal(g.combo,1)
    assert.equal(g.styleScore,150)
  })
})

test('a high-speed pass pays on exit exactly once, excluding collisions, slow and wide passes',()=>{
  drive('private',g=>{
    const pass=(gap:number,speed=16)=>{
      g.reset();g.player.reset(-17,CRATER-14,speed);g.rival.reset(-17+gap,CRATER-4)
      let rewarded=false
      for(let i=0;i<210;i++){
        const before=g.boostCharge
        g.step(speed>12?gas:neutral,neutral)
        if(!rewarded&&g.nearMisses){
          rewarded=true
          close(g.boostCharge-before,.20)
          assert.ok(g.player.pos.distanceTo(g.rival.pos)>=5.5)
          assert.ok(g.nearMissFlash>0)
          assert.equal(g.combo,1)
        }
      }
      assert.equal(g.signals.filter(e=>e.cue==='near_miss'&&e.actor===0).length,g.nearMisses)
      return g.nearMisses
    }
    assert.equal(pass(5.45),1)
    assert.equal(pass(5.51),0)
    assert.equal(pass(1.9),0)
    assert.equal(pass(3.4,11),0)
  })
})

test('a clean pass by a dish relic or major boulder uses the hull of the obstacle',()=>{
  drive('private',g=>{
    for(const [x,s,station] of [[45,684,697],[22.8,688,701]]){
      g.reset();g.player.reset(x,s,16)
      for(let i=0;i<215;i++)g.step(gas,neutral)
      const passes=g.signals.filter(e=>e.cue==='near_miss'&&e.actor===0)
      assert.equal(g.nearMisses,1);assert.equal(passes.length,1)
      close(-passes[0].point!.z,station,.4)
      assert.ok(passes[0].strength!>12)
    }
  })
})

test('checkpoint retry restores the bank and chain, clears flashes and retains session-best cumulative splits',()=>{
  drive('chase',g=>{
    const p=g.player
    p.reset(line(365),365,16);g.rival.reset(line(388,2),388,16)
    g.boostCharge=.12
    g.fire(aim(g))
    for(let i=0;i<660&&!g.sector;i++)g.step(pursue(p,0))
    const bank=()=>[g.boostCharge,g.combo,g.comboTimer,g.styleScore,g.nearMisses,g.perfectLandings,g.hits,g.rivalDamage,g.elapsed]
    const saved=bank()
    assert.equal(g.sector,1)
    assert.ok(g.combo>0&&g.boostCharge>.3&&g.boostCharge<.5)
    assert.deepEqual(g.sectorTimes,[g.elapsed])
    assert.deepEqual(g.sectorSplits,g.bestSplits)
    for(let i=0;i<120;i++)g.step(boost)
    assert.notDeepEqual(bank(),saved)
    g.end('discharged');g.reset(true)
    assert.deepEqual(bank(),saved)
    assert.equal(g.boosting,false)
    assert.equal(g.boostSurge+g.hitstop+g.nearMissFlash+g.cleanLandFlash,0)
    assert.equal(g.signals.length,0)
    p.reset(line(868),867.96,16)
    g.step(gas)
    assert.equal(g.sector,2)
    p.reset(GATE_X,g.goal-.05,16)
    g.step(gas)
    assert.equal(g.state,'delivered')
    assert.equal(g.sectorTimes.length,3)
    close(g.sectorTimes.reduce((a,b)=>a+b,0),g.elapsed)
    assert.equal(g.sectorSplits[2],g.elapsed)
    const best=g.bestSplits.slice()
    g.reset()
    assert.deepEqual(g.sectorSplits,[]);assert.deepEqual(g.sectorTimes,[])
    assert.deepEqual(g.bestSplits,best)
    assert.equal(g.boostCharge,.5)
    assert.equal(g.combo+g.comboTimer+g.styleScore+g.nearMisses+g.perfectLandings+g.rivalDamage,0)
    for(let i=0;i<500;i++)g.step(neutral)
    p.reset(GATE_X,GOAL-.01,15);g.step(gas)
    assert.ok(g.sectorSplits[0]>best[0])
    assert.equal(g.bestSplits[0],best[0])
  })
})

test('a Duel turnover and recovery of the cell award hitstop, combo and delivery points to the appropriate driver',()=>{
  drive('private',g=>{
    const a=g.arena!,p=g.player
    p.reset(-20,CRATER-18);g.rival.reset(-20,CRATER)
    a.carrier=1
    g.fire(aim(g))
    for(let i=0;i<60&&!g.hits;i++)g.step(neutral,neutral)
    assert.equal(a.carrier,-1)
    close(g.hitstop,.06)
    assert.equal(g.combo,1)
    for(let i=0;i<36;i++)g.step(neutral,neutral)
    p.reset(a.cell.x,-a.cell.z);g.step(neutral,neutral)
    assert.equal(a.carrier,0)
    close(g.hitstop,.06)
    assert.equal(g.combo,2)
    const score=g.styleScore
    p.reset(a.gate.x,a.gate.s);g.step(neutral,neutral)
    assert.equal(a.points[0],1)
    assert.equal(g.combo,3);assert.ok(g.styleScore>score)
    assert.equal(g.skills[1].styleScore,0)
  })
})

test('air-hit replay favors the dish leap over a later small hop, lingers at impact and restores skill telemetry',()=>{
  drive('chase',g=>{
    const recorder=new Recorder()
    for(let i=0;i<10500&&g.state==='running';i++){
      g.step(pursue(g.player,0))
      // Time the dish shot for the top of the arc, clear of the launch ramp.
      const dish=g.player.s>720&&g.player.s<775
      if(g.rival.active&&!g.stun&&(dish?g.player.air>.78:g.warning>.05||g.player.air>.15)){
        const ray=aim(g)
        if(g.aimingAtRival(ray))g.fire(ray)
      }
      recorder.record(g);g.signals.length=0
    }
    assert.equal(g.state,'delivered')
    assert.equal(g.perfectLandings,4)
    const take=recorder.finish()!
    assert.equal(take.action,'Air hit')
    close(filmTime(take.start,take.end,.5),take.peak)
    const state=()=>[g.boostCharge,g.boostSurge,g.boosting,g.combo,g.comboTimer,g.styleScore,g.hitstop,g.perfectLandings,g.nearMisses]
    const result=state()
    const playback=new Playback(g,take,effects)
    playback.seek(180)
    const p=g.player,theta=take.heading-bearing(take.offset,.5,false)
    assert.ok(p.air>0&&Math.abs(p.s-CRATER)<32)
    assert.ok(p.pos.y-course.h(p.x,p.s)>2.5)
    assert.ok(Math.abs(Math.atan2(DISH.x-p.x,DISH.s-p.s)-theta)<.4)
    assert.ok(g.combo>=2&&g.hitstop>0)
    const impact=state()
    playback.seek(65);playback.seek(180)
    assert.deepEqual(state(),impact)
    playback.restore()
    assert.deepEqual(state(),result)
  })
})

test('an unopposed huge jump retains its apex and Earth backdrop without requiring a pulse',()=>{
  drive('quick',g=>{
    const recorder=new Recorder()
    for(let i=0;i<3900&&g.state==='running';i++){
      g.step(pursue(g.player,0))
      recorder.record(g);g.signals.length=0
    }
    const take=recorder.finish()!
    assert.equal(take.action,'Lunar jump')
    assert.ok(g.player.jumpDistance>40)
    const peak=take.frames.find(f=>f.t===take.peak)!
    const clearance=(a:number[])=>a[1]-g.course.h(a[0],-a[2])
    assert.ok(clearance(peak.actor[0])>3)
    assert.equal(clearance(peak.actor[0]),Math.max(...take.frames.map(f=>clearance(f.actor[0]))))
    const theta=take.heading-bearing(take.offset,.5,false)
    assert.ok(Math.abs(theta-Math.atan2(-.299,1))<.45)
  })
})

test('clean close-pass highlight returns to the closest approach, and a contested steal outranks a pickup',()=>{
  drive('private',g=>{
    const recorder=new Recorder()
    const roll=(ticks:number,move=false)=>{
      for(let i=0;i<ticks;i++){
        g.step(move?gas:neutral,neutral)
        recorder.record(g);g.signals.length=0
      }
    }
    roll(260)
    g.player.reset(-17,CRATER-14,16);g.rival.reset(-13.6,CRATER-4)
    roll(220,true);roll(80)
    const take=recorder.finish()!
    assert.equal(take.action,'Near miss')
    const [a,b]=take.frames.find(f=>f.t===take.peak)!.actor
    assert.ok(Math.abs(a[2]-b[2])<.3)
    assert.ok(take.frames.some(f=>f.t>take.peak&&f.events.some(e=>e[0]==='near_miss')))
    g.reset();recorder.reset();roll(260)
    g.player.reset(-20,CRATER-18);g.rival.reset(-20,CRATER)
    g.arena!.carrier=1
    g.fire(aim(g));roll(180)
    const cell=g.arena!.cell
    g.player.reset(cell.x,-cell.z);roll(300)
    assert.equal(recorder.finish()!.action,'Steal')
    recorder.reset();roll(280)
    const gate=g.arena!.gate
    g.player.reset(gate.x,gate.s);roll(280)
    assert.equal(recorder.finish()!.action,'Delivery')
  })
})

test('the six-second camera sweep keeps one smooth direction per shot and slows down most at the peak',()=>{
  const t=(u:number)=>filmTime(0,4.16,u)
  assert.equal(t(0),0);assert.equal(t(1),4.16)
  close(t(.5),2.08)
  assert.ok(t(.55)-t(.45)<.13)
  for(let i=1;i<=360;i++)assert.ok(t(i/360)>t((i-1)/360))
  for(const sign of [-1,1]){
    const offset=sign*.67
    assert.equal(bearing(offset,.5,false),offset)
    assert.ok(sign*(bearing(offset,CUT,false)-bearing(offset,0,false))>.65)
    assert.ok(sign*(bearing(sign*2.5,CUT,true)-bearing(sign*2.5,1,true))>.5)
  }
})
