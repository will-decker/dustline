// A frame-based cut, all pictures and sound come from the three game films.
// Example: node scripts/showreel.mjs proof/expansion proof/expansion/checks/film/cut.json
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {strict as assert} from 'node:assert'
const [out='proof/expansion',sheet=join(out,'checks/film/cut.json'),rate='12M']=process.argv.slice(2)
const load=f=>JSON.parse(readFileSync(f,'utf8'))
const steps=load(sheet)
const sources=[],graph=[],fps=60,overlap=.055
let frame=0
const sections=steps.map(([mode,anchor,offset,n,label],i)=>{
  const clip=join(out,'masters',mode+'.mp4')
  const {pictures,frame:length,fps:f,width,height}=load(join(out,'checks/film/film-'+mode+'.json'))
  assert.equal(f,fps);assert.deepEqual([width,height],[1920,1080])
  const source=(typeof anchor==='string'?pictures[anchor]:anchor)+offset
  assert.ok(Number.isInteger(source)&&source>=0&&n+source<=length,mode+'/'+anchor+' out of range')
  const span=n/fps+(i<steps.length-1?overlap:0)
  sources.push('-threads','2','-ss',(source/fps).toFixed(8),'-t',(span+.12).toFixed(8),'-i',clip)
  graph.push('['+i+':v]trim=end_frame='+n+',settb=1/60,setpts=N[v'+i+']')
  graph.push('['+i+':a]aresample=48000,apad,atrim=duration='+span.toFixed(8)+',asetpts=N/SR/TB[a'+i+']')
  const section={mode,label,sourceFrame:source,outputFrame:frame,start:+(frame/fps).toFixed(6),frames:n}
  frame+=n
  return section
})
graph.push(steps.map((_,i)=>'[v'+i+']').join('')+'concat=n='+steps.length+':v=1:a=0,settb=1/60,setpts=N,fps=60:eof_action=pass,fade=out:nb_frames=12:start_frame='+(frame-12)+'[film]')
let audio='[a0]'
for(let i=1;i<steps.length;i++){
  const mixed='[mix'+i+']'
  graph.push(audio+'[a'+i+']acrossfade=d='+overlap+':c1=qsin:c2=qsin'+mixed)
  audio=mixed
}
graph.push(audio+'afade=t=in:d=0.028,afade=t=out:st='+(frame/fps-.28).toFixed(6)+':d=0.26,atrim=end_sample='+frame*800+'[sound]')
const run=args=>execFileSync('ffmpeg',['-v','error','-nostdin','-y',...args],{stdio:'inherit'})
const master=join(out,'masters/showreel.mp4'),dest=join(out,'showreel.mp4')
const fmt=['-c:v','libx264','-threads','5','-preset','medium','-pix_fmt','yuv420p','-profile:v','high','-level:v','4.2',
  '-color_range','tv','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-g','120']
const meta=['-metadata','title=DUSTLINE · Dish Crater','-movflags','+faststart']
run([...sources,'-filter_complex_threads','3','-filter_complex',graph.join(';'),'-map','[film]','-map','[sound]',...fmt,'-crf','15','-c:a','aac','-b:a','224k',...meta,master])
console.log('Reel master',frame,'frames',statSync(master).size,'bytes')
const compact=['-threads','3','-i',master,...fmt,'-b:v',rate,'-maxrate','19M','-bufsize','28M','-passlogfile','.cache/expansion/reel-pass']
run([...compact,'-pass','1','-an','-f','null','-'])
run([...compact,'-pass','2','-c:a','copy',...meta,dest])
const verify=name=>{
  const data=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,nb_frames,duration,width,height,r_frame_rate','-of','json',name]))
  const v=data.streams.find(s=>s.codec_name==='h264'),a=data.streams.find(s=>s.codec_name==='aac')
  assert.equal(+v.nb_frames,frame)
  assert.ok(Math.abs(a.duration-frame/fps)<.055)
  return {file:name,size:statSync(name).size,...data}
}
const report={fps,frame,seconds:frame/fps,sections,media:[verify(master),verify(dest)]}
writeFileSync(join(out,'checks/film/edit.json'),JSON.stringify(report,null,2)+'\n')
console.log('Compact',frame/fps,'seconds',report.media[1].size,'bytes')
