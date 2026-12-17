// Hold the same line over the crest at different approach speeds. Use the
// shipped terrain and vehicle, with a controlled rolling start at 179 m.
import {readFileSync} from 'node:fs'
import RAPIER from '@dimforge/rapier3d-compat'
import {Course,line} from '../src/simulation/course'
import {Encounter} from '../src/simulation/encounter'
import {pursue} from '../src/simulation/buggy'
await RAPIER.init()
const grid=readFileSync('public/maps/run.bin')
const game=new Encounter(new Course(new Int16Array(grid.buffer,grid.byteOffset,grid.length/2)))
const round=(v:number)=>Number(v.toFixed(3))
const measurements=[]
for(const target of [9,10,11,12.1,13,14,15,16,16.7]){
  game.reset()
  const p=game.player
  p.reset(line(179),179,target,0)
  let speed=0,launch=0,highest=0
  while(game.state==='running'&&p.s<269&&game.elapsed<12){
    game.step(pursue(p,0,target))
    game.signals.length=0
    if(p.air>0&&speed===0){
      speed=Math.hypot(p.vel.x,p.vel.z)
      launch=p.pos.y
    }
    if(p.air>0)highest=Math.max(highest,p.pos.y-launch)
    if(p.landing>0)break
    if(!p.air)speed=0
  }
  measurements.push({targetMps:target,liftKmh:round(speed*3.6),liftAtM:round(p.floatStart),heightGainM:round(highest),
     durationS:round(p.lastFlight),travelM:round(p.jumpDistance),touchdownM:round(p.s)})
}
game.dispose()
console.log(JSON.stringify({startM:179,measurements},null,2))
