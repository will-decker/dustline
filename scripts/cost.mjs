import {browserSession} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
const [base='http://127.0.0.1:5191/',folder='.cache/expansion',which='duel']=process.argv.slice(2)
const {page,browser}=await browserSession()
mkdirSync(folder,{recursive:true})
try{
 await page.goto(base+'?test&mode='+which)
 await page.waitForFunction(()=>window.describe&&document.querySelector('#boot').hidden,null,{timeout:35000})
 await page.locator('#start').click()
 const groups=await page.evaluate(()=>{
  const stage=window.stage
  const entries={},names=new Map()
  for(const b of stage.set.groups)names.set(b.mesh,b.far?'rocks':'grit')
  for(const {mesh} of stage.set.objects)names.set(mesh,'machinery')
  stage.car.root.traverse(m=>names.set(m,'rover'))
  stage.enemy.root.traverse(m=>names.set(m,'rival'))
  stage.scene.traverse(o=>{
    if(!o.isMesh)return
    const kind=names.get(o)||(o.material.uniforms?.nearSoil?'terrain':'other')
    const add=(field,geo=o.geometry)=>{
      const r=entries[kind]??=Object.create(null)
      r[field]=(r[field]||0)+(geo.index?.count??geo.attributes.position.count)/3*(o.isInstancedMesh?o.count:1)
      r[field+'Calls']=(r[field+'Calls']||0)+1
    }
    o.onBeforeRender=()=>add('drawn')
    o.onBeforeShadow=()=>add('shadow')
  })
  window.loop(2,0);return entries
 })
 writeFileSync(folder+'/cost.json',JSON.stringify(groups,null,2))
 console.log(groups)
}finally{await browser.close()}
