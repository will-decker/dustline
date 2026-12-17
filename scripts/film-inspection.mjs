import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createReadStream,existsSync,statSync,writeFileSync,readFileSync} from 'node:fs'
import {join,basename} from 'node:path'
import {strict as assert} from 'node:assert'

const run=(exe,args)=>execFileSync(exe,args,{maxBuffer:160e6})
const dest='proof/expansion/checks/film'
for(const path of process.argv.slice(2)){
  const id=basename(path,'.mp4')
  const info=JSON.parse(run('ffprobe',['-v','error','-count_packets','-show_entries','stream=codec_name,width,height,avg_frame_rate,nb_read_packets,duration,channels,sample_rate:format=duration','-of','json',path]))
  const v=info.streams.find(s=>s.width),a=info.streams.find(s=>s.sample_rate)
  assert.equal(v.codec_name,'h264');assert.equal(a.codec_name,'aac')
  assert.equal(v.width,1920);assert.equal(v.height,1080)
  assert.equal(a.channels,2)
  assert.ok(Math.abs(Number(v.duration)-Number(a.duration))<.105)
  const filename=path.includes('masters/')?'master-'+id:id
  const mode=id==='cockpit'?'quick':id
  const data=join(dest,'film-'+mode+'.json')
  let session
  if(existsSync(data)&&!path.includes('checks/')){
    session=JSON.parse(readFileSync(data))
    assert.equal(Number(v.nb_read_packets),session.frame)
    assert.equal(session.steering,'digital')
    assert.equal(session.errors.length,0)
    assert.ok(session.inputs.some(e=>e[1]==='a')&&session.inputs.some(e=>e[1]==='d'))
    assert.ok(session.result.shots&&session.result.airHits+session.result.hits>0)
  }
  // The built-in recorder uses variable timing. A 1/60 null sink would
  // round distinct packets to the same tick. Preserve the source time base.
  const stamps=run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','packet=pts_time','-of','csv=p=0',path])
    .toString().trim().split('\n').map(s=>Number(s.split(',')[0])).sort((a,b)=>a-b)
  assert.equal(stamps.length,Number(v.nb_read_packets))
  const gaps=stamps.slice(1).map((s,i)=>(s-stamps[i])*1e3)
  assert.ok(gaps.every(gap=>gap>0))
  const timing={pictures:stamps.length,longestMs:+Math.max(...gaps).toFixed(2),over50ms:gaps.filter(gap=>gap>50).length}
  // Decode every picture and both audio channels. There is no external soundtrack.
  const audio=run('ffmpeg',['-v','error','-nostdin','-xerror','-threads','4','-i',path,'-map','0:v:0','-an','-fps_mode','passthrough','-enc_time_base','demux','-f','null','-',
    '-map','0:a:0','-vn','-ar','48000','-ac','2','-c:a','pcm_s16le','-f','s16le','pipe:1'])
  const samples=new Int16Array(audio.buffer,audio.byteOffset,audio.length/2)
  const db=x=>Math.round(2000*Math.log10(Math.max(1e-9,x)))/100
  let highest=0,peak=0,hard=0,l=0,r=0,stereo=0
  for(let i=0;i<samples.length;i+=2){
    const left=samples[i]/32768,right=samples[i+1]/32768
    const power=Math.max(Math.abs(left),Math.abs(right))
    if(power>peak){peak=power;highest=i/96000}
    if(power>=.9999)hard++
    l+=left**2;r+=right**2;stereo+=(left-right)**2
  }
  const level=(u,v)=>{
    let total=0,n=0
    for(let i=Math.round(96000*u);i<Math.min(samples.length,Math.round(96000*v));i++){
      total+=(samples[i]/32768)**2;n++
    }
    return db(Math.sqrt(total/Math.max(1,n)))
  }
  const track={peakDb:db(peak),peakAt:+highest.toFixed(4),clipped:hard,leftDb:db(Math.sqrt(2*l/samples.length)),
    rightDb:db(Math.sqrt(2*r/samples.length)),differenceDb:db(Math.sqrt(2*stereo/samples.length))}
  assert.ok(track.leftDb>-60&&track.rightDb>-60)
  const jumps=[]
  if(session)for(const [k,row] of session.timing.entries()){
    const air=row[6]
    if(air<1.25||k+1===session.timing.length||session.timing[k+1][6]>=air)continue
    const begin=row[0]/session.fps-air,end=session.timing[k+1][0]/session.fps
    jumps.push({start:+begin.toFixed(2),land:+end.toFixed(2),before:level(begin-.48,begin-.05),
      airborne:level(begin+.23,begin+.57),landing:level(end-.13,end+.2)})
  }
  const hash=createHash('sha256')
  for await(const b of createReadStream(path))hash.update(b)
  const report={path,decoded:true,bytes:statSync(path).size,sha256:hash.digest('hex'),...info,timing,track,jumps}
  writeFileSync(join(dest,filename+'.json'),JSON.stringify(report,null,2)+'\n')
  console.log(filename,report.bytes,info.format.duration,v.nb_read_packets,track.peakDb,track.leftDb,track.rightDb,hard)
}
