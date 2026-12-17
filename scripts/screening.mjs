// Rebuild the local film selector and chapter marks from the capture logs.
// Choose three saved photographs in checks/film/selection.json after review.
import {execFileSync} from 'node:child_process'
import {copyFileSync,readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {strict as assert} from 'node:assert'
const root='proof/expansion',ref=join(root,'checks/film'),still=join(root,'stills'),frames=join(root,'frames')
const read=file=>JSON.parse(readFileSync(join(ref,file+'.json'),'utf8'))
const data=read('selection')
for(const d of [still,frames])mkdirSync(d,{recursive:true})
function jpg(input,file,size){
  execFileSync('ffmpeg',['-loglevel','error','-y','-threads','2','-i',input,'-vf','scale='+size+':-2:flags=lanczos','-q:v','2','-frames:v','1',file])
}
const photos=[]
for(const [file,name,label,alt] of data.photos){
  const png=join(still,name+'.png')
  copyFileSync(file,png)
  jpg(png,join(still,name+'.jpg'),photos.length?1240:1960)
  photos.push([name,label,alt])
}
const films=[]
const reel=read('edit')
const cut=reel.sections.filter(s=>s.label).map(s=>[s.start,s.label])
const anchors=(mode,list)=>{
  const r=read('film-'+mode)
  return list.map(([label,marker,lead=0])=>{
    const start=typeof marker==='number'?marker:r.pictures[marker]/r.fps
    assert.ok(start>=0&&start<r.seconds,mode+' / '+marker)
    return [+Math.max(0,start-lead).toFixed(3),label]
  })
}
function add(id,label,title,text,scenes){
  const image='frames/'+id+'-poster.jpg',small='frames/'+id+'-preview.jpg'
  const path=id+'.mp4',file=join(root,path)
  const time=+execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',file])
  const spec=id==='replay'?'Live':'60 fps'
  for(const [t] of scenes)assert.ok(t<time)
  const pic=data.posters[id]
  jpg(pic,join(root,image),1920)
  jpg(pic,join(root,small),432)
  films.push({id,image,small,time,spec,path,label,title,text,scenes})
}
add('showreel','Highlights','DUSTLINE / Dish Crater',
  'A short cut of all three drives. Every shot comes from the browser game, including the slow-motion camera. Turn up the sound for the landings.',cut)
add('chase','Chase','The run to Relay 06',
  'A continuous 1,260-metre run with two checkpoints. Watch the interceptor take the high bank just before the last relay.',
  anchors('chase',[['Ridge','fork',.6],['Dish Crater','dish',1.34],['Crossover','last-jump',1.8],['Replay','impact',2.88]]))
add('cockpit','Cockpit','Inside Meridian 06',
  'The original sprint from the driver’s seat. Watch the wheel indicators on the dash as the tyres leave the surface. The suspension noise drops away in flight.',
  anchors('quick',[['Start',0],['First jump','airborne',1.8],['Touchdown','contact',.24],['Replay','impact',2.89]]))
add('duel','1 v 1 duel','First to three',
  'A complete duel against the AI. Intercept the loose cell, take it through the blue gate and watch the other side of the crater light up.',
  data.duel.map(([t,name])=>[t,name]))
add('replay','Saved replay','Air hit in slow motion',
  'A direct download from Save clip after a real-time duel. The game chooses the angle, drops the interface and records the sound with the picture.',
  [[0,'Play'],[2.35,'Slow motion'],[4.22,'Close pass']])
writeFileSync(join(root,'cuts.js'),'window.screening='+JSON.stringify({films,photos},null,2)+'\n')
const archived=(name,target)=>{
  const latest=join('.cache/expansion/compare',name)
  if(existsSync(latest))copyFileSync(latest,target)
  else assert.ok(existsSync(target),'Missing comparison '+name)
}
for(const station of [0,112,228,263,315])for(const build of ['before','fixed']){
  const file=build+'-'+station+'.png'
  archived(file,join(frames,file))
}
archived('comparison.json',join(root,'checks/camera/comparison.json'))
console.log('Ready',films.map(f=>[f.id,f.time]),photos.length,'stills')
