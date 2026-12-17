import { browserSession } from './browser.mjs'
const {browser,page,errors}=await browserSession(1440,810)
try {
 await page.goto('http://127.0.0.1:5188/?test&mode=quick&noReplay')
 await page.waitForFunction(()=>window.snap&&document.querySelector("#boot").hidden,{},{timeout:20000})
 const points=process.argv.slice(2).map(Number)
 for(const s of points.length?points:[-1,0,93,142,200,233,264,370]){
   console.log(await page.evaluate(x=>window.snap(x),s))
   await page.screenshot({path:'.cache/s'+s+'.jpg',quality:94})
 }
}finally {
 console.log('Errors:',errors.length)
 await browser.close()
}
