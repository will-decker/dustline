// Produce reasonably sized, seekable copies for the local review. Preserve
// the original picture clock and AAC. Keep all 60 fps masters separately.
import {execFileSync} from 'node:child_process'
import {statSync} from 'node:fs'
const out='proof/expansion'
const titles={quick:'Cockpit',chase:'Relay 06',duel:'First to three'}
for(const mode of process.argv.slice(2)){
  if(!titles[mode])throw Error('Expected quick, chase or duel')
  const source=out+'/masters/'+mode+'.mp4',target=out+'/'+(mode==='quick'?'cockpit':mode)+'.mp4'
  execFileSync('ffmpeg',['-v','error','-nostdin','-y','-threads','3','-i',source,'-map','0:v:0','-map','0:a:0',
    '-c:v','libx264','-threads','5','-preset','medium','-crf','20','-maxrate','25M','-bufsize','48M',
    '-pix_fmt','yuv420p','-profile:v','high','-level:v','4.2','-g','120',
    '-color_range','tv','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709',
    '-c:a','copy','-metadata','title=DUSTLINE · '+titles[mode],'-movflags','+faststart',target],{stdio:'inherit'})
  console.log(source,statSync(source).size,'->',target,statSync(target).size)
}
