import type {Stage} from './render/stage'
import type {Encounter} from './simulation/encounter'
import {clamp} from './simulation/course'
import {SECONDS,type Playback} from './reel'
import {filmTime} from './director'
import {byId} from './ui/menu'

const frames=SECONDS*60
const defaults=()=>({yaw:0,lift:0,zoom:1,follow:false})
const format=(n:number)=>String(n).padStart(2,'0')
const png=(canvas:HTMLCanvasElement)=>new Promise<Blob>((resolve,reject)=>{
  canvas.toBlob(blob=>blob?resolve(blob):reject(Error('PNG unavailable.')),'image/png')
})

// The editor only owns the replay camera and time cursor. Live play has no
// extra animation loop or render targets. Closing it restores the result.
export class Photo {
  private scrub=byId('frame-select') as HTMLInputElement
  private area=byId('orbit')
  private save=byId('save-photo') as HTMLButtonElement
  private dial=byId('frame-time')
  private label=byId('photo-note')
  private subject=byId('compose')
  private settings=defaults()
  private player?:Playback
  private game?:Encounter
  private drag?:{id:number;x:number;y:number}
  private redraw=0
  private start=0
  private busy=false
  get active(){return !!this.player}
  constructor(private stage:Stage,private paint:()=>void){
    this.scrub.max=String(frames)
    const orbit=this.area
    orbit.onpointerdown=e=>{
      if(!this.active||e.button!==0)return
      orbit.setPointerCapture(e.pointerId)
      this.drag={x:e.clientX,y:e.clientY,id:e.pointerId}
      orbit.classList.add('moving')
    }
    orbit.onpointerup=orbit.onpointercancel=orbit.onlostpointercapture=e=>{
      if(e.pointerId===this.drag?.id){this.drag=undefined;orbit.classList.remove('moving')}
    }
    orbit.onpointermove=e=>{
      const d=this.drag
      if(!d||e.pointerId!==d.id)return
      this.settings.yaw-=(e.clientX-d.x)/innerWidth*Math.PI*2
      this.settings.lift=clamp(this.settings.lift+(e.clientY-d.y)*2/innerHeight,-.38,1.36)
      d.x=e.clientX;d.y=e.clientY
      this.queue()
    }
    orbit.onwheel=e=>{
      if(!this.active)return
      e.preventDefault();this.zoom(e.deltaY>0?1.075:.93)
    }
    this.scrub.oninput=()=>this.queue()
    this.subject.onclick=()=>{this.settings.follow=!this.settings.follow;this.queue()}
    byId('compose-reset').onclick=()=>this.reset()
    byId('closer').onclick=()=>this.zoom(.897)
    byId('wider').onclick=()=>this.zoom(1/.897)
    this.save.onclick=()=>void this.export()
  }
  open(game:Encounter,player:Playback){
    this.player=player;this.game=game
    const t=player.take
    // Find the last frame with the pulse in flight. For a landing or
    // pickup the event itself gives a better opening frame.
    const event=t.peak-(/hit|turnover/i.test(t.action)?.047:0)
    let best=Infinity
    for(let i=0;i<=frames;i++){
      const err=Math.abs(filmTime(t.start,t.end,i/frames)-event)
      if(err<best){this.start=i;best=err}
    }
    document.body.classList.add('editing')
    byId('photo-controls').hidden=false
    this.reset()
  }
  close(){
    if(!this.player)return
    cancelAnimationFrame(this.redraw);this.redraw=0
    this.player=undefined;this.game=undefined;this.drag=undefined
    this.area.classList.remove('moving')
    document.body.classList.remove('editing')
    byId('photo-controls').hidden=true
  }
  private reset(){
    this.settings=defaults()
    this.scrub.value=String(this.start)
    this.label.textContent=''
    this.draw()
  }
  private zoom(ratio:number){
    this.settings.zoom=clamp(this.settings.zoom*ratio,.47,1.62)
    this.queue()
  }
  key(code:string){
    const s=this.settings
    if(code==='ArrowRight'||code==='ArrowLeft')this.scrub.stepUp(code==='ArrowRight'?1:-1)
    else if(code==='KeyA'||code==='KeyD')s.yaw+=code==='KeyA'?.08:-.08
    else if(code==='KeyW'||code==='KeyS')s.lift=clamp(s.lift+(code==='KeyW'?.05:-.05),-.38,1.36)
    else if(code==='Equal'||code==='Minus'){this.zoom(code==='Equal'?.91:1.1);return}
    else if(code==='KeyR'){this.reset();return}
    else return
    this.queue()
  }
  private queue(){
    this.label.textContent=''
    if(!this.redraw)this.redraw=requestAnimationFrame(()=>this.draw())
  }
  private draw(){
    if(this.redraw)cancelAnimationFrame(this.redraw)
    this.redraw=0
    const p=this.player
    if(!p)return
    const i=this.scrub.valueAsNumber
    p.angle.still=this.settings
    p.seek(i)
    this.dial.textContent='00:'+format(Math.floor(i/60))+':'+format(i%60)
    this.subject.setAttribute('aria-pressed',String(this.settings.follow))
    this.subject.textContent=this.settings.follow?'Rover':'Wide'
    this.scrub.style.setProperty('--pos',i/frames*100+'%')
    this.paint()
  }
  private async export(){
    const {player:p,game:g,stage:s}=this
    if(this.busy||!p||!g)return
    this.busy=this.save.disabled=true
    this.label.textContent='Rendering…'
    const index=this.scrub.value
    try{
      this.draw()
      const plate=s.photograph(g)
      const blob=await png(plate)
      const size=plate.width+' × '+plate.height
      plate.width=plate.height=1
      if(p!==this.player)return
      const link=document.createElement('a')
      const url=URL.createObjectURL(blob)
      link.download='DUSTLINE-'+g.mode+'-'+index.padStart(3,'0')+'.png'
      link.href=url
      link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),30000)
      this.label.textContent='PNG  /  '+size
    }catch{
      if(p===this.player)this.label.textContent='Could not render. Try a larger window.'
    }finally{
      this.busy=this.save.disabled=false
    }
  }
}
