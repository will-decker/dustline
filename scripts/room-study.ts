import {WebSocket} from 'ws'
import {strict as assert} from 'node:assert'
import {loadCourse} from './harness'
import {Encounter} from '../src/simulation/encounter'
import {Navigator} from '../src/simulation/arena'
import {present} from '../src/simulation/frame'
import type {ClientMessage,ServerMessage} from '../src/network/protocol'
const url=process.argv[2]||'ws://127.0.0.1:5191/duel'
const course=loadCourse()
const g=new Encounter(course,'private')
const pilot=new Navigator(g.arena!,0)
let token='',bytes=0,updates=0,arrivals=0,won=false,lost=false,reset=false,full=false
const timer=setTimeout(()=>{console.log('Duel did not complete');process.exit(1)},135000)
function client(i:number){
  const ws=new WebSocket(url)
  const send=(p:ClientMessage)=>ws.send(JSON.stringify(p))
  ws.on('open',()=>send({type:'join',id:token||undefined}))
  ws.on('message',b=>{
    const data=b.toString()
    const m=JSON.parse(data) as ServerMessage
    if(i===0)bytes+=data.length
    if(m.type==='joined'&&i===0){
      token=m.id
      assert.equal(token.length,24)
      client(1)
    }
    if(m.type==='start'){
      console.log('Start',i,m.round,m.sample.actor[0][0],m.sample.arena?.gate)
      assert.equal(i,m.side)
      if(m.round===1&&i===0)client(2)
      if(m.round===2){
        assert.deepEqual(m.sample.arena?.stats[0],[0,0]);assert.equal(m.sample.arena?.gate,1)
        if(i===1){reset=true;ws.close()}
      }
    }
    if(m.type==='sample'){
      const f=m.sample
      if(i===0){
        updates++
        present(g,f)
        const a=pilot.drive()
        const turn=Math.abs(a.steer)>.17?Math.sign(a.steer):0
        send({type:'drive',accel:a.throttle,brake:a.brake,turn})
        if(f.events.length)for(const e of f.events)if(e[0]!=='land')console.log(f.t,e[0],e[1],f.arena?.stats[0])
        if(f.state==='won'){won=true;send({type:'again'})}
      }else{
        if((++arrivals)%60===1)send({type:'ping',at:performance.now()})
        if(f.state==='lost'){lost=true;send({type:'again'})}
      }
    }
    if(m.type==='error'){
      assert.equal(i,2);full=true;console.log('Third client',m.text)
    }
    if(m.type==='leave'&&i===0){
      console.log({won,lost,reset,full,bytes,updates,arrivals})
      assert.ok(won&&lost&&reset&&full&&updates===arrivals)
      clearTimeout(timer);ws.close();g.dispose()
    }
  })
}
client(0)
