// Decode the whole clip, then measure its actual AAC track, including the
// quieter interval with no wheel contact and the corresponding landing.
import {execFileSync} from 'node:child_process'
import {strict as assert} from 'node:assert'
import {readFile,stat,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'

const parse=(bin,args,options={})=>execFileSync(bin,args,{maxBuffer:20*1024*1024,...options})
const requested=process.argv.slice(2)
for(const route of requested.length?requested:['ridge','basin']){
  const clip='proof/'+route+'.mp4'
  const record=JSON.parse(await readFile('proof/checks/capture-'+route+'.json','utf8'))
  const streams=JSON.parse(parse('ffprobe',['-v','error','-show_entries','stream=codec_type,codec_name,start_time,duration,r_frame_rate,channels,sample_rate,nb_frames,width,height','-of','json',clip])).streams
  const [v,a]=streams
  assert.equal(v.codec_name,'h264')
  assert.equal(a.codec_name,'aac')
  assert.equal(a.channels,2)
  assert.equal(+a.sample_rate,48000)
  assert.equal(+v.start_time,0)
  assert.equal(+a.start_time,0)
  assert.equal(+v.nb_frames,record.count)
  assert.equal(v.width,record.width)
  assert.equal(v.height,record.height)
  assert.equal(v.r_frame_rate,record.fps+'/1')
  assert.ok(Math.abs(+v.duration- +a.duration)<1/record.fps)
  assert.ok(Math.abs(+v.duration-record.seconds)<.001)
  assert.equal(record.result.state,'delivered')
  assert.equal(record.result.route,route)
  assert.deepEqual(record.errors,[])
  const pcm=parse('ffmpeg',['-v','error','-xerror','-i',clip,'-map','0:v:0','-f','null','-','-map','0:a:0','-f','f32le','-ar','48000','-ac','2','pipe:1'])
  const signal=new Float32Array(pcm.buffer,pcm.byteOffset,pcm.length/4)
  assert.ok(Math.abs(signal.length/96000-record.seconds)<.03)
  const db=v=>Number((20*Math.log10(Math.max(v,1e-6))).toFixed(2))
  let peak=0
  for(const sample of signal)peak=Math.max(peak,Math.abs(sample))
  assert.ok(peak<1&&peak>.05)
  function rms(t0,t1){
    const f=Math.round(t0*96000),t=Math.round(t1*96000)
    let total=0
    for(let i=f;i<t;i++)total+=signal[i]*signal[i]
    return db(Math.sqrt(total/(t-f)))
  }
  const levels={cruise:rms(5,7)}
  if(route==='ridge'){
    const touch=record.stills.touchdown/record.fps
    levels.glide=rms(touch-.82,touch-.07)
    levels.landing=rms(touch,touch+.43)
    assert.ok(levels.landing>levels.glide+3)
  }else levels.basin=rms(14,16)
  const digest=createHash('sha256')
  for await (const block of createReadStream(clip))digest.update(block)
  const report={clip,bytes:(await stat(clip)).size,sha256:digest.digest('hex'),decoded:true,streams,peakDbFS:db(peak),rmsDbFS:levels}
  console.log(clip,v.nb_frames,'frames, peak',report.peakDbFS,'dBFS, RMS',levels)
  await writeFile('proof/checks/media-'+route+'.json',JSON.stringify(report,null,2)+'\n')
}
