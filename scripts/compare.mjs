// Compare two real builds at the identical quick-run stations and camera lens.
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {pathToFileURL} from 'node:url'
import {browserSession} from './browser.mjs'

const [archive='../.backups/dustline-first-encounter-20261214.tgz',dir='.cache/expansion/compare']=process.argv.slice(2)
mkdirSync(dir,{recursive:true})
const old='.cache/expansion/first-playable.html'
writeFileSync(old,execFileSync('tar',['-xOf',archive,'DUSTLINE.html'],{maxBuffer:100e6}))
const {browser,page,errors,gpu}=await browserSession(1920,1080)
const frames=[],remote=[],locks=[]
page.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url())})
try{
 for(const [build,name] of [['before',old],['after','DUSTLINE.html']]){
   await page.goto(pathToFileURL(name).href+'?test&mode=quick&noReplay')
   await page.waitForFunction(()=>window.snap&&document.querySelector('#boot').hidden,null,{timeout:45000})
   for(const at of [0,112,228,263,315]){
     const details=await page.evaluate(at=>{
       const [x,s,air]=window.snap(at,0)
       const c=window.stage.camera
       const results=[x,s,air,c.fov,...c.position.toArray(),...c.quaternion.toArray()]
       return results.map(v=>+v.toFixed(5))
     },at)
     const [x,s,air,fov,...camera]=details
     frames.push({build,at,x,s,air,fov,camera})
     console.log(build,at,s,air,fov)
     await page.screenshot({path:dir+'/'+build+'-'+at+'.png'})
     if(build==='after'){
       const pose=frames.find(f=>f.build==='before'&&f.at===at)
       assert.equal(pose.x,x)
       assert.equal(pose.s,s)
       const locked=await page.evaluate(({camera,fov,at})=>{
          const c=window.stage.camera
          const update=c.updateProjectionMatrix
          // Only the review stills lock the lens. Both games play with their own camera.
          try{
            c.updateProjectionMatrix=function(){
               this.position.fromArray(camera)
               this.quaternion.fromArray(camera,3)
               this.fov=fov
               update.call(this)
               this.updateMatrixWorld(true)
            }
            window.snap(at,0)
            return [c.fov,...c.position.toArray(),...c.quaternion.toArray()].map(v=>+v.toFixed(5))
          }finally{c.updateProjectionMatrix=update}
       },pose)
       assert.deepEqual(locked,[pose.fov,...pose.camera])
       locks.push({at,locked})
       await page.screenshot({path:dir+'/fixed-'+at+'.png'})
     }
   }
   await page.goto('about:blank')
 }
 for(const before of frames.slice(0,5)){
   const after=frames.find(f=>f.build==='after'&&f.at===before.at)
   const diff=Math.hypot(before.x-after.x,before.s-after.s)
   console.log('Position difference (metres)',before.at,diff.toFixed(6))
   assert.ok(diff<.0001)
   assert.equal(after.air,before.air)
 }
 assert.deepEqual(errors,[])
 assert.deepEqual(remote,[])
}finally{
 writeFileSync(dir+'/comparison.json',JSON.stringify({gpu,frames,locks,remote,errors},null,2)+'\n')
 await browser.close()
}
