import {Vector3} from 'three'
import {opponent,type Arena,type Side} from '../src/simulation/arena'
import {STEP} from '../src/simulation/course'

// A pulse can refer to the pose the driver actually saw, up to 200 ms ago.
// Store only server poses and eligibility, never a hit claimed by a client.
// Scoring, collisions, shield checks and the drop still happen in the present.
const limit=.20
export class RecentPoses{
  private frames=Array.from({length:Math.ceil(limit/STEP)+2},()=>({
    tick:-1,position:[new Vector3(),new Vector3()],visible:[false,false]
  }))
  record(a:Arena){
    const tick=Math.round(a.g.elapsed/STEP)
    const f=this.frames[tick%this.frames.length]
    f.tick=tick
    for(const side of [0,1] as const){
      f.position[side].copy(a.cars[side].pos)
      f.visible[side]=!a.g.hidden&&a.shield[side]<=0
    }
  }
  target(a:Arena,side:Side,shown?:number){
    if(shown===undefined||!Number.isFinite(shown)||shown<0)return
    const age=a.g.elapsed-shown
    if(age<0||age>limit+.00001)return
    const j=opponent(side),tick=Math.round(shown/STEP)
    const f=this.frames[tick%this.frames.length]
    if(f.tick!==tick||!f.visible[j]||a.shield[j]>0||a.g.hidden)return
    // Recoveries are discontinuous. A previous position must still be
    // reachable along the short continuous motion since that frame.
    const previous=f.position[j]
    if(previous.distanceToSquared(a.cars[j].pos)>(.55+24*age)**2)return
    return previous
  }
}
