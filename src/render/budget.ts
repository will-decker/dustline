// Only react to sustained frame loss during live play. Loading, a tab change,
// the 30 Hz title screen and frame-stepped captures are excluded.
export class FrameBudget {
  private slow=0
  private frames=0
  private level=0
  get scale(){return [1,.83,.68][this.level]}
  observe(dt:number){
    if(this.level===2||dt<=0||dt>.35)return false
    this.frames++
    if(dt>(this.level===0?.024:.031))this.slow++
    if(this.frames<92)return false
    const reduce=this.slow>35
    this.frames=0;this.slow=0
    if(reduce)this.level++
    return reduce
  }
}
