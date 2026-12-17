import {RecentPoses} from './history'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import type {Server} from 'node:http'
import {WebSocket,WebSocketServer} from 'ws'
import RAPIER from '@dimforge/rapier3d-compat'
import {Ray} from 'three'
import {Course,clamp,STEP} from '../src/simulation/course'
import {Encounter} from '../src/simulation/encounter'
import {neutral,type Side} from '../src/simulation/arena'
import {CHANNEL,ID,type ClientMessage,type ServerMessage} from '../src/network/protocol'
import {sample} from '../src/simulation/frame'
import type {Drive} from '../src/simulation/buggy'

const COUNTDOWN=3,MAX_ROOMS=12
class Seat {
  room?:Match
  drive:Drive=neutral
  shot?:Ray
  shown?:number
  recovery=false
  vote=false
  start=performance.now()
  seen=this.start
  driveAt=0
  requests=0
  constructor(readonly socket:WebSocket){}
  reset(){this.drive=neutral;this.shot=this.shown=undefined;this.vote=this.recovery=false}
  send(packet:ServerMessage){
    if(this.socket.readyState!==WebSocket.OPEN)return
    if(this.socket.bufferedAmount>262144){this.socket.close(1013,'Connection is falling behind');return}
    this.socket.send(JSON.stringify(packet,(_,x)=>typeof x==='number'?Math.round(x*10000)/10000:x))
  }
  fail(text:string){
    this.send({type:'error',text})
    this.socket.close(1008,text)
  }
}
const sides=[0,1] as const
class Match {
  readonly seats:Seat[]=[]
  readonly id=randomBytes(18).toString('base64url')
  world?:Encounter
  private history=new RecentPoses()
  last=performance.now()
  start=0
  round=0
  tick=0
  constructor(private course:Course){}
  enter(seat:Seat){
    seat.room=this;this.seats.push(seat)
    this.last=performance.now()
    seat.send({type:'joined',id:this.id})
    if(this.seats.length===2)this.begin()
  }
  leave(seat:Seat){
    this.seats.splice(this.seats.indexOf(seat),1)
    seat.room=undefined;this.world?.dispose();this.world=undefined
    this.last=performance.now();this.round=0
    for(const other of this.seats){other.reset();other.send({type:'leave'})}
  }
  begin(){
    this.world?.dispose()
    this.world=new Encounter(this.course,'private')
    this.tick=0;this.round++
    this.history=new RecentPoses()
    if(!(this.round%2)){
      const [p,r]=this.world.arena!.cars
      const x=p.x,z=p.s,yaw=p.heading
      p.reset(r.x,r.s,0,r.heading);r.reset(x,z,0,yaw)
      this.world.arena!.gateIndex=1
    }
    this.last=performance.now()
    this.history.record(this.world.arena!)
    this.start=this.last+COUNTDOWN*1000
    for(const i of sides){
      this.seats[i].reset()
      this.seats[i].send({type:'start',round:this.round,side:i,sample:sample(this.world,i),delay:COUNTDOWN})
    }
  }
  receive(seat:Seat,msg:ClientMessage){
    const g=this.world
    if(!g)return
    if(msg.type==='again'){
      if(g.state==='running'||seat.vote)return
      seat.vote=true
      if(this.seats.every(s=>s.vote))this.begin()
      else for(const i of sides)this.seats[i].send({type:'vote',mine:this.seats[i].vote,other:this.seats[1-i].vote})
      return
    }
    if(msg.type!=='drive'||g.state!=='running')return
    if(!Number.isFinite(msg.accel)||!Number.isFinite(msg.turn)||typeof msg.brake!=='boolean')return
    seat.driveAt=performance.now()
    seat.drive={throttle:clamp(msg.accel,-1,1),steer:clamp(msg.turn,-1,1),brake:msg.brake,digital:true}
    if(performance.now()<this.start)return
    seat.recovery||=msg.recover===true
    if(!seat.shot&&Array.isArray(msg.pulse)&&msg.pulse.length===6&&msg.pulse.every(Number.isFinite)){
      const shot=new Ray(),i=this.seats.indexOf(seat) as Side
      shot.origin.fromArray(msg.pulse);shot.direction.fromArray(msg.pulse,3)
      const p=g.arena!.cars[i]
      if(shot.origin.distanceTo(p.pos)<=15&&Math.abs(shot.direction.length()-1)<.025){
        shot.direction.normalize()
        seat.shot=shot;seat.shown=msg.shown
      }
    }
  }
  advance(now:number){
    const game=this.world
    if(!game||game.state!=='running'){
      if(now-this.last>10*60*1000)for(const seat of this.seats)seat.fail('Room expired')
      return
    }
    if(now<this.start)return
    // Only the server advances physics. Bound catch-up after host sleep.
    const due=Math.floor((now-this.start)/(STEP*1000))
    if(due-this.tick>14)this.start+=(due-this.tick-14)*STEP*1000
    const steps=Math.min(14,due-this.tick)
    for(let n=0;n<steps;n++){
      for(const i of sides){
        const seat=this.seats[i]
        if(now-seat.driveAt>500)seat.drive=neutral
        if(seat.recovery)game.arena!.recover(i)
        if(seat.shot)game.arena!.fire(i,seat.shot,this.history.target(game.arena!,i,seat.shown))
        seat.recovery=false;seat.shot=undefined
      }
      game.step(this.seats[0].drive,this.seats[1].drive)
      this.history.record(game.arena!)
      this.tick++
      const ended=String(game.state)!=='running'
      if(this.tick%4===0||ended){
        for(const i of sides)this.seats[i].send({type:'sample',sample:sample(game,i)})
        game.signals.length=0
      }
      if(ended){this.last=now;break}
      if(game.elapsed>15*60)for(const s of this.seats)s.fail('Duel expired')
    }
  }
}
export async function attachRooms(server:Server,root='public'){
  await RAPIER.init()
  function grid(name:string){
    const bytes=readFileSync(new URL('../'+root+'/maps/'+name+'.bin',import.meta.url))
    return new Int16Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/2)
  }
  const course=new Course(grid('run'),grid('extension'))
  const rooms=new Map<string,Match>(),users=new Set<Seat>()
  const channel=new WebSocketServer({noServer:true,maxPayload:1200,perMessageDeflate:false})
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!==CHANNEL){if(root==='dist')socket.destroy();return}
    const origin=req.headers.origin
    if(users.size>=MAX_ROOMS*2+4||origin&&origin!=='https://'+req.headers.host&&origin!=='http://'+req.headers.host){
      socket.destroy();return
    }
    channel.handleUpgrade(req,socket,head,s=>channel.emit('connection',s,req))
  })
  channel.on('connection',(socket:WebSocket)=>{
    const user=new Seat(socket)
    users.add(user)
    socket.on('message',(bytes,binary)=>{
      const now=performance.now()
      if(now-user.start>1000){user.start=now;user.requests=0}
      if(binary||++user.requests>100){user.fail('Invalid input rate');return}
      user.seen=now
      let msg:ClientMessage
      try{msg=JSON.parse(bytes.toString())}catch{user.fail('Unreadable request');return}
      if(!msg||typeof msg!=='object')return
      if(msg.type==='ping'&&Number.isFinite(msg.at)){user.send({type:'pong',at:msg.at});return}
      if(user.room){user.room.receive(user,msg);return}
      if(msg.type!=='join'){user.fail('Join a room first');return}
      if(msg.id!==undefined){
        const room=typeof msg.id==='string'&&ID.test(msg.id)&&rooms.get(msg.id)
        if(!room){user.fail('This invite has expired. Ask for a new link.');return}
        if(room.seats.length===2){user.fail('Both seats in this room are taken.');return}
        room.enter(user)
      }else{
        if(rooms.size>=MAX_ROOMS){user.fail('All rooms are busy. Try again soon.');return}
        const room=new Match(course)
        rooms.set(room.id,room);room.enter(user)
      }
    })
    socket.on('error',()=>socket.terminate())
    socket.on('close',()=>{
      users.delete(user)
      const room=user.room
      if(room){room.leave(user);if(!room.seats.length)rooms.delete(room.id)}
    })
  })
  const clock=setInterval(()=>{
    if(!users.size)return
    const now=performance.now()
    for(const user of users)if(now-user.seen> (user.room?35000:7500))user.socket.terminate()
    for(const room of rooms.values())room.advance(now)
  },8)
  clock.unref()
  server.once('close',()=>{
    clearInterval(clock)
    for(const user of users)user.socket.terminate()
    channel.close()
  })
  return rooms
}
