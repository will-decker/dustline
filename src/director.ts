import {clamp,mix,smooth} from './simulation/course'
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
export const CUT=.708
export function bearing(offset:number,progress:number,front:boolean){
  const sign=Math.sign(offset)||1
  return front?offset+sign*(.197-.43*smooth(CUT,1,progress)):
    offset+sign*.444*(smooth(.025,.801,progress)-.657)
}
export const filmTime=(start:number,end:number,u:number)=>mix(start,end,u+.47*Math.sin(2*Math.PI*u)/(2*Math.PI))
export function plan(frames:Sample[],start:number,end:number,at:number,focus:number){
  const near=frames.reduce((a,b)=>Math.abs(a.t-at)<Math.abs(b.t-at)?a:b)
  const [p,r]=near.actor
  const speed=Math.hypot(p[7],p[9])
  const heading=speed>2?Math.atan2(p[7],-p[9]):Math.atan2(-2*(p[3]*p[5]+p[4]*p[6]),1-2*(p[3]**2+p[4]**2))
  const close=Math.hypot(r[0]-p[0],r[2]-p[2])
  const path:{x:number,z:number,u:number,dist:number,importance:number}[]=[]
  for(let i=0,j=0;i<=36;i++){
    const u=i/36,t=filmTime(start,end,u)
    while(j+1<frames.length&&frames[j+1].t<=t)j++
    const [a,b]=frames[j].actor
    if(!b[10])continue
    const x=b[0]-a[0],z=b[2]-a[2]
    path.push({x,z,u,dist:Math.hypot(x,z),importance:1+4*Math.exp(-((t-at)**2)/.21)})
  }
  const choose=(front:boolean)=>{
    let best=-Infinity,azimuth=0
    const base=front?2.43:.78
    for(const sign of [-1,1]){
      for(let i=0;i<=24;i++){
        const offset=(front?mix(2.26,2.96,i/24):mix(.025,1.38,i/24))*sign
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
            if(depth<-.4&&depth> -13)quality-=8*smooth(4.84,1.42,lateral)
            if(depth>=-.4&&dist<37)quality-=3.2*smooth(4.9,1.7,lateral*10/(10+depth))
            quality-=16*smooth(5.6,2.7,nearLens)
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
        if(quality>best){best=quality;azimuth=offset}
      }
    }
    return azimuth
  }
  return {heading,offset:choose(false),forward:choose(true)}
}
