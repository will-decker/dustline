import {loadCourse} from './harness'
import {Encounter} from '../src/simulation/encounter'
import {pursue} from '../src/simulation/buggy'
const c=loadCourse()
for(const mode of ['duel','quick','chase','chase','chase'] as const){
 const g=new Encounter(c,mode)
 const start=performance.now()
 for(let i=0;i<1360;i++)g.step(pursue(g.player,0))
 console.log(mode,'rocks',c.boulders.length,'colliders',g.world.colliders.len(),'mean step',(performance.now()-start)/1360)
 g.dispose()
 if(mode==='chase')c.boulders.splice(Math.floor(c.boulders.length/4))
}
