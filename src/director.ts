import {clamp,DISH,mix,smooth} from './simulation/course'
import type {Sample} from './simulation/frame'

export interface Angle {
  progress:number
  heading:number
  offset:number
  forward:number
  focus:number
  action:string
  still?:{yaw:number;lift:number;zoom:number;follow:boolean}
}

// Select the side of each tracking shot from the recorded encounter. A
// crossing duel may have two vehicles closing at over 30 m/s. A chase has
// almost no relative velocity. Neither should put the rival over the driver.
export const CUT=.7
export function bearing(offset:number,progress:number,front:boolean){
  const sign=Math.sign(offset)||1
  // Keep the selected azimuth exact at the peak, including in photo mode.
  return front?offset+sign*(.085-.54*smooth(CUT,1,progress)):
    offset+sign*.72*(smooth(0,CUT,progress)-smooth(0,CUT,.5))
}
// Integrate a smooth speed ramp. The derivative stays positive, so event
// playback and frame-by-frame scrubbing never run backwards at impact.
export function filmTime(start:number,end:number,u:number,peak=(start+end)/2){
  if(u<=0)return start
  if(u>=1)return end
  const phase=2*Math.PI*u
  // Pick up speed on the descent, ease across axle contact in the low
  // shot, then release into the recovery. Keep the peak time exact.
  const settle=.112*smooth(.56,.76,u)*smooth(.967,.765,u)
  const t=u+(.81*Math.sin(phase)+.035*Math.sin(2*phase))/(2*Math.PI)+settle
  // Even when a run begins or ends close to the action, the centre frame
  // must resolve to the recorded event, including its one-shot telemetry.
  return t<.5?mix(start,peak,t*2):mix(peak,end,t*2-1)
}
export function plan(frames:Sample[],start:number,end:number,at:number,focus:number){
  const near=frames.reduce((a,b)=>Math.abs(a.t-at)<Math.abs(b.t-at)?a:b)
  const [p,r]=near.actor
  const speed=Math.hypot(p[7],p[9])
  const heading=speed>2?Math.atan2(p[7],-p[9]):Math.atan2(-2*(p[3]*p[5]+p[4]*p[6]),1-2*(p[3]**2+p[4]**2))
  const close=Math.hypot(r[0]-p[0],r[2]-p[2])
  // In flight leave room for a landmark on the far third of the frame.
  // The Earth disc's world direction matches the sky in render/terrain.
  const dish=Math.hypot(DISH.x-p[0],DISH.s+p[2])<112
  const landmark=dish?Math.atan2(DISH.x-p[0],DISH.s+p[2]):Math.atan2(-.299,1)
  const airborne=p[11]===0
  const touchdown=frames.find(f=>f.t>at&&f.t<=end&&f.events.some(([cue,,actor])=>cue==='land'&&!actor))
  let launch:Sample|undefined
  if(airborne)for(const f of frames){
    if(f.t>=at)break
    if(f.t>=start&&f.actor[0][11]>0)launch=f
  }
  const path:{x:number,z:number,u:number,dist:number,importance:number}[]=[]
  for(let i=0,j=0;i<=60;i++){
    const u=i/60,t=filmTime(start,end,u,at)
    while(j+1<frames.length&&frames[j+1].t<=t)j++
    const [a,b]=frames[j].actor
    if(!b[10])continue
    const x=b[0]-a[0],z=b[2]-a[2]
    // Favor clear sight lines during release, the pulse and axle contact.
    const event=u>CUT?touchdown:launch
    const importance=1+6*Math.exp(-((t-at)**2)/.16)+(event?3*Math.exp(-((t-event.t)**2)/.1):0)
    path.push({x,z,u,dist:Math.hypot(x,z),importance})
  }
  const choose=(front:boolean)=>{
    let best=-Infinity,azimuth=0
    const base=front?(touchdown?2.22:2.43):.78
    for(const sign of [-1,1]){
      for(let i=0;i<=24;i++){
        const offset=(front?mix(2.22,2.96,i/24):mix(.025,1.38,i/24))*sign
        const angle=heading-offset
        // A raking sun keeps the tread, pilot and landing gear legible.
        const light=-Math.sin(angle)+.33*Math.cos(angle)
        let quality=0,weight=0
        for(const {x,z,u,dist,importance} of path){
          if((u>CUT)!==front)continue
          const theta=heading-bearing(offset,u,front)
          const lateral=Math.abs(x*Math.cos(theta)+z*Math.sin(theta))
          const depth=x*Math.sin(theta)-z*Math.cos(theta)
          if(front){
            // The second shot tracks the local pilot. Keep the approaching
            // camera clear of the rival, even if it crosses our landing.
            const nearLens=Math.hypot(lateral,depth+10)
            if(depth<-.4&&depth> -13)quality-=8*importance*smooth(4.84,1.42,lateral)
            if(depth>=-.4&&dist<37)quality-=3.2*importance*smooth(4.9,1.7,lateral*10/(10+depth))
            quality-=16*importance*smooth(5.6,2.7,nearLens)
          }else{
            const both=focus*smooth(.4,2.5,dist)*smooth(84,54,dist)
            const ratio=lateral/Math.max(.1,dist)
            const ideal=clamp(16/Math.max(1,close),.32,.95)
            const overlap=smooth(4.7,1.66,lateral)
            const cost=(depth<0?2.8:1.76)*overlap+1.68*(ratio-ideal)**2+
              Math.min(1,Math.max(0,-depth)/14)*.52
            quality-=both*cost*importance
          }
          weight+=importance
        }
        quality=quality/Math.max(1,weight)+light*(front?.48:.18)-.26*(Math.abs(offset)-base)**2
        // At axle height a three-quarter view separates the front and
        // rear hubs. Keep a head-on option if the rival would mask them.
        if(front&&touchdown)quality-=2.8*(Math.abs(offset)-base)**2
        if(!front&&airborne){
          const separation=Math.acos(clamp(Math.cos(angle-landmark),-1,1))
          // A braked rival can sit between the camera and the driver.
          // Put the dish farther across frame to open up that sight line.
          const miss=Math.abs(separation-(dish?.31:.245))
          quality+=(dish?2.6:.81)*(1-smooth(.035,dish?.21:.38,miss))
        }
        if(quality>best){best=quality;azimuth=offset}
      }
    }
    return azimuth
  }
  return {heading,offset:choose(false),forward:choose(true)}
}
