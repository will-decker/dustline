import type { Radio } from '../audio'
import type { Encounter,Result } from '../simulation/encounter'
import type {Mode} from '../simulation/course'
import {choices,paint,paintIndex} from '../palette'
import { chrono } from './hud'
export type Screen='title'|'lobby'|'driving'|'paused'|'result'|'replay'
export const byId=(id:string)=>document.getElementById(id)!
const button=(id:string)=>byId(id) as HTMLButtonElement
const messages:Record<Result,[string,string]> = {
  won:['Duel won','You secured three deliveries.'],
  lost:['Duel lost','Hit the rival to knock the cell loose.'],
  running:['Run paused','Take the low left bend for cover, or the right crest for a steadier shot in the air.'],
  delivered:['Relay online','Power restored.'],
  discharged:['Cell depleted','Pulse the interceptor to delay its next hit, or take the low bend on the left for cover.'],
  rollover:['Rover overturned','Straighten up before takeoff. Once the wheels lift, your landing line is set.'],
  missed:['Gate missed','Follow the last left bend and drive between the two blue relay lights.'],
  outside:['Off course','Stay between the survey poles. Watch for the fork before the ridge.'],
}
const arrow='<svg aria-hidden="true"><use href="#arrow"/></svg>'
export class Menu{
  screen:Screen='title'
  mode:Mode='chase'
  changed=()=>{}
  selected=()=>{}
  choose(mode:Mode){
    this.mode=mode==='private'?'duel':mode
    for(const tab of document.querySelectorAll<HTMLButtonElement>('[data-mode]')){
      tab.setAttribute('aria-pressed',String(tab.dataset.mode===this.mode))
    }
    const duel=this.mode==='duel',full=this.mode==='chase'
    byId('objective').innerHTML=duel?'Pulse to knock the cell loose. <strong>First to three</strong> at the blue gate wins.':
      full?'Carry the last power cell across <strong>Dish Crater</strong>. Outrun the interceptor for 1,260 metres.':
      'Take the ridge or slip through the basin. Reach <strong>Relay 06</strong> in one 420-metre sprint.'
    byId('start').innerHTML=(duel?'Duel AI':full?'Start chase':'Start run')+arrow
    byId('private').hidden=!duel
    if(!this.touch)byId('r-label').textContent=duel?'Recover':'Restart'
  }
  constructor(public radio:Radio,public touch:boolean){
    paint()
    const select=(n:number)=>{
      paint(n)
      for(const [j,swatch] of [...byId('paint').querySelectorAll('button')].entries()){
        swatch.setAttribute('aria-pressed',String(n===j))
      }
      this.changed()
    }
    for(const [j,choice] of choices.entries()){
      const swatch=document.createElement('button')
      swatch.title=choice.name;swatch.setAttribute('aria-label',choice.name)
      swatch.style.setProperty('--swatch',choice.ui)
      swatch.onclick=()=>{select(j);swatch.blur()}
      byId('paint').appendChild(swatch)
    }
    select(paintIndex)
    for(const tab of document.querySelectorAll<HTMLButtonElement>('[data-mode]')){
      tab.onclick=()=>{const next=tab.dataset.mode as Mode
        if(next!==this.mode){this.choose(next);this.selected()}
        tab.blur()}
    }
    if(touch)byId('legend').innerText='Hold Drive or Boost  •  Steer with the arrows  •  Tap a target to pulse'
    if(!document.fullscreenEnabled)byId('fullscreen').hidden=true
    document.addEventListener('fullscreenchange',()=>{
      this.icon('fullscreen',document.fullscreenElement?'shrink':'expand',document.fullscreenElement?'Exit fullscreen':'Fullscreen','F')
    })
    button('fullscreen').onclick=()=>this.fullscreen()
    button('sound').onclick=()=>this.sound()
  }
  private icon(id:string,href:string,label:string,key:string){
    const b=button(id)
    b.title=label+' ('+key+')';b.setAttribute('aria-label',label)
    b.querySelector('use')!.setAttribute('href','#'+href)
  }
  fullscreen(){
    if(!document.fullscreenEnabled)return
    const action=document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
    action.catch(()=>{byId('fullscreen').hidden=true})
    button('fullscreen').blur()
  }
  sound(){
    const radio=this.radio
    if(!radio.muted){radio.stop();radio.muted=true}
    else {radio.muted=false;if(this.screen==='driving'||this.screen==='replay')radio.start()}
    this.icon('sound',radio.muted?'silent':'speaker',radio.muted?'Unmute':'Mute','M')
    button('sound').blur()
  }
  show(screen:Screen,g:Encounter,highlight=false){
    this.screen=screen
    document.body.dataset.screen=screen
    const active=screen==='driving',title=screen==='title',pause=screen==='paused',a=g.arena,online=g.mode==='private'
    byId('ui').hidden=false;byId('title').hidden=!title;byId('lobby').hidden=screen!=='lobby'
    byId('interrupt').hidden=!(pause||screen==='result')
    byId('touch').hidden=!active||!this.touch;byId('replay').hidden=screen!=='replay'
    byId('hud').hidden=!active
    byId('rescue').hidden=!a
    byId('boost').hidden=online
    this.icon('hold','pause',online?'Duel menu':'Pause','Esc')
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
    if(!pause&&screen!=='result')return
    const success=g.state==='delivered'||g.state==='won'
    const tag=a?(online?'Private duel':'Dish Crater'):(g.mode==='quick'?'Relay 06':'Chase   /   Sector 0'+(1+g.sector))
    byId('state-tag').textContent=pause?tag:tag+(a?'   /   Final score':success?'   /   Delivered':'   /   Signal lost')
    byId('state-title').textContent=pause&&a?(online?'Live duel':'Duel paused'):messages[g.state][0]
    const route=g.route==='basin'?'Low basin':g.route==='ridge'?'High ridge':'Approach'
    const advice=byId('advice')
    if(a){
      advice.textContent=pause?(online?'The duel is still running. Return to the crater or leave the room.':
        'Drive through the cell, then reach the blue gate. Pulse the carrier to knock it loose. Hold Q to look back.'):
        g.state==='won'?(g.airborneHits?'Air hit confirmed. Three cells delivered.':'You made the third delivery.'):'A pulse knocks the cell loose when the shield expires. Try braking into the turn.'
    }else if(pause&&g.sector>0){
      advice.textContent='Use the paired chevrons to line up a jump. Hold Q to check behind you.'
    }else if(success){
      advice.textContent=g.shots===0?'Clean escape. You delivered the cell without firing.':g.airborneHits>0?'Air hit confirmed. Power restored to Relay 06.':'Power restored to Relay 06.'
    }else advice.textContent=messages[g.state][1]
    const stats=byId('stats')
    stats.replaceChildren()
    const pairs=a?[['Score',a.points.join(' – ')],['Time',chrono(g.elapsed)],['Hits',g.hits+' / '+g.shots],['Air hits',String(g.airborneHits)]]:
      [['Time',chrono(g.elapsed)],['Cell',g.energy+'%'],[pause?'Route':'Airtime',pause?route:g.longest.toFixed(2)+' s'],['Hits',g.hits+' / '+g.shots]]
    // Only solo runs carry skill counters. Compare completed sector
    // durations here, not cumulative checkpoint timestamps.
    if(!pause&&!online){
      const best=g.sectorTimes.length?chrono(Math.min(...g.sectorTimes)):'—'
      pairs.push(['Style',g.styleScore.toLocaleString('en-US')],['Clean landings',String(g.perfectLandings)],
        ['Near misses',String(g.nearMisses)],a?['Airtime',g.longest.toFixed(2)+' s']:['Best split',best])
    }
    for(const [title,value] of pairs){
      const pair=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd')
      dt.textContent=title;dd.textContent=value;pair.append(dt,dd);stats.append(pair)
    }
    const retry=g.sector>0&&!success
    byId('again').innerHTML=(pause?'Resume':a?'Rematch':retry?'Retry sector':'Run again')+arrow
    button('again').disabled=false
    byId('home').textContent=online?'Leave room':'Main menu'
    byId('restart').hidden=online||(!pause&&!retry)
    byId('restart').textContent=pause&&retry?'Retry sector':'Restart'
    byId('film-actions').hidden=pause||!highlight
    byId('clip-status').textContent=''
    byId('download').hidden=true
    byId('save').hidden=typeof MediaRecorder==='undefined'||!HTMLCanvasElement.prototype.captureStream
  }
}
