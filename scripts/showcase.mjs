// Build the small, portable player handoff, separate from the server edition.
// Only copy the game, a direct cut of its footage, three public photo exports,
// credits and short player controls. Do not include QA data or private invites.
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {mkdtemp,mkdir,readFile,writeFile,rename,rm,cp,copyFile,stat,readdir} from 'node:fs/promises'
const gallery='proof/expansion'
const {photos}=JSON.parse(await readFile(gallery+'/checks/film/selection.json','utf8'))
const dir=await mkdtemp(join(tmpdir(),'dustline-share-')),dest=join(dir,'DUSTLINE')
const target=resolve('DUSTLINE-showcase.zip')
const guide=`DUSTLINE   /   DISH CRATER

The relay has gone dark. Get the last power cell across the crater.

Unzip the folder, open DUSTLINE.html in a desktop browser with hardware
acceleration and press W. A mouse and headphones help. Play offline.
DUSTLINE.mp4 is a short cut of the three drives. The photos were taken
inside the game using Photo mode.

WHAT TO TRY

Chase        Take the right crest at speed. Line up before the jump.
             In the air your aim steadies, but you cannot steer.
             The first two blue gates recharge the cell and save a retry.
             At the dish, slow to about 44 km/h to take the right trench,
             or stay high at full speed.

Quick run    One jump and one relay. Try to get there without firing.

1 v 1 duel   Grab the loose cell and carry it through the blue gate.
             The lit gate switches ends after each delivery.
             A pulse knocks the cell loose and slows the other rover.
             Wait for the shield to fade. First to three wins.
             This file includes the AI opponent. For a match with
             another person both players need the room server edition.

CONTROLS

W A S D      Accelerate, turn, brake and reverse. Arrows work too.
Space        Slide brake
Mouse        Aim. Left click or hold to pulse.
Q            Look behind. Holding the right mouse button also works.
V            Switch between chase camera and cockpit
R            Restart a run or recover in a duel. Recovery drops the cell.
Esc or P     Pause
M / F        Sound / fullscreen

Choose a paint finish on the title screen. On the result screen, open
Photo to scrub your best moment. Drag to orbit, scroll to zoom and choose
Save PNG. Save clip records the replay in browsers that support capture.
The files stay on your computer.

See the credits folder for source information and licenses.
`
const hash=b=>createHash('sha256').update(b).digest('hex')
const kit={zip:'DUSTLINE-showcase.zip',files:[]}
try{
  assert.equal(photos.length,3)
  await mkdir(join(dest,'Photos'),{recursive:true})
  await writeFile(join(dest,'PLAY.txt'),guide)
  await copyFile('DUSTLINE.html',join(dest,'DUSTLINE.html'))
  await copyFile(gallery+'/showreel.mp4',join(dest,'DUSTLINE.mp4'))
  await cp('public/credits',join(dest,'credits'),{recursive:true})
  for(const [index,[source,name]] of photos.entries()){
    assert.match(name,/^[a-zA-Z0-9-]+$/)
    const contents=await readFile(source)
    assert.equal(contents.readUInt32BE(16),3840)
    assert.equal(contents.readUInt32BE(20),2160)
    await writeFile(join(dest,'Photos','0'+(index+1)+'-'+name+'.png'),contents)
  }
  const zip=join(dir,'ready.zip')
  execFileSync('zip',['-qXr',zip,'DUSTLINE'],{cwd:dir})
  execFileSync('unzip',['-tq',zip])
  const filenames=execFileSync('unzip',['-Z1',zip],{encoding:'utf8'}).trim().split('\n')
  for(const path of filenames){
    if(path.endsWith('/'))continue
    assert.ok(/^DUSTLINE\/(?:Photos\/|credits\/)?[A-Za-z0-9.-]+$/.test(path),path)
    const input=await readFile(join(dir,path)),data=execFileSync('unzip',['-p',zip,path],{maxBuffer:256e6})
    assert.ok(data.equals(input),path)
    assert.ok(!data.includes('/Users/' + process.env.USER + '/'),path)
    kit.files.push({path,size:data.length,sha256:hash(data)})
  }
  assert.equal(kit.files.length,6+(await readdir('public/credits')).length)
  kit.size=(await stat(zip)).size
  kit.sha256=hash(await readFile(zip))
  await rename(zip,target)
  await writeFile(gallery+'/checks/showcase.json',JSON.stringify(kit,null,2)+'\n')
  console.log(kit.zip,kit.size,kit.files.length,kit.sha256)
}finally{
  await rm(dir,{recursive:true,force:true})
}
