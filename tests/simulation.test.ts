import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {before,after,test} from 'node:test'
import RAPIER from '@dimforge/rapier3d-compat'
import {Ray,Vector3} from 'three'
import {Course,GRAVITY,GOAL,STEP,GATE_X,GATE_HALF,line} from '../src/simulation/course'
import {Encounter} from '../src/simulation/encounter'
import {MASS,pursue} from '../src/simulation/buggy'
import {stabilize,chrono} from '../src/ui/hud'
import {Vector2} from 'three'

let course:Course,game:Encounter
const footDown={throttle:1,steer:0,brake:false,digital:true}
const idle={throttle:0,steer:0,brake:false}
const left={...footDown,steer:-1}
const right={...footDown,steer:1}
before(async()=>{
  await RAPIER.init()
  const grid=readFileSync(new URL('../public/maps/run.bin',import.meta.url))
  course=new Course(new Int16Array(grid.buffer,grid.byteOffset,grid.byteLength/2))
  game=new Encounter(course)
})
after(()=>game.dispose())
function run(route:number,shots:number[]=[],interval=0){
  game.reset()
  const p=game.player
  let steer=0,covered=0,maxSlip=0,landed=false,warnings=0,landSpeed=0
  const events:string[]=[]
  for(let i=0;i<45/STEP&&game.state==='running';i++){
    const driver=pursue(p,route)
    if(interval){
      if(i%interval===0)steer=Math.abs(driver.steer)>.215?Math.sign(driver.steer):0
      driver.steer=steer;driver.digital=true
    }
    game.step(driver)
    if(p.s>shots[game.shots]&&game.stun===0){
      const ray=new Ray(p.pos.clone(),new Vector3().subVectors(game.rival.pos,p.pos).normalize())
      game.fire(ray)
    }
    if(game.hidden)covered+=STEP
    if(p.landing>0&&p.lastFlight>.5){landed=true;landSpeed=p.speed}
    if(game.warning>0)warnings++
    maxSlip=Math.max(maxSlip,Math.abs(p.drift))
    while(game.signals.length)events.push(game.signals.shift()!.cue)
  }
  return {events,covered,maxSlip,landed,warnings,landSpeed,state:game.state,
    energy:game.energy,t:game.elapsed,air:p.longest,distance:p.jumpDistance,x:p.x,s:p.s}
}
test('ground samples, body mass, and Rapier gravity agree with the course',()=>{
  assert.equal(game.player.body.mass(),MASS)
  assert.equal(game.world.gravity.y,-GRAVITY)
  assert.ok(Math.abs(game.world.timestep-STEP)<1e-7)
  assert.throws(()=>new Course(new Int16Array(10)),/incomplete/)
  for(let i=0;i<=GOAL;i+=7){
    assert.ok(Number.isFinite(course.h(line(i),i)))
    assert.ok(Number.isFinite(course.h(line(i,1),i)))
  }
  assert.equal(chrono(59.999),'01:00.00')
})
test('the high line launches, lands on moving wheels, and reaches the gate',()=>{
  const a=run(0,[132,224,357])
  assert.equal(a.state,'delivered')
  assert.equal(game.route,'ridge')
  assert.ok(a.t>24&&a.t<30)
  assert.ok(a.air>2.1&&a.air<2.9)
  assert.ok(a.distance>36&&a.distance<49)
  assert.ok(a.landed&&a.landSpeed>14)
  assert.equal(game.hits,3)
  assert.equal(game.airborneHits,1)
  assert.ok(a.energy>0&&a.energy<100)
  assert.ok(a.events.indexOf('emerge')<a.events.indexOf('impact'))
  assert.ok(a.events.indexOf('jump')<a.events.indexOf('land'))
  assert.deepEqual(a.events.slice(-1),['end'])
  assert.equal(game.signals.length,0)
  for(let i=0;i<390;i++)game.settle()
  assert.equal(game.elapsed,a.t)
  assert.equal(game.energy,a.energy)
  assert.ok(Math.abs(game.player.speed)<.05)
})
test('both lines can be escaped without firing and the bank occludes the rival',()=>{
  const high=run(0),low=run(1)
  assert.equal(high.state,'delivered')
  assert.equal(low.state,'delivered')
  assert.ok(high.energy>0&&low.energy>high.energy)
  assert.equal(game.route,'basin')
  assert.ok(low.covered>4&&low.events.includes('clear'))
  assert.ok(low.air<.12&&low.warnings<high.warnings)
  assert.equal(game.shots,0)
})
test('no steering, throttle or braking input redirects a rover in flight',()=>{
  const traces:number[][]=[]
  const p=game.player,point=new Vector2(.17,.1)
  for(const input of [right,{...left,brake:true},idle]){
    game.reset()
    for(let j=0;j<2300&&p.air<.19;j++)game.step(pursue(p,0))
    assert.ok(p.air>=.19)
    const start=p.pos.clone(),v=p.vel.clone()
    assert.deepEqual(stabilize(game,point,new Vector2(),16/9),point)
    for(let i=0;i<120;i++)game.step(input)
    assert.equal(p.ground,0)
    assert.ok(Math.abs(p.pos.x-start.x-v.x)<.001)
    assert.ok(Math.abs(p.pos.z-start.z-v.z)<.02)
    assert.ok(Math.abs(p.vel.y-v.y+GRAVITY)<.002)
    traces.push([...p.pos.toArray(),...p.vel.toArray()])
  }
  assert.deepEqual(traces[0],traces[1])
  assert.deepEqual(traces[1],traces[2])
})
test('a slower approach changes both the flight time and distance',()=>{
  const jump=(speed:number)=>{
    game.reset()
    const p=game.player
    p.reset(line(179),179,speed,0)
    for(let i=0;i<1200&&p.landing===0;i++)game.step(pursue(p,0,speed))
    assert.ok(p.lastFlight>.12)
    return [p.lastFlight,p.jumpDistance]
  }
  const a=jump(16.7),b=jump(12.1)
  assert.ok(a[0]-b[0]>.16)
  assert.ok(a[1]-b[1]>7)
})
test('pulse cooldown blocks repeats and a discharge ends the encounter',()=>{
  game.reset()
  const miss=new Ray(new Vector3(0,2,2),new Vector3(0,0,-1))
  game.fire(miss);game.fire(miss)
  assert.equal(game.shots,1)
  for(let j=0;j<34/STEP&&game.state==='running';j++)game.step(footDown)
  assert.equal(game.state,'discharged')
  assert.equal(game.energy,0)
  const t=game.elapsed
  game.step(right);game.fire(miss)
  assert.equal(game.elapsed,t)
  assert.equal(game.shots,1)
})
test('inversion, wrong gate, and out-of-bounds exits are distinct',()=>{
  const p=game.player
  game.reset()
  p.body.setTranslation({x:0,y:6,z:0},true)
  p.body.setRotation({x:1,y:0,z:0,w:0},true)
  p.sync(0)
  for(let i=0;i<63;i++)game.step(idle)
  assert.equal(game.state,'rollover')
  game.reset()
  p.reset(GATE_X-15,GOAL-.07,4,0)
  for(let i=0;i<11;i++)game.step(idle)
  assert.equal(game.state,'missed')
  game.reset()
  p.reset(57,81);game.step(idle)
  assert.equal(game.state,'outside')
})
test('repeat starts clear every hit, pending event, wheel angle and active opponent',()=>{
  for(let attempt=0;attempt<3;attempt++){
    for(let i=0;i<1390;i++)game.step(pursue(game.player,0))
    game.reset()
    assert.equal(game.state,'running')
    assert.equal(game.route,'approach')
    assert.equal(game.energy,100)
    assert.equal(game.rival.active,false)
    assert.equal(game.pulses.length+game.signals.length+game.shots+game.hits+game.warning+game.stun+game.elapsed,0)
    for(const c of game.player.corners)assert.equal(Math.abs(c.rotation)+Math.abs(c.angle)+c.slip,0)
  }
})
test('deliberate keyboard corrections still allow recovery on both lines',()=>{
  const a=run(0,[132,226,354],30),b=run(1,[],30)
  assert.equal(a.state,'delivered')
  assert.equal(b.state,'delivered')
  assert.ok(a.maxSlip<5.5&&b.maxSlip<5.5)
  assert.ok(b.covered>3)
})
test('a gatepost stall can be reversed and recovered without a reset',()=>{
  game.reset()
  const p=game.player
  // Start already stopped at the post. A collision at speed may bounce clear.
  p.reset(GATE_X+GATE_HALF+.5,GOAL-2.4)
  for(let i=0;i<360;i++)game.step(footDown)
  assert.equal(game.state,'running')
  assert.ok(game.blockedFor>.85)
  const stuck=p.s
  for(let i=0;i<293;i++)game.step({...footDown,throttle:-1})
  assert.ok(p.s<stuck-7)
  assert.equal(game.blockedFor,0)
  for(let i=0;i<720&&game.state==='running';i++)game.step(left)
  assert.equal(game.state,'delivered')
  assert.ok(Math.abs(p.x-GATE_X)<GATE_HALF)
})
