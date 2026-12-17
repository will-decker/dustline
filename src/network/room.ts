import type {Ray} from 'three'
import {clamp} from '../simulation/course'
import type {Drive} from '../simulation/buggy'
import type {Encounter} from '../simulation/encounter'
import {present,unpackEvents,type Sample} from '../simulation/frame'
import {CHANNEL,ID,type ClientMessage,type ServerMessage} from './protocol'

export function invited(){
  const id=new URLSearchParams(location.hash.slice(1)).get('room')
  return id&&ID.test(id)?id:undefined
}
export function address(id:string){
  const url=new URL(location.href)
  url.search='';url.hash='room='+id
  return url.toString()
}
export class Room {
  private socket:WebSocket
  private ping:number
  private openTimer:number
  private sent=0
  private lastInput=''
  private queue:Sample[]=[]
  private time=0
  private closed=false
  private drawn=0
  id=''
  delay=0
  round=0
  side=0
  latency=0
  onWait=(_left:boolean)=>{}
  onStart=(_sample:Sample)=>{}
  onError=(_why:string)=>{}
  onVote=(_mine:boolean,_other:boolean)=>{}
  constructor(id?:string){
    const url=new URL(CHANNEL,location.href)
    url.protocol=location.protocol==='https:'?'wss:':'ws:'
    this.socket=new WebSocket(url)
    this.openTimer=window.setTimeout(()=>this.fail('The room server did not respond.'),6500)
    this.ping=window.setInterval(()=>this.send({type:'ping',at:performance.now()}),2300)
    this.socket.onopen=()=>this.send({type:'join',id})
    this.socket.onmessage=({data})=>{
      if(this.closed)return
      const msg:ServerMessage=JSON.parse(data)
      switch(msg.type){
        case 'joined':
          window.clearTimeout(this.openTimer)
          this.id=msg.id;this.onWait(false);return
        case 'start':
          this.queue=[msg.sample];this.time=this.sent=this.drawn=0;this.lastInput=''
          this.round=msg.round;this.side=msg.side
          this.delay=performance.now()+msg.delay*1000-this.latency*.5
          this.onStart(msg.sample);return
        case 'sample':
          this.queue.push(msg.sample)
          if(this.queue.length>64)this.queue.shift()
          return
        case 'pong':this.latency=Math.round(performance.now()-msg.at);return
        case 'leave':this.queue=[];this.round=0;this.onWait(true);return
        case 'vote':this.onVote(msg.mine,msg.other);return
        case 'error':this.fail(msg.text);return
      }
    }
    this.socket.onclose=()=>this.fail(this.id?'Room disconnected. Start a new room to reconnect.':'The room server is unavailable.')
    this.socket.onerror=()=>this.fail('The room server is unavailable.')
  }
  private send(msg:ClientMessage){
    if(!this.closed&&this.socket.readyState===WebSocket.OPEN)this.socket.send(JSON.stringify(msg))
  }
  private fail(why:string){
    if(this.closed)return
    this.close();this.onError(why)
  }
  close(){
    this.closed=true;this.queue=[]
    window.clearTimeout(this.openTimer);window.clearInterval(this.ping)
    this.socket.close()
  }
  again(){this.send({type:'again'})}
  drive(input:Drive,ray?:Ray,recover=false){
    const now=performance.now()
    const {throttle:accel,steer:turn,brake}=input
    const current=accel+','+turn+','+brake
    if(!recover&&!ray&&this.lastInput===current&&now-this.sent<31)return
    this.sent=now;this.lastInput=current
    this.send({type:'drive',accel,turn,brake,recover,shown:ray?this.time:undefined,pulse:ray?[...ray.origin.toArray(),...ray.direction.toArray()]:undefined})
  }
  // Render about one server sample behind the newest pose. The cursor slews
  // back into the queue when packet arrival is uneven. Never predict a point
  // or a hit. Momentary inputs and cues are each consumed exactly once.
  render(g:Encounter,dt:number){
    if(!this.queue.length)return false
    const latest=this.queue[this.queue.length-1]
    const gap=latest.t-this.time
    if(gap>.23)this.time=latest.t-.048
    const speed=latest.state==='running'?clamp(.99+(gap-.054)*3,.86,1.14):1
    this.time=Math.min(latest.t,this.time+dt*speed)
    while(this.queue.length>1&&this.queue[1].t<=this.time+.0001){
      this.queue.shift()
      g.signals.push(...unpackEvents(this.queue[0]))
    }
    present(g,this.queue[0],this.queue[1],this.time)
    const changed=g.elapsed>this.drawn
    this.drawn=g.elapsed
    return changed
  }
}
