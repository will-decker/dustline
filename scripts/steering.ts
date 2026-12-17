// Test independent timing jitter on six steering taps for the left route.
// Per-second trace is time, forward metres, lateral position, line error, heading.
// Summary reports deliveries, passes within 5 m and 7 m of the line before the
// final bend, reasonable approaches, and mean peak deviation in metres.
import {readFileSync} from 'node:fs'
import RAPIER from '@dimforge/rapier3d-compat'
import {Encounter} from '../src/simulation/encounter'
import {Course,line,randomSequence} from '../src/simulation/course'
await RAPIER.init()
const world=new Encounter(new Course(new Int16Array(readFileSync('public/maps/run.bin').buffer)))
const profiles=[
 [[8.3,-.55],[12.9,.55],[16.68,.57],[20.99,-.57],[22.3,-.46],[25.4,.4]],
 [[8.3,-.50],[12.9,.50],[16.41,.51],[20.99,-.51],[22.3,-.45],[25.4,.37]],
 [[8.3,-.50],[12.95,.49],[16.31,.51],[21.08,-.5],[22.3,-.44],[25.4,.38]],
 [[8.35,-.49],[12.94,.49],[16.45,.52],[21.1,-.52],[22.3,-.44],[25.4,.39]]
]
const seed=randomSequence(412163)
for (const prof of profiles){
 const delays=Array.from({length:15},(_,i)=>Array.from({length:6},()=>i?Math.round((seed()-.5)*4)/120:0))
 let successes=0,low=0,mid=0,ga=0,errors=0
 console.log(JSON.stringify(prof))
 for (let i=0;i<delays.length;i++){
   world.reset()
   const p=world.player,trace=[]
   let err=0,k=7,lowErr=0,lastX=0,entry=0
   while(world.state==='running'&&world.elapsed<32){
     const t=world.elapsed
     const key=prof.findIndex(([time,length],id)=>t>=time&&t<time+Math.abs(length)+delays[i][id])
     world.step({throttle:1,steer:key<0?0:Math.sign(prof[key][1]),brake:false,digital:true})
     world.signals.length=0
     const dev=Math.abs(p.x-line(p.s,1))
     if(i===0&&t>=k) {trace.push([k,Math.round(p.s),+p.x.toFixed(1),+(p.x-line(p.s,1)).toFixed(1),Math.round(p.heading*57.3)]);k++}
     if(p.s<310)lowErr=Math.max(lowErr,dev)
     if(p.s>315&&!entry){entry=p.x;lastX=p.heading*57.3}
     if(t>=8)err=Math.max(err,dev)
   }
   if(i===0)console.log(JSON.stringify(trace))
   if(world.state==='delivered')successes++
   if(lowErr<5)low++
   if(lowErr<7)mid++
   if(Math.abs(entry)<8&&Math.abs(lastX)<24&&p.s>315)ga++
   errors+=lowErr
   if(i<4)console.log('Trial',i,world.state,lowErr.toFixed(1),entry.toFixed(1), lastX.toFixed(1),p.s.toFixed(1),p.x.toFixed(1),p.longest.toFixed(1))
 }
 console.log('SUMMARY',successes,low,mid,ga,errors/delays.length)
}
world.dispose()
