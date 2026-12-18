import './style.css'
import RAPIER from '@dimforge/rapier3d-compat'
import {Raycaster,Vector2,Vector3} from 'three'
import {pursue,type Drive} from './simulation/buggy'
import {STEP,line,clamp,type Mode} from './simulation/course'
import {Encounter,type Cue} from './simulation/encounter'
import {Navigator,neutral} from './simulation/arena'
import {present,type Sample} from './simulation/frame'
import {landscapeData} from './render/terrain'
import {model} from './render/models'
import {Stage} from './render/stage'
import {begin,Radio,hear,listen,mixdown,type Score} from './audio'
import {byId, Menu} from './ui/menu'
import {Hud,stabilize} from './ui/hud'
import {Recorder,Playback,Clip,SECONDS,type Take} from './reel'
import {Photo} from './photo'
import {Room,invited,address} from './network/room'

const button=(id:string)=>byId(id) as HTMLButtonElement
async function main(){
  const search=new URLSearchParams(location.search),manual=search.has('test')
  const audit=manual||search.has('audit')
  const clean=search.has('clean')
  const touch=matchMedia('(pointer: coarse)').matches
  if(clean){
    // Follow the screen transition itself, including the first replay
    // frame. Keep touch targets in place and the photo editor usable.
    const style=document.createElement('style')
    style.textContent=`body[data-screen=driving] #ui,body[data-screen=replay]:not(.editing) #ui{${touch?'opacity:0':'display:none'}}`
    document.head.append(style)
  }
  const canvas=byId('view') as HTMLCanvasElement
  const bootEl=byId('boot')
  let loaded=0
  const bump=()=>{loaded++;bootEl.style.setProperty('--progress',String(.08+.72*(loaded/15)))}
  const track=<V>(p:Promise<V>)=>p.then(v=>{bump();return v})
  const [maps,glb,kit,interceptor,deep]=await Promise.all([
    landscapeData(bump),track(model('meridian')),track(model('outpost')),track(model('interceptor')),track(model('deepspace')),track(RAPIER.init()),
    document.fonts.load('500 18px "IBM Plex Mono"'),document.fonts.load('700 53px "Barlow Condensed"')
  ])
  bootEl.style.setProperty('--progress','.85')
  byId('boot-label').textContent='Preparing rover'
  const stage=new Stage(canvas,maps,glb,kit,interceptor,deep)
  bootEl.style.setProperty('--progress','1')
  const hud=new Hud(byId('hud') as HTMLCanvasElement,touch)
  const radio=new Radio(),menu=new Menu(radio,touch)
  const requested=search.get('mode')
  const initial:Mode=requested==='duel'||requested==='quick'?requested:'chase'
  menu.choose(initial)
  let game=new Encounter(maps.course,'quick'),driver=game.player
  let navigator:Navigator|undefined
  let room:Room|undefined,rematch='',privateRestart=false
  let lastShot=-1,respawn=false
  const reel=new Recorder()
  let take:Take|undefined,playback:Playback|undefined,clip:Clip|undefined,download=''
  const keys=new Set<string>(),heldDrive=new Set<string>()
  const touchControls=document.querySelectorAll<HTMLElement>('#touch [data-key]')
  const boostKeys=['ShiftLeft','ShiftRight','KeyB']
  const boostHeld=()=>boostKeys.some(k=>keys.has(k))
  const cursor=new Vector2(0,.11),point=new Vector2(),ray=new Raycaster(),projected=new Vector3()
  const score:Score=[]
  let arrival=false,origin=0,reviewCue=false,reviewOver=false
  const outcome=byId('outcome')
  let t=0,acc=0,hitPause=0,firing=false,queued=false,aimMoved=false,started=false,rear=false
  let hasContext=true,helmet=false
  const clear=()=>{
    keys.clear();firing=queued=rear=respawn=false
    if(touch)for(const b of touchControls)b.classList.remove('held')
  }
  function choose(mode:Mode){
    if(game.mode!==mode){
      game.dispose();game=new Encounter(maps.course,mode)
      driver=game.player
    }
    navigator=game.arena&&audit?new Navigator(game.arena,0):undefined
    if(audit)Object.assign(window,{driver,game,navigatorPilot:navigator})
  }
  function discard(){
    photo.close()
    if(clip){void clip.end().catch(()=>{});clip=undefined}
    if(playback){playback.restore();playback=undefined}
    if(download){URL.revokeObjectURL(download);download=''}
    arrival=reviewCue=reviewOver=false;origin=0;outcome.hidden=true
    rematch='';privateRestart=false
    take=undefined;reel.reset()
  }
  const reset=(retry=false,first?:Sample)=>{
    clear();game.reset(retry)
    if(first)present(game,first)
    stage.reset(game);hud.clear(game);hud.countdown=hud.ping=0
    cursor.set(0,.11);point.copy(cursor);aimMoved=started=false
    acc=hitPause=0;lastShot=-1;score.length=0
    if(audit)score.push(begin)
  }
  const aim=()=>{
    stabilize(game,cursor,point,stage.camera.aspect)
    ray.setFromCamera(point,stage.camera)
    return game.aimingAtRival(ray.ray)
  }
  const paint=(dt:number)=>{
    const title=menu.screen==='title'||menu.screen==='lobby'
    const check=menu.screen==='driving'&&(rear||keys.has('KeyQ'))
    if(check!==stage.rear){
      stage.rear=check;stage.film.reset()
      stage.pan=0
    }
    const inside=helmet&&(menu.screen==='driving'||menu.screen==='paused'||arrival)
    stage.frame(game,dt,title,playback?.angle,inside)
    if(menu.screen==='driving'){
      const locked=aim()
      if(!clean)hud.draw(game,stage,point,locked,aimMoved)
    }
  }
  const photo=new Photo(stage,()=>paint(0))
  function switchView(){
    if(!helmet)stage.warmDeferred()
    helmet=!helmet
    const b=button('lens')
    b.setAttribute('aria-pressed',String(helmet))
    b.setAttribute('aria-label',helmet?'Chase camera':'Cockpit camera')
    b.title=helmet?'Chase camera (V)':'Cockpit camera (V)'
    if(!touch)byId('lens-label').textContent=helmet?'Chase cam':'Cockpit'
    b.blur()
    if(menu.screen==='driving'||menu.screen==='paused')paint(0)
  }
  button('lens').onclick=switchView
  menu.changed=()=>paint(0)
  function park(){
    if(menu.mode==='duel'){
      stage.showcase(game,-15,664,.078,2.58,6.56,1.64,.55,.637,43,-17.45,675)
    }else if(menu.mode==='chase'){
      stage.showcase(game,11,681,-.413,.765,6.55,1.73,.62,.59,43)
    }else if(stage.portrait)reset()
  }
  menu.selected=()=>{park();paint(0)}
  function beginRun(launch:boolean,withAudio=true,retry=false,first?:Sample){
    stage.warmDeferred()
    discard();choose(first?'private':menu.mode)
    reset(retry,first)
    for(const key of heldDrive)keys.add(key)
    if(withAudio&&!manual)radio.start()
    if(launch&&!game.arena)stage.launchFromTitle(game)
    if(first&&room)hud.countdown=(room.delay-performance.now())/1000
    menu.show('driving',game)
    t=performance.now();paint(0)
  }
  function pause(){
    if(menu.screen!=='driving'||game.state!=='running')return
    clear()
    if(room)room.drive(neutral)
    else radio.pause(true)
    menu.show('paused',game)
  }
  function resume(){
    if(!hasContext||menu.screen!=='paused')return
    clear();radio.pause(false)
    for(const key of heldDrive)keys.add(key)
    if(!manual&&!radio.playing)radio.start()
    menu.show('driving',game);t=performance.now()
    paint(0)
  }
  function home(keepInvite=false){
    room?.close();room=undefined
    if(!keepInvite&&location.hash&&location.protocol!=='file:')history.replaceState(null,'',location.pathname+location.search)
    discard();heldDrive.clear();choose('quick');reset();radio.stop()
    park();menu.show('title',game);paint(0)
  }

  // A private invite opens a ready screen so the driver can start audio
  // and read the controls before taking the second seat.
  const invite=byId('invite') as HTMLInputElement,roomAction=button('room-action')
  function lobby(title:string,hint:string,action:string,run:()=>void){
    if(menu.screen!=='title'&&menu.screen!=='lobby'){
      discard();choose('quick');reset();radio.stop();heldDrive.clear()
    }
    park();menu.show('lobby',game)
    byId('room-title').textContent=title
    byId('room-hint').textContent=hint
    roomAction.hidden=action==='';roomAction.textContent=action;roomAction.onclick=run
    invite.hidden=true;byId('network-scope').textContent=''
    paint(0)
  }
  function waiting(left:boolean){
    if(!room)return
    const link=address(room.id)
    lobby(left?'Rival left':'Room ready',
      'Send this link to one friend. The countdown begins when they join.','Copy invite',async()=>{
        try{
          if(!window.navigator.clipboard)throw Error()
          await window.navigator.clipboard.writeText(link)
          roomAction.textContent='Copied'
        }catch{
          invite.focus();invite.select()
          roomAction.textContent=document.execCommand('copy')?'Copied':'Select and copy'
        }
      })
    invite.hidden=false;invite.value=link
    invite.onclick=()=>invite.select()
    byId('network-scope').textContent=['localhost','127.0.0.1','[::1]'].includes(location.hostname)?
      'This link works on this computer. Open the LAN edition on your Wi-Fi address to play from two devices.':
      'Both drivers need access to this server. Leave this window open.'
  }
  function votes(){
    if(!rematch||menu.screen!=='result')return
    byId('advice').textContent=rematch
    button('again').disabled=privateRestart
    if(privateRestart)button('again').textContent='Waiting'
  }
  function connect(id?:string){
    if(location.protocol==='file:'){
      lobby('Private duel','Private rooms need the DUSTLINE server. The standalone edition includes the chase, quick run and AI duel.',
        'Open local server',()=>window.open('http://127.0.0.1:5189/?mode=duel','_blank','noopener'))
      return
    }
    room?.close()
    lobby('Connecting','Opening a private room…','',()=>{})
    if(!manual)radio.start()
    const network=room=new Room(id)
    network.onWait=left=>{
      if(!left&&id)return
      if(left&&['result','replay'].includes(menu.screen)){
        rematch='Your rival left the room. Invite another driver to play again.'
        privateRestart=false;votes();return
      }
      radio.stop();waiting(left)
    }
    network.onStart=first=>{
      if(clip||playback)discard()
      beginRun(false,true,false,first)
    }
    network.onVote=(mine,other)=>{
      privateRestart=mine
      rematch=mine?'Waiting for your rival to accept…':other?'Your rival wants a rematch.':''
      votes()
    }
    network.onError=why=>{
      room=undefined;radio.stop()
      lobby('Room closed',why,'New room',()=>connect())
    }
  }
  function results(){
    menu.show('result',game,!!take)
    votes()
    if(download){
      byId('download').hidden=false;byId('save').hidden=true
    }
  }
  function announce(){
    outcome.textContent=game.arena?(game.state==='won'?'Duel won':'Duel lost')+'   '+game.arena.points.join(' – '):'Relay online'
    outcome.style.opacity='1';outcome.hidden=false
  }
  function victory(){
    // Hold the physical finish long enough to see the relay light up.
    arrival=true
    menu.show('replay',game)
    byId('roll').style.transform='scaleX(0)'
    byId('replay-tag').textContent='Relay 06   /   Delivered'
    button('skip').innerHTML='Skip <kbd>Esc</kbd>'
    announce()
  }
  function photograph(){
    if(!take||playback||menu.screen!=='result')return
    radio.stop();clear()
    playback=new Playback(game,take,stage.effects)
    stage.film.reset();stage.car.reset();stage.enemy.reset()
    menu.show('replay',game)
    photo.open(game,playback)
  }
  function watch(save=false,automatic=false){
    if(!take||playback)return
    origin=game.elapsed+game.outro
    arrival=false;outcome.hidden=true
    reviewCue=automatic&&!!game.arena
    if(reviewCue)announce()
    const win=game.state==='won'
    clear();stage.effects.clear();stage.film.reset()
    playback=new Playback(game,take,stage.effects)
    stage.car.reset();stage.enemy.reset()
    menu.show('replay',game)
    byId('roll').style.transform='scaleX(0)'
    byId('replay-tag').textContent=save?'Saving clip…':take.action+'   /   Replay'
    button('skip').innerHTML=(save?'Cancel':'Skip')+' <kbd>Esc</kbd>'
    const audio=!manual?radio.start(save,false):undefined
    if(manual)score.push({...begin,cue:'cut',t:origin})
    if(reviewCue){
      const event={...begin,cue:'verdict' as const,win,t:origin}
      radio.event(event)
      if(manual)score.push(event)
    }
    paint(0)
    if(save){
      try{clip=new Clip(canvas,audio)}
      catch{
        skip(true);byId('clip-status').textContent='Video encoding is unavailable in this browser.'
        return
      }
    }
    t=performance.now()
  }
  function skip(cancel=true){
    if(arrival){arrival=false;outcome.hidden=true;results();paint(0);return}
    if(!playback)return
    const editing=photo.active
    photo.close()
    reviewOver=true
    if(manual&&!editing)score.push({...begin,cue:'fade',t:origin+playback.elapsed})
    const recorded=clip?.end(),which=take
    clip=undefined
    playback.restore();playback=undefined;radio.stop()
    stage.film.reset();stage.heading=driver.heading;stage.car.reset();stage.armHeight=driver.pos.y
    results();paint(0)
    if(recorded){
      if(!cancel)byId('clip-status').textContent='Finishing clip…'
      button('save').disabled=!cancel
      void recorded.then(blob=>{
        if(cancel||take!==which)return
        if(download)URL.revokeObjectURL(download)
        download=URL.createObjectURL(blob)
        const link=byId('download') as HTMLAnchorElement
        link.href=download;link.download='DUSTLINE-'+game.mode+(blob.type.includes('mp4')?'.mp4':'.webm')
        link.hidden=false;byId('save').hidden=true
        byId('clip-status').textContent='Clip ready  /  '+(blob.size/1e6).toFixed(1)+' MB'
        link.click()
      }).catch(()=>{
        if(take===which&&!cancel)byId('clip-status').textContent='Clip encoding failed. Try again in Chrome.'
      }).finally(()=>button('save').disabled=false)
    }
    t=performance.now()
  }
  function activate(){
    if(menu.screen==='paused'){resume();return}
    if(menu.screen==='lobby'){if(!roomAction.hidden)roomAction.click();return}
    if(menu.screen==='replay'){skip();return}
    if(menu.screen==='result'&&room){
      if(!room.round){waiting(true);return}
      room.again();return
    }
    const retry=menu.screen==='result'&&game.sector>0&&game.state!=='delivered'
    beginRun(menu.screen==='title',true,retry)
  }
  function recover(){
    if(room){respawn=true;return}
    if(game.arena&&menu.screen==='driving'){
      if(!game.arena.recovery[0]){
        started=true;game.arena.recover(0)
        stage.heading=driver.heading;stage.film.reset()
      }
    }else beginRun(false)
  }
  button('start').onclick=activate;button('again').onclick=activate
  button('restart').onclick=()=>beginRun(false,true,menu.screen==='paused'&&game.sector>0)
  button('home').onclick=()=>home();button('hold').onclick=pause
  button('private').onclick=()=>connect()
  button('back').onclick=()=>home();button('rescue').onclick=recover
  button('skip').onclick=()=>skip()
  button('watch').onclick=()=>watch();button('save').onclick=()=>watch(true)
  button('picture').onclick=photograph;button('photo-close').onclick=()=>skip()
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey)return
    if(photo.active){
      if(e.code==='Escape'){e.preventDefault();skip();return}
      if(e.target instanceof HTMLInputElement&&e.code.startsWith('Arrow'))return
      if(e.code==='ArrowLeft'||e.code==='ArrowRight')e.preventDefault()
      photo.key(e.code);return
    }
    if(e.target instanceof HTMLInputElement)return
    const k=e.code,focused=e.target instanceof HTMLButtonElement
    if(focused&&(k==='Space'||k==='Enter'))return
    if(['Space','KeyW','KeyS','KeyA','KeyD','ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Enter'].includes(k))e.preventDefault()
    if(e.repeat)return
    if(k==='KeyF'){menu.fullscreen();return}
    if(k==='KeyM'){menu.sound();return}
    if(menu.screen==='replay'){
      if(['Escape','Space','Enter','KeyR'].includes(k)){
        skip()
        if(k==='KeyR'&&!room)beginRun(false)
      }
      return
    }
    if(k==='KeyV'){switchView();return}
    if(k==='KeyP'||k==='Escape'){
      if(menu.screen==='paused')resume()
      else if((menu.screen==='result'||menu.screen==='lobby')&&k==='Escape')home()
      else pause()
      return
    }
    if(menu.screen==='lobby'){if(k==='Enter')activate();return}
    if(k==='KeyW'||k==='ArrowUp'||boostKeys.includes(k))heldDrive.add(k)
    if(k==='KeyR'){
      if(menu.screen==='driving')recover()
      else if(menu.screen==='result'&&room)activate()
      else if(!room)beginRun(false)
      return
    }
    if(menu.screen!=='driving'){
      if(k==='Enter'){activate();return}
      if(menu.screen!=='title'||(k!=='KeyW'&&k!=='ArrowUp'))return
      beginRun(true)
    }
    keys.add(k)
  })
  window.addEventListener('keyup',e=>{keys.delete(e.code);heldDrive.delete(e.code)})
  for(const b of touchControls){
    const key=b.dataset.key!
    b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);keys.add(key);b.classList.add('held');e.preventDefault()}
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=()=>{keys.delete(key);b.classList.remove('held')}
  }
  let pointerId=-1
  function aimPointer(e:PointerEvent){
    cursor.set(2*clamp(e.clientX/innerWidth)-1,1-2*clamp(e.clientY/innerHeight));aimMoved=true
  }
  canvas.oncontextmenu=e=>e.preventDefault()
  canvas.onpointermove=e=>{
    if(menu.screen==='driving'&&(e.pointerType!=='touch'||pointerId===e.pointerId))aimPointer(e)
  }
  canvas.onpointerdown=e=>{
    if(menu.screen!=='driving')return
    if(e.button===2){rear=true;e.preventDefault();return}
    if(e.button!==0)return
    aimPointer(e);pointerId=e.pointerId;canvas.setPointerCapture(e.pointerId)
    firing=queued=true;e.preventDefault()
  }
  window.addEventListener('mouseup',e=>{if(e.button===2)rear=false;if(e.button===0)firing=false})
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(e.pointerId===pointerId){firing=false;pointerId=-1}
  }
  const resize=()=>{stage.resize();hud.resize();if(hasContext)paint(0)}
  window.addEventListener('resize',resize)
  const focusLost=()=>{heldDrive.clear();clear();if(room)room.drive(neutral);else pause()}
  window.addEventListener('blur',focusLost)
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){focusLost();if(clip)skip()}
    else t=performance.now()
  })
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();hasContext=false;pause()})
  canvas.addEventListener('webglcontextrestored',()=>location.reload())
  const down=(a:string,b:string)=>Number(keys.has(a)||keys.has(b))
  function input():Drive{
    return {throttle:down('KeyW','ArrowUp')-down('KeyS','ArrowDown'),steer:down('KeyD','ArrowRight')-down('KeyA','ArrowLeft'),
      brake:keys.has('Space'),digital:true,boost:boostHeld()}
  }
  const bumps:Partial<Record<Cue,number>>={boost:.23,perfect_land:.26,near_miss:.16,combo:.095,hit:.84,fire:.15}
  function signals(){
    reel.record(game)
    for(const e of game.signals){
      stage.effects.event(e,game);hud.event(e,game)
      if(e.actor!==1){
        const amount=bumps[e.cue]
        if(e.cue==='land')stage.touchdown(game,e.strength??.5)
        else if(e.cue==='bump')stage.bump(.64*(e.strength??.5))
        else if(amount)stage.bump(amount)
      }
      if(e.cue==='recover'&&e.strength===0){stage.heading=driver.heading;stage.film.reset()}
      const s=listen(game,e)
      radio.event(s)
      if(audit)score.push(s)
    }
    game.signals.length=0
  }
  const advance=(auto=-1,shoot=false)=>{
    if(game.state!=='running')return
    let drive=auto<0?input():navigator?navigator.drive():pursue(driver,auto)
    if(auto>=0&&boostHeld())drive={...drive,boost:true}
    if(drive.throttle||drive.boost||auto>=0||queued||shoot)started=true
    if(!started)return
    stage.throttle=drive.throttle
    const previousStop=game.hitstop
    game.step(drive)
    if(game.hitstop>previousStop&&!room&&!stage.film.reduced){
      stage.bump(.94)
      if(!manual)hitPause=.055
    }
    if(firing||queued||shoot){
      if(shoot){
        projected.copy(game.rival.pos);projected.y+=.51
        projected.project(stage.camera);cursor.set(projected.x,projected.y)
      }
      aim();game.fire(ray.ray);queued=false
    }
    stage.effects.tick(game);signals()
  }
  function online(dt:number){
    if(!room)return
    hud.ping=room.latency;hud.countdown=Math.max(0,(room.delay-performance.now())*.001)
    if(room.render(game,dt)){
      started=true;stage.effects.tick(game);signals()
    }
    const shoot=(firing||queued)&&!hud.countdown&&game.cooldown<=0&&game.elapsed-lastShot>.28
    if(shoot){aim();lastShot=game.elapsed}
    const drive=input()
    stage.throttle=drive.throttle
    room.drive(drive,shoot?ray.ray:undefined,respawn)
    respawn=queued=false
  }
  function frame(dt:number,n:number,route=-1,shoot=false){
    if(playback){
      if(photo.active)return
      const sounds=playback.advance(dt)
      const at=origin+playback.elapsed
      if(reviewCue){
        outcome.style.opacity=String(clamp((1.87-playback.elapsed)*3.3))
        outcome.hidden=playback.elapsed>=1.87
      }
      for(const e of sounds){
        const layer=listen(game,e)
        radio.event(layer)
        if(manual)score.push({...layer,t:at})
      }
      const sound=hear(game);sound.end=false;sound.t=at
      radio.frame(sound)
      if(manual)score.push(sound)
      paint(dt)
      byId('roll').style.transform='scaleX('+playback.elapsed/SECONDS+')'
      if(playback.complete)skip(false)
      return
    }
    if(menu.screen==='driving'||menu.screen==='paused'&&room){
      if(room)online(dt)
      else for(let i=0;i<n;i++)advance(route,shoot&&i===0)
      const f=hear(game)
      radio.frame(f)
      if(audit&&started)score.push(f)
      paint(dt)
      if(game.state!=='running'){
        clear();take=reel.finish()
        const auto=take&&!stage.film.reduced&&!(audit&&search.has('noReplay'))
        if(auto&&game.state==='delivered')victory()
        else if(auto&&(game.state==='won'||game.state==='lost'))watch(false,true)
        else results()
      }
    }else if((arrival||menu.screen==='result')&&game.state==='delivered'&&game.outro<3.2){
      for(let i=0;i<n;i++){game.settle();stage.effects.tick(game)}
      const f=hear(game);f.t+=game.outro;f.end=game.outro>1.72
      radio.frame(f)
      if(audit&&!reviewOver)score.push(f)
      paint(dt)
      if(arrival){
        outcome.style.opacity=String(clamp((1.74-game.outro)*4.7))
        if(game.outro>=1.74)watch(false,true)
      }
    }else if(menu.screen==='title'||menu.screen==='lobby')paint(dt)
  }
  function tick(now:number){
    requestAnimationFrame(tick)
    if(!hasContext||document.hidden)return
    const dt=Math.max(0,Math.min(.091,(now-t)/1000))
    if((menu.screen==='title'||menu.screen==='lobby')&&dt<1/32)return
    t=now
    if(menu.screen==='paused'&&!room)return
    if(menu.screen==='driving'&&game.elapsed>.5)stage.adjust(dt)
    // Consume the hit pause on the wall clock. The simulation's hitstop
    // flag counts down in fixed steps and would stretch itself at 0.22×.
    // Explicit loop(n) calls, replays and network clocks keep their cadence.
    const pauseTime=menu.screen==='driving'&&!room&&!stage.film.reduced?Math.min(dt,hitPause):0
    hitPause-=pauseTime
    const paced=dt-pauseTime*(1-.22)
    acc+=paced
    const n=Math.floor(acc/STEP)
    acc-=n*STEP
    frame(paced,n)
  }
  const id=invited()
  home(true)
  if(id){
    menu.choose('duel')
    lobby('Join duel','A friend is waiting in Dish Crater. Grab the cell, reach the blue gate and score three times. Pulse your rival to knock it loose.',
      'Join duel',()=>connect(id))
  }
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    byId('boot').classList.add('done')
    setTimeout(()=>{byId('boot').hidden=true},430)
    if(!manual)setTimeout(()=>{if(menu.screen==='title'||menu.screen==='lobby')stage.warmDeferred()},120)
  }))
  if(audit){
    const describe=(route=0)=>{
      const p=driver,r=game.rival
      const rival=projected.copy(r.pos);rival.y+=.48;rival.project(stage.camera)
      return {screen:menu.screen,mode:game.mode,sector:game.sector,route:game.route,state:game.state,elapsed:game.elapsed,charge:game.energy,
        boostCharge:game.boostCharge,boosting:game.boosting,combo:game.combo,styleScore:game.styleScore,
        cleanLandings:game.perfectLandings,nearMisses:game.nearMisses,splits:game.sectorSplits,hitstop:game.hitstop,
        points:game.arena?.points,carrier:game.arena?.carrier,gate:game.arena?.gateIndex,countdown:hud.countdown,latency:hud.ping,
        replay:playback?.angle,arrival,highlight:take?.action,recording:!!clip,rear:stage.rear,seat:stage.seated,
        hits:game.hits,shots:game.shots,airHits:game.airborneHits,air:p.air,travel:p.jumpDistance,flight:p.lastFlight,
        x:p.x,s:p.s,steer:p.steer,yaw:p.yaw,heading:p.heading,drift:p.drift,speed:p.speed,ground:p.ground,
        pilot:navigator?navigator.preview().steer:pursue(p,route).steer,line:line(p.s,route),
        target:r.active&&!game.hidden&&rival.z<1?[(1+rival.x)*innerWidth/2,(1-rival.y)*innerHeight/2]:null,
        visible:!game.hidden,lastFlight:game.longest,warning:game.warning,reticle:[(1+point.x)*innerWidth/2,(1-point.y)*innerHeight/2],stun:game.stun,
        width:canvas.width,height:canvas.height,throttle:down('KeyW','ArrowUp'),started,
        pulses:game.pulses.length,trail:stage.effects.dust.i,active:r.active}
    }
    Object.assign(window,{stage,driver,game,describe,score,radio,paintFrame:paint})
    if(manual)Object.assign(window,{snap:(s:number,r=0)=>{
      if(s<0)home()
      else beginRun(false,false)
      for(let i=0;i<14500&&driver.s<s&&game.state==='running';i++)advance(r)
      stage.heading=driver.heading;stage.armHeight=driver.pos.y;stage.camPitch=0;stage.airPull=driver.air>.4?1:0
      for(let i=0;i<9;i++)paint(.042)
      return [driver.x,driver.s,driver.air,game.hits,game.energy]
    },loop:(n=2,r=0,shoot=false)=>{
      frame(n*STEP,n,r,shoot)
      return [driver.s,game.state,game.hits,game.energy,game.elapsed]
    },mixAudio:async (duration:number)=>{
      const buf=await mixdown(score,duration)
      const raw=new Int16Array(buf.length*2)
      for(let j=0;j<2;j++){
        const channel=buf.getChannelData(j)
        for(let i=0;i<channel.length;i++)raw[i*2+j]=Math.round(clamp(channel[i],-1,1)*32767)
      }
      const bytes=new Uint8Array(raw.buffer)
      let result=''
      for(let i=0;i<bytes.length;i+=16384)result+=String.fromCharCode(...bytes.subarray(i,i+16384))
      return btoa(result)
    }})
  }
  if(!manual){t=performance.now();requestAnimationFrame(tick)}
}
main().catch(e=>{
  console.error(e)
  byId('boot-label').textContent='Unable to load DUSTLINE. Check WebGL 2 and hardware acceleration.'
  byId('retry-load').hidden=false
})
