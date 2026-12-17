import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Ray} from 'three'
import {loadCourse} from '../scripts/harness'
import {CUT} from '../src/director'
import {Playback,Recorder} from '../src/reel'
import type {Effects} from '../src/render/traces'
import {AXLE,pursue,RADIUS,RIDE,type Drive} from '../src/simulation/buggy'
import {Course,line,NS,NX,STEP} from '../src/simulation/course'
import {Encounter} from '../src/simulation/encounter'

const course=loadCourse(),flat=new Course(new Int16Array(NX*NS))
const gas={throttle:1,steer:0,brake:false}
const hub=RADIUS-RIDE
function run(road:Course,drive:(g:Encounter)=>void){
  const g=new Encounter(road,road===flat?'quick':'chase')
  try{drive(g)}finally{g.dispose()}
}
function aim(g:Encounter){
  const from=g.player.pos.clone(),to=g.rival.pos.clone()
  from.y+=1;to.y+=.51
  return new Ray(from,to.sub(from).normalize())
}

test('the rear axle crosses the same ruts a wheelbase later, with independent loads and slip',()=>{
  // Remove the large-scale bank and grade so only the tyre response remains.
  run(flat,g=>{
    const p=g.player,front:number[]=[]
    p.reset(0,0,16.7)
    const delay=Math.round(2*AXLE/(p.speed*STEP))
    let together=0,delayed=0,loaded=0,scrubbing=0
    for(let i=0;i<400;i++){
      g.step(gas)
      assert.equal(p.ground,4)
      const [fl,fr,rl,rr]=p.corners
      front.push(fl.y-fr.y)
      if(i<delay*2)continue
      together+=Math.abs(rl.y-rr.y-front[i])
      delayed+=Math.abs(rl.y-rr.y-front[i-delay])
      if(Math.abs(fl.load-fr.load)>.6)loaded++
      if(Math.abs(fl.slip-fr.slip)>.05)scrubbing++
    }
    assert.ok(Math.max(...front)>.07&&Math.min(...front)<-.07)
    assert.ok(together>10&&delayed<together*.2)
    assert.ok(loaded>100&&scrubbing>50)
  })
})

test('Overdrive squats the rear, braking loads the nose and each turn loads its outside tyres',()=>{
  run(flat,g=>{
    const measure=(drive:Drive)=>{
      const p=g.player
      g.reset();p.reset(0,0,14)
      let squat=0,lean=0,weight=0
      for(let i=0;i<70;i++){
        g.step(drive)
        if(i<35)continue
        const [fl,fr,rl,rr]=p.corners
        squat+=(rl.y+rr.y-fl.y-fr.y)/2
        lean+=(fl.y+rl.y-fr.y-rr.y)/2
        weight+=(fl.load+rl.load-fr.load-rr.load)/2
      }
      return {squat:squat/35,lean:lean/35,weight:weight/35}
    }
    assert.ok(measure({...gas,boost:true}).squat>measure(gas).squat+.025)
    assert.ok(measure({...gas,brake:true}).squat<-.045)
    for(const steer of [-1,1]){
      const turn=measure({...gas,steer})
      assert.ok(turn.lean*steer>.01&&turn.weight*steer>.6)
    }
  })
})

test('the powered ridge flight nods over, droops and spins down identically under opposite inputs',()=>{
  function fly(input:Drive){
    const path:number[][]=[]
    run(course,g=>{
      const p=g.player
      g.boostCharge=1
      for(let i=0;i<2300&&!p.landing;i++){
        const before=p.corners[0].rotation
        g.step(p.air?input:{...pursue(p,0),boost:p.s>135&&p.s<210})
        if(p.ground)continue
        const [front,,rear]=p.corners
        path.push([p.up.z,hub-front.y,hub-rear.y,(before-front.rotation)*RADIUS/STEP,
          ...p.pos.toArray(),...p.vel.toArray(),...p.q.toArray(),...p.corners.flatMap(c=>[c.y,c.angle,c.rotation])])
      }
      assert.ok(p.landing&&p.lastFlight>3.7&&p.jumpDistance>80)
      assert.ok(p.corners.some(c=>c.z<0&&c.touching)&&p.corners.every(c=>c.z<0||!c.touching))
    })
    return path
  }
  const path=fly({...gas,steer:1,boost:true})
  assert.deepEqual(path,fly({throttle:-1,steer:-1,brake:true}))
  const at=(t:number)=>path[Math.round(t/STEP)]
  assert.ok(at(.8)[0]>.24&&at(.8)[0]-at(3)[0]>.32&&path.at(-1)![0]<-.14)
  assert.ok(at(0)[1]>at(0)[2]+.025&&at(.2)[1]>.27&&at(.4)[2]>at(.4)[1]+.025)
  assert.ok(at(3)[1]>.22&&path.at(-1)![3]<at(0)[3]*.75)
})

test('rival catches the slide, unlocks its wheels and pursues again inside the road corridor',()=>{
  run(course,g=>{
    const r=g.rival,p=g.player
    const hits:{time:number;duration:number;skipping:number;out:number;back:number;catch:number;speed:number}[]=[]
    for(let i=0;i<2100;i++){
      const fire=i%4===0&&p.s>95&&g.warning>.1&&!g.hidden&&g.hits<3
      const last=r.pos.clone()
      g.step(pursue(p,0))
      if(fire)g.fire(aim(g))
      if(g.hits>hits.length){
        assert.equal(g.rivalDamageStage,g.hits)
        hits.push({time:g.elapsed,duration:g.stun,skipping:0,out:0,back:0,catch:0,speed:0})
      }
      const hit=hits.at(-1)
      if(!hit)continue
      const age=g.elapsed-hit.time
      assert.ok(r.pos.distanceTo(last)<.3,'the pursuit must resume without a reset')
      if(g.stun){
        assert.ok(Math.abs(r.x-line(r.s,2))<6)
        if(r.ground>0&&r.ground<4)hit.skipping+=STEP
        if(age<.7)hit.out=Math.max(hit.out,r.drift)
        if(age>.8)hit.back=Math.min(hit.back,r.drift)
        if(age>.25&&age<.8)hit.catch=Math.max(hit.catch,r.steer)
      }else if(age>hit.duration+.25){
        assert.ok(r.corners.every(c=>!c.lock))
        hit.speed=r.speed
        if(g.hits===3)break
      }
    }
    assert.equal(hits.length,3)
    for(const h of hits){
      assert.ok(h.duration>=1.8&&h.duration<=2.6&&h.skipping>.1)
      assert.ok(h.out>.6&&h.catch>.4)
    }
    // The third hit meets the crest. Steering cannot reverse its slide
    // until it lands, whereas the first two recover on the approach.
    for(const h of hits.slice(0,2))assert.ok(h.back<-.15&&h.speed>18)
    assert.ok(hits[2].speed>14)
    g.reset()
    assert.equal(g.rivalDamageStage,0)
  })
})

test('a powered overtake leaves the rival room to recover and contest the next jump',()=>{
  run(course,g=>{
    const p=g.player,r=g.rival
    let gap=0,answer=0,alongside=0
    for(let i=0;i<2200&&!p.landing;i++){
      const fire=i%4===0&&p.s>95&&g.warning>.1&&!g.hidden&&g.hits<2
      g.step({...pursue(p,0),boost:p.s>135&&p.s<210})
      if(fire)g.fire(aim(g))
      if(g.hits<2)continue
      gap=Math.max(gap,p.s-r.s)
      if(r.boosting&&g.stun)answer+=STEP
      if(p.air&&r.air&&p.pos.distanceTo(r.pos)<7)alongside+=STEP
    }
    assert.ok(gap>3&&gap<6&&answer>.5)
    assert.ok(p.jumpDistance>80&&alongside>3)
  })
})

test('a pulse marks the flying rival immediately but brakes only at tyre contact',()=>{
  run(course,g=>{
    const r=g.rival,p=g.player
    let airborne=0
    for(let i=0;i<2400;i++){
      if(!g.shots&&r.air>.35&&p.air>.25&&g.aimingAtRival(aim(g)))g.fire(aim(g))
      const before=r.vel.clone()
      g.step(pursue(p,0))
      if(!g.hits)continue
      assert.equal(g.rivalDamageStage,3)
      if(r.ground){
        assert.ok(airborne>.5&&r.landing&&r.speed<.65*Math.hypot(before.x,before.z))
        return
      }
      airborne+=STEP
      assert.equal(r.vel.x,before.x)
      assert.equal(r.vel.z,before.z)
    }
    assert.fail('rival never touched down after an air hit')
  })
})

test('an early air hit keeps the launch, centre-frame hit and full secondary rebound in the reel',()=>{
  run(course,g=>{
    const p=g.player,recorder=new Recorder()
    g.boostCharge=1
    let launch=0,landing=0
    for(let i=0;i<2480;i++){
      g.step({...pursue(p,0),boost:p.s>135&&p.s<210})
      if(p.air>.45&&!g.shots&&g.aimingAtRival(aim(g)))g.fire(aim(g))
      if(p.air===STEP)launch=g.elapsed
      if(p.landing)landing=g.elapsed
      recorder.record(g);g.signals.length=0
    }
    const take=recorder.finish()!
    assert.equal(take.action,'Air hit')
    assert.ok(take.start<launch-.3&&take.end>landing+2)
    const original=g.elapsed
    const replay=new Playback(g,take,{clear(){},event(){},tick(){}} as unknown as Effects)
    replay.seek(180)
    assert.equal(g.elapsed,take.peak)
    assert.ok(p.air>0&&g.hitstop>0)
    replay.seek(Math.ceil(360*CUT))
    assert.ok(p.air>0)
    replay.seek(360)
    assert.equal(p.ground,4)
    replay.seek(0);replay.seek(180)
    assert.equal(g.elapsed,take.peak)
    assert.equal(g.rivalDamageStage,3)
    replay.restore()
    assert.equal(g.elapsed,original)
  })
})
