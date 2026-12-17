import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'

export async function browserSession(width = 1920, height = 1080, opts = {}) {
  const run = process.env.BROWSER_PATH || chromium.executablePath()
  const browser = await chromium.launch({
    ...(existsSync(run) ? {executablePath:run} : {channel:'chrome'}),
    headless:!process.env.WINDOW,
    args:['--enable-gpu', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
          '--disable-backgrounding-occluded-windows', '--disable-component-update',
          ...(process.platform==='darwin'?['--use-angle=metal']:[]),
          ...(opts.args || [])] })
  const context = await browser.newContext({ viewport:{width,height}, deviceScaleFactor:1 })
  const page = await context.newPage()
  const errors = []
  page.on('console', msg=>{
    if(msg.type()==='error') errors.push(msg.text())
    if(msg.type()!=='debug') console.log(msg.type(),msg.text().slice(0,1500))
  })
  page.on('pageerror',err=>{errors.push(err.message);console.error(err)})
  const gpu = await page.evaluate(()=>{
    const gl = document.createElement('canvas').getContext('webgl2',{powerPreference:'high-performance'})
    return [navigator.userAgent, gl && gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL)]
  })
  console.log(gpu)
  return {browser, context, page, errors,gpu}
}
