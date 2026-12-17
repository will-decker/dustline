import {readFileSync} from 'node:fs'
import RAPIER from '@dimforge/rapier3d-compat'
import {Encounter} from '../src/simulation/encounter'
import {Course,line,STEP} from '../src/simulation/course'
import {Ray,Vector3} from 'three'
const profiles=[
 [[9, .22],[13.1,-.22],[18.8,-.17],[22.3,-.21],[25.4,.37]],
 [[8.3,-.55],[12.9,.55],[16.68,.57],[20.99,-.57],[22.3,-.46],[25.4,.4]]
]
await RAPIER.init()
const world=new Encounter(new Course(new Int16Array(readFileSync('public/maps/run.bin').buffer)))
for(let r=0;r<2;r++){
 for(const delta of [0,-.04,.04]){
 world.reset()
 const p=world.player
 let maxErr=0,creep=0
 while(world.state==='running'&&world.elapsed<42){
   const t=world.elapsed
   const key=profiles[r].findIndex(([time,length])=>t>=time&&t<time+Math.abs(length)+delta)
   world.step({throttle:1,steer:key<0?0:Math.sign(profiles[r][key][1]),brake:false,digital:true})
   if(!r&&world.shots<3&&p.s>[135,227,346][world.shots])world.fire(new Ray(p.pos.clone(),new Vector3().subVectors(world.rival.pos,p.pos).normalize()))
   world.signals.length=0
   maxErr=Math.max(maxErr,Math.abs(p.x-line(p.s,r)))
   if(delta===0&&t>7&&Math.floor(t)>creep){
     creep=Math.floor(t)
     console.log(creep,'s',p.s.toFixed(1),'x',p.x.toFixed(1),'want',line(p.s,r).toFixed(1),'deg',Math.round(p.heading*57.3),'v',p.speed.toFixed(1))
   }
 }
 console.log('RESULT',r,delta,world.state,world.route,world.energy,world.elapsed.toFixed(2),maxErr.toFixed(2),p.longest.toFixed(2))
 }
}
world.dispose()
