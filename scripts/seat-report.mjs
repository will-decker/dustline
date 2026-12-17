// Compare matched airborne camera samples at 20 Hz, across the full first jump.
import {readFileSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {execFileSync} from 'node:child_process'
const path='proof/expansion/checks/camera'
const input=side=>JSON.parse(readFileSync(path+'/'+side+'-seat/views.json','utf8'))
const a=input('before'),b=input('after')
for(const side of [a,b]){
  assert.equal(side.retarget,true)
  assert.deepEqual(side.errors,[])
  assert.equal(side.result.hits,3)
}
const air=pass=>pass.rows.filter(([frame,s,floating])=>floating&&s>207&&s<270)
const same=pass=>air(pass).map(([number,at])=>[number,at])
assert.deepEqual(same(a),same(b))
const score=pass=>{
  const rows=air(pass)
  const hit=rows.findIndex(t=>t[5]===2)
  const view=rows.map(t=>t[3][0])
  assert.ok(hit>=1)
  return {
    n:rows.length,centreInView:view.filter(v=>v.inFrame).length,
    coveredCentre:view.filter(v=>v.overlap).length,
    thirdCovered:view.filter(v=>v.lost>=5).length,
    probesCovered:view.reduce((s,v)=>s+v.lost,0),
    totalProbes:view.length*15,
    preHit:{frame:rows[hit-1][0],...view[hit-1]},
    hit:{frame:rows[hit][0],...view[hit]},
    finalSample:{frame:rows.at(-1)[0],...view.at(-1)}
  }
}
const before=score(a),after=score(b)
assert.ok(before.thirdCovered>after.thirdCovered)
assert.equal(after.preHit.overlap,false)
assert.equal(after.hit.overlap,false)
assert.equal(after.finalSample.overlap,false)
const result={
  method:'Same steering, speed, shot timing and hit count. Pointer follows the other rover through each lens. 15 sample points in a rectangle around the pilot are checked against an approximation of the visible posts and mirrors. This is not a pixel count.',
  hz:20,before,after
}
writeFileSync(path+'/seat.json',JSON.stringify(result,null,2)+'\n')
const refs=[1006,1070].flatMap(t=>['before','after'].flatMap(side=>['-i',path+'/'+side+'-seat/'+t+'-0.jpg']))
execFileSync('ffmpeg',['-v','error','-y',...refs,'-filter_complex',
 '[0:v][1:v]hstack[a];[2:v][3:v]hstack[b];[a][b]vstack','-q:v','2','-frames:v','1',path+'/sightlines.jpg'])
console.log(result)
