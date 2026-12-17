// macOS smoke test for the single-file edition. Uses a nonpersistent WKWebView.
// swiftc -swift-version 5 scripts/webkit-check.swift -o .cache/webkit-check
// .cache/webkit-check DUSTLINE.html .cache/checks/webkit
import AppKit
import WebKit
import Foundation

guard CommandLine.arguments.count == 3 else { exit(2) }
let file = URL(fileURLWithPath:CommandLine.arguments[1]).standardizedFileURL
let out = URL(fileURLWithPath:CommandLine.arguments[2], isDirectory:true)
try FileManager.default.createDirectory(at:out,withIntermediateDirectories:true)

let program = NSApplication.shared
program.setActivationPolicy(.prohibited)
let config = WKWebViewConfiguration()
config.websiteDataStore = WKWebsiteDataStore.nonPersistent()
config.userContentController.addUserScript(WKUserScript(source:"""
window.checkErrors=[];
addEventListener('error',e=>window.checkErrors.push(e.message||String(e.error)));
addEventListener('unhandledrejection',e=>window.checkErrors.push(String(e.reason)));
""", injectionTime:.atDocumentStart, forMainFrameOnly:true))
let view = WKWebView(frame:NSRect(x:0,y:0,width:1280,height:720),configuration:config)

let probe = #"""
(()=>{
  const boot=document.getElementById('boot')
  const label=document.getElementById('boot-label')?.innerText
  // An unattached web view may suspend animation frames, including the
  // two which dismiss the loading mask. Capture WebGL and the HUD explicitly.
  if(!window.snap)return JSON.stringify({
    load:label||document.readyState,api:typeof window.snap,query:location.search,visibility:document.visibilityState,errors:window.checkErrors
  })
  const el=document.getElementById('view'),gl=el.getContext('webgl2')
  const report={engine:navigator.userAgent,visibility:document.visibilityState,bootHidden:boot?.hidden,
    renderer:gl.getParameter(gl.RENDERER),
    webgl:gl.getParameter(gl.VERSION),offlineDocument:location.protocol==='file:',
    errors:window.checkErrors,frames:[],images:[],requests:[]}
  const capture=(tag)=>{
    const v=describe(),c=document.createElement('canvas')
    c.width=el.width;c.height=el.height
    const ctx=c.getContext('2d')
    ctx.drawImage(el,0,0)
    const hud=document.getElementById('hud')
    if(!hud.hidden)ctx.drawImage(hud,0,0,c.width,c.height)
    report.images.push({tag,src:c.toDataURL('image/jpeg',.95)})
    report.frames.push({tag,screen:v.screen,mode:v.mode,seat:v.seat,x:v.x,s:v.s,air:v.air,width:v.width,height:v.height})
  }
  const key=code=>{for(const k of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(k,{code}))}
  snap(228,0)
  capture('jump')
  key('KeyV');window.loop(4,0)
  capture('seat')
  key('KeyV')
  let playedReplay=false,landed=false
  for(let i=0;i<205;i++){
    window.loop(16,0)
    const v=describe()
    if(!landed&&v.s>262&&v.screen==='driving'&&v.ground){capture('landing');landed=true}
    if(v.screen==='replay')playedReplay=true
    if(v.screen==='result')break
  }
  const v=describe()
  report.result={screen:v.screen,state:v.state,elapsed:v.elapsed,charge:v.charge,playedReplay,landed}
  report.requests=performance.getEntriesByType('resource').filter(e=>/^https?:/.test(e.name)).map(e=>e.name)
  report.passed=report.offlineDocument&&v.screen==='result'&&v.state==='delivered'&&landed
    &&report.frames[0].air>0&&report.frames[1].seat&&report.requests.length===0&&report.errors.length===0
  return JSON.stringify(report)
})()
"""#

final class Monitor:NSObject,WKNavigationDelegate {
  var running=false
  var status=""
  func finish(_ ok:Bool,_ report:[String:Any]){
    let data=try! JSONSerialization.data(withJSONObject:report,options:[.prettyPrinted,.sortedKeys])
    try! data.write(to:out.appendingPathComponent("webkit.json"))
    print(String(decoding:data,as:UTF8.self))
    exit(ok ? 0 : 1)
  }
  func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){
    finish(false,["load":String(describing:error)])
  }
  func webViewWebContentProcessDidTerminate(_ webView:WKWebView){
    finish(false,["failure":"WebKit content process stopped."])
  }
  func inspect(){
    if running{return}
    running=true
    view.evaluateJavaScript(probe){ result,error in
      self.running=false
      if let e=error{self.finish(false,["exception":String(describing:e),"prior":self.status]);return}
      guard let s=result as? String, var info=(try? JSONSerialization.jsonObject(with:Data(s.utf8))) as? [String:Any] else{return}
      guard let pass=info["passed"] as? Bool else{
        if s != self.status {
          print(s.prefix(320))
          fflush(stdout)
          self.status=String(s.prefix(1000))
          try? Data(s.utf8).write(to:out.appendingPathComponent("loading.json"))
        }
        return
      }
      let images=info.removeValue(forKey:"images") as? [[String:String]] ?? []
      var valid=images.count==3
      for image in images{
        guard let tag=image["tag"],["jump","seat","landing"].contains(tag),
          let b64=image["src"]?.split(separator:",").last,
          let bytes=Data(base64Encoded:String(b64)) else {valid=false;continue}
        if bytes.count<50000{valid=false}
        try! bytes.write(to:out.appendingPathComponent(tag+".jpg"))
      }
      info["validImageSizes"]=valid
      self.finish(pass && valid,info)
    }
  }
}
let monitor=Monitor()
view.navigationDelegate=monitor
var url=URLComponents(url:file,resolvingAgainstBaseURL:false)!
url.query="test&mode=quick"
view.loadFileURL(url.url!,allowingReadAccessTo:file)
let timer=Timer.scheduledTimer(withTimeInterval:0.6,repeats:true){_ in monitor.inspect()}
DispatchQueue.main.asyncAfter(deadline:.now()+110){monitor.finish(false,["timeout":true,"status":monitor.status])}
program.run()
