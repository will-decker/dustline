import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Ray,Vector3} from 'three'
import {loadCourse} from '../scripts/harness'
import {Encounter} from '../src/simulation/encounter'
import {neutral} from '../src/simulation/arena'
import {CRATER,STEP} from '../src/simulation/course'
import {RecentPoses} from '../server/history'

const course=loadCourse()
test('a pulse reaches the visible passing rover at the frame the driver actually saw',()=>{
  const g=new Encounter(course,'private'),a=g.arena!,h=new RecentPoses()
  try{
    g.player.reset(-20,CRATER-18);g.rival.reset(-20,CRATER+5,16.4,Math.PI/2)
    h.record(a)
    const origin=g.player.pos.clone();origin.y+=1.04
    const target=g.rival.pos.clone();target.y+=.51
    const ray=new Ray(origin,new Vector3().subVectors(target,origin).normalize())
    assert.ok(a.aim(ray,0))
    for(let i=0;i<18;i++){
      g.step(neutral,{...neutral,throttle:1});h.record(a)
    }
    assert.ok(Math.abs(g.elapsed-18*STEP)<.0001)
    assert.ok(!a.aim(ray,0))
    const seen=h.target(a,0,0)
    assert.ok(seen&&a.aim(ray,0,seen))
    a.fire(0,ray,seen)
    assert.ok(g.pulses[0].hit)
    for(let i=0;i<45;i++)g.step(neutral,neutral)
    assert.equal(a.hits[0],1)
    assert.ok(a.shield[1]>0)
  }finally{g.dispose()}
})
test('no rewind across cover, protection, expiry, respawns or a missing frame',()=>{
  const g=new Encounter(course,'private'),a=g.arena!,h=new RecentPoses()
  try{
    for(const t of [undefined,0,Number.NaN,Number.POSITIVE_INFINITY,-1,.1])assert.equal(h.target(a,1,t),undefined)
    h.record(a)
    assert.ok(h.target(a,1,0)?.equals(g.player.pos))
    assert.ok(h.target(a,0,0)?.equals(g.rival.pos))
    g.hidden=true;assert.equal(h.target(a,1,0),undefined)
    h.record(a);g.hidden=false;assert.equal(h.target(a,1,0),undefined)
    a.shield[0]=1;h.record(a);a.shield[0]=0;assert.equal(h.target(a,1,0),undefined)
    h.record(a)
    a.shield[0]=1;assert.equal(h.target(a,1,0),undefined);a.shield[0]=0
    g.player.reset(0,CRATER)
    assert.equal(h.target(a,1,0),undefined)
    for(let i=0;i<31;i++)g.step(neutral,neutral)
    assert.equal(h.target(a,0,0),undefined)
    assert.equal(h.target(a,0,g.elapsed),undefined)
  }finally{g.dispose()}
})
