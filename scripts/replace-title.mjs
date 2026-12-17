// A separate 90-frame menu capture corrects the paint change while leaving all
// original driving packets and the entire sound mix untouched. Refuse a cut
// on anything but a random access picture or any packet or timestamp mismatch.
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,existsSync,renameSync,copyFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
const root='proof/expansion',out=root+'/checks/film',dir='.cache/expansion/opening/'
const source=root+'/masters/duel.mp4',newTitle=dir+'duel.mp4'
const frame=JSON.parse(readFileSync(out+'/film-duel.json','utf8'))
const prefix=JSON.parse(readFileSync(dir+'checks/intro-duel.json','utf8'))
assert.equal(existsSync(dir+'prior.mp4'),false,'This title correction has already been made')
for(const key of ['width','height','bundle','mode','style','fps','colour'])assert.equal(frame[key],prefix[key])
assert.deepEqual(prefix.errors,[])
assert.equal(prefix.frame,frame.events[0][0])
const time=String(prefix.frame/frame.fps)
const run=(...args)=>execFileSync('ffmpeg',['-v','error','-nostdin','-y',...args])
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const packets=(file,stream='v')=>JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams',stream,'-show_data_hash','sha256','-show_packets','-show_entries','packet=pts,dts,duration,flags,size,data_hash:stream=time_base,extradata_hash','-of','json',file],{maxBuffer:16e6}))
const original=packets(source),title=packets(newTitle)
assert.deepEqual(original.streams,title.streams)
assert.equal(original.packets.length,frame.frame)
assert.equal(title.packets.length,prefix.frame)
assert.ok(original.packets[prefix.frame].flags.startsWith('K'))
run('-ss',time,'-i',source,'-map','0:v:0','-c','copy',dir+'body.mp4')
writeFileSync(dir+'parts.txt',"file 'duel.mp4'\nduration "+time+"\nfile 'body.mp4'\n")
run('-f','concat','-safe','0','-auto_convert','0','-i',dir+'parts.txt','-i',source,
    '-map','0:v:0','-map','1:a:0','-c','copy','-movflags','+faststart',dir+'final.mp4')
const final=packets(dir+'final.mp4')
assert.deepEqual(final.streams,original.streams)
assert.equal(final.packets.length,frame.frame)
const body=original.packets.slice(prefix.frame)
for(const [i,p] of [...title.packets,...body].entries())assert.deepEqual(final.packets[i],p,'Video packet '+i)
const audio=packets(source,'a'),again=packets(dir+'final.mp4','a')
assert.equal(again.packets.length,audio.packets.length)
assert.deepEqual(again.streams,audio.streams)
for(const [i,p] of audio.packets.entries())assert.deepEqual(again.packets[i],p,'Audio packet '+i)
const report={prefix,source,changedTitleFrames:prefix.frame,matchedInputFrames:body.length,matchedAudioPackets:audio.packets.length,
  verification:'SHA-256 of each encoded packet, size, flags, duration, PTS, DTS and codec configuration. The replacement is confined to the menu.',
  hashes:{driving:hash(body),audio:hash(audio),menu:hash(title)}}
copyFileSync(root+'/masters/duel-title.png',dir+'prior.png')
renameSync(source,dir+'prior.mp4')
try{renameSync(dir+'final.mp4',source)}catch(e){renameSync(dir+'prior.mp4',source);throw e}
copyFileSync(dir+'duel-title.png',root+'/masters/duel-title.png')
writeFileSync(out+'/title.json',JSON.stringify(report,null,2)+'\n')
console.log('Replaced',prefix.frame,'menu pictures. Matched',body.length,'driving and',audio.packets.length,'audio packets.')

