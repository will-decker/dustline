// Verify the finished local handoff after recording, editing and browser QA.
import {readFileSync,statSync,writeFileSync,existsSync,createReadStream} from 'node:fs'
import {dirname,join,relative} from 'node:path'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
const out='proof/expansion',checks=join(out,'checks')
const read=file=>readFileSync(file,'utf8')
const report=file=>JSON.parse(read(join(checks,file+'.json')))
const digest=async path=>{
  const hash=createHash('sha256')
  for await(const block of createReadStream(path))hash.update(block)
  return hash.digest('hex')
}
const present=new Set()
function check(file){
  assert.ok(existsSync(file),'Missing '+file)
  assert.ok(statSync(file).isDirectory()||statSync(file).size>0,'Empty '+file)
  present.add(relative('.',file))
}
function linked(file,target){
  const name=decodeURIComponent(target.split(/[?#]/)[0])
  if(!name||/^(?:https?:|data:|mailto:)/.test(name))return
  check(join(dirname(file),name))
}
for(const file of ['README.md','art/README.md','server/PLAY.md',out+'/PLAYTEST.md']){
  for(const m of read(file).matchAll(/\]\(([^)]+)\)/g))linked(file,m[1])
}
for(const file of [out+'/index.html',out+'/screen.css']){
  for(const m of read(file).matchAll(/(?:(?:src|href)="|url\()([^"()]+)(?:"|\))/g))linked(file,m[1])
}
const data=JSON.parse(read(join(out,'cuts.js')).replace(/^window\.screening=/,''))
const paints=JSON.parse(read(join(out,'paint.js')).replace(/^window\.paints=/,''))
assert.equal(data.films.length,5)
assert.equal(data.photos.length,3)
assert.equal(paints.length,4)
for(const {file} of paints)check(join(out,file))
for(const [id] of data.photos)for(const ext of ['jpg','png'])check(join(out,'stills',id+'.'+ext))
const media=[]
for(const film of data.films){
  const info=report('film/'+film.id)
  for(const f of [film.path,film.small,film.image])check(join(out,f))
  assert.equal(statSync(info.path).size,info.bytes)
  assert.equal(info.decoded,true)
  if(film.id!=='replay')assert.equal(info.track.clipped,0)
  assert.equal(await digest(join(out,film.path)),info.sha256)
  assert.ok(report('review/review').films.some(r=>r.data[0]===film.path))
  assert.ok(film.scenes.length>=2)
  assert.ok(film.scenes.every(([s])=>s>=0&&s<film.time))
  if(film.id!=='replay'){
    const source=report('film/master-'+(film.id==='cockpit'?'quick':film.id))
    assert.equal(info.timing.pictures,source.timing.pictures)
    assert.equal(info.timing.over50ms,0)
    assert.ok(Math.abs(info.format.duration-source.format.duration)<.04)
  }
  media.push({file:info.path,bytes:info.bytes,frames:info.timing.pictures,seconds:film.time})
}
for(const at of [0,112,228,263,315])for(const key of ['before','fixed'])check(join(out,'frames',key+'-'+at+'.png'))
const pass=['browser/ui','menus/ui','solo/ui','scale/scale','photos/photo-check','review/review','head-to-head/two-browsers','network/two-browsers','webkit/webkit']
for(const id of pass){
  const results=report(id)
  assert.ok(results.passed||results.pass,id)
  assert.deepEqual(results.errors,[])
}
const wk=report('webkit/webkit')
assert.ok(wk.offlineDocument&&wk.validImageSizes&&wk.result.playedReplay)
assert.deepEqual(wk.requests,[])
assert.deepEqual(wk.frames.map(item=>item.tag),['jump','seat','landing'])
const artifacts={}
for(const row of read(checks+'/release.sha256').trim().split('\n')){
  const [hash,file]=row.trim().split(/\s+/)
  const bytes=readFileSync(file)
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hash)
  artifacts[file]=bytes.length
}
const drive=report('quick/packed')
assert.ok(drive.url.startsWith('file:///')&&drive.url.endsWith('/DUSTLINE/DUSTLINE.html'))
assert.ok(drive.advice.includes('without firing')&&drive.audio.includes('running'))
assert.deepEqual([...drive.errors,...drive.failed,...drive.remote],[])
const kit=report('showcase')
assert.equal(await digest(kit.zip),kit.sha256)
artifacts[kit.zip]=kit.size
const selections=report('film/selection')
for(const [i,[file,name]] of selections.photos.entries()){
  const hash=await digest(file)
  assert.equal(await digest(join(out,'stills',name+'.png')),hash)
  assert.equal(kit.files.find(r=>r.path==='DUSTLINE/Photos/0'+(i+1)+'-'+name+'.png').sha256,hash)
}
assert.equal(kit.files.find(r=>r.path==='DUSTLINE/DUSTLINE.html').sha256,await digest('DUSTLINE.html'))
assert.equal(kit.files.find(r=>r.path==='DUSTLINE/DUSTLINE.mp4').sha256,report('film/showreel').sha256)
assert.equal(report('film/replay').sha256,report('film/duel-2-DUSTLINE-duel').sha256)
const intro=report('film/title')
assert.equal(intro.matchedInputFrames+intro.changedTitleFrames,report('film/film-duel').frame)
const between=JSON.parse(read(out+'/masters/takes/portraits/rewind.json'))
assert.ok(between.samples>=390&&between.maxPositionError<=.001)
const m=report('film/edit')
assert.ok(m.sections.every(s=>s.frames>0&&s.sourceFrame>=0))
assert.equal(m.sections.reduce((n,s)=>n+s.frames,0),m.frame)
assert.equal(m.frame,report('film/showreel').timing.pictures)
assert.ok(read(checks+'/tests.txt').includes('# fail 0'))
const verdict={artifacts,media,playback:pass,localTargets:present.size}
writeFileSync(join(checks,'handoff.json'),JSON.stringify(verdict,null,2)+'\n')
console.log(verdict)
